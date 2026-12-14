"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Glasses, Maximize, Minimize, Wind } from "lucide-react";
import type { Motion } from "./portrait-motion";
import type { PortraitView } from "./portrait-scene";
import "./portrait.css";

export default function Portrait() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<PortraitView>();
  const [ready, setReady] = useState(false);
  const [full, setFull] = useState(false);
  const [motion, setMotion] = useState<Motion | null>(null);
  const [wind, setWind] = useState(false);
  const [glasses, setGlasses] = useState(true);

  useEffect(() => {
    const element = canvas.current!;
    const controller = new AbortController();
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      try {
        const { createPortrait } = await import("./portrait-scene");
        if (controller.signal.aborted) return;
        const view = await createPortrait(element, controller.signal, { onStop: () => setMotion(null) });
        if (!view) return;
        scene.current = view;
        setReady(true);
      } catch {
        // The still render remains in place on devices without WebGL or on a failed download.
        setReady(false);
      }
    }, { rootMargin: "400px" });
    observer.observe(element);
    return () => {
      controller.abort();
      observer.disconnect();
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, []);

  return (
    <section className="portrait" id="portrait" aria-labelledby="portrait-title">
      <div className="ab-wrap portrait-layout">
        <div className="portrait-copy">
          <h2 className="ab-h2" id="portrait-title">Behind <br />the code.</h2>
          <p>I’m Mahan, the designer and engineer behind Codaine. I studied electrical engineering and earned an MBA. Since 2023, I’ve been building software for finance and Web3.</p>
          <div className="portrait-actions" hidden={!ready}>
            <button type="button" className="ab-btn ab-btn-dark" disabled={motion === "Fall"} onClick={() => {
              if (full) {
                scene.current?.play(null);
                setMotion(null);
              }
              scene.current?.frameBody(!full);
              setFull(!full);
            }}>
              {full ? <Minimize /> : <Maximize />}{full ? "Close-up" : "Full body"}
            </button>
            <button type="button" className="ab-btn portrait-wind" aria-pressed={wind} onClick={() => {
              scene.current?.setWind(!wind);
              setWind(!wind);
            }}>
              <Wind />Strong wind
            </button>
            <button type="button" className="ab-btn portrait-glasses" aria-pressed={glasses}
              aria-label="Sunglasses" title={glasses ? "Take off sunglasses" : "Put on sunglasses"}
              onClick={() => {
                scene.current?.glasses(!glasses);
                setGlasses(!glasses);
              }}>
              <Glasses />
            </button>
          </div>
          <div hidden={!ready} className="portrait-moves" role="group" aria-label="Body animations">
            {(["Walk", "Wave", "Lean", "Fall"] as const).map(move => (
              <button key={move} type="button" aria-pressed={motion === move}
                disabled={motion === "Fall"} onClick={() => {
                  const next = motion === move ? null : move;
                  scene.current?.frameBody(true);
                  setFull(true);
                  scene.current?.play(next);
                  setMotion(next);
                }}>{move}</button>
            ))}
          </div>
          {ready && <span className="portrait-hint" aria-hidden="true">
            <ArrowLeftRight />Drag to turn<span> · Tap to wink</span>
          </span>}
        </div>
        <div className="portrait-stage" data-ready={ready}>
          <canvas ref={canvas} tabIndex={ready ? 0 : -1} role="img"
            aria-label="Mahan in a black turtleneck with loose salt-and-pepper curls. Drag or use the arrow keys to turn. Tap or press Enter to wink." />
        </div>
      </div>
    </section>
  );
}
