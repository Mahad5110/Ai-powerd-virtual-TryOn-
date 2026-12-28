import {
  FilesetResolver,
  PoseLandmarker,
  HandLandmarker,
} from "@mediapipe/tasks-vision";

import { refineWrist } from "./wrist.js";

const models = {};
async function createModel(hand, runningMode = "IMAGE") {
  const simd = await FilesetResolver.isSimdSupported();
  const prefix = simd ? "vision_wasm_internal" : "vision_wasm_nosimd_internal";
  const files = {
    wasmLoaderPath: "/wasm/" + prefix + ".js",
    wasmBinaryPath: "/wasm/" + prefix + ".wasm",
  };
  const Detector = hand ? HandLandmarker : PoseLandmarker;
  const model = hand ? "hand" : "pose";
  return Detector.createFromOptions(files, {
    runningMode,
    baseOptions: { modelAssetPath: "/" + model + "_landmarker.task" },
    ...(hand ? { numHands: 2, minHandDetectionConfidence: 0.25 } : {}),
  });
}

export async function createTracker(category) {
  const hand = category === "Watches";
  const detector = await createModel(hand, "VIDEO");
  let previous = [];
  let lastShading = 0;
  return {
    close: () => detector.close(),
    track(video, time, shoulder) {
      const { landmarks } = detector.detectForVideo(video, time);
      const poses = fit(
        landmarks,
        category,
        video.videoWidth,
        video.videoHeight,
        shoulder,
      );
      // Refresh the expensive strap texture less frequently than wrist position.
      const refresh = time - lastShading >= 350;
      if (refresh) lastShading = time;
      const next = poses.map((pose, index) => {
        const current = hand ? refineWrist(video, pose) : pose;
        const last = previous[index];
        if (!last) return current;
        const distance = Math.hypot(current.x - last.x, current.y - last.y);
        if (distance > 10) return current;
        const weight = Math.min(0.9, 0.35 + distance * 0.14);
        const delta = ((current.angle - last.angle + 540) % 360) - 180;
        return {
          ...current,
          x: last.x + (current.x - last.x) * weight,
          y: last.y + (current.y - last.y) * weight,
          size: last.size + (current.size - last.size) * 0.4,
          angle: ((last.angle + delta * weight + 540) % 360) - 180,
          lighting: refresh ? current.lighting : last.lighting,
          tilt: refresh ? current.tilt : last.tilt,
          taper: refresh ? current.taper : last.taper,
        };
      });
      previous = next;
      return next;
    },
  };
}

export async function detect(image, category, shoulder) {
  const hand = category === "Watches";
  try {
    models[hand] ??= createModel(hand);
    const detector = await models[hand];
    const placements = fit(
      detector.detect(image).landmarks,
      category,
      image.naturalWidth,
      image.naturalHeight,
      shoulder,
    );
    return hand
      ? placements.map((pose) => refineWrist(image, pose))
      : placements;
  } catch (error) {
    delete models[hand];
    throw error;
  }
}

export function fit(people, category, width, height, shoulder = "Right") {
  const items = [];
  const points = people[0] || [];
  function place(a, b, offset, scale, rotation) {
    if (
      !a ||
      !b ||
      (category !== "Watches" && (a.visibility < 0.25 || b.visibility < 0.25))
    )
      return;
    const dx = (b.x - a.x) * width;
    const dy = (b.y - a.y) * height;
    const size = ((Math.hypot(dx, dy) * scale) / width) * 100;
    if (size < 1 || size > 150) return;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + rotation;
    const placement = {
      x: Math.max(0, Math.min(100, (a.x + (offset * dx) / width) * 100)),
      y: Math.max(0, Math.min(100, (a.y + (offset * dy) / height) * 100)),
      size,
      angle: ((angle + 540) % 360) - 180,
    };
    items.push(placement);
    return placement;
  }
  if (category === "Watches") {
    for (const hand of people) {
      // Hand landmarks lack pose visibility scores. Use palm breadth for band width.
      const span = Math.hypot(
        (hand[5].x - hand[17].x) * width,
        (hand[5].y - hand[17].y) * height,
      );
      const length = Math.hypot(
        (hand[9].x - hand[0].x) * width,
        (hand[9].y - hand[0].y) * height,
      );
      if (!length) continue;
      const watch = place(
        hand[0],
        hand[9],
        -0.24,
        Math.min(0.94, Math.max(0.55, (0.96 * span) / length)),
        90,
      );
      if (watch) {
        const pitch = Math.atan2((hand[9].z - hand[0].z) * width, length);
        watch.tilt = Math.max(-0.48, Math.min(0.48, pitch));
      }
    }
  } else if (category === "Bags") {
    const near = points[shoulder === "Right" ? 12 : 11];
    const far = points[shoulder === "Right" ? 11 : 12];
    if (!near || !far || near.visibility < 0.55 || far.visibility < 0.4)
      return [];
    const dx = (near.x - far.x) * width;
    const span = Math.hypot(dx, (near.y - far.y) * height);
    if (span < width * 0.05 || near.x < 0 || near.x > 1) return [];
    // Keep the handle on the shoulder and let the body hang outwards.
    const side = Math.sign(dx);
    const elbow = points[shoulder === "Right" ? 14 : 13];
    const wrist = points[shoulder === "Right" ? 16 : 15];
    const size = span * 0.98;
    const angle = -side * 6;
    const x = near.x * width + side * size * 0.23;
    const y = near.y * height + size * 0.6;
    if (y <= 0 || y >= height || x <= 0 || x >= width) return [];
    items.push({
      x: (x / width) * 100,
      y: (y / height) * 100,
      size: (size / width) * 100,
      angle,
      arm: [near, elbow, wrist]
        .filter((p) => p && p.visibility > 0.5)
        .map((p) => ({ x: p.x * 100, y: p.y * 100 })),
      aspect: height / width,
      side,
    });
  } else {
    for (let side = 0; side < 2; side++) {
      const ankle = points[27 + side];
      const knee = points[25 + side];
      const toe = points[31 + side];
      const heel = points[29 + side];
      const start = ankle?.visibility >= 0.4 ? ankle : heel;
      const shoe = place(start, toe, 0.46, 1.08, -90);
      if (!shoe) continue;
      shoe.side = side;
      // Front views foreshorten the heel-to-toe span. Use the shin for scale.
      if (knee?.visibility >= 0.6 && start === ankle) {
        const shin = Math.hypot((ankle.x-knee.x)*width,(ankle.y-knee.y)*height);
        const minimum = Math.min(0.36 * shin / width * 100, 2.2 * shoe.size);
        shoe.size = Math.max(shoe.size, minimum);
      }
    }
  }
  return items;
}
