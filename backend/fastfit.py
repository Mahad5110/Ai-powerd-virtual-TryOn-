"""Local non-commercial FastFit-MR adapter for TryFirst.

Uses LavieAI's unmodified FastFit pipeline with placement-derived masks.
https://github.com/Zheng-Chong/FastFit/blob/main/LICENSE.md
"""
import base64
import io
import json
import math
import os
import sys
from pathlib import Path

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"
runtime = Path(os.environ["FASTFIT_HOME"])
sys.path.insert(0, str(runtime / "FastFit"))

import torch
from PIL import Image, ImageDraw, ImageFilter, ImageOps
from module.pipeline_fastfit import FastFitPipeline


def decode(data):
    raw = base64.b64decode(data.split(",", 1)[1], validate=True)
    image = Image.open(io.BytesIO(raw), formats=["JPEG"])
    if max(image.size) > 1600:
        raise ValueError("Image too large")
    return image.convert("RGB")


def placement_mask(size, pieces, label):
    width, height = size
    mask = Image.new("L", size)
    draw = ImageDraw.Draw(mask)
    # Preserve the region between the bag handle and the shoulder.
    if label == "bag":
        outline = [(-.52,-.31),(-.29,-.77),(.29,-.77),(.52,-.31),
                   (.56,.71),(-.56,.71)]
    else:
        outline = [(-.6,-.95),(0,-1.23),(.6,-.95),(.57,1.04),
                   (0,1.23),(-.57,1.04)]
    for piece in pieces:
        x, y = piece["x"] * width / 100, piece["y"] * height / 100
        scale = piece["size"] * width / 100
        angle = math.radians(piece["angle"])
        c, s = math.cos(angle) * scale, math.sin(angle) * scale
        draw.polygon([(x+c*u-s*v, y+s*u+c*v) for u,v in outline], fill=255)
    return mask


def generate(job):
    label = job["label"]
    person = decode(job["photo"])
    reference = decode(job["product"])
    mask = placement_mask(person.size, job["pieces"], label)
    # Crop context around the edit to avoid downsampling small accessories.
    left, top, right, bottom = mask.getbbox()
    side = min(max(person.size), max(64, round(max(right-left, bottom-top)*2.3)))
    cx, cy = (left+right)//2, (top+bottom)//2
    x = max(0, min(cx-side//2, person.width-side))
    y = max(0, min(cy-side//2, person.height-side))
    box = (x,y,min(x+side,person.width),min(y+side,person.height))
    crop = person.crop(box)
    region = mask.crop(box)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    edge = 768 if device == "cuda" else 384
    factor = edge / max(crop.size)
    target = tuple(max(64, round(d*factor/64)*64) for d in crop.size)
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    torch.manual_seed(42)
    pipeline = FastFitPipeline(
        str(runtime / "weights"), device=device,
        mixed_precision="fp16" if device == "cuda" else "fp32",
    )
    output = pipeline(
        person=crop.resize(target, Image.Resampling.LANCZOS),
        mask=region.resize(target, Image.Resampling.NEAREST),
        ref_images=[ImageOps.pad(reference,(384,512),color="white")],
        ref_labels=[label], ref_attention_masks=[1],
        num_inference_steps=24, guidance_scale=2.5,
        generator=torch.Generator(device=device).manual_seed(42),
    )[0]
    person.paste(output.resize(crop.size, Image.Resampling.LANCZOS),
                 (x,y),region.filter(ImageFilter.GaussianBlur(max(1,side/180))))
    result = io.BytesIO()
    person.save(result, "JPEG", quality=95)
    return base64.b64encode(result.getvalue()).decode("ascii")


if __name__ == "__main__":
    print(generate(json.load(sys.stdin)))
