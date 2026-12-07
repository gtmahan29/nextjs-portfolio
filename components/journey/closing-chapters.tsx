"use client";

import { useEffect, useRef, useState } from "react";
import { IconArrowUpRight } from "@tabler/icons-react";
import { CONTACT_EMAIL, FAQ } from "./data";
import ContactForm from "./contact-form";
import MethodScene from "./method-scene";
import { createSpring, SPRING_PEAK } from "./motion-curve";
import { createStagedMotion, BEFORE } from "./staged-motion";
import { addJob, stageOnEnter, wake } from "./spring-ticker";
import { Rise, Words, pop } from "./staged-words";
import { play } from "./sfx";
import "./closing-chapters.css";

/* ---------------------------------------------------------------------------
   The closing chapters carry on the line between you and Mahan.

   What are you building?  a deck of three cards; the one you pick comes to the
                           front and acts out that kind of project.
   Before we start.        a conversation: your question, Mahan typing,
                           and the answer swelling out of the bubble.
   Contact                 you write the first message; it travels down
                           the line to Mahan.

   Every shape change is one set of springs on the shared curve, so the
   overshoot is inside the morph. One sound at each catch. Nothing fades.
   ------------------------------------------------------------------------- */

import { reduced, stagedIn, entrySound, entering } from "./closing-entry";
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Deepens only the part of a spring past its target, so the catch reads as a pop. */
const popped = (v: number, k: number) => (v > 1 ? 1 + (v - 1) * k : v);
/* ======================================================================
   Before we start: ask, Mahan types, the answer swells open
   ====================================================================== */
const TYPING = 0.85;

