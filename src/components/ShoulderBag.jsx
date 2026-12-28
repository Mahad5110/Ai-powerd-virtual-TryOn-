import { useRef, useLayoutEffect } from "react";

export default function ShoulderBag({ product, piece }) {
  const source = useRef(null);
  const output = useRef(null);
  function draw() {
    const img = source.current;
    if (!img?.naturalWidth || !output.current) return;
    const canvas = output.current;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, 400, 600);
    // Lengthen the handle while keeping the body at its catalogue proportions.
    const split = img.naturalHeight * 0.47;
    ctx.drawImage(img, 0, 0, img.naturalWidth, split, -120, -118, 640, 404);
    ctx.drawImage(
      img,
      0,
      split,
      img.naturalWidth,
      img.naturalHeight - split,
      -120,
      285,
      640,
      339,
    );
    if (!piece.arm || piece.arm.length < 2) return;
    const angle = (piece.angle * Math.PI) / 180;
    const [shoulder, elbow, wrist] = piece.arm.map((point) => {
      const dx = ((point.x - piece.x) * 400) / piece.size;
      const dy = ((point.y - piece.y) * 400 * piece.aspect) / piece.size;
      return {
        x: 200 + dx * Math.cos(angle) + dy * Math.sin(angle),
        y: 300 + dy * Math.cos(angle) - dx * Math.sin(angle),
      };
    });
    function hideBehind(a, b, radius) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = radius;
      ctx.stroke();
    }
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.filter = "blur(4px)";
    // The outside handle passes behind the upper arm. Keep the inside strap visible.
    ctx.save();
    ctx.beginPath();
    ctx.rect(piece.side < 0 ? 0 : 200, 0, 200, 252);
    ctx.clip();
    const lowered = elbow.y > shoulder.y + 100;
    if (lowered) {
      ctx.fillRect(0, 0, 400, 255);
    } else {
      hideBehind(shoulder, elbow, 114);
    }
    ctx.restore();
    if (lowered) {
      ctx.fillRect(0, 0, 400, Math.max(0, shoulder.y - 4));
    }
    if (wrist && wrist.y < elbow.y - 120) hideBehind(elbow, wrist, 96);
    ctx.restore();
  }
  useLayoutEffect(draw, [piece, product.image]);
  return (
    <span className="cutout Bags">
      <img hidden ref={source} src={product.image} alt="" onLoad={draw} />
      <canvas
        ref={output}
        width="400"
        height="600"
        role="img"
        aria-label={product.name}
      />
    </span>
  );
}
