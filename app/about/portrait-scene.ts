import { preparePrograms, yieldToMain } from "@/components/journey/scene-loading";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { createBody, type Motion } from "./portrait-motion";
import { createEyes } from "./portrait-eyes";
import { growBeard } from "./portrait-beard";
import { growHair } from "./portrait-hair";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export type PortraitView = {
  play: (action: Motion | null) => void;
  frameBody: (full: boolean) => void;
  redraw: () => void;
  glasses: (show: boolean) => void;
  setWind: (strong: boolean) => void;
  dispose: () => void;
};

const { sin, cos } = Math;
const { damp, lerp, clamp } = THREE.MathUtils;

// One damped spring per lock. All of its filaments share the same displacement.
function createHairMotion(bend: THREE.Vector3[], phases: number[]) {
  const count = bend.length;
  const velocity = bend.map(() => new THREE.Vector3());
  const force = new THREE.Vector3();
  return (time: number, dt: number, yaw: number, turnRate: number, wind: number, bounce: number) => {
    if (!dt) {
      for (let i = 0; i < count; i++) {
        bend[i].setScalar(0);
        velocity[i].setScalar(0);
      }
      return;
    }
    const gust = wind * (.68 + .26 * sin(2.4 * time) + .17 * sin(4.7 * time));
    const steps = Math.ceil(dt * 100);
    const h = dt / steps;
    for (let i = 0; i < count; i++) {
      const phase = phases[i];
      const frequency = 12 + 4 * sin(phase);
      const air = gust * (.91 + .23 * cos(phase + 5 * time));
      const lift = air * (.13 + .15 * sin(phase + 6 * time));
      force.set(air * cos(yaw), lift + bounce - .041 * turnRate, air * sin(yaw));
      const v = velocity[i], x = bend[i];
      for (let j = 0; j < steps; j++) {
        v.addScaledVector(force, h * frequency ** 2).addScaledVector(x, -h * frequency ** 2);
        v.multiplyScalar(Math.exp(-1.04 * frequency * h));
        x.addScaledVector(v, h);
      }
    }
  };
}

export async function loadAvatar(signal: AbortSignal) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const response = await fetch("/models/mahan/portrait.glb?v=3f9c19b809", { signal });
  if (!response.ok) throw new Error("Portrait download failed");
  const buffer = await response.arrayBuffer();
  if (signal.aborted) return;
  const { scene: model } = await loader.parseAsync(buffer, "");
  if (signal.aborted) return;
  const head = model.getObjectByName("Head")!;
  const eyes = createEyes(head);
  await yieldToMain();
  growBeard(head);
  await yieldToMain();
  const sweater = model.getObjectByName("Cashmere") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  sweater.material.onBeforeCompile = shader => {
    shader.vertexShader = "varying vec3 knit;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nknit = position;"
    );
    shader.fragmentShader = "varying vec3 knit;\n" + shader.fragmentShader.replace("#include <opaque_fragment>", `
      float rib = knit.x * 272. + 2. * sin(knit.y * 16.);
      float fibre = sin(rib) * .14 + sin(knit.y * 207. + rib) * .085;
      outgoingLight *= .8 + fibre * (1. - smoothstep(1.7,4.2,fwidth(rib)));
      #include <opaque_fragment>
    `);
  };
  for (const side of ["L", "R"]) {
    const sleeve = model.getObjectByName("Sleeve"+side) as THREE.Mesh;
    sleeve.material = sweater.material;
  }
  const rig = createBody(model, head);
  await yieldToMain();
  const hair = await growHair(head);
  function dispose() {
    model.traverse(obj => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        obj.material.map?.dispose();
        obj.material.dispose();
      }
    });
    rig.dispose();
    hair.fibres.dispose();
    hair.motion.dispose();
  }
  if (signal.aborted) { dispose(); return; }
  return { model, head, eyes, hair, rig, dispose };
}

