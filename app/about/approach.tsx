"use client";

import { useEffect, useRef } from "react";
import { createSpring, SPRING_PEAK } from "@/components/journey/motion-curve";
import { addJob, wake } from "@/components/journey/spring-ticker";
import { BEFORE, createStagedMotion } from "@/components/journey/staged-motion";
import { Rise, Words } from "@/components/journey/staged-words";
import { play } from "@/components/journey/sfx";
import type { PortraitView } from "./portrait-scene";
import "./approach.css";

/*
MOTION SCORE - About, approach. Sticky 265svh, enter at 50vh, then 34% and 68%.
Beat | Element       | Pattern | Goal                          | Delay         | Exit      | Sound
0    | Mahan         | P12     | drop, brace, stand            | top < 8vh             | hold      | ui_pop @ peak
1,2  | camera        | P12     | waist, then chest after stand | .22           | reverse   | ui_pop @ .22 + peak
0-2  | title         | P1      | rise by word                  | .06 per word  | up at .5x | -
0-2  | example       | P2      | rise as one                   | .34           | up at .5x | -
0-2  | progress      | P6      | travel to the current dot     | 0             | reverse   | -
Hero above | Mahan   | P16     | walk, run, slow at each stop  | speed-driven  | rest      | -
Copy lag .18. Phone puts the figure below the words. Reduced motion snaps each shot.
*/
const beats = [
  ["Start small.", "We pick one question to answer. “When is my next payment due?”"],
  ["Try it early.", "You click through a prototype. I fix the parts that make you pause."],
  ["It’s yours.", "I hand over the code, designs and accounts, then walk you through a release."],
];

export default function Approach() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = section.current!;
    const surface = canvas.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const motion = createStagedMotion(Array.from(root.querySelectorAll<HTMLElement>("[data-beat]")), { lag: .18 });
    const zoom = createSpring(0), dot = createSpring(0);
    const shot = {
      zoom: 0,
      enabled: false,
      // Never expose the previous visit's standing pose while the new
      // airborne frame is still waiting for the renderer.
      onRender() {
        if (!root.hasAttribute("data-shown")) root.dataset.shown = "";
      },
    };
    let view: PortraitView | undefined;
    let last = BEFORE, age = 0, falling = false, landed = false;
    let pendingSound = false;

    const load = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      load.disconnect();
      try {
        const { createPortrait } = await import("./portrait-scene");
        if (signal.aborted) return;
        const actor = await createPortrait(surface, signal, {
          shot, onStop() { falling = false; landed = true; wake(); },
        });
        if (!actor) return;
        if (signal.aborted) return actor.dispose();
        view = actor;
        root.dataset.ready = "";
        wake();
      } catch {
        if (signal.aborted) return;
        root.dataset.poster = "";
        if (landed) root.dataset.shown = "";
        wake();
      }
    }, { rootMargin: "900px" });
    load.observe(root);

    const stop = addJob(dt => {
      const rect = root.getBoundingClientRect();
      const p = -rect.top / Math.max(1, rect.height - innerHeight);
      const still = reduced.matches;
      const beat = rect.top >= innerHeight*.5 ? BEFORE : p >= .68 ? 2 : p >= .34 ? 1 : 0;
      if (rect.bottom <= 0 && falling) {
        view?.play(null);
        falling = false;
        landed = true;
      }
      if (rect.top >= innerHeight) {
        shot.enabled = false;
        if (falling) view?.play(null);
        falling = landed = false;
        delete root.dataset.shown;
      }
      if (beat !== last) {
        pendingSound = !still && beat > last && rect.bottom > 0 && !document.hidden;
        last = beat;
        age = 0;
        root.dataset.step = String(beat);
        root.querySelectorAll(".approach-page").forEach((el, i) =>
          el.setAttribute("aria-hidden", String(i !== Math.max(beat,0))));
      }
      if (beat >= 0 && !falling && !landed) {
        if (root.hasAttribute("data-poster")) {
          landed = true;
          root.dataset.shown = "";
        } else if (still || beat > 0) {
          landed = shot.enabled = true;
          view?.redraw();
        } else if (view && rect.top < innerHeight*.08) {
          falling = shot.enabled = true;
          view.play("Fall");
          if (pendingSound) play("ui_pop", SPRING_PEAK);
          pendingSound = false;
        }
      }
      if (landed && pendingSound) {
        if (!document.hidden && !still) play("ui_pop", SPRING_PEAK + Math.max(0,.22-age));
        pendingSound = false;
      }
      age += dt;
      let moving = motion.update(beat, dt, still);
      const position = Math.max(0,beat);
      const goal = landed ? position * .5 : 0;
      if (still || rect.bottom < 0 || rect.top >= innerHeight) {
        zoom.snap(goal);
        dot.snap(position);
      } else {
        moving = dot.step(position, dt) || moving;
        if (age >= .22) moving = zoom.step(goal,dt) || moving;
        else moving = true;
      }
      if (shot.zoom !== zoom.value) {
        shot.zoom = zoom.value;
        view?.redraw();
        root.style.setProperty("--shot", String(shot.zoom));
      }
      const marker = String(dot.value);
      if (root.style.getPropertyValue("--step") !== marker) root.style.setProperty("--step",marker);
      return moving;
    });
    reduced.addEventListener("change", wake, { signal });
    window.addEventListener("scroll", wake, { signal, passive: true });
    window.addEventListener("resize", wake, { signal });
    return () => {
      controller.abort();
      stop();
      load.disconnect();
      motion.dispose();
      view?.dispose();
    };
  }, []);

  return (
    <section className="approach" id="manifesto" aria-label="How I work" ref={section}>
      <div className="approach-stage">
        <div className="ab-wrap approach-layout">
          <div className="approach-copy">
            {beats.map(([title, copy], i) => (
              <div key={title} className="approach-page">
                <h2 className="ab-h2"><Words text={title} beat={i} step={60} /></h2>
                <p><Rise beat={i} start={340}>{copy}</Rise></p>
              </div>
            ))}
            <div className="approach-track" aria-hidden="true"><i /><i /><i /></div>
          </div>
          <div className="approach-actor" aria-hidden="true">
            <canvas ref={canvas} />
          </div>
        </div>
      </div>
    </section>
  );
}
