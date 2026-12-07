"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { IconArrowUpRight, IconCheck } from "@tabler/icons-react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { createSpring, SPRING_PEAK } from "@/components/journey/motion-curve";
import { createStagedMotion, BEFORE } from "@/components/journey/staged-motion";
import { createBeatGovernor } from "@/components/journey/beat-governor";
import { glyphPath, glyphRadius } from "@/components/journey/stage-glyphs";
import { Rise, Words, pop } from "@/components/journey/staged-words";
import { play } from "@/components/journey/sfx";

gsap.registerPlugin(ScrollTrigger);

/*
MOTION SCORE — StudioOpening (4-Beat Product-UI Studio Triptych -> Core Sphere -> Animated Title -> 3D Laptop Zoom-Out)
Trigger: GSAP ScrollTrigger pinned 420svh stage; scroll picks beat 0..3; last 120svh hands off directly
         via createLaptopTransfer so Beat 3 zooms out into the first 3D laptop of StudioHall.
Beats: 0 (0..0.22), 1 (0.22..0.45), 2 (0.45..0.67), 3 (0.67..0.94 -> laptop zoom-out 0.94..1.00)

| Beat | Element                         | Pattern ID    | Goal                                                | Delay (s)        | Exit       | Sound             |
|------|---------------------------------|---------------|-----------------------------------------------------|------------------|------------|-------------------|
| 0    | Top-center "Inside the studio." | P1 + P2       | word rise + lede                                    | 0, +0.060w / .25 | until 0    | – (on load)       |
| 0    | 3 crisp Product-UI Studio Cards | P12 + P3 + P16| pop into architectural triptych + live micro-UI     | 0.02, +0.07 each | –          | data-sfx="data"   |
| 1    | Cards 02 & 03 step back         | P12           | scale down 0.74 & tuck behind in Z depth            | 0, +0.06         | –          | –                 |
| 1    | Card 01 spotlight & live panes  | P12 + P16     | glides center, scales UP 1.22, inner UI layers fan  | 0.08             | –          | ui_pop @ .16+PEAK |
| 2    | Triptych -> Dark Core Sphere    | P5b + P5a     | 02/03 fold in; 01 morphs 268x178 card -> 102px disc | 0 / 0.14         | vanishes B3| ui_pop @ .18+PEAK |
| 3    | Midnight showroom radial portal | clip + spring | radial #0a0f1d wipe + depth scale 0.92 -> 1.00      | 0.10             | stays      | ui_pop @ .22+PEAK |
| 3    | "Built to [✦] live / on every.."| P1 + P5a      | staggered word rise + inline radial morph emblem    | 0.18, +0.065w    | stays      | –                 |
| 3    | Luminous horizon string         | P11 + P16     | plucks on arrival (kick 175) & breathes live wave   | 0.30             | stays      | –                 |
| 3    | Surface rail + capsule          | P3 + P6 + P16 | pops in; velocity-stretching capsule cycles 0..2    | 0.38             | stays      | –                 |
| 3->H | Full Beat 3 -> Laptop Screen    | 3D transfer   | zooms out via matrix3d onto StudioHall's Laptop 01  | scroll 300..420vh| reversible | –                 |

Reduced motion: static 3-card studio grid + animated title card in document flow; zero pinning.
Phone: Beat 0 triptych stacks cleanly in a diagonal card fan; Beat 3 title fits cleanly in viewport & laptop display.
*/

const BEAT_AT = [0.22, 0.45, 0.67];
const SURFACES = [
  { label: "Websites", glyph: 0 },
  { label: "Mobile apps", glyph: 4 },
  { label: "Platforms", glyph: 2 },
] as const;

const ARCHIVE_PREVIEW = [
  { name: "AAQ Gold Reserve", status: "Live", color: "#ff6a4d" },
  { name: "Rasa Academy", status: "Live", color: "#4a63ff" },
  { name: "Prompt Market", status: "Study", color: "#8b6dff" },
] as const;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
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

