"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { IconCheck, IconLayersSubtract, IconSparkles } from "@tabler/icons-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { createSpring, SPRING_PEAK } from "./motion-curve";
import { createStagedMotion, BEFORE } from "./staged-motion";
import { createBeatGovernor } from "./beat-governor";
import { glyphPath, glyphRadius } from "./stage-glyphs";
import { Rise, Words, pop } from "./staged-words";
import { STATIONS } from "./data";
import IdeaTicker from "./idea-ticker";
import { play } from "./sfx";
import "./journey-bridge.css";

gsap.registerPlugin(ScrollTrigger);

const STAGE_DETAILS = [
  {
    id: 1,
    name: "The Spark",
    color: "#f0a500",
    deliverable: "Clear scope & plan",
    checks: ["First call & goals", "One-page brief", "Fixed timeline"],
  },
  {
    id: 2,
    name: "Taking Shape",
    color: "#7c5cff",
    deliverable: "Clickable prototype",
    checks: ["User flows mapped", "Interactive screens", "Visual system"],
  },
  {
    id: 3,
    name: "Building the System",
    color: "#0ea5e9",
    deliverable: "Core architecture",
    checks: ["Data & API schema", "Auth & security", "Clean codebase"],
  },
  {
    id: 4,
    name: "Coming Alive",
    color: "#14b39a",
    deliverable: "Full live build",
    checks: ["Spring choreography", "Responsive surfaces", "Real integrations"],
  },
  {
    id: 5,
    name: "Growing",
    color: "#ff6a4d",
    deliverable: "Load & scale ready",
    checks: ["Edge caching", "Performance audit", "Automated tests"],
  },
  {
    id: 6,
    name: "Out in the World",
    color: "#e2558a",
    deliverable: "Live in production",
    checks: ["Zero-downtime deploy", "Full repo handover", "Ongoing support"],
  },
] as const;

type Rect = [x: number, y: number, w: number, h: number];
type Box = { l: number; t: number; r: number; b: number; cx: number; cy: number };

const DESK_RECTS: [Rect, Rect, Rect] = [
  [0.0, 0.0, 0.55, 0.74],
  [0.61, 0.0, 0.39, 0.74],
  [0.0, 0.80, 1.0, 0.20],
];

const MOB_RECTS: [Rect, Rect, Rect] = [
  [0.0, 0.0, 1.0, 0.52],
  [0.0, 0.57, 1.0, 0.28],
  [0.0, 0.89, 1.0, 0.11],
];

const BEAT_AT = [0.36, 0.73];

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const popped = (v: number, k: number) => (v > 1 ? 1 + (v - 1) * k : v);

/** Direct radial morph between any two stage glyphs (overshoot > 1 pushes lobes past target). */
const morphBetweenGlyphs = (fromIdx: number, toIdx: number, m: number) => {
  const N = 96;
  const TAU = Math.PI * 2;
  let d = "";
  for (let k = 0; k < N; k++) {
    const a = (k / N) * TAU - Math.PI / 2;
    const r0 = glyphRadius(fromIdx, a);
    const r1 = glyphRadius(toIdx, a);
    const r = Math.max(0.04, r0 + (r1 - r0) * m);
    d += `${k ? "L" : "M"}${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`;
  }
  return `${d}Z`;
};