function Questions() {
  const root = useRef<HTMLElement>(null);
  const [asked, setAsked] = useState<number[]>([]);
  const [current, setCurrent] = useState(0);
  const api = useRef<(i: number) => void>();

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const you = el.querySelector<HTMLElement>(".jq-you")!, youBody = el.querySelector<HTMLElement>(".jq-you-body")!;
    const reply = el.querySelector<HTMLElement>(".jq-reply")!, replyBody = el.querySelector<HTMLElement>(".jq-reply-body")!;
    const qPages = Array.from(el.querySelectorAll<HTMLElement>(".jq-you-page"));
    const aPages = Array.from(el.querySelectorAll<HTMLElement>(".jq-reply-page"));
    const leave = stageOnEnter(el, stagedIn(el, ".jq-thread"), { onEnter: entrySound });
    const qMotion = createStagedMotion(stagedIn(you), { lag: 0.1 });
    const aMotion = createStagedMotion(stagedIn(reply), { lag: 0.1 });
    const yw = createSpring(0), yh = createSpring(0), ys = createSpring(0);
    const rw = createSpring(0), rh = createSpring(0), rs = createSpring(0), dots = createSpring(0);
    let now = 0, entered = false, since = 0, caught = false;

    const stop = addJob(dt => {
      const was = entered;
      entered = entering(el, entered, 0.62);
      if (entered && !was) { since = 0; caught = false; }
      since += dt;
      const still = reduced();
      const typing = entered && since < (still ? 0 : TYPING);
      if (entered && !typing && !caught) { caught = true; if (!still && !document.hidden) play("ui_pop", SPRING_PEAK); }

      let moving = qMotion.update(entered ? now : BEFORE, dt, still);
      moving = aMotion.update(entered && !typing ? now : BEFORE, dt, still) || moving;

      // Your bubble takes the width and height of the question it carries.
      const q = qPages[now], a = aPages[now];
      const full = reply.clientWidth;
      aPages.forEach(page => { if (page.style.width !== `${full}px`) page.style.width = `${full}px`; });
      const goals: [ReturnType<typeof createSpring>, number][] = [
        [yw, q.offsetWidth], [yh, q.offsetHeight], [ys, entered ? 1 : 0],
        // Mahan's bubble is a small capsule of dots while typing, then swells to the answer.
        [rw, typing ? 74 : reply.clientWidth], [rh, typing ? 46 : a.offsetHeight], [rs, entered ? 1 : 0], [dots, typing ? 1 : 0],
      ];
      for (const [spring, goal] of goals) { if (still) spring.snap(goal); else moving = spring.step(goal, dt) || moving; }
      youBody.style.width = `${Math.max(0, yw.value).toFixed(1)}px`;
      youBody.style.height = `${Math.max(0, yh.value).toFixed(1)}px`;
      youBody.style.transform = `scale(${Math.max(0, popped(ys.value, 2.5)).toFixed(4)})`;
      replyBody.style.width = `${Math.max(0, rw.value).toFixed(1)}px`;
      replyBody.style.height = `${Math.max(0, rh.value).toFixed(1)}px`;
      replyBody.style.transform = `scale(${Math.max(0, popped(rs.value, 2.5)).toFixed(4)})`;
      replyBody.style.setProperty("--t", clamp(dots.value, 0, 1.2).toFixed(4));
      return moving || typing;
    });

    api.current = (i: number) => {
      if (i === now && since > TYPING) return;
      now = i; since = 0; caught = false;
      wake();
    };
    // The bubbles follow their text: a font swap or a resize after they settled re-measures them.
    const resized = new ResizeObserver(() => wake());
    [reply, ...qPages, ...aPages].forEach(node => resized.observe(node));
    document.fonts?.ready.then(() => wake());
    return () => { leave(); stop(); resized.disconnect(); qMotion.dispose(); aMotion.dispose(); };
  }, []);

  const ask = (i: number) => {
    setCurrent(i);
    setAsked(list => (list.includes(i) ? list : [...list, i]));
    api.current?.(i);
  };

  return (
    <section id="faq" ref={root} className="jny-closing jc-faq" aria-labelledby="jc-faq-title">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org", "@type": "FAQPage",
        mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      }) }} />
      <div className="jc-wrap jq-layout">
        <div className="jq-side">
          <h2 id="jc-faq-title" className="jc-h2"><Words text="Before" beat={0} /><br /><span className="jc-dim"><Words text="we start." beat={0} start={120} /></span></h2>
          <div className="jq-asks" role="group" aria-label="Questions">
            {FAQ.map(({ q }, i) => (
              <span className="jc-pop" key={q} {...pop(0, 360 + i * 70)}>
                <button type="button" className="jq-ask" data-sfx="data" aria-pressed={i === current} data-asked={asked.includes(i)} aria-controls="jq-thread" onClick={() => ask(i)}>{q}</button>
              </span>
            ))}
          </div>
        </div>

        <div className="jq-thread" id="jq-thread" aria-live="polite">
          <div className="jq-row jq-row-you">
            <div className="jq-you">
              <div className="jq-you-body">
                {FAQ.map(({ q }, i) => (
                  <p className="jq-you-page" key={q} aria-hidden={i !== current}><Words text={q} beat={i} until={i} step={30} /></p>
                ))}
              </div>
            </div>
            <span className="jq-face jq-face-you" aria-hidden="true">You</span>
          </div>
          <div className="jq-row jq-row-mahan">
            <span className="jq-face jq-face-mahan" aria-hidden="true">M</span>
            <div className="jq-reply">
              <div className="jq-reply-body">
                <span className="jq-dots" aria-hidden="true"><i /><i /><i /></span>
                {FAQ.map(({ a }, i) => (
                  <p className="jq-reply-page" key={i} aria-hidden={i !== current}><Rise beat={i} until={i}>{a}</Rise></p>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ======================================================================
   Contact: night, and the first message
   ====================================================================== */
function Contact() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    return stageOnEnter(el, stagedIn(el, ".jk-shell"), { at: 0.62, onEnter: entrySound });
  }, []);
  return (
    <section id="contact" ref={root} className="jny-closing jny-dark jc-contact" aria-labelledby="jc-contact-title">
      <div className="jc-wrap jk-layout">
        <div className="jk-head">
          <h2 id="jc-contact-title" className="jc-h2"><Words text="Say" beat={0} /><br /><span className="jc-dim"><Words text="hello." beat={0} start={120} /></span></h2>
          <span className="jc-pop jk-mail" {...pop(0, 420)}>
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}<IconArrowUpRight size={17} stroke={1.6} aria-hidden /></a>
          </span>
        </div>
        <div className="jk-form" data-beat="0" data-delay="380"><ContactForm /></div>
      </div>
    </section>
  );
}

export function ClosingChapters() {
  return (
    <div className="jny-chapters">
      <MethodScene />
      <Questions />
      <Contact />
    </div>
  );
}
