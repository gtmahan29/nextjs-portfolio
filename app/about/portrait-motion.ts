import * as THREE from "three";

export type Motion = "Walk" | "Wave" | "Lean" | "Fall";
const { sin, cos, PI, sqrt } = Math;
const { smoothstep: ease, lerp } = THREE.MathUtils;
const V = THREE.Vector3;
const Q = THREE.Quaternion;

// Monotone cubic interpolation preserves heel strikes and contact holds
// without stopping at every intermediate pose.
function track(t: number, keys: number[][], channel: number) {
  let i = 0;
  while (i+1 < keys.length && keys[i+1][0] <= t) i++;
  if (i === keys.length-1) return keys[i][channel];
  const slope = (j: number) => (keys[j+1][channel]-keys[j][channel]) / (keys[j+1][0]-keys[j][0]);
  function velocity(j: number) {
    if (!j || j === keys.length-1) return 0;
    const a = slope(j-1), b = slope(j);
    return a*b <= 0 ? 0 : 2*a*b/(a+b);
  }
  const span = keys[i+1][0]-keys[i][0];
  const u = (t-keys[i][0])/span;
  return lerp(keys[i][channel], keys[i+1][channel], u*u*(3-2*u))
    + span*u*(1-u)*((1-u)*velocity(i)-u*velocity(i+1));
}

// Time, thigh and shin angles from vertical, boot pitch, pelvis and ribcage pitch.
// Fold at the hips on the way down, absorb the load, then draw knees under the hips.
const tumble = [
  [0, -.085, .046, 0, 0, 0],
  [.48, -.085, .046, 0, 0, 0],
  [.76, .12, .74, .41, .32, .48],
  [.98, .62, 1.37, .88, .92, 1.08],
  [1.13, 1.07, 1.79, 1.17, 1.24, 1.17],
  [1.26, 1.496, 1.815, 1.23, 1.38, 1.34],
  [1.4, 1.446, 1.81, 1.22, 1.32, 1.24],
  [1.63, 1.493, 1.815, 1.23, 1.37, 1.325],
  [2.03, 1.493, 1.815, 1.23, 1.37, 1.325],
  [2.37, 1.346, 1.8, 1.2, 1.12, .91],
  [2.77, .35, 1.794, 1.15, .81, .95],
  [3.04, -.44, 1.74, 1.04, .52, .66],
  [3.38, -.91, 1.18, .38, .36, .51],
  [3.63, -.73, .8, .03, .29, .41],
  [4.18, -.07, .065, 0, 0, -.024],
  [4.52, -.085, .046, 0, 0, 0],
];

// A foot spends most of its stride bearing weight, then rolls off the toe.
// Phase, vertical clearance, pitch. The heel leads the return to contact.
const gait = [
  [0, 0, -.155], [.09, 0, 0], [.41, 0, 0], [.54, 0, .17],
  [.605, 0, .39], [.68, .105, .52], [.77, .22, .215],
  [.87, .125, -.055], [.945, .06, -.177], [1, 0, -.155],
];
function ankleHeight(pitch: number) {
  return .02 + .82*cos(pitch) + (pitch > 0 ? 1.078 : -.6)*sin(pitch);
}

