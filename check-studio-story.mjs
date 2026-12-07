// Runnable check for the studio bridges' beat logic: the real governor and the
// real spring, transpiled on the spot with the project's own TypeScript.
// No test framework, no dependencies, no child process.
//   node check-studio-story.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const out = mkdtempSync(join(tmpdir(), "studio-story-"));
const dir = "components/journey";
try {
  for (const name of ["motion-curve", "staged-motion", "beat-governor"]) {
    const { outputText } = ts.transpileModule(readFileSync(join(dir, `${name}.ts`), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    });
    writeFileSync(join(out, `${name}.js`), outputText);
  }

  const { createBeatGovernor } = require(join(out, "beat-governor.js"));
  const { createSpring, SPRING_PEAK } = require(join(out, "motion-curve.js"));
  const DT = 1 / 60;
  const assert = (ok, label) => { if (!ok) throw new Error(`FAIL: ${label}`); console.log(`ok  ${label}`); };

  // 1. A slow scroll passes beat by beat, after the dwell.
  const slow = createBeatGovernor({ last: 2 });
  const seen = [];
  for (let i = 0; i < 240; i++) {
    const picked = i < 90 ? 0 : i < 180 ? 1 : 2;
    const b = slow.step(picked, DT, true, false);
    if (seen.at(-1) !== b) seen.push(b);
  }
  assert(seen.join(",") === "0,1,2", `slow scroll plays every beat in order (got ${seen.join(",")})`);

  // 2. A flick that skips to the end still plays the beat it skipped.
  const flick = createBeatGovernor({ last: 2 });
  const replay = [];
  for (let i = 0; i < 240; i++) {
    const b = flick.step(2, DT, true, false);
    if (replay.at(-1) !== b) replay.push(b);
  }
  assert(replay.includes(1) && replay.at(-1) === 2, `fast flick replays the skipped beat (got ${replay.join(",")})`);

  // 3. Off screen, the governor snaps: nothing animates where it cannot be seen.
  const off = createBeatGovernor({ last: 2 });
  assert(off.step(2, DT, false, false) === 2, "off screen snaps straight to the picked beat");
  assert(off.step(-99, DT, true, false) === -99, "leaving the story snaps out");

  // 4. The catch the sound waits for: the shared spring overshoots, then settles on 1.
  const s = createSpring(0);
  let peak = 0;
  for (let t = 0; t <= 1.4; t += DT) { s.step(1, DT); peak = Math.max(peak, s.value); }
  assert(peak > 1.04 && peak < 1.06, `the spring overshoots ~5% at the catch (peak ${peak.toFixed(4)})`);
  assert(Math.abs(s.value - 1) < 0.001, `and settles exactly on the target (${s.value.toFixed(4)})`);
  assert(Math.abs(SPRING_PEAK - 0.541) < 0.002, `the catch lands at ${SPRING_PEAK.toFixed(3)}s, so the sound waits for it`);

  console.log("\nall checks passed");
} finally {
  rmSync(out, { recursive: true, force: true });
}