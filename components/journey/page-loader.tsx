"use client";
import { useEffect, useRef, useState } from "react";
import { springLinear } from "./motion-curve";
import { createLoaderArt } from "./loader-art";
import { play } from "./sfx";

const EASE = springLinear();
const WORKERS = new WeakMap<HTMLCanvasElement, Worker>();
const COMPLETE_MS = 560;
const EXIT_MS = 500;
const MILESTONES = [9, 23, 50, 74, 90, 100];
const STATUS = [
  { text: "Waking the studio", color: "#8b5cf6" },
  { text: "Setting the type", color: "#a855f7" },
  { text: "Painting the sky", color: "#ec4899" },
  { text: "Downloading the start key", color: "#f97316" },
  { text: "Framing the first scene", color: "#0ea5e9" },
  { text: "Ready", color: "#241839" },
];
const TICKS = [0, .2, .4, .6, .8, 1];
export default function PageLoader() {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const el = root.current, canvas = canvasRef.current;
    if (!el || !canvas) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hold = process.env.NODE_ENV !== "production" && new URLSearchParams(location.search).has("loaderHold");
    const html = document.documentElement;
    const hero = document.querySelector<HTMLElement>(".hero-start");
    if (!hero) { setGone(true); return; }

    // Restored scroll and section links can land outside the opening scene.
    const anchor = document.getElementById(location.hash.slice(1));
    if (!hold && ((anchor && !hero.contains(anchor) && anchor.getBoundingClientRect().top + scrollY > innerHeight) ||
        scrollY >= hero.offsetHeight)) {
      window.dispatchEvent(new Event("journey-loader-leave"));
      window.dispatchEvent(new Event("journey-loader-done"));
      setGone(true);
      return;
    }
    html.dataset.loading = "true";
    window.dispatchEvent(new CustomEvent("smooth-scroll-hold", { detail: true }));
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)); };
    let caughtC = false, leaving = false, finished = false, step = -1;

    // The shape: in a worker where possible, otherwise on this thread.
    const size = canvas.clientWidth || 300, dpr = Math.min(matchMedia("(pointer: coarse)").matches ? 1.25 : 2, devicePixelRatio || 1);
    let worker: Worker | undefined, local: ReturnType<typeof createLoaderArt> | undefined, artRaf = 0;
    const onCatch = (s: number) => { if (s === 99 && !caughtC) { caughtC = true; play("ui_pop"); } };
    // A canvas can be handed to a worker only once; React's dev double-mount reuses that worker.
    worker = WORKERS.get(canvas);
    if (!worker && "transferControlToOffscreen" in canvas) {
      try {
        const w = new Worker(new URL("./loader-art.worker.ts", import.meta.url));
        const off = canvas.transferControlToOffscreen();
        w.postMessage({ type: "init", canvas: off, size, dpr, reduced }, [off]);
        WORKERS.set(canvas, w); worker = w;
      } catch { worker = undefined; }
    }
    if (worker) worker.onmessage = (e: MessageEvent<{ type: string; step: number }>) => {
      if (e.data.type === "paint") el.dataset.artReady = "";
      if (e.data.type === "catch") onCatch(e.data.step);
    };
    if (!worker && !WORKERS.has(canvas)) {
      canvas.width = canvas.height = Math.round(size * dpr);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        local = createLoaderArt(ctx, onCatch); local.resize(size, dpr); local.setReduced(reduced);
        let last = 0;
        const loop = (now: number) => {
          if (!last || now - last >= 32) {
            local!.frame(last ? (now - last) / 1000 : 0);
            if (!last) el.dataset.artReady = "";
            last = now;
          }
          artRaf = requestAnimationFrame(loop);
        };
        artRaf = requestAnimationFrame(loop);
      }
    }
    const send = (s: number) => { worker?.postMessage({ type: "step", step: s }); local?.goTo(s); };
    send(0);

    const finish = () => {
      if (finished) return;
      finished = true;
      delete html.dataset.loading;
      window.dispatchEvent(new CustomEvent("smooth-scroll-hold", { detail: false }));
      worker?.postMessage({ type: "stop" }); worker?.terminate(); cancelAnimationFrame(artRaf);
      window.dispatchEvent(new Event("journey-loader-done"));
      setGone(true);
    };
    const leave = () => {
      if (leaving) return;
      if (hero.dataset.heroState === "loading") {
        // A context can be lost while the final number is still animating.
        step = 4;
        delete el.dataset.done;
        goTo(step);
        return;
      }
      leaving = true;
      window.dispatchEvent(new Event("journey-loader-leave"));
      if (reduced) { el.style.display = "none"; at(0, finish); return; }
      el.dataset.state = "leave";
      at(EXIT_MS, finish);
    };

    const labels = Array.from(el.querySelectorAll<HTMLElement>(".pl-label"));
    const segs = Array.from(el.querySelectorAll<HTMLElement>(".pl-seg"));
    const ticks = Array.from(el.querySelectorAll<HTMLElement>(".pl-tick"));
    const goTo = (k: number) => {
      const percent = MILESTONES[k], p = percent / 100;
      // Goals only: CSS moves everything on the compositor.
      el.style.setProperty("--p", String(p));
      el.style.setProperty("--o", String(percent % 10));
      el.style.setProperty("--t", String(Math.floor(percent / 10)));
      el.style.setProperty("--h", String(percent >= 100 ? 1 : 0));
      el.style.setProperty("--hs", "1");
      el.style.setProperty("--glow", STATUS[k].color);
      labels.forEach((l, i) => { l.dataset.s = i < k ? "past" : i === k ? "now" : "next"; });
      segs.forEach((s, i) => { if (p * 5 - i >= .999) s.dataset.full = ""; });
      ticks.forEach((t, i) => { if (TICKS[i] <= p + 1e-6) t.dataset.on = ""; });
      el.dataset.progress = String(percent);
      if (percent === 100) {
        el.dataset.done = "";
        el.setAttribute("aria-label", labels[k].textContent || "Ready");
        send(6);
        if (!hold) at(reduced ? 34 : COMPLETE_MS, leave);
      }
    };

    let fontsReady = !document.fonts;
    let active = true;
    const scene = hero.querySelector<HTMLElement>(".hero-start-scene");
    let preparingJourney = false;
    const check = () => {
      if (!active || leaving) return;
      const status = hero.dataset.heroState;
      const stage = scene?.dataset.loadStage;
      const complete = fontsReady && (status === "ready" || status === "preview");
      if (!preparingJourney && (stage === "model" || stage === "render" || complete)) {
        preparingJourney = true;
        window.dispatchEvent(new Event("journey-prepare"));
      }
      const next = complete ? 5 : stage === "render" ? 4 : stage === "model" ? 3 :
        stage === "sky" ? 2 : fontsReady ? 1 : 0;
      if (complete && status === "preview") labels[5].textContent = "Preview ready";
      if (next <= step) return;
      step = next;
      goTo(step);
    };
    const observer = new MutationObserver(check);
    observer.observe(hero, {subtree:true, attributes:true, attributeFilter:["data-hero-state", "data-load-stage"]});
    void document.fonts?.ready.then(() => { fontsReady = true; check(); });
    check();
    return () => {
      active = false;
      observer.disconnect();
      timers.forEach(window.clearTimeout);
      cancelAnimationFrame(artRaf);
      // Strict Mode immediately reuses the transferred canvas. A real route
      // unmount disconnects it before this microtask runs.
      queueMicrotask(() => { if (!canvas.isConnected) worker?.terminate(); });
      if (!finished) { delete html.dataset.loading; window.dispatchEvent(new CustomEvent("smooth-scroll-hold", { detail: false })); }
    };
  }, []);

  if (gone) return null;
  return (
    <>
    <noscript><style>{".pl-root{display:none}"}</style></noscript>
    <div ref={root} className="pl-root" role="status" aria-label="Loading Codaine" style={{ "--pl-ease": EASE } as React.CSSProperties}>
      <div className="pl-glow" aria-hidden="true" />
      <div className="pl-top">
        <span className="pl-m"><svg className="pl-wordmark" viewBox="0 0 2316 396" aria-label="Codaine"><use href="#jny-wm" /></svg></span>
        <span className="pl-m pl-kicker"><span>From idea to launch</span></span>
      </div>
      <div className="pl-stage">
        <span className="pl-boot" aria-hidden="true" />
        <canvas ref={canvasRef} className="pl-art" aria-hidden="true" />
        <div className="pl-progress" aria-hidden="true">
          <div className="pl-count">
            <span className="pl-col" data-c="h"><span className="pl-reel"><span /><span>1</span></span></span>
            <span className="pl-col" data-c="t">
              <span className="pl-reel">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d, i) => <span key={i}>{d}</span>)}</span>
            </span>
            <span className="pl-col" data-c="o">
              <span className="pl-reel">{Array.from({ length: 10 }, (_, i) => <span key={i}>{i % 10}</span>)}</span>
            </span>
            <span className="pl-unit">%</span>
          </div>
          <div className="pl-labels">
            {STATUS.map((s, i) => (
              <span key={s.text} className="pl-label" data-s={i === 0 ? "now" : "next"}>
                {i < STATUS.length - 1 && <b>0{i + 1}/05</b>}{s.text}
              </span>
            ))}
          </div>
          <div className="pl-track">
            <div className="pl-bar">
              {[0, 1, 2, 3, 4].map(i => <span key={i} className="pl-seg" style={{ "--i": i } as React.CSSProperties}><i /></span>)}
            </div>
            <span className="pl-head" />
            <div className="pl-ticks">
              {TICKS.map((x, i) => (
                <span key={i} className="pl-tick" style={{ "--x": x, "--c": STATUS[Math.min(5, i)].color } as React.CSSProperties}><i /></span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