/*
MOTION SCORE — JourneyBridge (3-Beat Living 2D Blueprint -> Optical Aperture Lens -> Iris Into Live 3D Station 01)
Trigger: GSAP ScrollTrigger pinned 280svh stage (margin-bottom: -175svh overlapping #journey);
         scroll picks beat 0..2; shared spring (k=64, c=11) drives every move.
         Original 3D Golden Cube Intro stays preserved & accessible anytime via /?legacyIntro=1.

| Beat | Element                          | Pattern ID    | Goal                                                | Delay (s)      | Exit       | Sound             |
|------|----------------------------------|---------------|-----------------------------------------------------|----------------|------------|-------------------|
| 0    | "What should we build?" + lede   | P1 + P2       | word rise + supporting line                         | 0, +0.06w/.24  | until 0    | –                 |
| 0    | Live IdeaTicker bubble           | P3 + P9       | pops below copy, cycles real client prompts         | 0.36           | until 0    | –                 |
| 0    | 3 synchronized 2D /about panels  | P3 + P5b + P16| interactive 6 stages + synced inspector + pipeline  | 0.04, +0.08    | folds B1   | data-sfx="data"   |
| 0    | Synced radial emblem + P10 dot   | P5a + P10     | morphs between 6 stage glyphs; dot squashes on move | on stage pick  | folds B1   | –                 |
| 0    | 2 colored SVG Bezier wires       | P11 + P16     | draw edge-to-edge with ports & travelling beads     | 0.28, +0.12    | retracts B1| –                 |
| 1    | "Start with the spark."          | P1 + P2       | word rise after Beat 0 exit                         | lag .18        | until 1    | ui_pop @ .14+PEAK |
| 1    | Golden Optical Lens + caliper    | P5b + P5a + P16| forms at (61%, 52%) right over 3D Station 01 cube  | 0.12           | opens B2   | –                 |
| 2    | Cinema Optical Aperture Iris     | spring SVG    | circular hole dilates 0->135vmax uncovering 3D cube | 0.04           | reversible | ui_pop @ .12+PEAK |

Reduced motion: static clean 2D editorial overview in normal document flow; zero pinning or negative overlap.
Phone: 3 panels stack cleanly with live vertical wires; aperture iris centers directly over mobile Station 01 (50%, 40%).
*/

