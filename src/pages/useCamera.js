import { useEffect, useEffectEvent, useRef, useState } from "react";

export default function useCamera(
  category,
  setItems,
  setStatus,
  setError,
  shoulder,
) {
  const currentShoulder = useEffectEvent(() => shoulder);
  const video = useRef(null);
  const [live, setLive] = useState(false);
  const [facing, setFacing] = useState("user");
  useEffect(() => {
    if (!live) return;
    let disposed = false;
    let stream;
    let tracker;
    let frame;
    let lastTime = -1;
    const element = video.current;
    setItems([]);
    setError("");
    setStatus("Starting camera…");

    function fail(message) {
      if (disposed) return;
      setLive(false);
      setStatus("");
      setItems([]);
      setError(message);
    }
    function update(time) {
      if (disposed) return;
      if (element.readyState >= 2 && element.currentTime - lastTime >= 0.06) {
        lastTime = element.currentTime;
        try {
          const positions = tracker.track(element, time, currentShoulder());
          setItems(positions);
          setStatus(
            positions.length
              ? "Live tracking"
              : "Move into view for automatic fitting.",
          );
        } catch {
          fail("Tracking stopped. Restart the camera or upload a photo.");
          return;
        }
      }
      frame = requestAnimationFrame(update);
    }

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        fail(
          "Camera access requires localhost or HTTPS in a supported browser.",
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 960 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.getVideoTracks()[0].onended = () =>
          fail("Camera disconnected. Please reconnect it.");
        element.srcObject = stream;
        await element.play();
      } catch (error) {
        fail(
          error.name === "NotAllowedError"
            ? "Allow camera access in the browser and try again."
            : "Camera unavailable. Check that it is connected and free.",
        );
        return;
      }
      if (disposed) return;
      setStatus("Loading live tracking…");
      try {
        const { createTracker } = await import("../fit.js");
        if (disposed) return;
        tracker = await createTracker(category);
        if (disposed) tracker.close();
        else frame = requestAnimationFrame(update);
      } catch {
        fail("Could not load tracking. Please try again.");
      }
    }
    function stop() {
      setLive(false);
      setItems([]);
      setStatus("");
    }
    window.addEventListener("pagehide", stop);
    start();
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", stop);
      cancelAnimationFrame(frame);
      tracker?.close();
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    };
  }, [live, facing, category, setItems, setStatus, setError]);
  return { live, setLive, video, facing, setFacing };
}