export default function StudioOpening() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    const stage = el?.querySelector<HTMLElement>(".so-stage");
    if (!el || !stage) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches || innerHeight < 540) return;

    const all = <T extends Element>(s: string) => Array.from(el.querySelectorAll<T>(s));
    const one = <T extends Element>(s: string) => el.querySelector<T>(s)!;

    const ctx = gsap.context(() => {
      const motion = createStagedMotion(all<HTMLElement>("[data-beat]"), { initial: 0, lag: 0.18 });
      const deck = one<HTMLElement>(".so-deck");
      const cards = all<HTMLAnchorElement>(".so-tcard");
      const card0Body = one<HTMLElement>(".so-tcard-0 .so-tcard-body");
      const coreGlyph = one<SVGPathElement>(".so-core-glyph");
      const orbit = one<HTMLElement>(".so-core-orbit");
      const floor = one<HTMLElement>(".so-floor");
      const night = one<HTMLElement>(".so-night");
      const nightInner = one<HTMLElement>(".so-night-inner");
      const emblemBox = one<HTMLElement>(".so-emblem");
      const emblemGlyph = one<SVGPathElement>(".so-emblem-glyph");
      const stringPath = one<SVGPathElement>(".so-string-path");
      const stringDots = all<SVGCircleElement>(".so-string-dot");
      const rail = one<HTMLElement>(".so-srail");
      const railItems = all<HTMLElement>(".so-srail-item");
      const capsule = one<HTMLElement>(".so-srail-cap");
      const blocks = all<HTMLElement>(".so-block");

      let clock = 0;
      const track = (initial: number) => {
        const s = createSpring(initial);
        let want = initial, goal = initial, at = 0;
        return {
          get v() { return s.value; },
          get vel() { return s.velocity; },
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

      const cX = cards.map(() => track(0));
      const cY = cards.map(() => track(0));
      const cZ = cards.map(() => track(0));
      const cRY = cards.map(() => track(0));
      const cRZ = cards.map(() => track(0));
      const cS = cards.map(() => track(0));
      const coreM = track(0); // 0 = 268x178 Studio Card 01, 1 = 102x102 Dark Core Sphere
      const glyphM = track(0);
      const bpExpand = track(0);
      const orbitS = track(0);
      const floorS = track(1);
      const ptrX = track(0), ptrY = track(0);

      // Beat 3 — Animated Title + Plucked Horizon String (P11) + Morphing Emblem (P5a) + Travelling Capsule (P6)
      const roomOpen = track(0), nightScale = track(0.92);
      const emblemScale = track(0), emblemM = track(0);
      const stringSag = track(0), waveAmp = track(0);
      const capX = track(0), capY = track(0), capW = track(0), capH = track(0), capS = track(0);

      const springs = [
        ...cX, ...cY, ...cZ, ...cRY, ...cRZ, ...cS,
        coreM, glyphM, bpExpand, orbitS, floorS, ptrX, ptrY,
        roomOpen, nightScale, emblemScale, emblemM, stringSag, waveAmp,
        capX, capY, capW, capH, capS,
      ];

      let W = 1, H = 1, mobile = false, CW = 268, CH = 178, CD = 102;
      let rawProgress = 0, beat = BEFORE, started = false, phase = 0, wavePhase = 0;
      let beat3Clock = 0, surfIdx = 0, prevGlyphIdx = 0, toGlyphIdx = 0, fromSquare = true, capPlaced = false;
      let lastDeckHot = -1;
      let last = performance.now(), raf = 0, visible = false, isDark = false;

      const isProjected = () =>
        el.dataset.screenProjected === "true" || stage.classList.contains("jny-laptop-screen");
      const stageVisible = () => visible || isProjected();

      const measure = () => {
        W = stage.clientWidth;
        H = stage.clientHeight;
        mobile = W < 760;
        CW = mobile ? 232 : 268;
        CH = mobile ? 128 : 178;
        CD = mobile ? 86 : 102;
        capPlaced = false;
      };

      const syncPolarity = (nextDark: boolean) => {
        if (nextDark === isDark) return;
        isDark = nextDark;
        el.classList.toggle("jny-dark", isDark);
        window.dispatchEvent(new Event("jny-header-refresh"));
      };

      const fine = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
      const onMove = (e: PointerEvent) => {
        if (!fine() || isProjected()) return;
        const r = stage.getBoundingClientRect();
        if (!r.width || !r.height) return;
        ptrX.set(clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1));
        ptrY.set(clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1));
      };
      const onLeave = () => { ptrX.set(0); ptrY.set(0); };
      stage.addEventListener("pointermove", onMove, { passive: true });
      stage.addEventListener("pointerleave", onLeave);

      el.dataset.choreography = "true";

      const governor = createBeatGovernor({ last: BEAT_AT.length, dwell: 0.44, minDwell: 0.22 });
      const st = ScrollTrigger.create({
        trigger: el,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => { rawProgress = self.progress; },
        onRefresh: (self) => { rawProgress = self.progress; },
      });
      rawProgress = st.progress;

      const written = new WeakMap<Element, Record<string, string>>();
      const write = (node: HTMLElement, prop: "transform" | "width" | "height" | "borderRadius" | "clipPath", value: string) => {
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

      const setActiveSurface = (idx: number, instant = false) => {
        const nextGlyph = SURFACES[idx].glyph;
        if (!instant && nextGlyph !== toGlyphIdx) {
          fromSquare = false;
          prevGlyphIdx = toGlyphIdx;
          toGlyphIdx = nextGlyph;
          emblemM.snap(0);
          emblemM.set(1, 0);
          stringSag.kick(48);
        } else if (instant) {
          fromSquare = true;
          toGlyphIdx = nextGlyph;
        }
        surfIdx = idx;
        rail.dataset.activeSurface = String(idx);
        railItems.forEach((item, i) => item.toggleAttribute("data-active", i === idx));
      };

      // Triptych poses per beat (relative to stage center)
      const cardPose = (i: number, b: number) => {
        if (b <= 0) {
          if (mobile) {
            const ox = [-22, 0, 22][i];
            const oy = [-140, 0, 140][i];
            const rz = [-2.2, 0, 2.2][i];
            return { x: ox, y: oy, z: i === 1 ? 18 : -12, ry: 0, rz, s: i === 1 ? 1.0 : 0.96 };
          }
          const spread = Math.min(306, W * 0.255);
          const ox = [-spread, 0, spread][i];
          const oy = [14, -8, 14][i];
          const z = [-26, 22, -26][i];
          const ry = [12, 0, -12][i];
          const rz = [-2.8, 0, 2.8][i];
          return { x: ox, y: oy, z, ry, rz, s: i === 1 ? 1.03 : 0.98 };
        }
        if (b === 1) {
          if (i === 0) return { x: 0, y: -6, z: 46, ry: 0, rz: 0, s: mobile ? 1.12 : 1.2 };
          const side = i === 1 ? -1 : 1;
          const tuckX = mobile ? side * 72 : side * 224;
          return { x: tuckX, y: 24, z: -110, ry: side * -16, rz: side * -4.5, s: 0.74 };
        }
        if (i === 0) return { x: 0, y: 0, z: 0, ry: 0, rz: 0, s: b === 2 ? 1.08 : 0 };
        return { x: 0, y: 0, z: -20, ry: 0, rz: 0, s: 0 };
      };

      const frame = (now: number) => {
        raf = stageVisible() ? requestAnimationFrame(frame) : 0;
        const dt = Math.min(0.25, (now - last) / 1000);
        last = now;
        clock += dt;
        const reduced = reduce.matches;
        const rect = el.getBoundingClientRect();
        const projected = isProjected();

        let targetBeat = 0;
        if (projected || rect.bottom <= innerHeight + 2) {
          targetBeat = 3;
        } else {
          BEAT_AT.forEach((at, i) => { if (rawProgress >= at) targetBeat = i + 1; });
        }

        const next = projected
          ? 3
          : governor.step(targetBeat, dt, rect.top < -4 && rect.bottom >= innerHeight - 1, reduced);

        if (next !== beat) {
          const forward = next > beat;
          if (beat !== BEFORE && forward && !projected && !reduced && !document.hidden) {
            const delay = next === 3 ? 0.22 : 0.16;
            play("ui_pop", delay + SPRING_PEAK);
          }
          if (next === 2) {
            glyphM.snap(0);
            glyphM.set(1, 0.12);
          }
          if (next === 3) {
            beat3Clock = 0;
            fromSquare = true;
            toGlyphIdx = SURFACES[0].glyph;
            setActiveSurface(0, true);
            if (projected) {
              roomOpen.snap(1);
              nightScale.snap(1);
              emblemScale.snap(1);
              emblemM.snap(1);
              waveAmp.snap(1);
              capS.snap(1);
            } else {
              emblemM.snap(0);
              emblemM.set(1, 0.2);
              stringSag.kick(175);
            }
          }
          beat = next;
          el.dataset.studioBeat = String(beat);
          blocks.forEach((b) => {
            const idx = Number(b.dataset.scene);
            b.inert = idx !== beat;
            b.toggleAttribute("data-current", idx === beat);
          });
        }

        motion.update(beat, dt, reduced || (projected && beat === 3 && roomOpen.v < 0.99));
        if (!reduced) {
          phase += dt;
          wavePhase += dt * 1.85 * clamp(waveAmp.v * 1.4);
        }

        // Calm live micro-step inside the Beat 0-1 product-UI cards
        const deckHot = reduced ? 0 : Math.floor(phase / 1.05) % 3;
        if (deckHot !== lastDeckHot) {
          lastDeckHot = deckHot;
          deck.dataset.hot = String(deckHot);
        }

        // Cycle Beat 3 live surface capsule & inline morphing emblem (stays alive inside the 3D laptop!)
        if (beat === 3 && !reduced) {
          beat3Clock += dt;
          const nextSurf = Math.floor((beat3Clock + 0.5) / 2.4) % SURFACES.length;
          if (beat3Clock > 1.3 && nextSurf !== surfIdx) {
            setActiveSurface(nextSurf);
          }
        }

        // ---- Spring Goals ----
        cards.forEach((_, i) => {
          const pose = cardPose(i, beat);
          const d = beat === 0 ? 0.02 + i * 0.07 : beat === 2 && i > 0 ? (i - 1) * 0.05 : 0.04 * i;
          cX[i].set(pose.x, d);
          cY[i].set(pose.y, d);
          cZ[i].set(pose.z, d);
          cRY[i].set(pose.ry, d);
          cRZ[i].set(pose.rz, d);
          cS[i].set(pose.s, beat === 3 && i === 0 ? 0.16 : d);
        });

        coreM.set(beat >= 2 ? 1 : 0, beat === 2 ? 0.12 : 0.04);
        bpExpand.set(beat === 1 ? 1 : 0, beat === 1 ? 0.14 : 0);
        orbitS.set(beat === 2 ? 1 : 0, 0.16);
        floorS.set(beat === 0 ? 1 : beat === 1 ? 0.85 : beat === 2 ? 0.48 : 0, 0);

        roomOpen.set(beat === 3 ? 1 : 0, beat === 3 ? 0.08 : 0);
        nightScale.set(beat === 3 ? 1 : 0.92, beat === 3 ? 0.10 : 0);
        emblemScale.set(beat === 3 ? 1 : 0, beat === 3 ? 0.2 : 0);
        if (beat < 3) emblemM.set(0, 0);
        stringSag.set(0, 0);
        waveAmp.set(beat === 3 ? 1 : 0, beat === 3 ? 0.30 : 0);

        // Travelling Capsule (P6) measured in layout coordinates so it works identically under matrix3d!
        const activeItem = railItems[surfIdx];
        if (activeItem && beat === 3) {
          const tx = activeItem.offsetLeft;
          const ty = activeItem.offsetTop;
          const tw = activeItem.offsetWidth;
          const th = activeItem.offsetHeight;
          if (!capPlaced && tw > 0) {
            capPlaced = true;
            capX.snap(tx);
            capY.snap(ty);
            capW.snap(tw);
            capH.snap(th);
          } else if (tw > 0) {
            capX.set(tx, 0);
            capY.set(ty, 0);
            capW.set(tw, 0);
            capH.set(th, 0);
          }
          capS.set(1, 0.38);
        } else {
          capS.set(0, 0);
        }

        if (!started) {
          started = true;
          cards.forEach((_, i) => {
            const p0 = cardPose(i, 0);
            cX[i].snap(p0.x);
            cY[i].snap(p0.y);
            cZ[i].snap(p0.z);
            cRY[i].snap(p0.ry);
            cRZ[i].snap(p0.rz);
          });
          setActiveSurface(0, true);
        }

        springs.forEach((s) => s.step(dt, reduced));

        // ---- Render Architectural Product-UI Triptych Cards & Card 01 -> Dark Core Sphere Morph ----
        const centerX = W * 0.5;
        const baseY = H * (mobile ? 0.62 : 0.64);
        const px = ptrX.v, py = ptrY.v;

        cards.forEach((node, i) => {
          const floatOff = reduced ? 0 : Math.sin(phase * 1.55 + i * 1.3) * (beat <= 1 ? 4 : 2.2);
          const sc = Math.max(0, popped(cS[i].v, 2.2));
          const tiltY = cRY[i].v + px * 4.5;
          const tiltX = -py * 3.5;
          write(
            node,
            "transform",
            `translate3d(${(centerX + cX[i].v + px * 5).toFixed(1)}px,${(baseY + cY[i].v + floatOff + py * 3.5).toFixed(1)}px,${cZ[i].v.toFixed(1)}px) ` +
            `rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) rotateZ(${cRZ[i].v.toFixed(2)}deg) scale(${sc.toFixed(4)})`
          );
          node.dataset.live = String((beat === 0 || (beat === 1 && i === 0)) && sc > 0.55);
        });

        const m = popped(coreM.v, 3.4);
        const mc = clamp(m, 0, 1);
        write(card0Body, "width", `${Math.max(20, lerp(CW, CD, m)).toFixed(1)}px`);
        write(card0Body, "height", `${Math.max(20, lerp(CH, CD, m)).toFixed(1)}px`);
        write(card0Body, "borderRadius", `${Math.max(18, lerp(22, CD * 0.6, clamp(m, 0, 1.2))).toFixed(1)}px`);
        setVar(cards[0], "--m", mc);
        setVar(cards[0], "--m-raw", m);
        setVar(cards[0], "--bx", popped(bpExpand.v, 2.0));

        const gm = popped(glyphM.v, 2.2);
        coreGlyph.setAttribute("d", glyphPath(4, gm));
        setVar(cards[0], "--gm-raw", gm);

        write(
          orbit,
          "transform",
          `translate3d(${centerX.toFixed(1)}px,${baseY.toFixed(1)}px,0) rotate(${(phase * 24).toFixed(1)}deg) scale(${Math.max(0, popped(orbitS.v, 2.2)).toFixed(4)})`
        );
        write(
          floor,
          "transform",
          `translate3d(${centerX.toFixed(1)}px,${(baseY + CH * 0.62).toFixed(1)}px,0) scale(${Math.max(0, floorS.v).toFixed(4)},1)`
        );

        // ---- Beat 3 Midnight Showroom Portal + Animated Title + Laptop Screen Display ----
        const openR = projected ? 1.12 : clamp(roomOpen.v, 0, 1.12);
        write(night, "clipPath", `circle(${(openR * 138).toFixed(2)}vmax at 50% ${mobile ? 63 : 64}%)`);
        write(nightInner, "transform", `scale(${(projected ? 1 : clamp(nightScale.v, 0.88, 1.04)).toFixed(4)})`);
        syncPolarity(openR >= 0.48);

        // P5a Inline Morphing Emblem (pop inside the radial morph!)
        const em = popped(emblemM.v, 2.4);
        const es = Math.max(0, popped(emblemScale.v, 2.2));
        const erot = (1 - clamp(em, 0, 1.18)) * -36;
        write(emblemBox, "transform", `scale(${es.toFixed(4)}) rotate(${erot.toFixed(2)}deg)`);
        emblemGlyph.setAttribute(
          "d",
          fromSquare ? glyphPath(toGlyphIdx, em) : morphBetweenGlyphs(prevGlyphIdx, toGlyphIdx, em)
        );
        setVar(emblemBox, "--em-raw", em);

        // P11 Plucked + Breathing Luminous Horizon String (64 samples)
        const sa = clamp(waveAmp.v, 0, 1.1);
        const ampPx = (mobile ? 3.5 : 5.5) * sa;
        const sagPx = stringSag.v;
        const xStart = 14, xEnd = 546, midY = 20, SAMPLES = 64;
        const spanHalf = (xEnd - xStart) * 0.5 * clamp(sa, 0, 1);
        const lx = 280 - spanHalf, rx = 280 + spanHalf;
        if (sa > 0.004) {
          let pd = "";
          for (let k = 0; k <= SAMPLES; k++) {
            const u = k / SAMPLES;
            const x = lx + (rx - lx) * u;
            const env = Math.sin(Math.PI * u);
            const y = midY + sagPx * env * 0.14 + ampPx * Math.sin(u * Math.PI * 6 - wavePhase) * env;
            pd += `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(2)}`;
          }
          stringPath.setAttribute("d", pd);
          stringDots[0]?.setAttribute("cx", lx.toFixed(1));
          stringDots[1]?.setAttribute("cx", rx.toFixed(1));
          const dr = (3.5 * clamp(sa * 1.4, 0, 1)).toFixed(2);
          stringDots[0]?.setAttribute("r", dr);
          stringDots[1]?.setAttribute("r", dr);
        } else {
          stringPath.setAttribute("d", "M280 20L280 20");
          stringDots[0]?.setAttribute("r", "0");
          stringDots[1]?.setAttribute("r", "0");
        }
        setVar(night, "--wave-raw", sa);

        // P6 Velocity-Stretching Travelling Capsule on the Surface Rail
        const cs = clamp(capS.v, 0, 1.15);
        if (cs > 0.004 && capW.v > 2) {
          const vx = Math.abs(capX.vel) + Math.abs(capW.vel) * 0.5;
          const vy = Math.abs(capY.vel) + Math.abs(capH.vel) * 0.5;
          const sw = capW.v * (1 + Math.min(0.26, vx / 1400) - Math.min(0.08, vy / 3800));
          const sh = capH.v * (1 + Math.min(0.36, vy / 700) - Math.min(0.12, vx / 2800));
          const pxCap = capX.v - (sw - capW.v) * 0.5;
          const pyCap = capY.v - (sh - capH.v) * 0.5;
          capsule.style.visibility = "visible";
          write(capsule, "width", `${Math.max(8, sw).toFixed(1)}px`);
          write(capsule, "height", `${Math.max(8, sh).toFixed(1)}px`);
          write(capsule, "transform", `translate3d(${pxCap.toFixed(1)}px,${pyCap.toFixed(1)}px,0) scale(${Math.max(0, popped(cs, 2.0)).toFixed(4)})`);
          setVar(rail, "--cap-x", capX.v);
        } else {
          capsule.style.visibility = "hidden";
        }
      };

      const start = () => {
        if (!raf && stageVisible()) {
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
      ro.observe(stage);
      window.addEventListener("journey-screen-visible", start);
      measure();

      return () => {
        cancelAnimationFrame(raf);
        st.kill();
        io.disconnect();
        ro.disconnect();
        window.removeEventListener("journey-screen-visible", start);
        stage.removeEventListener("pointermove", onMove);
        stage.removeEventListener("pointerleave", onLeave);
        motion.dispose();
        delete el.dataset.choreography;
        delete el.dataset.studioBeat;
        el.classList.remove("jny-dark");
        window.dispatchEvent(new Event("jny-header-refresh"));
        blocks.forEach((b) => { b.inert = false; b.removeAttribute("data-current"); });
      };
    }, el);

    return () => ctx.revert();
  }, []);

  return (
    <section ref={root} className="so-opening jny-bare" data-laptop-host="true" aria-labelledby="so-title">
      <div className="so-stage" data-laptop-source="studio-opening">
        {/* Top-Center Calm Editorial Copy Axis (Beats 0-2) */}
        <div className="so-copy">
          <div className="so-block" data-scene="0">
            <h1 id="so-title" className="so-title">
              <Words text="Inside" beat={0} until={0} step={60} />
              <br />
              <span className="so-dim"><Words text="the studio." beat={0} until={0} start={120} step={60} /></span>
            </h1>
            <p className="so-lede">
              <Rise beat={0} until={0} start={250}>
                Three rooms ahead — what I build, five live builds to open, and how we scope yours.
              </Rise>
            </p>
          </div>

          <div className="so-block" data-scene="1">
            <h2 className="so-say">
              <Words text="One builder." beat={1} until={1} step={55} />
              <br />
              <span className="so-dim"><Words text="Every surface." beat={1} until={1} start={120} step={55} /></span>
            </h2>
            <p className="so-lede">
              <Rise beat={1} until={1} start={250}>
                Websites, mobile apps and platforms designed and engineered together under one roof.
              </Rise>
            </p>
          </div>

          <div className="so-block" data-scene="2">
            <h2 className="so-say">
              <Words text="Gathered into" beat={2} until={2} step={55} />
              <br />
              <span className="so-dim"><Words text="one build." beat={2} until={2} start={120} step={55} /></span>
            </h2>
            <p className="so-lede">
              <Rise beat={2} until={2} start={250}>
                Every surface shares one codebase and one physics — ready for the showroom floor below.
              </Rise>
            </p>
          </div>
        </div>

        {/* Architectural Product-UI Triptych Stage */}
        <div className="so-deck" data-hot="0">
          <span className="so-floor" aria-hidden="true" />
          <span className="so-core-orbit" aria-hidden="true" />

          {/* CARD 01: What I build — Live Multi-Surface UI (Browser + Mobile + Perf pill) */}
          <a className="so-tcard so-tcard-0" href="#studio" data-sfx="data">
            <span className="so-tcard-body">
              <span className="so-tcard-face">
                <span className="so-ui so-ui-surfaces" aria-hidden="true">
                  <span className="so-mini-browser">
                    <span className="so-mini-chrome">
                      <i /><i /><i />
                      <em>yourproduct.com</em>
                      <b>99</b>
                    </span>
                    <span className="so-mini-canvas">
                      <span className="so-mini-copy">
                        <strong>Live.</strong>
                        <i className="so-mini-line" />
                        <span className="so-mini-pill">Launch</span>
                      </span>
                      <span className="so-mini-grad" />
                    </span>
                  </span>
                  <span className="so-mini-phone">
                    <i className="so-mini-notch" />
                    <span className="so-mini-phone-art" />
                    <em>iOS · Web</em>
                  </span>
                </span>

                <span className="so-tcard-foot">
                  <span className="so-tcard-copy">
                    <strong>What I build</strong>
                    <small>Websites · Apps · Platforms</small>
                  </span>
                  <span className="so-tcard-idx">
                    <em>01</em>
                    <IconArrowUpRight size={14} stroke={2} aria-hidden="true" />
                  </span>
                </span>
              </span>

              <span className="so-core-face" aria-hidden="true">
                <svg className="so-core-svg" viewBox="-1.25 -1.25 2.5 2.5">
                  <path className="so-core-glyph" d={glyphPath(4, 1)} />
                </svg>
              </span>
            </span>
          </a>

          {/* CARD 02: Selected work — Live Shipped Archive Drawer */}
          <a className="so-tcard so-tcard-1" href="#project-archive" data-sfx="data">
            <span className="so-tcard-body">
              <span className="so-tcard-face">
                <span className="so-ui so-ui-archive" aria-hidden="true">
                  <span className="so-ui-bar">
                    <b>Archive</b>
                    <em className="so-pill-green">05 live</em>
                  </span>
                  <span className="so-arch-list">
                    {ARCHIVE_PREVIEW.map((item, i) => (
                      <span
                        key={item.name}
                        className="so-arch-row"
                        data-row={i}
                        style={{ "--t": item.color } as CSSProperties}
                      >
                        <i />
                        <b>{item.name}</b>
                        <em>{item.status}</em>
                      </span>
                    ))}
                  </span>
                </span>

                <span className="so-tcard-foot">
                  <span className="so-tcard-copy">
                    <strong>Selected work</strong>
                    <small>Five shipped builds</small>
                  </span>
                  <span className="so-tcard-idx">
                    <em>02</em>
                    <IconArrowUpRight size={14} stroke={2} aria-hidden="true" />
                  </span>
                </span>
              </span>
            </span>
          </a>

          {/* CARD 03: Your scope — Live Delivery Milestones Card */}
          <a className="so-tcard so-tcard-2" href="#pricing" data-sfx="data">
            <span className="so-tcard-body">
              <span className="so-tcard-face">
                <span className="so-ui so-ui-scope" aria-hidden="true">
                  <span className="so-ui-bar">
                    <b>Engagement</b>
                    <em className="so-pill-blue">Fixed scope</em>
                  </span>
                  <span className="so-scope-chips">
                    <span className="so-scope-chip" data-done="true">
                      <i className="so-chk"><IconCheck size={9} stroke={3} /></i>
                      Build
                    </span>
                    <span className="so-scope-chip" data-done="true">
                      <i className="so-chk"><IconCheck size={9} stroke={3} /></i>
                      Launch
                    </span>
                    <span className="so-scope-chip" data-active="true">
                      <i className="so-pulse" />
                      Partner
                    </span>
                  </span>
                  <span className="so-scope-track"><em /></span>
                </span>

                <span className="so-tcard-foot">
                  <span className="so-tcard-copy">
                    <strong>Your scope</strong>
                    <small>Build · Launch · Partner</small>
                  </span>
                  <span className="so-tcard-idx">
                    <em>03</em>
                    <IconArrowUpRight size={14} stroke={2} aria-hidden="true" />
                  </span>
                </span>
              </span>
            </span>
          </a>
        </div>

        {/* Beat 3 — Midnight Showroom Animated Title (Zooms Out Directly Into StudioHall's First 3D Laptop!) */}
        <div className="so-night">
          <div className="so-night-inner">
            <div className="so-block so-b3" data-scene="3">
              <h2 className="so-night-title" aria-label="Built to live on every screen.">
                <span className="so-night-row" aria-hidden="true">
                  <Words text="Built to" beat={3} until={3} start={160} step={65} />
                  <span className="so-emblem" aria-hidden="true">
                    <svg className="so-emblem-svg" viewBox="-1.25 -1.25 2.5 2.5">
                      <path className="so-emblem-glyph" d={glyphPath(0, 1)} />
                    </svg>
                  </span>
                  <Words text="live" beat={3} until={3} start={290} step={65} />
                </span>
                <span className="so-night-row so-night-dim" aria-hidden="true">
                  <Words text="on every screen." beat={3} until={3} start={330} step={65} />
                </span>
              </h2>

              <svg className="so-string" viewBox="0 0 560 40" preserveAspectRatio="none" aria-hidden="true">
                <path className="so-string-path" d="M14 20L546 20" />
                <circle className="so-string-dot" cx="14" cy="20" r="0" />
                <circle className="so-string-dot" cx="546" cy="20" r="0" />
              </svg>

              <div className="so-srail pop" {...pop(3, 380, 3)} aria-hidden="true">
                <span className="so-srail-cap" />
                {SURFACES.map((s, i) => (
                  <span key={s.label} className="so-srail-item" data-active={i === 0 ? "" : undefined}>
                    <b>0{i + 1}</b>
                    {s.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
