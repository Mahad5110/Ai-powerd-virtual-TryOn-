import { useEffect, useRef } from "react";

const width = 640;
const height = 512;

// The catalogue photos face forward with the strap vertical. Read the opaque
// centre of the strap so the product's studio shadow stays out of the texture.
function strapLimits(texture) {
  const { data } = texture.getContext("2d").getImageData(0, 0, width, width);
  function opaque(row) {
    let count = 0;
    for (let x = 280; x < 360; x++) {
      if (data[(row * width + x) * 4 + 3] > 200) count++;
    }
    return count > 50;
  }
  let start = 0;
  let end = width - 1;
  while (start < width / 2 && !opaque(start)) start++;
  while (end > width / 2 && !opaque(end)) end--;
  return [start + 3, end - 3];
}

function render(canvas, image, tilt, taper, lighting) {
  const {
    exposure = 0.94,
    gradient = 0,
    softness = 0.003,
    bounce = [155, 134, 116],
  } = lighting ?? {};
  const texture = document.createElement("canvas");
  texture.width = texture.height = width;
  texture.getContext("2d").drawImage(image, 0, 0, width, width);
  const [start, end] = strapLimits(texture);
  const middle = (start + end) / 2;
  // Reserve transparent space for a flared wrist and the edge of the band.
  const radius = width / 2.12;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-Math.PI / 2);

  // Orthographic projection of the visible half of an elliptical wrist.
  // Keep the rigid case planar. Only the two strap ends follow the ellipse.
  const join = 0.64;
  const joinAngle = Math.asin(join);
  const joinDepth = Math.cos(joinAngle);
  const scale = 1.45;
  // Hand pitch includes finger flexion. Limit the foreshortening of the case.
  const pitch = tilt * 0.58;
  const caseLength = (radius * join) / scale;
  const bandLength = (end - start) / 2 - caseLength;
  const surface = [];
  for (let column = 0; column < width; column++) {
    const u = Math.max(-1, Math.min(1, (column + 0.5 - width / 2) / radius));
    const angle = Math.asin(Math.abs(u));
    const depth = Math.cos(angle);
    const arc = Math.max(0, angle - joinAngle) / (Math.PI / 2 - joinAngle);
    const source = arc
      ? middle + Math.sign(u) * (caseLength + arc * bandLength)
      : middle + (u * radius) / scale;
    const recession = Math.max(0, joinDepth - depth) * radius * 0.72;
    const bend = recession * Math.sin(pitch) * 0.38;
    const stretch = scale * Math.cos(pitch) * (1 - 0.09 * arc);
    ctx.drawImage(
      texture,
      0,
      source - 0.5,
      width,
      1,
      (-width * stretch) / 2 - bend,
      column - width / 2,
      width * stretch,
      1,
    );
    surface.push({ arc, depth, u });
  }
  ctx.restore();

  // Shade only the photographed pixels. The far side of the band is hidden.
  const frame = ctx.getImageData(0, 0, width, height);
  const pixels = frame.data;
  for (let x = 0; x < width; x++) {
    const { arc, depth, u } = surface[x];
    const light =
      exposure *
      (1 + u * gradient) *
      (1 -
        Math.sqrt(arc) * 0.81 +
        Math.exp(-(((Math.abs(u) - 0.78) / 0.055) ** 2)) * 0.13);
    for (let y = 0; y < height; y++) {
      const index = 4 * (y * width + x);
      if (!pixels[index + 3]) continue;
      const edge =
        radius +
        7 +
        (y - height / 2) * taper -
        2 * ((y - height / 2) / 100) ** 2;
      const coverage = Math.max(
        0,
        Math.min(1, (edge - Math.abs(x - width / 2)) / 6),
      );
      pixels[index + 3] *= coverage;
      const v = (y - height / 2) / (radius * Math.cos(pitch));
      const distance = Math.hypot(u, v);
      const glass = Math.max(0, Math.min(1, (0.51 - distance) * 30));
      const glare =
        glass * Math.exp(-(((u + 0.55 * v + 0.31) / 0.17) ** 2)) * 22;
      const reflection =
        (1 - glass) * (0.065 + 0.13 * Math.max(0, v) + 0.08 * arc);
      for (let channel = 0; channel < 3; channel++) {
        pixels[index + channel] =
          pixels[index + channel] * light * (1 - reflection) +
          reflection * bounce[channel] +
          glare +
          arc * depth * 8 +
          (1 - exposure) * 35;
      }
    }
  }
  // Apply the photo's estimated sampling blur before resizing for display.
  texture.getContext("2d").putImageData(frame, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  // Cast a narrow shadow under the bracelet and a deeper one under the raised case.
  ctx.filter = "blur(7px) brightness(0)";
  ctx.globalAlpha = 0.62;
  ctx.drawImage(texture, 0, 0, width, height, 0, 6, width, height);
  ctx.filter = "blur(16px)";
  ctx.fillStyle = "#351709";
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.ellipse(
    width / 2 - gradient * 70,
    height / 2 + 19,
    radius * 0.65,
    radius * 0.65 * Math.cos(pitch),
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.filter = "blur(" + width * softness + "px)";
  ctx.drawImage(texture, 0, 0, width, height, 0, 0, width, height);
  ctx.restore();
}

export default function WrappedWatch({ product, piece }) {
  const canvas = useRef(null);
  const { tilt = 0.18, taper = 0, lighting } = piece;
  useEffect(() => {
    const target = canvas.current;
    const image = new Image();
    image.onload = () => render(target, image, tilt, taper, lighting);
    image.src = product.image;
    return () => {
      image.onload = null;
    };
  }, [product.image, tilt, taper, lighting]);
  return (
    <canvas
      key={product.image}
      ref={canvas}
      width={width}
      height={height}
      className="wrapped-watch"
      role="img"
      aria-label={product.name}
    />
  );
}