// The export is in model coordinates, Y up. Bind once so the whole outfit
// follows the same skeleton, including the belt, pockets and rolled cuffs.
export function createBody(model: THREE.Object3D, head: THREE.Object3D) {
  const body = model.getObjectByName("Body")!;
  const bones: THREE.Bone[] = [];
  function joint(x: number, y: number, z: number, parent: THREE.Object3D = body) {
    const b = new THREE.Bone();
    b.position.set(x, y, z);
    parent.add(b);
    bones.push(b);
    return b;
  }
  const pelvis = joint(0, 6.35, 0);
  const chest = joint(0, .8, 0, pelvis);
  const sides = [1, -1].map(s => {
    const hip = new V(s*.54, 6.35, -.1);
    const knee = new V(s*.73, 3.64, .13);
    const ankle = new V(s*.97, .84, 0);
    const upper = knee.clone().sub(hip), lower = ankle.clone().sub(knee);
    const shoulder = joint(s*1.14, 2.07, -.05, chest);
    const elbow = joint(s*.39, -1.32, -.04, shoulder);
    const wrist = joint(s*.155, -1.86, .393, elbow);
    const fingers = joint(0, -.51, .04, wrist);
    return {
      s, hip, ankle, upper, lower, a: upper.length(), b: lower.length(),
      thigh: joint(hip.x, hip.y, hip.z),
      shin: joint(knee.x, knee.y, knee.z),
      foot: joint(ankle.x, ankle.y, ankle.z),
      shoulder, elbow, wrist, fingers,
    };
  });
  chest.attach(head);
  const neckY = head.position.y;
  body.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  function bind(name: string, chain: THREE.Bone[], ranges: number[][] = []) {
    const source = body.getObjectByName(name) as THREE.Mesh;
    const g = source.geometry;
    const pos = g.getAttribute("position");
    const trousers = name.startsWith("Trouser");
    const indices = new Uint16Array(pos.count*4);
    const weights = new Float32Array(pos.count*4);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      let j = 0;
      while (j < ranges.length && y > ranges[j][1]) j++;
      let w = j < ranges.length ? ease(y, ranges[j][0], ranges[j][1]) : 0;
      // Both halves share the same pelvis weights at the centre seam.
      if (trousers && j === 1) {
        w = lerp(w, 1, ease(y, 5.44, 6.01)*(1-ease(Math.abs(pos.getX(i)), .035, .66)));
      }
      indices[4*i] = bones.indexOf(chain[j]);
      indices[4*i+1] = bones.indexOf(chain[j+1] ?? chain[j]);
      weights[4*i] = 1-w;
      weights[4*i+1] = w;
    }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(indices, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(g, source.material);
    mesh.name = name;
    mesh.frustumCulled = false;
    body.remove(source);
    body.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  }
  bind("Cashmere", [pelvis, chest], [[7.14, 8.32]]);
  bind("Leather", [pelvis]);
  bind("Hands", [chest]); // neck
  for (const l of sides) {
    const suffix = l.s > 0 ? "L" : "R";
    bind("Sleeve"+suffix, [l.elbow, l.shoulder], [[7.42, 8.45]]);
    bind("Arm"+suffix, [l.fingers, l.wrist, l.elbow], [[5.21, 5.57], [5.82, 6.22]]);
    bind("Trouser"+suffix, [l.shin, l.thigh, pelvis], [[3, 4.26], [5.66, 6.86]]);
    bind("Boot"+suffix, [l.foot]);
  }

  const dir = new V(), bend = new V(), temp = new V();
  const origin = new V(), target = new V(), hinge = new V();
  const parent = new Q(), upper = new Q(), lower = new Q(), palm = new Q();
  const up = new V(0,1,0), parentAxis = new Q();
  const orientation = new THREE.Euler();

  // Two-bone solve with a movable bend plane for both knee and elbow poles.
  function solve(start: THREE.Vector3, end: THREE.Vector3, a: number, b: number, result: THREE.Vector3) {
    dir.subVectors(end, start);
    const d = THREE.MathUtils.clamp(dir.length(), Math.abs(a-b)+.001, a+b-.0001);
    dir.normalize();
    const along = (a*a - b*b + d*d)/(2*d);
    bend.addScaledVector(dir, -bend.dot(dir)).normalize();
    result.copy(start).addScaledVector(dir, along)
      .addScaledVector(bend, sqrt(Math.max(0, a*a-along*along)));
  }

  type Side = typeof sides[number];
  function leg(l: Side, stride: number, lift: number, pitch: number, narrow: number, prone: number) {
    const { thigh, shin, foot, a, b } = l;
    thigh.position.copy(l.hip).sub(temp.set(0,6.35,0)).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    foot.rotation.x = pitch;
    foot.position.set(l.ankle.x - l.s*narrow, ankleHeight(pitch)+lift, stride);
    bend.set(l.s*.072, -sin(prone), cos(prone));
    solve(thigh.position, foot.position, a, b, shin.position);
    thigh.quaternion.setFromUnitVectors(temp.copy(l.upper).normalize(), bend.subVectors(shin.position, thigh.position).normalize());
    shin.quaternion.setFromUnitVectors(temp.copy(l.lower).normalize(), bend.subVectors(foot.position, shin.position).normalize());
  }

  // Solve in body space. The wrist stays fixed while the shoulder moves over it.
  function brace(l: Side, weight: number, floor: boolean) {
    const { s, shoulder, elbow, wrist } = l;
    parent.multiplyQuaternions(pelvis.quaternion, chest.quaternion);
    origin.copy(shoulder.position).applyQuaternion(parent).add(pelvis.position)
      .add(temp.copy(chest.position).applyQuaternion(pelvis.quaternion));
    bend.set(s, floor ? -.1 : -.28, floor ? -.74 : -2.8);
    solve(origin, target, elbow.position.length(), wrist.position.length(), hinge);
    upper.setFromUnitVectors(temp.copy(elbow.position).normalize(), dir.subVectors(hinge, origin).normalize());
    lower.setFromUnitVectors(temp.copy(wrist.position).normalize(), dir.subVectors(target, hinge).normalize());
    palm.setFromEuler(orientation.set(0, floor ? -s*1.41 : -.12, s*PI/2, "YXZ"));
    palm.multiply(parentAxis.setFromAxisAngle(up, s*.31));
    shoulder.quaternion.slerp(parent.invert().multiply(upper), weight);
    elbow.quaternion.slerp(upper.invert().multiply(lower), weight);
    wrist.quaternion.slerp(lower.invert().multiply(palm), weight);
  }

  let action: Motion | null = null;
  let time = 0, cycle = 0, walk = 0, wave = 0, lean = 0, waveTime = 0;
  let from = [0, 0, 0];
  function play(next: Motion | null, start = 0) {
    from = [walk, wave, lean];
    action = next;
    time = start;
    if (next === "Wave" && wave < .01) waveTime = 0;
  }

  function pose(dt: number, breath: number, travel?: { speed: number; wave: number }) {
    time += dt;
    const blend = ease(time, 0, action === "Lean" ? .92 : .66);
    walk = lerp(from[0], Number(action === "Walk"), blend);
    wave = lerp(from[1], Number(action === "Wave"), blend);
    lean = lerp(from[2], Number(action === "Lean"), blend);
    // The miniature gets distance in model units per second. Match the planted
    // foot to the walkway and shorten ground contact as the runner accelerates.
    const run = travel ? ease(travel.speed, 5, 14) : 0;
    const stance = lerp(.605, .365, run);
    const reachZ = lerp(1.34, 1.94, run);
    if (travel) {
      walk = ease(travel.speed, .04, 3.6);
      wave = travel.wave;
      cycle += dt*travel.speed*stance/(2*reachZ);
    } else if (walk) cycle += dt*(.76+.145*walk+.018*sin(cycle*PI));
    if (wave) waveTime += dt;
    const phase = cycle*2*PI;
    const t = action === "Fall" ? time : 0;
    const reach = ease(t,.61,1.08)*(1-ease(t,2.52,3.13));
    const drop = ease(t,.48,1.19)*(1-ease(t,3.64,4.48));
    const down = ease(t,.99,1.26)*(1-ease(t,2.23,2.94));
    const contact = ease(t,1.09,1.27)*(1-ease(t,1.27,1.57));
    const thigh = track(t,tumble,1), shin = track(t,tumble,2), boot = track(t,tumble,3);
    const hipAngle = track(t,tumble,4), back = track(t,tumble,5);
    const groundY = ankleHeight(boot)+2.71*cos(thigh)+2.8*cos(shin)-.1*sin(hipAngle);
    const strideZ = -2.71*sin(thigh)-2.8*sin(shin)-.1*cos(hipAngle);
    const flight = stance < .5
      ? (1-stance*2)*sin(PI*Math.max(0, ((cycle % .5)-stance)/(.5-stance)))**2 : 0;
    const gaitYaw = -.117*walk*cos(phase-.22);
    const load = ease(lean,.46,1);
    const shift = .213*walk*sin(phase-.14) + .265*load + .12*wave;
    pelvis.position.set(shift, lerp(6.35,groundY,ease(t,.48,.72)*(1-ease(t,4.12,4.52)))
      - run*.28 + flight*.88 - walk*(.11+.085*cos(2*phase-.86)) - .14*load - .033*wave, -.14*load);
    pelvis.rotation.set(hipAngle, gaitYaw, .048*walk*sin(phase-.41)-.046*load);
    chest.rotation.set(back-hipAngle + .063*walk + .19*run + .12*load + .013*walk*sin(2*phase),
      .098*walk*cos(phase-.45)-gaitYaw + .115*load - .12*wave,
      -.265*load + .045*wave - .084*walk*sin(phase-.27));
    head.position.y = neckY + breath;
    for (const l of sides) {
      const { s, shoulder, elbow, wrist, fingers } = l;
      const p = (cycle + (s < 0 ? .5 : 0)) % 1;
      const swing = ease(p, stance, 1);
      const step = walk*reachZ*(1 - 2*(p-swing)/stance);
      const u = p < stance ? .605*p/stance : .605+.395*(p-stance)/(1-stance);
      const kick = sin(PI*Math.max(0,(p-stance)/(1-stance)))**2;
      const pitch = walk*track(u,gait,2) + run*.34*kick;
      const roll = .82*sin(pitch) + (pitch > 0 ? 1.078 : -.6)*(1-cos(pitch));
      const air = ease(t,.5,.75)*(1-ease(t,.77,1.13));
      const kneel = ease(t,2.46,2.94)*(1-ease(t,3.03,3.61));
      const lead = s>0 ? kneel : 0;
      const z = step + roll + strideZ*ease(t,.48,.69)*(1-ease(t,4.1,4.51))
        + s*.32*air + 2.08*lead;
      leg(l, z, walk*track(u,gait,1)+run*1.04*kick+flight*.88+air*(.48+s*.27)+.18*lead+.29*sin(PI*lead),
        pitch + boot*(1-.78*lead), .288*walk-.24*down, hipAngle);
      const salute = s > 0 ? wave : 0;
      const sweep = sin(9.3*waveTime+.23*sin(4*waveTime));
      // Let the elbow and relaxed fingers trail the shoulder. The two
      // arms have slightly different arcs and the head stabilizes the gaze.
      const arm = s*walk*(1+.045*s)*cos(phase-.34);
      const trail = s*walk*cos(phase-.76);
      shoulder.rotation.set((.31+.31*run)*arm + .19*run - .35*salute + .17*load - .28*air - .39*kneel,
        -.1*salute+.046*trail, s*(.018*walk + .94*salute + .54*air + .12*kneel), "ZXY");
      elbow.rotation.set(-.183*walk - .92*run + .132*trail - .22*air - .43*kneel,
        0, salute*(1.75+.131*sweep), "ZXY");
      wrist.rotation.set(.085*trail, salute*1.38 + s*.198*walk, salute*(.13+.235*sin(9.3*waveTime-.71)), "ZXY");
      fingers.rotation.z = -s*(.39+.12*walk+.06*trail)*(1-salute)*(1-reach)*(s>0 ? 1-lean : 1);
      if (s>0 && lean) {
        target.set(3.45,6.146+.58*sin(PI*load),.23);
        brace(l,ease(lean,0,.7),false);
      }
      if (reach) {
        target.set(s*(2.48+.38*down), .171+Math.max(0,groundY-2.37)*.86, 3.64+.16*s);
        brace(l,reach,true);
      }
    }
    if (t >= 4.52) play(null);
    const fall = THREE.MathUtils.clamp((t-.53)/.6,0,1);
    return {
      nod: -.065*walk - .085*load - .22*drop + .12*contact,
      tilt: .16*load - .081*wave + .025*walk*sin(phase),
      turn: -1.22*down - .076*walk*cos(phase-.59),
      height: 6.4*(ease(t,0,.53)-fall*fall),
      zoomOut: ease(t,0,.53)*(1-ease(t,.82,1.53)),
      lift: .19*ease(t,.47,.86)*(1-ease(t,.96,1.16))-.17*contact,
      support: ease(lean,0,.85), drop, down, action,
    };
  }
  return { play, pose, dispose: () => skeleton.dispose() };
}
