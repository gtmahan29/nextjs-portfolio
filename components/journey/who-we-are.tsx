"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { IconArrowUpRight } from "@tabler/icons-react";
import type { PortraitView } from "@/app/about/portrait-scene";
import { play } from "./sfx";
import "./who-we-are.css";

export default function WhoWeAre() {
  const section = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const track = section.current!;
    const root = panel.current!;
    const stage = root.querySelector<HTMLElement>(".crew-stage")!;
    const figures = Array.from(stage.querySelectorAll<HTMLElement>(".crew-figure"));
    const surface = canvas.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let portrait: PortraitView | undefined;
    let entered = false;

    // Use the sticky travel as the timeline, with a brief hold at either end.
    // The projected height is shared by the real camera and the flat silhouettes.
    const camera = { scale: 1, shift: 0 };
    let travel = 0, height = 0, crop = 0, progress = -1;
    let layers: { node: HTMLElement; x: number; y: number; scale: number }[] = [];
    function compose() {
      const t = travel > 0 && !reduced.matches
        ? Math.max(0, Math.min(1, (-track.getBoundingClientRect().top / travel - .08) / .81)) : 0;
      if (progress === t) return;
      progress = t;
      const p = t*t*(3-2*t);
      const inset = (height - crop) * .5 * p;
      camera.scale = 1 + (18.15 / 6.97 * crop / height - 1) * p;
      // Anchor the zoom to the crown, not the waist.
      camera.shift = (inset + .045*crop*p + .125*height*(1-p)) / height - .125*camera.scale;
      root.style.setProperty("--push", String(p));
      root.style.setProperty("--inset", inset + "px");
      root.style.setProperty("--poster-shift", camera.shift * height + "px");
      root.style.setProperty("--poster-scale", String(camera.scale));
      for (const { node, x, y, scale } of layers) {
        node.style.transform = `translate3d(${x*p}px, ${y*p}px, 0) scale(${1+(scale-1)*p})`;
      }
    }

    function measure() {
      travel = track.offsetHeight - root.offsetHeight;
      height = stage.offsetHeight;
      crop = Math.min(height, root.clientWidth*.54);
      layers = figures.map(node => {
        const far = node.classList.contains("crew-back");
        const side = node.offsetLeft < stage.clientWidth/2 ? -1 : 1;
        const x = stage.clientWidth/2 + side*crop*(far ? .706 : .358);
        const y = (height-crop)/2 + crop*(far ? .128 : .081);
        return { node, x: x-node.offsetLeft, y: y-node.offsetTop,
          scale: crop*(far ? 2.08 : 2.32)/node.offsetHeight };
      });
      progress = -1;
      compose();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    observer.observe(root);
    observer.observe(stage);
    reduced.addEventListener("change", measure, { signal });
    window.addEventListener("scroll", compose, { passive: true, signal });
    measure();

    // A matched still holds the centre while Three and the groom load.
    const preload = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      preload.disconnect();
      try {
        const { createPortrait } = await import("@/app/about/portrait-scene");
        if (signal.aborted) return;
        const view = await createPortrait(surface, signal, { team: camera });
        if (!view) return;
        if (signal.aborted) return view.dispose();
        portrait = view;
        surface.tabIndex = 0;
        root.dataset.live = "";
      } catch {
        // Keep the full-length poster on browsers without WebGL.
      }
    }, { rootMargin: `${Math.round(innerHeight * 2.5)}px 0px` });
    preload.observe(root);

    const reveal = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= .16) root.dataset.intro = "";
      if (entry.intersectionRatio >= .5 && !entered) {
        entered = true;
        root.dataset.formed = "";
        if (progress > 0) root.dataset.returning = "";
        if (!reduced.matches && !document.hidden && progress === 0) play("key_whoosh", .18);
      } else if (!entry.isIntersecting) {
        entered = false;
        delete root.dataset.returning;
        delete root.dataset.intro;
        delete root.dataset.formed;
      }
    }, { threshold: [0, .16, .5] });
    reveal.observe(root);

    return () => {
      controller.abort();
      observer.disconnect();
      preload.disconnect();
      reveal.disconnect();
      portrait?.dispose();
      delete root.dataset.live;
      delete root.dataset.intro;
      delete root.dataset.formed;
    };
  }, []);

  return (
    <section ref={section} className="crew-track" id="who-we-are" aria-labelledby="crew-title">
      <div className="jny-closing crew" ref={panel}>
        <h2 id="crew-title"><span>Who</span> <span>we</span> <span>are.</span></h2>
        <div className="crew-window">
          <div className="crew-stage">
            <div className="crew-floor" aria-hidden="true"><i /><i /><i /></div>
            {["far-left", "far-right", "near-left", "near-right"].map(position => (
              <div className={`crew-figure crew-${position}${position.startsWith("far") ? " crew-back" : ""}`} key={position} aria-hidden="true">
                <div className="crew-shape" />
              </div>
            ))}
            <div className="crew-lead">
              <div className="crew-poster" aria-hidden="true" />
              <canvas ref={canvas} tabIndex={-1} role="img"
                aria-label="Mahan in front of four silhouettes. Drag or use the arrow keys to turn, tap or press Enter to wink." />
            </div>
          </div>
        </div>
        <Link prefetch={false} href="/about" className="crew-link" data-sfx="big">
          Meet Mahan <IconArrowUpRight size={19} stroke={1.8} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
