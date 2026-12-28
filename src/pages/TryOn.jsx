import { useEffect, useRef, useState } from "react";
import { products, getProductById } from "../data/products";
import "../styles/TryOn.css";
import WrappedWatch from "../components/WrappedWatch";
import ShoulderBag from "../components/ShoulderBag";
import AiPreview from "../components/AiPreview";
import useCamera from "./useCamera";

const tips = {
  Watches: "Show your open hand and wrist, with fingers visible.",
  Bags: "Use a front-facing photo with both shoulders and hips visible.",
  Footwear:
    "Stand with your legs and feet visible. A slightly elevated view works best.",
};

export default function TryOn({ productId }) {
  const [product, select] = useState(
    productId
      ? getProductById(productId) || products[0]
      : products.find((p) => p.category === "Footwear"),
  );
  const [photo, setPhoto] = useState("");
  const [aiResult, setAiResult] = useState("");
  const [manualFit, setManualFit] = useState(false);
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState("");
  const [manualWatch, setManualWatch] = useState(false);
  const [error, setError] = useState("");
  const image = useRef(null);
  const drag = useRef(null);
  const generation = useRef(0);
  const category = product.category;
  const [shoulder, setShoulder] = useState("Right");
  const item = items[active];
  const supportsAi = category === "Bags" || category === "Footwear";
  const previewMode = Boolean(photo && supportsAi && !manualFit);
  const { live, setLive, video, facing, setFacing } = useCamera(
    category,
    setItems,
    setStatus,
    setError,
    shoulder,
  );

  function toggleCamera() {
    setManualFit(false);
    setAiResult("");
    generation.current++;
    setItems([]);
    setActive(0);
    setPhoto("");
    setError("");
    setStatus("");
    setLive(!live);
  }

  function capture() {
    const source = video.current;
    if (source.readyState < 2) return;
    const frame = document.createElement("canvas");
    frame.width = source.videoWidth;
    frame.height = source.videoHeight;
    frame.getContext("2d").drawImage(source, 0, 0);
    toggleCamera();
    setPhoto(frame.toDataURL("image/jpeg", 0.95));
  }

  useEffect(() => {
    if (!photo || previewMode) return;
    let cancelled = false;
    const current = generation.current;
    async function autoFit() {
      setManualWatch(false);
      setStatus("Finding your fit…");
      setItems([]);
      setActive(0);
      let positions = [];
      let message = "Auto fit applied. Drag to refine.";
      try {
        await image.current.decode();
        const { detect } = await import("../fit.js");
        positions = await detect(image.current, category, shoulder);
        if (!positions.length)
          message = "No clear landmarks found. Drag the preview into place.";
      } catch {
        message = "Auto fit unavailable. Adjust manually.";
      }
      if (cancelled || current !== generation.current) return;
      if (category === "Watches" && !positions.length) {
        setManualWatch(true);
        setStatus("Wrist not detected. Tap your wrist to place the watch.");
        return;
      }
      setStatus(message);
      setItems(
        positions.length ? positions : [{ x: 50, y: 50, size: 25, angle: 0 }],
      );
    }
    autoFit();
    return () => {
      cancelled = true;
    };
  }, [photo, category, shoulder, previewMode]);

  async function upload(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      setError("Choose an image up to 10 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    const request = ++generation.current;
    try {
      const source = new Image();
      source.src = url;
      await source.decode();
      if (request !== generation.current) return;
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
      canvas.width = source.width * scale;
      canvas.height = source.height * scale;
      canvas
        .getContext("2d")
        .drawImage(source, 0, 0, canvas.width, canvas.height);
      setPhoto(canvas.toDataURL("image/jpeg", 0.94));
      generation.current++;
      setItems([]);
      setActive(0);
      setStatus("Finding your fit…");
    } catch {
      if (request === generation.current)
        setError("Could not open the photo. Try a JPEG or PNG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function adjust(index, changes) {
    setItems((list) =>
      list.map((entry, i) => (i === index ? { ...entry, ...changes } : entry)),
    );
  }

  return (
    <main className="studio">
      <a href={`/products/${product.id}`}>← Back to product</a>
      <h1>Virtual try-on</h1>
      <div className="workspace">
        <section>
          {supportsAi && !photo && (
            <p>
              Cloudflare processes uploaded photos and captured frames for your
              try-on.
            </p>
          )}
          <div className="camera-controls">
            {photo && supportsAi && aiResult && (
              <button onClick={() => setManualFit(!manualFit)}>
                {manualFit ? "Show result" : "Adjust manually"}
              </button>
            )}
            <button onClick={toggleCamera}>
              {live ? "Stop camera" : "Live camera"}
            </button>
            {live && (
              <>
                <button
                  onClick={() =>
                    setFacing(facing === "user" ? "environment" : "user")
                  }
                >
                  Switch camera
                </button>
                <button
                  onClick={capture}
                  disabled={!supportsAi && !items.length}
                >
                  {supportsAi ? "Capture" : "Capture & adjust"}
                </button>
              </>
            )}
          </div>
          {previewMode && !aiResult && (
            <AiPreview
              key={product.id + shoulder}
              photo={photo}
              product={product}
              shoulder={shoulder}
              onResult={setAiResult}
            />
          )}
          <div
            className={"stage" + (live && facing === "user" ? " mirrored" : "")}
          >
            {live && (
              <video
                ref={video}
                muted
                autoPlay
                playsInline
                aria-label="Camera preview"
              />
            )}
            {!photo && !live && (
              <label>
                Upload a photo
                <input type="file" accept="image/*" onChange={upload} />
              </label>
            )}
            {previewMode && aiResult ? (
              <img src={aiResult} alt={product.name + " try-on"} />
            ) : (
              photo && <img ref={image} src={photo} alt="Your uploaded photo" />
            )}
            {photo && manualWatch && category === "Watches" && (
              <button
                aria-label="Place watch on wrist"
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "transparent",
                  cursor: "crosshair",
                }}
                onClick={(event) => {
                  const rect = image.current.getBoundingClientRect();
                  const x = event.detail
                    ? (100 * (event.clientX - rect.left)) / rect.width
                    : 50;
                  const y = event.detail
                    ? (100 * (event.clientY - rect.top)) / rect.height
                    : 50;
                  setItems([{ x, y, size: 18, angle: 0 }]);
                  setManualWatch(false);
                  setStatus("Manual placement. Drag to refine.");
                }}
              />
            )}
            {!previewMode &&
              items.map((piece, i) => (
                <button
                  key={i}
                  disabled={live}
                  aria-label={live ? product.name : `Move item ${i + 1}`}
                  className="piece"
                  style={{
                    left: piece.x + "%",
                    top: piece.y + "%",
                    width: piece.size + "%",
                    transform: `translate(-50%,-50%) rotate(${piece.angle}deg)`,
                  }}
                  onPointerDown={(e) => {
                    setActive(i);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { x: e.clientX, y: e.clientY, piece };
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const start = drag.current;
                    const rect = image.current.getBoundingClientRect();
                    adjust(i, {
                      x: Math.max(
                        0,
                        Math.min(
                          100,
                          start.piece.x +
                            (100 * (e.clientX - start.x)) / rect.width,
                        ),
                      ),
                      y: Math.max(
                        0,
                        Math.min(
                          100,
                          start.piece.y +
                            (100 * (e.clientY - start.y)) / rect.height,
                        ),
                      ),
                    });
                  }}
                >
                  {category === "Watches" ? (
                    <WrappedWatch product={product} piece={piece} />
                  ) : category === "Bags" ? (
                    <ShoulderBag product={product} piece={piece} />
                  ) : (
                    <span className={"cutout " + category}>
                      <img
                        src={product.image}
                        alt={product.name}
                        draggable={false}
                        style={
                          category === "Footwear"
                            ? {
                                left:
                                  (piece.side ?? i) === 0 ? "-166%" : "-66%",
                              }
                            : undefined
                        }
                      />
                    </span>
                  )}
                </button>
              ))}
          </div>
          {!previewMode && <p role="status">{status}</p>}
          {error && <p role="alert">{error}</p>}
          {photo && (
            <button
              onClick={() => {
                generation.current++;
                setManualFit(false);
                setAiResult("");
                setPhoto("");
                setItems([]);
                setStatus("");
                setError("");
              }}
            >
              Remove photo
            </button>
          )}
        </section>
        <aside>
          {productId && !getProductById(productId) && (
            <p>This item has left the catalogue. Choose a replacement below.</p>
          )}
          <img
            className="selected-product"
            src={product.image}
            alt={product.name}
          />
          <strong>
            {product.brand} · {product.color}
          </strong>
          <select
            aria-label="Choose product"
            value={product.id}
            onChange={(e) => {
              const next = getProductById(e.target.value);
              if (
                category === "Watches" &&
                next.category !== "Watches" &&
                !live
              ) {
                generation.current++;
                setPhoto("");
                setItems([]);
                setStatus("");
              }
              setManualFit(false);
              select(next);
              setAiResult("");
              window.history.replaceState(
                null,
                "",
                "/try-on?product=" + next.id,
              );
            }}
          >
            {Object.keys(tips).map((group) => (
              <optgroup label={group} key={group}>
                {products
                  .filter((p) => p.category === group)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {category === "Bags" && (
            <div className="camera-controls">
              {["Left", "Right"].map((side) => (
                <button
                  key={side}
                  aria-pressed={shoulder === side}
                  onClick={() => {
                    if (side !== shoulder) {
                      setManualFit(false);
                      setAiResult("");
                    }
                    setShoulder(side);
                  }}
                >
                  {side} shoulder
                </button>
              ))}
            </div>
          )}
          <p>
            {category === "Bags" && live
              ? "Step back until both shoulders and your waist are visible."
              : tips[category]}
          </p>
          {!live && !previewMode && item && (
            <>
              {items.length > 1 &&
                items.map((_, i) => (
                  <button
                    key={i}
                    aria-pressed={active === i}
                    onClick={() => setActive(i)}
                  >
                    Item {i + 1}
                  </button>
                ))}
              {Object.entries({
                x: "Horizontal",
                y: "Vertical",
                size: "Size",
                angle: "Rotation",
              }).map(([key, label]) => (
                <label key={key}>
                  {label} · {Math.round(item[key])}
                  {key === "angle" ? "°" : "%"}
                  <input
                    type="range"
                    min={key === "angle" ? -180 : key === "size" ? 1 : 0}
                    max={key === "angle" ? 180 : key === "size" ? 150 : 100}
                    step=".1"
                    value={item[key]}
                    onChange={(e) =>
                      adjust(active, { [key]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <button
                onClick={() =>
                  setItems(
                    category === "Bags" || items.length === 2
                      ? [item]
                      : [
                          item,
                          {
                            ...item,
                            side: item.side === 1 ? 0 : 1,
                            x: item.x > 50 ? item.x - 20 : item.x + 20,
                          },
                        ],
                  )
                }
                hidden={category === "Bags"}
              >
                {items.length === 2 ? "Keep selected only" : "Add second item"}
              </button>
            </>
          )}
          <p>
            {supportsAi
              ? manualFit
                ? "Manual changes apply to this view only."
                : null
              : live
                ? "Camera frames stay on this device. Capture a frame to adjust the fit."
                : "Your photo stays on this device."}
          </p>
        </aside>
      </div>
    </main>
  );
}