export default function JourneyBridge() {
  const root = useRef<HTMLElement>(null);
  const [legacy, setLegacy] = useState(false);
  const [activeStage, setActiveStage] = useState(0);
  const activeRef = useRef(0);
  const manualUntilRef = useRef(0);
  const stageChangeRef = useRef<((nextIdx: number) => void) | null>(null);

  // Preserve original 3D Golden Cube Intro behind /?legacyIntro=1 without cluttering production UI
  useEffect(() => {
    const isLegacy = new URLSearchParams(window.location.search).has("legacyIntro");
    setLegacy(isLegacy);
    if (isLegacy) {
      document.documentElement.dataset.legacyIntro = "true";
    } else {
      delete document.documentElement.dataset.legacyIntro;
    }
    window.dispatchEvent(new Event("intro-proto-change"));
    return () => {
      delete document.documentElement.dataset.legacyIntro;
    };
  }, []);

  useEffect(() => {
    if (legacy) return;
    const el = root.current;
    const stage = el?.querySelector<HTMLElement>(".jb-stage");
    if (!el || !stage) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches || innerHeight < 520) return;

    const all = <T extends Element>(s: string) => Array.from(el.querySelectorAll<T>(s));
    const one = <T extends Element>(s: string) => el.querySelector<T>(s)!;

    const ctx = gsap.context(() => {
      const motion = createStagedMotion(all<HTMLElement>("[data-beat]"), { initial: BEFORE, lag: 0.18 });
      const irisSvg = one<SVGSVGElement>(".jb-iris-svg");
      const irisBg = one<SVGPathElement>(".jb-iris-bg");
      const irisDots = one<SVGPathElement>(".jb-iris-dots");
      const irisRing = one<SVGCircleElement>(".jb-iris-ring");
      const irisCaliper = one<SVGCircleElement>(".jb-iris-caliper");
      const fig = one<HTMLElement>(".jb-fig");
      const panels = all<HTMLElement>(".jb-panel");
      const wirePaths = all<SVGPathElement>(".jb-wire");
      const wirePorts = all<SVGCircleElement>(".jb-port");
      const wireBeads = all<SVGCircleElement>(".jb-bead");
      const inspGlyph = one<SVGPathElement>(".jb-insp-glyph");
      const p10Fill = one<HTMLElement>(".jb-p10-fill");
      const p10Dot = one<HTMLElement>(".jb-p10-dot");
      const p10Track = one<HTMLElement>(".jb-p10-track");
      const lens = one<HTMLElement>(".jb-lens");
      const lensGlyph = one<SVGPathElement>(".jb-lens-glyph");
      const lensRing = one<HTMLElement>(".jb-lens-ring");

      let clock = 0;
      const track = (initial: number) => {
        const s = createSpring(initial);
        let want = initial, goal = initial, at = 0;
        return {
          get v() { return s.value; },
          get vel() { return s.velocity; },
          kick: (impulse: number) => s.kick(impulse),
          snap: (v: number) => { want = v; goal = v; s.snap(v); },
          set(target: number, delay = 0) { if (target !== want) { want = target; at = clock + delay; } },
          step(dt: number, snap: boolean) {
            if (clock >= at) goal = want;
            if (snap) { s.snap(want); return false; }
            return s.step(goal, dt);
          },
        };
      };

      const pFrames = panels.map(() => ({ x: track(0), y: track(0), w: track(0), h: track(0), s: track(0), placed: false }));
      const wireS = wirePaths.map(() => track(0));
      const glyphM = track(1);
      const p10T = track(0);
      const lensS = track(0);
      const lensGlyphM = track(0);
      const irisR = track(0);
      const springs = [
        ...pFrames.flatMap((f) => [f.x, f.y, f.w, f.h, f.s]),
        ...wireS,
        glyphM, p10T, lensS, lensGlyphM, irisR,
      ];

      let W = 1440, H = 900, FW = 620, FH = 410, mobile = false;
      let rawProgress = 0, beat = BEFORE, phase = 0, autoClock = 0, checkClock = 0, lastCheckKey = "";
      let prevGlyphIdx = 0, toGlyphIdx = 0, fromSquare = false;
      let last = performance.now(), raf = 0, visible = false;

      const triggerStageChange = (nextIdx: number) => {
        if (nextIdx === activeRef.current) return;
        prevGlyphIdx = activeRef.current;
        toGlyphIdx = nextIdx;
        fromSquare = false;
        activeRef.current = nextIdx;
        checkClock = 0;
        lastCheckKey = "";
        glyphM.snap(0);
        glyphM.set(1, 0);
        p10T.set(nextIdx / (STAGE_DETAILS.length - 1), 0);
        setActiveStage(nextIdx);
      };
      stageChangeRef.current = triggerStageChange;

      const measure = () => {
        W = stage.clientWidth || innerWidth;
        H = stage.clientHeight || innerHeight;
        mobile = W < 860;
        FW = fig.clientWidth || (mobile ? 344 : 620);
        FH = fig.clientHeight || (mobile ? 430 : 410);
        irisSvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      };

      el.dataset.choreography = "true";
      const governor = createBeatGovernor({ last: BEAT_AT.length, dwell: 0.42, minDwell: 0.22 });
      const st = ScrollTrigger.create({
        trigger: el,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => { rawProgress = self.progress; if (rawProgress < BEAT_AT[1]) start(); },
        onRefresh: (self) => { rawProgress = self.progress; },
      });
      rawProgress = st.progress;

      const box = (node: Element): Box => {
        const f = fig.getBoundingClientRect();
        const r = node.getBoundingClientRect();
        const p = (node.closest(".jb-panel") ?? node).getBoundingClientRect();
        return {
          l: p.left - f.left, t: p.top - f.top, r: p.right - f.left, b: p.bottom - f.top,
          cx: (r.left + r.right) / 2 - f.left, cy: (r.top + r.bottom) / 2 - f.top,
        };
      };

      const route = (a: Box, b: Box) => {
        const dx = b.cx - a.cx, dy = b.cy - a.cy;
        const f = (n: number) => n.toFixed(1);
        const gapX = Math.max(b.l - a.r, a.l - b.r);
        const gapY = Math.max(b.t - a.b, a.t - b.b);
        if (gapX >= gapY) {
          const x1 = dx > 0 ? a.r : a.l, x2 = dx > 0 ? b.l : b.r;
          const y1 = clamp(a.cy, a.t + 20, a.b - 20), y2 = clamp(b.cy, b.t + 20, b.b - 20);
          const c = Math.max(20, Math.abs(x2 - x1) * 0.5) * Math.sign(dx);
          return { d: `M${f(x1)} ${f(y1)} C${f(x1 + c)} ${f(y1)} ${f(x2 - c)} ${f(y2)} ${f(x2)} ${f(y2)}`, a: [x1, y1], b: [x2, y2] };
        }
        const y1 = dy > 0 ? a.b : a.t, y2 = dy > 0 ? b.t : b.b;
        const x1 = clamp(a.cx, a.l + 20, a.r - 20), x2 = clamp(b.cx, b.l + 20, b.r - 20);
        const c = Math.max(16, Math.abs(y2 - y1) * 0.5) * Math.sign(dy);
        return { d: `M${f(x1)} ${f(y1)} C${f(x1)} ${f(y1 + c)} ${f(x2)} ${f(y2 - c)} ${f(x2)} ${f(y2)}`, a: [x1, y1], b: [x2, y2] };
      };

      const updateChecks = (still: boolean) => {
        const step = still ? 3 : Math.min(3, Math.floor(checkClock / 0.28) + 1);
        const key = `${activeRef.current}|${step}`;
        if (key === lastCheckKey) return;
        lastCheckKey = key;
        fig.dataset.checkStep = String(step);
        fig.querySelectorAll<HTMLElement>("[data-at]").forEach((c) => {
          const on = step >= Number(c.dataset.at);
          if (on !== c.hasAttribute("data-on")) {
            if (on) c.dataset.on = "";
            else delete c.dataset.on;
          }
        });
      };

      const WIRES: [string, string][] = [
        ["jb-stages", "jb-insp"],
        ["jb-insp", "jb-pipe"],
      ];

      const frame = (now: number) => {
        raf = 0;
        if (!visible) return;
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.25, (now - last) / 1000);
        last = now;
        clock += dt;
        const reduced = reduce.matches;
        const r = el.getBoundingClientRect();

        let picked = 0;
        if (r.top > innerHeight * 0.58) {
          picked = BEFORE;
        } else {
          BEAT_AT.forEach((at, i) => { if (rawProgress >= at) picked = i + 1; });
        }
        const pinned = r.top <= 2 && r.bottom >= innerHeight - 2;
        const next = picked === BEFORE ? BEFORE : governor.step(picked, dt, pinned, reduced);

        if (next !== beat) {
          const forward = next > beat;
          if (forward && next >= 1 && !reduced && !document.hidden) {
            play("ui_pop", (next === 2 ? 0.10 : 0.14) + SPRING_PEAK);
          }
          if (next === 1) {
            // Focus locks onto Stage 01 (The Spark) before opening into Station 01's golden cube
            if (activeRef.current !== 0) triggerStageChange(0);
            lensGlyphM.snap(0);
            lensGlyphM.set(1, 0.14);
          }
          beat = next;
          el.dataset.bridgeBeat = String(beat);
          panels[0].dataset.interactive = String(beat === 0);
        }

        motion.update(beat, dt, reduced);
        if (!reduced) {
          phase += dt;
          if (beat === 0) {
            checkClock += dt;
            if (now > manualUntilRef.current) {
              autoClock += dt;
              if (autoClock >= 2.2) {
                autoClock = 0;
                triggerStageChange((activeRef.current + 1) % STAGE_DETAILS.length);
              }
            }
          }
        }
        updateChecks(reduced);

        // ---- Spring Goals ----
        const rects = mobile ? MOB_RECTS : DESK_RECTS;
        const gatherRect: Rect = [0.38, 0.32, 0.24, 0.34];
        pFrames.forEach((fr, i) => {
          const goal = beat === 0 ? rects[i] : gatherRect;
          if (!fr.placed) {
            fr.placed = true;
            fr.x.snap(goal[0]); fr.y.snap(goal[1]); fr.w.snap(goal[2]); fr.h.snap(goal[3]);
          }
          const d = beat === 0 ? 0.04 + i * 0.08 : i * 0.04;
          fr.x.set(goal[0], d); fr.y.set(goal[1], d); fr.w.set(goal[2], d); fr.h.set(goal[3], d);
          fr.s.set(beat === 0 ? 1 : 0, beat === 0 ? 0.04 + i * 0.08 : 0.02 + i * 0.03);
        });

        wireS.forEach((ws, i) => ws.set(beat === 0 ? 1 : 0, beat === 0 ? 0.28 + i * 0.12 : 0));
        lensS.set(beat === 1 ? 1 : 0, beat === 1 ? 0.12 : 0);
        irisR.set(beat === 2 ? 1.15 : 0, beat === 2 ? 0.04 : 0);

        let moving = false;
        for (const spring of springs) if (spring.step(dt, reduced)) moving = true;
        // Once the iris clears the stage there is no SVG work left. Scroll
        // back across the threshold or resize to resume from the settled pose.
        if (beat === 2 && !moving && irisR.v === 1.15 && rawProgress >= BEAT_AT[1]) {
          cancelAnimationFrame(raf);
          raf = 0;
        }

        // ---- Render 3 Synchronized 2D Panels ----
        pFrames.forEach((fr, i) => {
          const node = panels[i];
          const sc = Math.max(0, popped(fr.s.v, 2.2));
          node.style.width = `${Math.max(24, fr.w.v * FW).toFixed(1)}px`;
          node.style.height = `${Math.max(24, fr.h.v * FH).toFixed(1)}px`;
          node.style.transform = `translate3d(${(fr.x.v * FW).toFixed(1)}px,${(fr.y.v * FH).toFixed(1)}px,0) scale(${sc.toFixed(4)})`;
          node.style.visibility = sc < 0.004 ? "hidden" : "visible";
        });

        // ---- Render P5a Synced Radial Morph Emblem inside Stage Inspector ----
        const gm = popped(glyphM.v, 2.4);
        inspGlyph.setAttribute(
          "d",
          fromSquare ? glyphPath(toGlyphIdx, gm) : morphBetweenGlyphs(prevGlyphIdx, toGlyphIdx, gm)
        );
        fig.style.setProperty("--gm-raw", gm.toFixed(4));

        // ---- Render P10 Velocity-Squashing Progress Dot inside Panel 2 ----
        const pt = clamp(p10T.v, -0.05, 1.05);
        const trackW = p10Track.clientWidth || 180;
        const speed = Math.abs(p10T.vel);
        const sx = 1 + Math.min(0.45, speed * 0.35);
        const sy = 1 - Math.min(0.28, speed * 0.2);
        p10Fill.style.transform = `scaleX(${clamp(pt, 0, 1).toFixed(4)})`;
        p10Dot.style.transform = `translate3d(${(clamp(pt, 0, 1) * trackW).toFixed(1)}px,-50%,0) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;

        // ---- Render 2 Dynamic SVG Bezier Wires + Travelling Beads ----
        wireS.forEach((ws, i) => {
          const path = wirePaths[i];
          const bead = wireBeads[i];
          const pv = clamp(ws.v, 0, 1);
          const aEl = fig.querySelector(`[data-a="${WIRES[i][0]}"]`);
          const bEl = fig.querySelector(`[data-a="${WIRES[i][1]}"]`);
          if (!aEl || !bEl || pv < 0.004 || pFrames[0].s.v < 0.4) {
            path.setAttribute("d", "M0 0");
            bead.setAttribute("r", "0");
            wirePorts[i * 2].setAttribute("r", "0");
            wirePorts[i * 2 + 1].setAttribute("r", "0");
            return;
          }
          const rt = route(box(aEl), box(bEl));
          path.setAttribute("d", rt.d);
          const len = path.getTotalLength();
          path.style.strokeDasharray = `${len.toFixed(1)} ${len.toFixed(1)}`;
          path.style.strokeDashoffset = (len * (1 - pv)).toFixed(1);
          wirePorts[i * 2].setAttribute("cx", rt.a[0].toFixed(1));
          wirePorts[i * 2].setAttribute("cy", rt.a[1].toFixed(1));
          wirePorts[i * 2].setAttribute("r", (3.5 * clamp(pv * 4)).toFixed(2));
          wirePorts[i * 2 + 1].setAttribute("cx", rt.b[0].toFixed(1));
          wirePorts[i * 2 + 1].setAttribute("cy", rt.b[1].toFixed(1));
          wirePorts[i * 2 + 1].setAttribute("r", (3.5 * clamp((pv - 0.88) * 9)).toFixed(2));
          const u = reduced ? 0.5 : (clock * 0.44 + i * 0.45) % 1;
          const pnt = path.getPointAtLength(len * u);
          bead.setAttribute("cx", pnt.x.toFixed(1));
          bead.setAttribute("cy", pnt.y.toFixed(1));
          bead.setAttribute("r", pv > 0.96 ? "4.2" : "0");
        });

        // ---- Render Beat 1 Optical Lens & Beat 2 Cinema Aperture Iris Over Station 01's 3D Golden Cube ----
        // Desktop aligns over Station 01's cube (61%, 52%); mobile sits balanced in mid-canvas (50%, 54%) with zero copy overlap.
        const cx = W * (mobile ? 0.5 : 0.61);
        const cy = H * (mobile ? 0.54 : 0.52);

        const ls = Math.max(0, popped(lensS.v, 2.2));
        lens.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0) scale(${ls.toFixed(4)})`;
        lens.style.visibility = ls < 0.004 ? "hidden" : "visible";
        const lgm = popped(lensGlyphM.v, 2.4);
        lensGlyph.setAttribute("d", glyphPath(0, lgm));
        lensRing.style.transform = `rotate(${(phase * 18).toFixed(1)}deg)`;

        const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.06;
        const irisRaw = popped(irisR.v, 1.18);
        const holeR = Math.max(0, irisRaw * maxR);
        stage.style.setProperty("--iris-raw", irisRaw.toFixed(4));

        if (holeR >= maxR * 1.01) {
          irisSvg.style.visibility = "hidden";
        } else {
          irisSvg.style.visibility = "visible";
          // Single-draw SVG evenodd path punches a razor-sharp circular hole centered right over Station 01's cube!
          const holePath =
            holeR > 0.5
              ? `M0 0H${W}V${H}H0ZM${(cx - holeR).toFixed(1)} ${cy.toFixed(1)}A${holeR.toFixed(1)} ${holeR.toFixed(1)} 0 1 0 ${(cx + holeR).toFixed(1)} ${cy.toFixed(1)}A${holeR.toFixed(1)} ${holeR.toFixed(1)} 0 1 0 ${(cx - holeR).toFixed(1)} ${cy.toFixed(1)}Z`
              : `M0 0H${W}V${H}H0Z`;
          irisBg.setAttribute("d", holePath);
          irisDots.setAttribute("d", holePath);

          if (holeR > 2) {
            irisRing.setAttribute("cx", cx.toFixed(1));
            irisRing.setAttribute("cy", cy.toFixed(1));
            irisRing.setAttribute("r", holeR.toFixed(1));
            irisRing.style.visibility = "visible";

            irisCaliper.setAttribute("cx", cx.toFixed(1));
            irisCaliper.setAttribute("cy", cy.toFixed(1));
            irisCaliper.setAttribute("r", (holeR + 14).toFixed(1));
            irisCaliper.style.visibility = "visible";
          } else {
            irisRing.style.visibility = "hidden";
            irisCaliper.style.visibility = "hidden";
          }
        }
      };

      function start() { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); }, { rootMargin: "25% 0px" });
      io.observe(el);
      const ro = new ResizeObserver(() => { measure(); start(); });
      ro.observe(fig); ro.observe(stage);
      measure();

      return () => {
        cancelAnimationFrame(raf);
        st.kill(); io.disconnect(); ro.disconnect(); motion.dispose();
        delete el.dataset.choreography; delete el.dataset.bridgeBeat;
        stageChangeRef.current = null;
      };
    }, el);

    return () => ctx.revert();
  }, [legacy]);

  if (legacy) return null;

  const current = STAGE_DETAILS[activeStage];

  const onSelectStage = (idx: number) => {
    manualUntilRef.current = performance.now() + 6500;
    stageChangeRef.current?.(idx);
  };

  return (
    <section
      ref={root}
      className="jb"
      aria-labelledby="jb-title"
      style={{ "--ac": current.color } as CSSProperties}
    >
      <div className="jb-stage">
        {/* Full-bleed porcelain + dot-grid SVG canvas with live Cinema Aperture Iris hole */}
        <svg className="jb-iris-svg" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="jb-bg-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f4f7fb" />
              <stop offset="60%" stopColor="#eaf1f9" />
              <stop offset="100%" stopColor="#dfe9f4" />
            </linearGradient>
            <pattern id="jb-dot-pat" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="12" cy="12" r="1" fill="rgba(19, 32, 52, 0.085)" />
            </pattern>
          </defs>
          <path className="jb-iris-bg" fill="url(#jb-bg-grad)" fillRule="evenodd" d="M0 0H1440V900H0Z" />
          <path className="jb-iris-dots" fill="url(#jb-dot-pat)" fillRule="evenodd" d="M0 0H1440V900H0Z" />
          <circle className="jb-iris-ring" cx="878" cy="468" r="0" />
          <circle className="jb-iris-caliper" cx="878" cy="468" r="0" />
        </svg>

        {/* Beat 0 & Beat 1 Editorial Copy + Synchronized 3-Panel 2D Architecture */}
        <div className="jb-grid">
          <div className="jb-copy">
            {/* Beat 0 Copy */}
            <div className="jb-copy-block">
              <h2 id="jb-title" className="jb-title">
                <Words text="What should" beat={0} until={0} step={60} />
                <br />
                <span className="jb-dim"><Words text="we build?" beat={0} until={0} start={120} step={60} /></span>
              </h2>
              <p className="jb-lede">
                <Rise beat={0} until={0} start={240}>
                  One builder across all six stages — nothing handed off, nothing lost.
                </Rise>
              </p>
              <div className="jb-ticker pop" {...pop(0, 360, 0)}>
                <IdeaTicker />
              </div>
            </div>

            {/* Beat 1 Copy — Focus Lock on Stage 01 before Aperture Iris Opens */}
            <div className="jb-copy-block">
              <h2 className="jb-title">
                <Words text="Start with" beat={1} until={1} step={60} />
                <br />
                <span className="jb-dim"><Words text="the spark." beat={1} until={1} start={120} step={60} /></span>
              </h2>
              <p className="jb-lede">
                <Rise beat={1} until={1} start={240}>
                  Every build begins at Stage 01 — turning a rough idea into a clear scope and plan.
                </Rise>
              </p>
            </div>
          </div>

          {/* Synchronized 3-Panel 2D /about-Inspired Living Blueprint */}
          <div className="jb-fig" data-active={activeStage}>
            <svg className="jb-wires" aria-hidden="true">
              <path className="jb-wire" d="M0 0" />
              <path className="jb-wire" d="M0 0" />
              <circle className="jb-port" r="0" />
              <circle className="jb-port" r="0" />
              <circle className="jb-port" r="0" />
              <circle className="jb-port" r="0" />
              <circle className="jb-bead" r="0" />
              <circle className="jb-bead" r="0" />
            </svg>

            {/* Panel 0: Interactive Six Stages List */}
            <div className="jb-panel" data-slot="0" data-interactive="true">
              <div className="jb-pin">
                <div className="jb-phead" data-a="jb-stages">
                  <IconLayersSubtract size={14} stroke={1.8} aria-hidden="true" />
                  <b>Six stages</b>
                  <span className="jb-pmeta">01 — 06</span>
                </div>
                <div className="jb-list" role="tablist" aria-label="Preview the six build stages">
                  {STATIONS.map((st, i) => (
                    <button
                      key={st.id}
                      type="button"
                      role="tab"
                      aria-selected={activeStage === i}
                      className="jb-row"
                      data-active={activeStage === i ? "" : undefined}
                      data-sfx="data"
                      style={{ "--t": STAGE_DETAILS[i].color } as CSSProperties}
                      onMouseEnter={() => onSelectStage(i)}
                      onClick={() => onSelectStage(i)}
                    >
                      <i aria-hidden="true" />
                      <b>{st.name}</b>
                      <span>0{st.id}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Panel 1: Live Synchronized Stage Inspector (P5a Morphing Glyph + Real Milestones) */}
            <div className="jb-panel" data-slot="1" aria-live="polite">
              <div className="jb-pin">
                <div className="jb-phead" data-a="jb-insp">
                  <IconSparkles size={14} stroke={1.8} aria-hidden="true" />
                  <b>{current.name}</b>
                  <span className="jb-pmeta">0{current.id}</span>
                </div>

                <div className="jb-insp-seal" aria-hidden="true">
                  <svg className="jb-insp-svg" viewBox="-1.25 -1.25 2.5 2.5">
                    <path className="jb-insp-glyph" d={glyphPath(0, 1)} />
                  </svg>
                </div>

                <p className="jb-insp-deliv">{current.deliverable}</p>

                <div className="jb-checks">
                  {current.checks.map((label, i) => (
                    <div key={`${current.id}-${label}`} className="jb-check" data-at={String(i + 1)}>
                      <i className="jb-dot" />
                      <span className="jb-ok"><IconCheck size={10} stroke={2.8} /></span>
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Panel 2: Direct Pipeline Strip with P10 Velocity-Squashing Progress Dot */}
            <div className="jb-panel" data-slot="2" aria-hidden="true">
              <div className="jb-pin jb-pipe-in" data-a="jb-pipe">
                <span className="jb-pipe-end">Conversation</span>
                <span className="jb-p10-track">
                  <span className="jb-p10-fill" />
                  <span className="jb-p10-dot" />
                </span>
                <span className="jb-pipe-end">Live product</span>
                <span className="jb-pipe-tag"><i />1 builder · 0 handoffs</span>
              </div>
            </div>
          </div>
        </div>

        {/* Beat 1 Golden Optical Aperture Lens (Aligned over Station 01's Cube) */}
        <div className="jb-lens" aria-hidden="true">
          <span className="jb-lens-ring" />
          <span className="jb-lens-core">
            <svg className="jb-lens-svg" viewBox="-1.25 -1.25 2.5 2.5">
              <path className="jb-lens-glyph" d={glyphPath(0, 1)} />
            </svg>
            <b>01</b>
          </span>
        </div>

        {/* Beat 1 Compact Readiness Pill Strip (anchors lower mobile composition cleanly) */}
        <div className="jb-lens-meta pop" {...pop(1, 240, 1)} aria-hidden="true">
          <span className="jb-lm-chip"><i />Brief</span>
          <span className="jb-lm-chip"><i />Fixed scope</span>
          <span className="jb-lm-chip"><i />First plan</span>
        </div>
      </div>
    </section>
  );
}
