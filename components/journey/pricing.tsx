"use client";

import { useEffect, useRef, useState } from "react";
import { ENGAGEMENTS } from "./data";
import PlanLink from "./plan-link";
import ScopeDeck from "./scope-deck";
import { SPRING_PEAK } from "./motion-curve";
import { createStagedMotion, BEFORE } from "./staged-motion";
import { addJob, createCapsule, stageOnEnter, wake } from "./spring-ticker";
import { Rise, Words, pop } from "./staged-words";
import { play } from "./sfx";
import "./closing-chapters.css";

import { reduced, stagedIn, entrySound, entering } from "./closing-entry";
/* ======================================================================
   What are you building? A deck of three cards (scope-deck.tsx): a product
   build stage by stage, a focused launch on a fixed scope, an ongoing partner
   month by month. The pick brings its card to the front.
   ====================================================================== */

export default function Pricing() {
  const root = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState(0);
  const api = useRef<(i: number) => void>();
  const deckBeat = useRef(-1);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const options = Array.from(el.querySelectorAll<HTMLElement>(".jp-option"));
    const capsule = createCapsule(el.querySelector<HTMLElement>(".jp-capsule")!, el.querySelector<HTMLElement>(".jp-options")!);
    const leave = stageOnEnter(el, stagedIn(el, ".jp-lines"), { onEnter: entrySound });
    const lines = createStagedMotion(stagedIn(el.querySelector<HTMLElement>(".jp-lines")!), { lag: 0.18 });
    let picked = 0, entered = false;

    const stop = addJob(dt => {
      const now = entering(el, entered);
      if (now !== entered) { entered = now; capsule.to(entered ? options[picked] : null); }
      // The deck reads the pick (and hides until the section has entered).
      deckBeat.current = entered ? picked : -1;
      return lines.update(entered ? picked : BEFORE, dt, reduced());
    });

    api.current = (i: number) => {
      if (i === picked) return;
      picked = i;
      deckBeat.current = i;
      capsule.to(options[i]);
      if (!reduced() && !document.hidden) play("ui_pop", 0.1 + SPRING_PEAK);
      wake();
    };
    return () => { leave(); stop(); capsule.dispose(); lines.dispose(); };
  }, []);

  const choose = (i: number) => { setSelected(i); api.current?.(i); };

  return (
    <section id="pricing" ref={root} className="jny-closing jc-pricing" aria-labelledby="jc-pricing-title">
      <div className="jc-wrap jp-layout">
        <div className="jp-side">
          <h2 id="jc-pricing-title" className="jc-h2"><Words text="What are you" beat={0} step={60} /><br /><span className="jc-dim"><Words text="building?" beat={0} start={180} /></span></h2>
          <div className="jp-options" role="group" aria-label="Project scope">
            <span className="jp-capsule" aria-hidden="true" />
            {ENGAGEMENTS.map((item, i) => (
              <span className="jc-pop jp-pop" key={item.id} {...pop(0, 420 + i * 100)}>
                <button type="button" className="jp-option" data-sfx="data" aria-pressed={i === selected} onClick={() => choose(i)}>
                  <span>{item.name}</span>
                  <span className="jp-option-dot" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          <div className="jp-lines" aria-live="polite">
            {ENGAGEMENTS.map((item, i) => (
              <div className="jp-line" key={item.id} aria-hidden={i !== selected}>
                <p><Rise beat={i} until={i}>{item.shape}</Rise></p>
                <span className="jc-pop jp-go" {...pop(i, 260, i)}><PlanLink plan={item.id}>Discuss this project</PlanLink></span>
              </div>
            ))}
          </div>
        </div>

        <div className="jp-scene" aria-hidden="true">
          <ScopeDeck beatRef={deckBeat} />
        </div>
      </div>
    </section>
  );
}