export async function createPortrait(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  { onStop, team, shot }: {
    onStop?: () => void;
    team?: { scale: number; shift: number };
    shot?: { zoom: number; enabled: boolean; onRender: () => void };
  } = {},
): Promise<PortraitView | undefined> {
  const avatar = await loadAvatar(signal);
  if (!avatar) return;
  const { model, head, eyes, hair, rig } = avatar;
  const eyePosition = new THREE.Vector3();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 45);
  camera.position.z = 22;
  const updateHair = createHairMotion(hair.bend, hair.phases);
  const key = new THREE.DirectionalLight(0xfff1de, 2.24);
  key.position.set(-4, 5, 6);
  const rim = new THREE.DirectionalLight(0xffda94, 3.4);
  rim.position.set(4, 3, -4);
  scene.add(model, key, rim, new THREE.HemisphereLight(0xfff7f0, 0xffc7a8, 1.53));

  // A soft contact shadow in the camera plane keeps the surface at y=0
  // even when zooming or viewing the boots in profile.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.08), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      strength: { value: 0 },
      tint: { value: team || shot ? new THREE.Vector3(.08, .14, .22) : new THREE.Vector3(.40, .18, .015) },
    },
    vertexShader: `varying vec2 point;
      void main() {
        point = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 point;
      uniform float strength;
      uniform vec3 tint;
      void main() {
        float fade = 1.0 - smoothstep(0.0, 1.0, length(point));
        gl_FragColor = vec4(tint, fade * strength);
      }`,
  }));
  shadow.position.z = -4;
  scene.add(shadow);
  const support = new THREE.Mesh(new RoundedBoxGeometry(2.06, 5.98, 2.05, 3, .11),
    new THREE.MeshStandardMaterial({ color: 0xe9a322, roughness: .73 }));
  model.add(support);
  const releaseScene = () => {
    avatar.dispose();
    shadow.geometry.dispose();
    shadow.material.dispose();
    renderer.dispose();
  };
  if (shot || team) {
    // Upload the whole rig before the fall or team entrance. Otherwise frustum culling defers
    // the hair and face uploads until the head crosses the top of the frame.
    try {
      await renderer.compileAsync(scene, camera);
      if (team && !signal.aborted) await preparePrograms(renderer, signal);
      if (!signal.aborted) {
        const preview = new THREE.OrthographicCamera(-10, 10, 18, -2, 1, 45);
        preview.position.z = 22;
        renderer.setSize(32, 32, false);
        hair.geometry.instanceCount = 1;
        hair.update(0);
        renderer.render(scene, preview);
        renderer.clear();
      }
    } catch (error) {
      releaseScene();
      throw error;
    }
    if (signal.aborted) { releaseScene(); return; }
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let landingTurn = 0, landingSide = 1;
  let active: Motion | null = null;
  let visible = false, full = !!team || !!shot, strong = false;
  let aspect = 1, frame = 0, last = 0, elapsed = 0, zoom = Number(full);
  let pointer = -1, startX = 0, startYaw = 0, goal = -.22, yaw = goal;
  let lookX = 0, lookY = 0, wind = .085, tracking = false;
  let startY = 0, tapping = false, nextShot = 0;

  let teamScale = 0, teamShift = 0, teamMoving = false;
  function draw(now: number) {
    frame = 0;
    if (!visible || document.hidden || (shot && !shot.enabled)) return;
    const still = reduced.matches;
    // Camera targets arrive on the scroll ticker. Coalesce them into at most
    // 60 WebGL frames per second, always drawing the final spring position.
    if ((shot || team) && !still) {
      // Keep the team portrait responsive during zoom and drag. At rest only
      // subtle breathing and hair motion need to be drawn.
      const moving = team && (team.scale !== teamScale || team.shift !== teamShift || pointer >= 0 || Math.abs(goal-yaw) > .001);
      if (moving && !teamMoving) nextShot = now;
      if (now + .5 < nextShot) { wake(); return; }
      if (team) { teamScale = team.scale; teamShift = team.shift; }
      const interval = 1000 / (team && !moving ? 30 : 60);
      teamMoving = !!moving;
      nextShot = (now - nextShot < interval ? nextShot : now) + interval;
    }
    const dt = last ? Math.min((now - last) / 1000, .25) : 0;
    last = now;
    if (!still) elapsed += dt;
    if (still && active) rig.play(null);
    const motionDelta = !shot && active && zoom < .88 ? 0 : dt;
    const pose = rig.pose(still ? 1 : motionDelta, still ? 0 : .023*sin(elapsed*2.1));
    if (active && !pose.action) {
      active = null;
      onStop?.();
    }
    const wink = eyes.update(elapsed, dt, lookX, lookY, tracking, still || (!!shot && !active)) ?? 0;
    const prev = model.rotation.y + head.rotation.y;
    yaw = still ? goal : damp(yaw, goal, 12, dt);
    // Turn the landing into view even when starting head-on.
    model.rotation.y = yaw + landingTurn*pose.drop;
    support.visible = pose.support > 0;
    support.scale.y = pose.support;
    support.position.set(3.97,2.99*pose.support-pose.height,.18);
    head.rotation.y = still ? 0 : damp(head.rotation.y, (pose.down ? landingSide : 1)*pose.turn + (1-pose.down)*(lookX * .3 + .064 * sin(elapsed * 1.3)), 9, dt);
    head.rotation.x = still ? 0 : damp(head.rotation.x, pose.nod + (1-pose.down)*lookY * .16 + .031 * sin(elapsed * 1.9), 5, dt);
    head.rotation.z = still ? 0 : pose.tilt + .026 * cos(elapsed * 1.52) + wink*.048;

    const angle = model.rotation.y + head.rotation.y;
    wind = damp(wind, strong ? .49 : .085, 4, dt);
    updateHair(elapsed, still ? 0 : dt, angle, dt ? clamp((angle - prev) / dt, -5, 5) : 0, wind, pose.lift);

    zoom = shot ? 1-shot.zoom : still ? Number(full) : damp(zoom, Number(full), 6, dt);
    const closeHeight = Math.max(7.05, 5.25 / aspect);
    const bodyHeight = Math.max(18.15 - (shot ? 0 : 5.2*pose.down), (11+7*pose.drop)/aspect);
    const pullBack = shot ? 0 : pose.zoomOut;
    const height = team ? bodyHeight / team.scale : lerp(closeHeight, bodyHeight, zoom) + 7.4*pullBack;
    // The approach shot starts above the section edge.
    model.position.y = shot ? pose.height/6.4 * (bodyHeight + 1) : pose.height;
    camera.position.y = team
      ? bodyHeight - 1 + (team.shift - .5)*height
      : lerp(15.65 - closeHeight / 2, bodyHeight/2 - 1 - (shot ? 0 : 1.63*pose.down), zoom) + 3.7*pullBack;
    camera.position.x = .99*pose.drop*sin(model.rotation.y);
    shadow.material.uniforms.strength.value = .4*zoom*(1-.82*pose.height/8);
    shadow.scale.x = 1 + .06*pose.height + .88*pose.drop;
    hair.geometry.instanceCount = Math.round(clamp(.55 * canvas.height / height, 28, 102));
    hair.update(elapsed);
    camera.top = height / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * aspect;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    shot?.onRender();
    // The pinned shot holds the last rendered pose between camera moves.
    if (!still && (!shot || active)) wake();
    else last = 0;
  }

  function wake() {
    if (visible && !frame && !document.hidden && (!shot || shot.enabled)) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    aspect = w / h;
    renderer.setPixelRatio(Math.min(2, Math.max(1.5, devicePixelRatio)));
    renderer.setSize(w, h, false);
    wake();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    wake();
  });
  observer.observe(canvas);
  document.addEventListener("visibilitychange", wake, { signal });
  reduced.addEventListener("change", wake, { signal });
  canvas.addEventListener("pointerdown", e => {
    if (e.button !== 0 || !e.isPrimary) return;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    startX = e.clientX;
    startY = e.clientY;
    tapping = true;
    tracking = false;
    startYaw = goal;
    lookX = lookY = 0;
  }, { signal });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerId === pointer) {
      if (Math.hypot(e.clientX - startX,e.clientY - startY) > 6) tapping = false;
      if (tapping) return;
      goal = startYaw + (e.clientX - startX) * Math.PI * 2 / canvas.clientWidth;
      wake();
    } else if (e.pointerType === "mouse") {
      tracking = true;
      lookX = e.offsetX * 2 / canvas.clientWidth - 1;
      const eyeY = .5 - (head.getWorldPosition(eyePosition).y - camera.position.y) / (camera.top * 2);
      lookY = clamp((e.offsetY / canvas.clientHeight - eyeY) * 2, -1, 1);
    }
  }, { signal });
  canvas.addEventListener("pointerup", e => {
    if (e.pointerId === pointer && tapping && !reduced.matches) eyes.wink(elapsed);
  }, { signal });
  canvas.addEventListener("lostpointercapture", () => { pointer = -1; }, { signal });
  canvas.addEventListener("pointerleave", () => { lookX = lookY = 0; tracking = false; }, { signal });
  canvas.addEventListener("keydown", e => {
    if ((e.key === " " || e.key === "Enter") && !reduced.matches) {
      e.preventDefault();
      if (!e.repeat) eyes.wink(elapsed);
      return;
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home") return;
    e.preventDefault();
    goal = e.key === "Home" ? 0 : goal + (e.key === "ArrowRight" ? 1 : -1) * Math.PI / 8;
    wake();
  }, { signal });
  resize();
  return {
    play(action) {
      if (action === "Fall") {
        const angle = Math.atan2(sin(goal), cos(goal));
        landingSide = angle < -.4 ? -1 : 1;
        landingTurn = landingSide*1.18 - angle;
      }
      if (shot) nextShot = last = 0;
      active = action;
      rig.play(action, shot && action === "Fall" ? .53 : 0);
      wake();
    },
    redraw: wake,
    frameBody(value) { full = value; wake(); },
    glasses(show) { eyes.glasses(show); wake(); },
    setWind(value) { strong = value; wake(); },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resizeObserver.disconnect();
      releaseScene();
    },
  };
}
