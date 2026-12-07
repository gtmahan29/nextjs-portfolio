"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { IconCheck, IconGitBranch, IconLayersSubtract, IconWorld } from "@tabler/icons-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { createSpring, SPRING_PEAK } from "@/components/journey/motion-curve";
import { createStagedMotion, BEFORE } from "@/components/journey/staged-motion";
import { createBeatGovernor } from "@/components/journey/beat-governor";
import { glyphPath } from "@/components/journey/stage-glyphs";
import { Rise, Words } from "@/components/journey/staged-words";
import { play } from "@/components/journey/sfx";
import "./studio-story.css";

gsap.registerPlugin(ScrollTrigger);

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const popped = (v: number, k: number) => (v > 1 ? 1 + (v - 1) * k : v);

// Over 320svh (sticky range = 220svh) with margin-bottom: -150svh, GlassFolder locks at top:0 right at p = 170/220 ≈ 0.77.
const BEAT_AT = [0.24, 0.50, 0.77];

type Rect = [x: number, y: number, w: number, h: number];
type Box = { l: number; t: number; r: number; b: number; cx: number; cy: number };

const DESKTOP_RECTS: [Rect, Rect, Rect] = [
  [0.0, 0.03, 0.56, 0.94],
  [0.63, 0.03, 0.37, 0.50],
  [0.63, 0.60, 0.37, 0.37],
];

const MOBILE_RECTS: [Rect, Rect, Rect] = [
  [0.0, 0.0, 1.0, 0.56],
  [0.0, 0.64, 0.51, 0.36],
  [0.56, 0.64, 0.44, 0.36],
];

const WIRES: [string, string][] = [
  ["st-ci", "st-builds"],
  ["st-builds", "st-status"],
];

const LIVE_BUILDS = [
  { name: "AAQ Gold Reserve", tag: "Commerce", color: "#ff6a4d" },
  { name: "Rasa Academy", tag: "Education", color: "#4a63ff" },
  { name: "Prompt Market", tag: "Marketplace", color: "#8b6dff" },
  { name: "Dev Portfolio", tag: "Editorial", color: "#14b39a" },
  { name: "Admin Console", tag: "Platform", color: "#f0a500" },
] as const;

const PIPELINE_STEPS = ["Design system", "Type check", "Edge deploy"] as const;
const STEP_S = 0.68;

