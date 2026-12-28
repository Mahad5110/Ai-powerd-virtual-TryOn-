// Measure the arm in a local frame where the watch strap runs horizontally.
export function refineWrist(image, pose) {
  const width = image.naturalWidth || image.videoWidth;
  const height = image.naturalHeight || image.videoHeight;
  const x = (pose.x * width) / 100;
  const y = (pose.y * height) / 100;
  const radians = (pose.angle * Math.PI) / 180;
  const unit = (pose.size * width) / 10000;
  const canvas = document.createElement("canvas");
  canvas.width = 220;
  canvas.height = 100;
  const context = canvas.getContext("2d");
  context.translate(110, 50);
  context.scale(1 / unit, 1 / unit);
  context.rotate(-radians);
  context.drawImage(image, -x, -y);
  const pixels = context.getImageData(0, 0, 220, 100).data;

  // Compare the lit and shaded sides of the hand in strap coordinates.
  function luminance(column) {
    let sum = 0;
    let count = 0;
    for (let row = 20; row <= 56; row += 2) {
      for (let x = column - 5; x <= column + 5; x++) {
        const i = 4 * (row * canvas.width + x);
        if (!pixels[i + 3]) continue;
        sum += 0.21 * pixels[i] + 0.72 * pixels[i + 1] + 0.07 * pixels[i + 2];
        count++;
      }
    }
    return count ? sum / count : 150;
  }
  const first = luminance(86);
  const second = luminance(134);
  // Sample reflected light inside the wrist, avoiding the background and cuff.
  const reflected = [0, 0, 0];
  let count = 0;
  for (let row = 24; row < 53; row += 2) {
    for (let col = 90; col <= 130; col += 2) {
      const offset = 4 * (row * canvas.width + col);
      if (!pixels[offset + 3]) continue;
      for (let c = 0; c < 3; c++) reflected[c] += pixels[offset + c];
      count++;
    }
  }
  const lighting = {
    bounce: reflected.map((value) => (count ? value / count : 150)),
    exposure: Math.min(1, 0.72 + (first + second) / 1500),
    gradient: Math.max(-0.16, Math.min(0.16, (second - first) / 300)),
    softness: Math.min(0.0055, 0.4 / (unit * 100)),
  };

  function edge(row, direction) {
    let best = 13;
    let position;
    for (let distance = 26; distance <= 97; distance++) {
      const index = 4 * (row * 220 + 110 + direction * distance);
      if (!pixels[index - 9] || !pixels[index + 15]) continue;
      let contrast = 0;
      for (let channel = 0; channel < 3; channel++) {
        const offset = index + channel;
        contrast +=
          Math.abs(
            pixels[offset - 8] +
              pixels[offset - 12] -
              pixels[offset + 8] -
              pixels[offset + 12],
          ) / 6;
      }
      const score = contrast / (1 + ((distance - 50) / 32) ** 2);
      if (score > best) {
        best = score;
        position = distance * direction;
      }
    }
    return position;
  }

  // Fit both boundaries across multiple rows to ignore isolated texture and shadows.
  function boundary(direction) {
    const samples = [];
    for (let row = 12; row <= 88; row += 2) {
      const value = edge(row, direction);
      if (value !== undefined) samples.push({ row: row - 50, value });
    }
    if (samples.length < 12) return null;
    const median = (values) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const slopes = [];
    for (const a of samples) {
      for (const b of samples) {
        if (b.row - a.row >= 16)
          slopes.push((b.value - a.value) / (b.row - a.row));
      }
    }
    const slope = median(slopes);
    const intercept = median(samples.map((p) => p.value - p.row * slope));
    const support = samples.filter(
      (p) => Math.abs(p.value - intercept - p.row * slope) < 4,
    );
    if (support.length < 12 || Math.abs(slope) > 0.55) return null;
    return { slope, intercept };
  }
  const left = boundary(-1);
  const right = boundary(1);
  if (!left || !right || Math.abs(left.slope - right.slope) > 0.42)
    return { ...pose, lighting };
  const correction = -Math.atan((left.slope + right.slope) / 2);
  const center = (left.intercept + right.intercept) / 2;
  const shift = center * unit;
  const span = (right.intercept - left.intercept) * Math.cos(correction);
  if (span < 63 || span > 137) return { ...pose, lighting };
  // Leave room for the case before a cuff. Compare colour across the centre
  // of the wrist with the same person's hand, avoiding the background.
  function chroma(row) {
    let total = 0;
    for (let dx = -10; dx <= 10; dx++) {
      const index = 4 * (row * canvas.width + 110 + Math.round(center) + dx);
      if (!pixels[index + 3]) return NaN;
      total += pixels[index] - pixels[index + 2];
    }
    return total / 21;
  }
  const reference = chroma(32);
  let clearance = 0;
  if (reference > 15) {
    for (let row = 52; row <= 94; row++) {
      if (
        chroma(row) < reference * 0.35 &&
        chroma(row + 4) < reference * 0.35
      ) {
        clearance = unit * Math.min(20, Math.max(0, span * 0.41 - (row - 50)));
        break;
      }
    }
  }
  return {
    lighting,
    tilt: pose.tilt,
    taper: (right.slope - left.slope) / 2,
    x:
      ((x +
        shift * Math.cos(radians) +
        clearance * Math.sin(radians + correction)) *
        100) /
      width,
    y:
      ((y +
        shift * Math.sin(radians) -
        clearance * Math.cos(radians + correction)) *
        100) /
      height,
    angle: ((pose.angle + (correction * 180) / Math.PI + 540) % 360) - 180,
    size: (pose.size * span) / 100,
  };
}
