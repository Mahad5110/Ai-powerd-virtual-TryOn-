import { useEffect, useState } from "react";

// FLUX.2 Klein accepts reference images below 512 pixels per side.
async function reference(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const scale = Math.min(1, 504 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return {
    data: canvas.toDataURL("image/jpeg", 0.94),
    ratio: image.width / image.height,
  };
}

export default function AiPreview({ photo, product, shoulder, onResult }) {
  const footwear = product.category === "Footwear";
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function generate() {
      try {
        const [person, item] = await Promise.all([
          reference(photo),
          reference(product.image),
        ]);
        const response = await fetch("/api/bag-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            photo: person.data,
            ...(footwear ? { shoes: item.data } : { bag: item.data, shoulder }),
            ratio: person.ratio,
          }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !data.image) {
          if (!controller.signal.aborted)
            setError(
              response.status === 429
                ? "Preview limit reached. Try again later."
                : response.status === 422
                  ? "Try a different photo or product."
                  : "Preview unavailable. Please try again.",
            );
          return;
        }
        const result = new Image();
        result.src = "data:image/jpeg;base64," + data.image;
        await result.decode();
        if (!controller.signal.aborted) onResult(result.src);
      } catch {
        if (!controller.signal.aborted)
          setError("Could not load your preview. Please try again.");
      }
    }
    const timer = setTimeout(generate, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [photo, product.image, shoulder, footwear, onResult, attempt]);

  return (
    <div className="preview-status">
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button
            onClick={() => {
              setError("");
              retry((n) => n + 1);
            }}
          >
            Try again
          </button>
        </>
      ) : (
        <p role="status">Preparing your try-on…</p>
      )}
    </div>
  );
}