/*
MOTION SCORE — StudioStory (2D Product-UI System Figure -> Porcelain Keystone -> Scroll-Discovered Doors -> Direct Selected Work)
Trigger: GSAP ScrollTrigger pinned 320svh stage (margin-bottom: -150svh overlapping GlassFolder);
         scroll picks beat 0..3; shared spring (k=64, c=11) drives every move. Pure crisp 2D panels inspired by /about.

| Beat | Element                         | Pattern ID    | Goal                                                | Delay (s)      | Exit       | Sound             |
|------|---------------------------------|---------------|-----------------------------------------------------|----------------|------------|-------------------|
| 0    | 3 crisp 2D product-UI panels    | P3 + P5b + P16| pop into 2D layout; live row highlights & checks    | 0.04, +0.08    | gathers B1 | –                 |
| 0    | 2 SVG port-to-port wires        | P11 + P16     | draw edge-to-edge with circular ports + live beads  | 0.28, +0.12    | retracts B1| –                 |
| 1    | 2D panels -> Porcelain Keystone | P5b + P5a     | panels glide & fold into center 96px Seal (05)      | 0 / 0.12       | latches B2 | ui_pop @ .14+PEAK |
| 1    | Concentric Keystone light rings | P16           | pulse gently in place hinting daylight behind wall  | 0.18           | –          | –                 |
| 2    | Keystone -> vertical seam crack | P5b + scaleY  | compresses 96->8px & shoots full-height center seam | 0 / 0.06       | clears B3  | ui_pop @ .14+PEAK |
| 2    | Doors discovered (2.4% crack)   | spring + P1   | room splits 2.4% apart; "From showroom | to real..."| 0.10           | parts B3   | –                 |
| 3    | Doors part directly onto Works  | spring slide  | doors glide -118%/+118% uncovering live GlassFolder | 0              | reversible | ui_pop @ .14+PEAK |

Reduced motion: static compact transition banner without negative overlap; flows straight into Selected work.
Phone: 2D panels stack cleanly (top full-width builds list + bottom 2-col release/status) with live vertical wires.
*/
export default function StudioStory() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    const stage = el?.querySelector<HTMLElement>(".sst-stage");
    if (!el || !stage) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches || innerHeight < 540) {
      el.classList.remove("jny-dark");
      return;
    }

    const all = <T extends Element>(s: string) => Array.from(el.querySelectorAll<T>(s));
    const one = <T extends Element>(s: string) => el.querySelector<T>(s)!;

    const ctx = gsap.context(() => {
      const motion = createStagedMotion(all<HTMLElement>("[data-beat]"), { initial: 0, lag: 0.18 });
      const doorL = one<HTMLElement>(".sst-door-l");
      const doorR = one<HTMLElement>(".sst-door-r");
      const seam = one<HTMLElement>(".sst-seam");
      const crackBack = one<HTMLElement>(".sst-crack-back");
      const fig = one<HTMLElement>(".sst-fig");
      const panels = all<HTMLElement>(".sst-panel");
      const wirePaths = all<SVGPathElement>(".sst-wire");
      const wirePorts = all<SVGCircleElement>(".sst-port");
      const wireBeads = all<SVGCircleElement>(".sst-bead");
      const keyBody = one<HTMLElement>(".sst-key-body");
      const keyGlyph = one<SVGPathElement>(".sst-key-glyph");
      const keyHalo = one<HTMLElement>(".sst-key-halo");

      let clock = 0;
      const track = (initial: number) => {
        const s = createSpring(initial);
        let want = initial, goal = initial, at = 0;
        return {
          get v() { return s.value; },
          kick: (impulse: number) => s.kick(impulse),
          snap: (val: number) => { want = val; goal = val; s.snap(val); },
          set(target: number, delay = 0) {
            if (target !== want) { want = target; at = clock + delay; }
          },
          step(dt: number, snap: boolean) {
            if (clock >= at) goal = want;
            if (snap) { s.snap(want); return false; }
            return s.step(goal, dt);
          },
        };
      };

      const pFrames = panels.map(() => ({
        x: track(0),
        y: track(0),
        w: track(0),
        h: track(0),
        s: track(0),
        placed: false,
      }));
      const wireSprings = wirePaths.map(() => track(0));
      const keyS = track(0), keyM = track(0), latchM = track(0), glyphM = track(0), haloS = track(0);
      const seamScale = track(0), crackVis = track(0), doorOpen = track(0);

      const springs = [
        ...pFrames.flatMap((f) => [f.x, f.y, f.w, f.h, f.s]),
        ...wireSprings,
        keyS, keyM, latchM, glyphM, haloS,
        seamScale, crackVis, doorOpen,
      ];

      let FW = 620, FH = 370, mobile = false, KD = 96;
      let rawProgress = 0, beat = BEFORE, phase = 0, liveClock = 0, lastStepKey = "";
      let last = performance.now(), raf = 0, visible = false, isDark = true;

      const measure = () => {
        mobile = stage.clientWidth < 760;
        FW = fig.clientWidth || (mobile ? 340 : 620);
        FH = fig.clientHeight || (mobile ? 324 : 370);
        KD = mobile ? 82 : 96;
      };

      const syncPolarity = (nextDark: boolean) => {
        if (nextDark === isDark) return;
        isDark = nextDark;
        el.classList.toggle("jny-dark", isDark);
        window.dispatchEvent(new Event("jny-header-refresh"));
      };

      el.dataset.choreography = "true";

      const governor = createBeatGovernor({ last: BEAT_AT.length, dwell: 0.46, minDwell: 0.24 });
      const st = ScrollTrigger.create({
        trigger: el,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => { rawProgress = self.progress; },
        onRefresh: (self) => { rawProgress = self.progress; },
      });
      rawProgress = st.progress;

      const written = new WeakMap<Element, Record<string, string>>();
      const write = (node: HTMLElement, prop: "transform" | "width" | "height" | "borderRadius", value: string) => {
        const seen = written.get(node) ?? {};
        if (seen[prop] === value) return;
        seen[prop] = value;
        written.set(node, seen);
        node.style[prop] = value;
      };
      const setVar = (node: HTMLElement, name: string, value: number) => {
        const v = value.toFixed(4);
        if (node.style.getPropertyValue(name) !== v) node.style.setProperty(name, v);
      };

      const box = (node: Element): Box => {
        const f = fig.getBoundingClientRect();
        const r = node.getBoundingClientRect();
        const p = (node.closest(".sst-panel") ?? node).getBoundingClientRect();
        return {
          l: p.left - f.left,
          t: p.top - f.top,
          r: p.right - f.left,
          b: p.bottom - f.top,
          cx: (r.left + r.right) / 2 - f.left,
          cy: (r.top + r.bottom) / 2 - f.top,
        };
      };

      const route = (a: Box, b: Box) => {
        const dx = b.cx - a.cx, dy = b.cy - a.cy;
        const f = (n: number) => n.toFixed(1);
        const gapX = Math.max(b.l - a.r, a.l - b.r);
        const gapY = Math.max(b.t - a.b, a.t - b.b);
        if (gapX >= gapY) {
          const x1 = dx > 0 ? a.r : a.l, x2 = dx > 0 ? b.l : b.r;
          const y1 = clamp(a.cy, a.t + 16, a.b - 16);
          const y2 = clamp(b.cy, b.t + 16, b.b - 16);
          const c = Math.max(20, Math.abs(x2 - x1) * 0.5) * Math.sign(dx);
          return {
            d: `M${f(x1)} ${f(y1)} C${f(x1 + c)} ${f(y1)} ${f(x2 - c)} ${f(y2)} ${f(x2)} ${f(y2)}`,
            a: [x1, y1] as [number, number],
            b: [x2, y2] as [number, number],
          };
        }
        const y1 = dy > 0 ? a.b : a.t, y2 = dy > 0 ? b.t : b.b;
        const x1 = clamp(a.cx, a.l + 18, a.r - 18);
        const x2 = clamp(b.cx, b.l + 18, b.r - 18);
        const c = Math.max(18, Math.abs(y2 - y1) * 0.5) * Math.sign(dy);
        return {
          d: `M${f(x1)} ${f(y1)} C${f(x1)} ${f(y1 + c)} ${f(x2)} ${f(y2 - c)} ${f(x2)} ${f(y2)}`,
          a: [x1, y1] as [number, number],
          b: [x2, y2] as [number, number],
        };
      };

      const updateLivePanels = (still: boolean) => {
        const n = Math.max(0, Math.floor(liveClock / STEP_S));
        const step = still ? 5 : n % 6;
        const hot = still ? 0 : n % LIVE_BUILDS.length;
        const key = `${step}|${hot}`;
        if (key === lastStepKey) return;
        lastStepKey = key;
        fig.dataset.step = String(step);
        fig.dataset.hot = String(hot);
        fig.querySelectorAll<HTMLElement>("[data-at]").forEach((c) => {
          const on = step >= Number(c.dataset.at);
          if (on !== c.hasAttribute("data-on")) {
            if (on) c.dataset.on = "";
            else delete c.dataset.on;
          }
        });
      };

      const frame = (now: number) => {
        raf = visible ? requestAnimationFrame(frame) : 0;
        const dt = Math.min(0.25, (now - last) / 1000);
        last = now;
        clock += dt;
        const reduced = reduce.matches;
        const rect = el.getBoundingClientRect();

        let targetBeat = 0;
        BEAT_AT.forEach((at, i) => { if (rawProgress >= at) targetBeat = i + 1; });
        const next = governor.step(targetBeat, dt, rect.top < -4 && rect.bottom >= innerHeight - 1, reduced);

        if (next !== beat) {
          const forward = next > beat;
          if (beat !== BEFORE && forward && !reduced && !document.hidden) {
            play("ui_pop", 0.14 + SPRING_PEAK);
          }
          if (beat !== BEFORE && next === 2 && forward) {
            doorOpen.kick(0.18);
          }
          if (next === 1) {
            glyphM.snap(0);
            glyphM.set(1, 0.10);
          }
          beat = next;
          el.dataset.storyBeat = String(beat);
        }

        motion.update(beat, dt, reduced);
        if (!reduced) {
          phase += dt;
          if (beat === 0) liveClock += dt;
        }
        updateLivePanels(reduced);

        // ---- Spring Goals ----
        const rects = mobile ? MOBILE_RECTS : DESKTOP_RECTS;
        const centerRect: Rect = [
          0.5 - (KD / Math.max(1, FW)) * 0.5,
          0.5 - (KD / Math.max(1, FH)) * 0.5,
          KD / Math.max(1, FW),
          KD / Math.max(1, FH),
        ];

        pFrames.forEach((fr, i) => {
          const goalRect = beat === 0 ? rects[i] : centerRect;
          if (!fr.placed) {
            fr.placed = true;
            fr.x.snap(goalRect[0]);
            fr.y.snap(goalRect[1]);
            fr.w.snap(goalRect[2]);
            fr.h.snap(goalRect[3]);
          }
          const moveDelay = beat === 0 ? 0.04 + i * 0.07 : i * 0.04;
          fr.x.set(goalRect[0], moveDelay);
          fr.y.set(goalRect[1], moveDelay);
          fr.w.set(goalRect[2], moveDelay);
          fr.h.set(goalRect[3], moveDelay);
          fr.s.set(beat === 0 ? 1 : 0, beat === 0 ? 0.04 + i * 0.08 : 0.08 + i * 0.03);
        });

        wireSprings.forEach((ws, i) => {
          ws.set(beat === 0 ? 1 : 0, beat === 0 ? 0.30 + i * 0.12 : 0);
        });

        keyS.set(beat === 1 ? 1.14 : 0, beat === 1 ? 0.12 : beat === 2 ? 0.18 : 0);
        keyM.set(beat >= 1 ? 1 : 0, beat === 1 ? 0.12 : 0.04);
        latchM.set(beat >= 2 ? 1 : 0, 0);
        haloS.set(beat === 1 ? 1 : 0, 0.16);

        seamScale.set(beat === 2 ? 1 : 0, beat === 2 ? 0.06 : 0);
        crackVis.set(beat === 2 ? 1 : 0, 0.05);
        doorOpen.set(beat <= 1 ? 0 : beat === 2 ? 0.024 : 1.18, beat === 2 ? 0.10 : 0);

        springs.forEach((s) => s.step(dt, reduced));

        // ---- Render 2D /about-Inspired Panels (ZERO 3D transforms!) ----
        pFrames.forEach((fr, i) => {
          const node = panels[i];
          const pw = Math.max(24, fr.w.v * FW);
          const ph = Math.max(24, fr.h.v * FH);
          const sc = Math.max(0, popped(fr.s.v, 2.2));
          write(node, "width", `${pw.toFixed(1)}px`);
          write(node, "height", `${ph.toFixed(1)}px`);
          write(node, "transform", `translate3d(${(fr.x.v * FW).toFixed(1)}px,${(fr.y.v * FH).toFixed(1)}px,0) scale(${sc.toFixed(4)})`);
          node.style.visibility = sc < 0.004 ? "hidden" : "visible";
        });

        // ---- Render 2D SVG Port-to-Port Wires & Travelling Beads ----
        wireSprings.forEach((ws, i) => {
          const path = wirePaths[i];
          const bead = wireBeads[i];
          const pv = clamp(ws.v, 0, 1);
          const a = fig.querySelector(`[data-a="${WIRES[i][0]}"]`);
          const b = fig.querySelector(`[data-a="${WIRES[i][1]}"]`);
          if (!a || !b || pv < 0.004 || pFrames[0].s.v < 0.35) {
            path.setAttribute("d", "M0 0");
            bead.setAttribute("r", "0");
            wirePorts[i * 2].setAttribute("r", "0");
            wirePorts[i * 2 + 1].setAttribute("r", "0");
            return;
          }
          const r = route(box(a), box(b));
          path.setAttribute("d", r.d);
          const len = path.getTotalLength();
          path.style.strokeDasharray = `${len.toFixed(1)} ${len.toFixed(1)}`;
          path.style.strokeDashoffset = (len * (1 - pv)).toFixed(1);
          wirePorts[i * 2].setAttribute("cx", r.a[0].toFixed(1));
          wirePorts[i * 2].setAttribute("cy", r.a[1].toFixed(1));
          wirePorts[i * 2].setAttribute("r", (3.5 * clamp(pv * 4)).toFixed(2));
          wirePorts[i * 2 + 1].setAttribute("cx", r.b[0].toFixed(1));
          wirePorts[i * 2 + 1].setAttribute("cy", r.b[1].toFixed(1));
          wirePorts[i * 2 + 1].setAttribute("r", (3.5 * clamp((pv - 0.88) * 9)).toFixed(2));
          const u = reduced ? 0.5 : (clock * 0.44 + i * 0.5) % 1;
          const pt = path.getPointAtLength(len * u);
          bead.setAttribute("cx", pt.x.toFixed(1));
          bead.setAttribute("cy", pt.y.toFixed(1));
          bead.setAttribute("r", pv > 0.96 ? "4.2" : "0");
        });

        // ---- Render Radiant Porcelain Keystone Seal (05) -> Vertical Seam Latch ----
        const km = popped(keyM.v, 3.4);
        const lm = clamp(latchM.v, 0, 1.1);
        const kw = lerp(lerp(28, KD, km), 8, lm);
        const kh = lerp(lerp(28, KD, km), 164, lm);
        const ks = Math.max(0, popped(keyS.v, 2.3));

        write(keyBody, "width", `${Math.max(6, kw).toFixed(1)}px`);
        write(keyBody, "height", `${Math.max(12, kh).toFixed(1)}px`);
        write(keyBody, "transform", `scale(${ks.toFixed(4)})`);
        keyBody.style.visibility = ks < 0.004 ? "hidden" : "visible";
        setVar(fig, "--km", clamp(km, 0, 1));
        setVar(fig, "--km-raw", km);

        const gm = popped(glyphM.v, 2.2);
        keyGlyph.setAttribute("d", glyphPath(5, gm));

        const haloPulse = reduced ? 1 : 1 + Math.sin(phase * 2.3) * 0.06;
        write(keyHalo, "transform", `scale(${(Math.max(0, popped(haloS.v, 2.2)) * haloPulse).toFixed(4)})`);

        // ---- Render Scroll-Discovered Doors Parting Directly Onto Selected Work ----
        const crackBreath = beat === 2 && !reduced ? Math.sin(phase * 2.2) * 0.003 : 0;
        const dRaw = popped(doorOpen.v, 1.32) + crackBreath;
        const slidePct = Math.max(0, dRaw) * 100;
        write(doorL, "transform", `translate3d(${(-slidePct).toFixed(2)}%,0,0)`);
        write(doorR, "transform", `translate3d(${slidePct.toFixed(2)}%,0,0)`);
        write(seam, "transform", `scaleY(${clamp(seamScale.v, 0, 1.08).toFixed(4)})`);
        write(crackBack, "transform", `scaleX(${(beat === 2 ? 1 : 0).toFixed(1)})`);
        setVar(stage, "--crack", clamp(crackVis.v, 0, 1));
        setVar(stage, "--door", clamp(doorOpen.v, 0, 1));
        setVar(stage, "--door-raw", dRaw);
        syncPolarity(doorOpen.v < 0.46);
      };

      const start = () => {
        if (!raf && visible) {
          last = performance.now();
          raf = requestAnimationFrame(frame);
        }
      };
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        start();
      }, { rootMargin: "25% 0px" });
      io.observe(el);
      const ro = new ResizeObserver(() => { measure(); start(); });
      ro.observe(fig);
      ro.observe(stage);
      measure();

      return () => {
        cancelAnimationFrame(raf);
        st.kill();
        io.disconnect();
        ro.disconnect();
        motion.dispose();
        delete el.dataset.choreography;
        delete el.dataset.storyBeat;
      };
    }, el);

    return () => ctx.revert();
  }, []);

  return (
    <section
      id="studio-doors"
      ref={root}
      className="sst sst-doors jny-bare jny-dark"
      aria-label="From showroom into selected work"
    >
      <div className="sst-stage">
        {/* Narrow porcelain light strip strictly behind the Beat 2 hairline crack */}
        <span className="sst-crack-back" aria-hidden="true" />

        {/* Full-Height Midnight Doors (Unbroken dark room on Beats 0-1 -> Cracked on Beat 2 -> Part wide onto Selected Work on Beat 3) */}
        <div className="sst-door-layer">
          <div className="sst-door sst-door-l">
            <h2 className="sst-seam-word sst-seam-l" aria-label="From showroom to real work.">
              <span aria-hidden="true">
                <Words beat={2} until={3} start={80} step={55} text="From" />
                <br />
                <Words beat={2} until={3} start={145} step={55} text="showroom" />
              </span>
            </h2>
          </div>

          <div className="sst-door sst-door-r">
            <p className="sst-seam-word sst-seam-r" aria-hidden="true">
              <Words beat={2} until={3} start={120} step={55} text="to real" />
              <br />
              <span className="sst-dark-dim"><Words beat={2} until={3} start={185} step={55} text="work." /></span>
            </p>
          </div>

          <span className="sst-seam" aria-hidden="true" />
        </div>

        {/* Seamless Dark-Room Prelude (Beats 0 & 1 — 2D /about-Inspired System Panels -> Keystone Seal) */}
        <div className="sst-dark-prelude">
          <div className="sst-dark-copy">
            <div className="sst-block">
              <h2 className="sst-dark-h">
                <Words text="Beyond the" beat={0} until={0} step={58} />
                <br />
                <span className="sst-dark-dim"><Words text="showroom floor." beat={0} until={0} start={130} step={58} /></span>
              </h2>
              <p className="sst-dark-note">
                <Rise beat={0} until={0} start={250}>
                  Every surface you just saw comes from real products running in production.
                </Rise>
              </p>
            </div>

            <div className="sst-block">
              <h2 className="sst-dark-h">
                <Words text="Five live builds" beat={1} until={1} step={58} />
                <br />
                <span className="sst-dark-dim"><Words text="behind this wall." beat={1} until={1} start={130} step={58} /></span>
              </h2>
              <p className="sst-dark-note">
                <Rise beat={1} until={1} start={250}>
                  Keep scrolling to unlock the archive.
                </Rise>
              </p>
            </div>
          </div>

          {/* Pure 2D /about-Inspired Product System Figure -> Gathers Into Porcelain Keystone (05) */}
          <div className="sst-fig" aria-hidden="true">
            <svg className="sst-wires">
              {WIRES.map((_, i) => <path key={i} className="sst-wire" d="M0 0" />)}
              {[0, 1, 2, 3].map((i) => <circle key={i} className="sst-port" r="0" />)}
              {WIRES.map((_, i) => <circle key={i} className="sst-bead" r="0" />)}
            </svg>

            {/* Panel 0: Selected Builds (5 real projects from GlassFolder, live stepping highlight) */}
            <div className="sst-panel" data-slot="0">
              <div className="sst-p-in">
                <div className="sst-p-head" data-a="st-builds">
                  <IconLayersSubtract size={14} stroke={1.8} />
                  <b>Selected builds</b>
                  <span className="sst-p-meta">05 live</span>
                </div>
                <div className="sst-builds">
                  {LIVE_BUILDS.map((b, i) => (
                    <div
                      key={b.name}
                      className="sst-build-row"
                      data-row={i}
                      style={{ "--t": b.color } as CSSProperties}
                    >
                      <i />
                      <b>{b.name}</b>
                      <span>{b.tag}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Panel 1: Live Release Pipeline (inspired by /about Quality panel) */}
            <div className="sst-panel" data-slot="1">
              <div className="sst-p-in">
                <div className="sst-p-head" data-a="st-ci">
                  <IconGitBranch size={14} stroke={1.8} />
                  <b className="sst-mono">main</b>
                  <span className="sst-p-meta"><i className="sst-live-dot" />Live</span>
                </div>
                <div className="sst-steps">
                  {PIPELINE_STEPS.map((s, i) => (
                    <div key={s} className="sst-step" data-at={String(i + 1)}>
                      <i className="sst-spin" />
                      <span className="sst-ok"><IconCheck size={11} stroke={2.8} /></span>
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
                <span className="sst-progress"><em /></span>
              </div>
            </div>

            {/* Panel 2: Live Production Status (inspired by /about Scale/Backend panel) */}
            <div className="sst-panel" data-slot="2">
              <div className="sst-p-in">
                <div className="sst-p-head" data-a="st-status">
                  <IconWorld size={14} stroke={1.8} />
                  <b>Production</b>
                  <span className="sst-p-meta sst-mono">99.9%</span>
                </div>
                <div className="sst-rows">
                  <div className="sst-row">
                    <b className="sst-mono">GET /archive</b>
                    <span className="sst-tag sst-hit">200 OK</span>
                  </div>
                  <div className="sst-row">
                    <b>Indexed</b>
                    <span className="sst-tag sst-tag-accent" data-at="2">05 builds</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Concentric Light Halo & Radiant Porcelain Keystone Seal (05) on Beat 1 */}
            <span className="sst-key-halo" />
            <div className="sst-key-body">
              <span className="sst-key-b">
                <svg className="sst-key-svg" viewBox="-1.25 -1.25 2.5 2.5">
                  <path className="sst-key-glyph" d={glyphPath(5, 1)} />
                </svg>
                <strong>05</strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
