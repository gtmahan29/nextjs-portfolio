import * as THREE from "three";
import {CASE_VISIBILITY_EVENT, isCaseStudyOpen} from "./case-scene-visibility";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { C_PATH } from "./loader-art";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createHeroClouds } from "./hero-clouds";
import { createStartMotion, HERO } from "./hero-start-motion";
import { createPressImpact } from "./start-press-impact";
import { createSpring } from "./motion-curve";
import { play } from "./sfx";
import { prepareGlassPass, preparePrograms, yieldToMain } from "./scene-loading";
import { loadStudioLighting } from "./studio-lighting";
import { disposeSceneResources } from "./scene-resources";
import { getSceneQuality, scenePixelRatio } from "./scene-quality";

/** The cap stands this much taller out of its chassis (model units): a longer, deeper press. */
const RAISE = .32, CUT = 1.7, CAP_TRAVEL = .55 + RAISE;
/** The Codaine app tile (white C on ink) stacked above "Start" on the cap (model units, on its top face). */
const TILE = .8, TILE_RADIUS = .24, MARK_H = .48, MARK_X = -.0045, MARK_Z = -.242, TEXT_SHIFT_Z = .541;
/** The flight: how far up (screens) and back (units) the key goes, and how much of that the camera follows. */
const RISE = .34, DEPTH = 18, FOLLOW = .4, FOLLOW_LAG = .32;

function renderStudioLighting(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const cardCanvas=document.createElement("canvas"); cardCanvas.width=cardCanvas.height=128;
  const cardContext=cardCanvas.getContext("2d")!;
  const cardGradient=cardContext.createRadialGradient(64,64,12,64,64,64);
  cardGradient.addColorStop(0,"rgba(255,255,255,1)"); cardGradient.addColorStop(.55,"rgba(255,255,255,.7)"); cardGradient.addColorStop(1,"rgba(255,255,255,0)");
  cardContext.fillStyle=cardGradient; cardContext.fillRect(0,0,128,128);
  const cardTexture=new THREE.CanvasTexture(cardCanvas);
  // Long studio cards give the optical cap readable, moving reflections.
  for (const [x,y,z,w,h,power] of [[-4,5,-5,4,.7,8],[-5,3,3,.6,5,5],[4,3,-5,1,4,3]]) {
    const card=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:cardTexture,color:new THREE.Color(power,power,power),transparent:true,depthWrite:false,side:THREE.DoubleSide}));
    card.position.set(x,y,z); card.lookAt(0,1,0); room.add(card);
  }
  try {
    return pmrem.fromScene(room, .01);
  } finally {
    room.dispose();
    cardTexture.dispose();
    pmrem.dispose();
  }
}

export async function mountStartScene(host: HTMLDivElement, signal: AbortSignal, onReady: () => void, onError: (error: unknown) => void) {
  const quality = getSceneQuality();
  const lowPower = quality.tier === "low";
  const powerPreference = lowPower ? "low-power" : "default";
  const [sky, lighting, model] = await Promise.allSettled([
    createHeroClouds().then(clouds => {
      if (!signal.aborted) host.dataset.loadStage = "model";
      return clouds;
    }),
    loadStudioLighting("/holographic-start/studio-lighting.bin.gz", signal),
    fetch("/holographic-start/holographic-start.glb?v=continuous-glass-4", {signal}).then(response => {
      if (!response.ok) throw new Error(`Start model returned HTTP ${response.status}`);
      return response.arrayBuffer();
    }),
  ]);
  if (signal.aborted || sky.status === "rejected" || model.status === "rejected") {
    if (sky.status === "fulfilled") sky.value.dispose();
    if (lighting.status === "fulfilled") lighting.value?.dispose();
    signal.throwIfAborted();
    if (sky.status === "rejected") throw sky.reason;
    if (model.status === "rejected") throw model.reason;
  }
  if (sky.status !== "fulfilled" || model.status !== "fulfilled") return;
  const clouds = sky.value;
  const bakedLighting = lighting.status === "fulfilled" ? lighting.value : undefined;
  host.dataset.loadStage = "render";
  try { await yieldToMain(signal); } catch (error) { clouds.dispose(); bakedLighting?.dispose(); throw error; }
  let renderer: THREE.WebGLRenderer, cloudRenderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, alpha:true, powerPreference });
    try {
      cloudRenderer = new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference});
    } catch (error) {
      renderer.dispose(); renderer.forceContextLoss(); throw error;
    }
  } catch (error) {
    clouds.dispose(); bakedLighting?.dispose(); throw error;
  }
  renderer.autoClear=false;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = null;
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 100);
  let environment: THREE.DataTexture | THREE.WebGLRenderTarget;
  try {
    environment = bakedLighting ?? renderStudioLighting(renderer);
  } catch (error) {
    clouds.dispose();
    cloudRenderer.dispose();
    renderer.dispose();
    cloudRenderer.forceContextLoss();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw error;
  }
  scene.environment = environment instanceof THREE.Texture ? environment : environment.texture;
  const section=host.closest<HTMLElement>(".hero-start")!;
  const content=host.querySelector<HTMLElement>(".hero-start-next");
  const hit=section.querySelector<HTMLButtonElement>(".hero-start-hit");
  const motion=createStartMotion();
  const impact=createPressImpact();
  const activate=()=>motion.activate();section.addEventListener("hero-start-activate",activate);
  // Touch, mouse and keyboard all drive the same physical switch.
  let hoverOn=false;
  const onEnter=()=>{hoverOn=true;motion.hover(true);syncRendering();};
  const onLeave=()=>{hoverOn=false;motion.hover(false);motion.cancel();syncRendering();};
  const onDown=(event:PointerEvent)=>{if(event.button!==0)return;motion.down();syncRendering();};
  const onCancel=()=>{motion.cancel();syncRendering();};
  const onKeyDown=(event:KeyboardEvent)=>{if(event.repeat||(event.key!==" "&&event.key!=="Enter"))return;motion.down();syncRendering();};
  // Space anywhere on the opening screen presses the key, as the hint promises.
  let spaceHeld=false;
  const typing=(el:Element|null)=>!!el&&(el.matches("input,textarea,select,[contenteditable],button,a")||el.closest("[contenteditable]")!==null);
  const onPageKeyDown=(event:KeyboardEvent)=>{
    if(event.key!==" "||typing(document.activeElement)||section.getBoundingClientRect().top<-8||hit?.disabled)return;
    event.preventDefault();if(event.repeat||spaceHeld)return;
    spaceHeld=true;section.dataset.keyHeld="true";motion.down();syncRendering();
  };
  const onPageKeyUp=(event:KeyboardEvent)=>{
    if(event.key!==" "||!spaceHeld)return;
    spaceHeld=false;delete section.dataset.keyHeld;event.preventDefault();hit?.click();
  };
  const onBlur=()=>{if(spaceHeld){spaceHeld=false;delete section.dataset.keyHeld;}motion.hover(false);motion.cancel();syncRendering();};
  hit?.addEventListener("pointerenter",onEnter);hit?.addEventListener("pointerleave",onLeave);
  hit?.addEventListener("pointerdown",onDown);hit?.addEventListener("pointercancel",onCancel);hit?.addEventListener("keydown",onKeyDown);
  hit?.addEventListener("blur",onCancel);
  window.addEventListener("keydown",onPageKeyDown);window.addEventListener("keyup",onPageKeyUp);window.addEventListener("blur",onBlur);
  // The key arrives on the shared spring a moment after the sky opens; its edge light answers hover and impact.
  const glow=createSpring(0);let edgeMaterial:THREE.MeshStandardMaterial|undefined,lastCap="";
  const reviewValue=process.env.NODE_ENV!=="production"?new URLSearchParams(location.search).get("heroReview"):null;
  const review=reviewValue!==null&&Number.isFinite(Number(reviewValue));
  let heroTop = 0, height = 0;
  const readUnits=()=>review?Math.max(0,Math.min(8.5,Number(reviewValue))):Math.max(0,(scrollY-heroTop)/Math.max(1,height));
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8b4d6, .65));
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(-3, 8, 4);
  const shadowSize = lowPower ? quality.shadows : 1024;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.camera.left = -5; key.shadow.camera.right = 5;
  key.shadow.camera.top = 5; key.shadow.camera.bottom = -5;
  key.shadow.bias = -.001; key.shadow.normalBias = .025; key.shadow.radius = 5;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd2eaff, .8); fill.position.set(5, 4, -4); scene.add(fill);
  const flight=new THREE.Group();flight.position.set(0,.65,0);scene.add(flight);
  const pivot = new THREE.Group();pivot.position.set(0,-.65,0);flight.add(pivot);
  const flightPath=new THREE.CubicBezierCurve3(new THREE.Vector3(),new THREE.Vector3(0,-.18,-.5),new THREE.Vector3(0,1.6,-3.6),new THREE.Vector3(0,1.45,-3.8));
  const cameraSpace=new THREE.Vector3(),faceCamera=new THREE.Quaternion(),tumble=new THREE.Quaternion();
  const tumbleEuler=new THREE.Euler();
  const topFacing=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  let viewportHeight=7,modelReady=false,camDist=12;
  const camBase=new THREE.Vector3(),camFollow=new THREE.Vector3(),followGoal=new THREE.Vector3(),camOffset=new THREE.Vector3(),FLIGHT_BASE=new THREE.Vector3(0,.65,0);
  let lastLift=0;
  const squash=createSpring(0);let lastBow=0;
  pivot.scale.setScalar(.64);
  const press = new THREE.Group(); pivot.add(press);
  cloudRenderer.domElement.className="hero-start-cloud-canvas";
  cloudRenderer.domElement.setAttribute("aria-hidden","true");
  renderer.domElement.className="hero-start-product-canvas";
  renderer.domElement.setAttribute("aria-hidden","true");
  host.appendChild(cloudRenderer.domElement);
  let cloudDirty=true, lastCloudTime=-Infinity, cloudScroll=0,cloudCoverage=1,cloudArrival=0,whiteout=0;
  const renderHero=(time: number, drawProduct: boolean)=>{
    if (cloudDirty || (!reduced && cloudCoverage>.001 && time-lastCloudTime>=1000/(lowPower ? 12 : 20))) {
      clouds.update(time/1000,reduced,cloudScroll,cloudCoverage,cloudArrival,whiteout);
      clouds.useForeground(cloudArrival>0);
      cloudRenderer.render(clouds.scene,clouds.camera);
      cloudDirty=false; lastCloudTime=time;
    }
    if (!drawProduct) return;
    renderer.clear();renderer.render(scene,camera);
    if(cloudArrival>0){renderer.clearDepth();renderer.render(clouds.foregroundScene,clouds.camera);}
  };
  let alive = true, frame = 0, visible = true, targetX = 0, targetY = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let productDirty = true;
  let lastWidth = 0, lastHeight = 0, lastDpr = 0;
  const resize = () => {
    if (lowPower && !visible) return;
    const width = host.clientWidth;
    height = host.clientHeight;
    heroTop = section.getBoundingClientRect().top + scrollY;
    const dpr = devicePixelRatio;
    if (!width || !height || (width === lastWidth && height === lastHeight && dpr === lastDpr)) return;
    lastWidth = width; lastHeight = height; lastDpr = dpr;
    // Keep the drawing buffer sized independently of CSS layout.
    const productScale = scenePixelRatio(quality, width, height, dpr);
    const cloudScale = Math.min(lowPower ? .72 : 1.25, Math.sqrt((lowPower ? 520_000 : 1_800_000) / (width * height)));
    renderer.setDrawingBufferSize(width, height, productScale);
    cloudRenderer.setDrawingBufferSize(width, height, cloudScale);
    cloudDirty=true;
    productDirty=true;
    camera.aspect=width/height;
    const distance = camera.aspect < 1 ? 12.5 / camera.aspect ** .35 : 11.8;
    camera.position.set(distance*.57,distance*.64,distance*.68);
    camera.lookAt(0,.72,0); camera.updateProjectionMatrix();camBase.copy(camera.position);
    camera.position.add(camOffset.copy(camFollow).applyQuaternion(camera.quaternion));camera.updateMatrixWorld(true);
    camDist=camBase.distanceTo(new THREE.Vector3(0,.72,0));
    viewportHeight=2*camDist*Math.tan(THREE.MathUtils.degToRad(16));
    // Up into the sky and far back into it: the key shrinks as it goes, easing in and out.
    flightPath.v2.set(0,viewportHeight*RISE,-DEPTH*.8);flightPath.v3.set(0,viewportHeight*RISE*.94,-DEPTH);
    faceCamera.copy(camera.quaternion).multiply(topFacing);
    clouds.resize(camera.aspect);
  };
  const observer = new ResizeObserver(resize); observer.observe(host); resize();
  const syncRendering=()=>{
    cancelAnimationFrame(frame); frame=0;
    if(alive && modelReady && visible && !document.hidden && !isCaseStudyOpen()) frame=requestAnimationFrame(animate);
  };
  const visibility = new IntersectionObserver(([entry]) => {
    const wasVisible = visible;
    visible = entry.isIntersecting;
    if (lowPower && visible !== wasVisible) {
      if (visible) resize();
      else {
        lastWidth = 0;
        renderer.setSize(1,1,false);
        cloudRenderer.setSize(1,1,false);
      }
    }
    syncRendering();
  });
  visibility.observe(host);
  document.addEventListener("visibilitychange",syncRendering);
  window.addEventListener(CASE_VISIBILITY_EVENT,syncRendering);
  const move = (event: PointerEvent) => {
    const rect=host.getBoundingClientRect();
    targetY=((event.clientX-rect.left)/rect.width-.5)*.12;
    targetX=((event.clientY-rect.top)/rect.height-.5)*.045;
  };
  const leave = () => { targetX=targetY=0; };
  host.parentElement?.addEventListener("pointermove",move);
  host.parentElement?.addEventListener("pointerleave",leave);
  window.addEventListener("scroll",syncRendering,{passive:true});
  let lastMotion=performance.now(),lastUnits=-1;
  let storyWasVisible = false;
  let interactive: boolean | undefined;
  let hitHidden: boolean | undefined;
  let firstFrameCheck = 0;
  let firstFrameSubmitted = false;
  let firstFrameFence: WebGLSync | null = null;
  const gl2 = renderer.capabilities.isWebGL2 ? renderer.getContext() as WebGL2RenderingContext : null;
  const confirmFirstFrame = () => {
    if (!alive || !visible || document.hidden || !firstFrameSubmitted) return;
    if (firstFrameFence && gl2) {
      const status = gl2.clientWaitSync(firstFrameFence, 0, 0);
      if (status === gl2.TIMEOUT_EXPIRED) {
        firstFrameCheck = requestAnimationFrame(() => { firstFrameCheck = 0; confirmFirstFrame(); });
        return;
      }
      gl2.deleteSync(firstFrameFence);
      firstFrameFence = null;
      if (status === gl2.WAIT_FAILED) {
        dispose();
        onError(new Error("The first hero frame could not finish rendering"));
        return;
      }
    }
    renderer.domElement.dataset.modelReady = "true";
    productDirty = true;
    onReady();
  };
  let lastRender=0, sampleStart=performance.now(), sampleFrames=0, sampleCost=0;
  const setHeroData = (element: HTMLElement, key: string, value: string) => {
    if (element.dataset[key] !== value) element.dataset[key] = value;
  };
  const animate = (time:number) => {
    if (!alive) return;
    frame=0;
    if (!visible || document.hidden || isCaseStudyOpen()) return;
    frame=requestAnimationFrame(animate);
    const dt=Math.min(.25,Math.max(0,(time-lastMotion)/1000));lastMotion=time;
    const state=motion.update(readUnits(),dt,modelReady,reduced,review);
    for(const event of motion.drain()){
      play(event==="down"?"key_down":event==="contact"?"key_thock":"key_up");
      // Bottom-out: the whole unit squashes and bows a hair toward you, on the shared spring.
      if(event==="contact"&&!reduced)squash.kick(3.2);
    }
    // The launch has one sound: air, as the key leaves its mount.
    // Launch: one whoosh, and the key stretches along its path for a moment (the squash spring, reversed).
    if(state.real&&lastLift<=.02&&state.lift>.02){play("key_whoosh");if(!reduced)squash.kick(-2.6);}
    lastLift=state.lift;
    const hovered=hoverOn||state.mode==="held";
    const springsMoving = reduced ? false : glow.step(hovered ? 1 : 0, dt);
    if (reduced) glow.snap(hovered ? 1 : 0);
    const storyVisible=state.contentOpacity>.005||(state.units>=HERO.story&&state.units<=HERO.storyEnd);
    if (storyVisible || storyWasVisible) {
      section.dispatchEvent(new CustomEvent("hero-story-frame",{detail:{units:state.units,visible:storyVisible,contentOpacity:state.contentOpacity,reduced}}));
    }
    const pressHeight=.10-CAP_TRAVEL*state.cap;
    // The camera chases the key at a fraction of its travel, a beat behind: the key outruns it.
    flightPath.getPoint(state.lift,cameraSpace);
    followGoal.copy(cameraSpace).multiplyScalar(FOLLOW);
    if(reduced||review)camFollow.copy(followGoal);else camFollow.lerp(followGoal,1-Math.exp(-dt/FOLLOW_LAG));
    if(camFollow.distanceToSquared(followGoal)<1e-8)camFollow.copy(followGoal);
    const cameraMoving=!camFollow.equals(followGoal);
    const moving=cameraMoving||springsMoving||state.active||Math.abs(state.units-lastUnits)>.0001||Math.abs(pivot.rotation.x-targetX*(1-state.lift))+Math.abs(pivot.rotation.y-targetY*(1-state.lift))>.001;
    if(!moving&&!productDirty&&!cloudDirty&&!flight.visible&&cloudCoverage<.001&&state.contentOpacity===1&&content?.style.opacity==="1")return;
    const interval=1000/quality.fps;
    if(time-lastRender < interval-1 || (reduced&&!moving&&!cloudDirty&&!productDirty)) return;
    lastRender=time-(time-lastRender)%interval;
    const start=performance.now();
    lastUnits=state.units;
    const pointerGain=reduced?0:1-state.lift;
    const follow=1-Math.exp(-dt/.10);
    pivot.rotation.y=THREE.MathUtils.lerp(pivot.rotation.y,targetY*pointerGain,follow);
    pivot.rotation.x=THREE.MathUtils.lerp(pivot.rotation.x,targetX*pointerGain,follow);
    pivot.rotation.z=0;
    // The further back the key is, the further it has to fall to leave the frame.
    const depthScale=(camDist-(cameraSpace.z-camFollow.z))/camDist;
    cameraSpace.y-=viewportHeight*1.20*state.drop*depthScale+state.impulse;
    cameraSpace.z+=.60*state.drop;
    cameraSpace.applyQuaternion(camera.quaternion);
    flight.position.copy(cameraSpace).add(FLIGHT_BASE);
    camera.position.copy(camBase).add(camOffset.copy(camFollow).applyQuaternion(camera.quaternion));
    flight.quaternion.identity().slerp(faceCamera,state.lift);
    const turn=reduced?state.drop*.16:state.fallTime;
    tumble.setFromEuler(tumbleEuler.set(1.25*turn,-.46*turn,.10*turn));
    flight.quaternion.multiply(tumble);
    // The object remains opaque all the way beyond the lower viewport edge.
    flight.visible=state.drop<1;
    press.position.y=pressHeight;

    if(reduced)squash.snap(0);else squash.step(0,dt);
    const sq=squash.value,base=.64;
    pivot.scale.set(base*(1+.035*sq),base*(1-.07*sq),base*(1+.035*sq));
    // The bow is an offset on top of the pointer tilt: last frame's is removed before this one's is added.
    const bow=.05*sq;pivot.rotation.x+=bow-lastBow;lastBow=bow;
    if(edgeMaterial){const flash=state.impact>=0?(1-state.impact)**2:0;edgeMaterial.emissiveIntensity=2.2+1.5*Math.max(0,glow.value)+3*flash;}
    impact.update(state.impact,reduced);
    const capText=Math.max(0,state.cap).toFixed(3);if(capText!==lastCap){lastCap=capText;section.style.setProperty("--cap",capText);}
    if (storyWasVisible !== storyVisible) {
      if (content) {
        content.style.opacity = "1";
        content.style.visibility = storyVisible ? "visible" : "hidden";
        content.setAttribute("aria-hidden", String(!storyVisible));
      }
      storyWasVisible = storyVisible;
    }
    const hideHit = state.units > .25;
    if (hit && (interactive !== state.interactive || hitHidden !== hideHit)) {
      interactive = state.interactive;
      hitHidden = hideHit;
      hit.disabled = !interactive;
      hit.style.pointerEvents = interactive ? "auto" : "none";
      hit.setAttribute("aria-hidden", String(hideHit));
    }
    if(Math.abs(cloudScroll-state.lift*.18)+Math.abs(cloudCoverage-state.cloudCoverage)+Math.abs(cloudArrival-state.cloudArrival)+Math.abs(whiteout-state.whiteout)>.0001){
      cloudScroll=state.lift*.18;cloudCoverage=state.cloudCoverage;cloudArrival=state.cloudArrival;whiteout=state.whiteout;cloudDirty=true;
    }
    setHeroData(section, "heroStage", state.stage);
    setHeroData(section, "heroTimeline", state.units.toFixed(3));
    setHeroData(section, "capState", state.mode);
    setHeroData(renderer.domElement, "pressProgress", state.cap.toFixed(3));
    setHeroData(renderer.domElement, "flightLift", state.lift.toFixed(3));
    setHeroData(renderer.domElement, "flightDrop", state.drop.toFixed(3));
    setHeroData(cloudRenderer.domElement, "cloudCoverage", cloudCoverage.toFixed(3));
    const drawProduct = productDirty || moving || Math.abs(sq) > .001 || cloudArrival > 0 || state.impact >= 0;
    try {
      renderHero(time, drawProduct);
      if (drawProduct && !firstFrameSubmitted) {
        if (firstFrameFence) gl2?.deleteSync(firstFrameFence);
        firstFrameSubmitted = true;
        // The GLB and shaders can be ready while the first full draw is still queued on the GPU.
        firstFrameFence = gl2?.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
        gl2?.flush();
      }
      productDirty = false;
      if (!renderer.domElement.dataset.modelReady && !firstFrameCheck) {
        firstFrameCheck = requestAnimationFrame(() => {
          firstFrameCheck = requestAnimationFrame(() => {
            firstFrameCheck = 0;
            confirmFirstFrame();
          });
        });
      }
    } catch (error) {
      dispose();
      onError(error);
      return;
    }
    sampleFrames++; sampleCost+=performance.now()-start;
    if(time-sampleStart>=2000){
      renderer.domElement.dataset.renderFps=(sampleFrames*1000/(time-sampleStart)).toFixed(1);
      renderer.domElement.dataset.renderCpuMs=(sampleCost/sampleFrames).toFixed(2);
      renderer.domElement.dataset.drawCalls=String(renderer.info.render.calls);
      sampleStart=time;sampleFrames=sampleCost=0;
    }
  };
  const dispose = () => {
    if (!alive) return;
    signal.removeEventListener("abort", dispose);
    cancelAnimationFrame(firstFrameCheck);
    if (firstFrameFence) gl2?.deleteSync(firstFrameFence);
    if (hit) { hit.disabled = false; hit.style.removeProperty("pointer-events"); hit.removeAttribute("aria-hidden"); }
    if (content) { content.style.removeProperty("opacity"); content.style.removeProperty("visibility"); content.setAttribute("aria-hidden", "true"); }
    alive=false;impact.dispose();section.removeEventListener("hero-start-activate",activate);
    hit?.removeEventListener("pointerenter",onEnter);hit?.removeEventListener("pointerleave",onLeave);
    hit?.removeEventListener("pointerdown",onDown);hit?.removeEventListener("pointercancel",onCancel);hit?.removeEventListener("keydown",onKeyDown);hit?.removeEventListener("blur",onCancel);
    window.removeEventListener("keydown",onPageKeyDown);window.removeEventListener("keyup",onPageKeyUp);window.removeEventListener("blur",onBlur);window.removeEventListener("scroll",syncRendering);cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect();
    document.removeEventListener("visibilitychange",syncRendering);
    window.removeEventListener(CASE_VISIBILITY_EVENT,syncRendering);
    host.parentElement?.removeEventListener("pointermove",move); host.parentElement?.removeEventListener("pointerleave",leave);
    const textures=new Set<THREE.Texture>();
    scene.traverse(object => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); for (const mat of Array.isArray(object.material)?object.material:[object.material]) { for(const value of Object.values(mat)) if(value instanceof THREE.Texture) textures.add(value); mat.dispose(); } } });
    textures.forEach(texture=>texture.dispose());
    // Both canvases are ours and leave the page: drop their contexts now, not at garbage collection.
    clouds.dispose(); environment.dispose(); cloudRenderer.dispose(); renderer.dispose();
    cloudRenderer.forceContextLoss(); renderer.forceContextLoss(); cloudRenderer.domElement.remove(); renderer.domElement.remove();
  };
  signal.addEventListener("abort", dispose, {once:true});
  syncRendering();
  try {
    const gltf = await new GLTFLoader().parseAsync(model.value, "/holographic-start/");
    if (signal.aborted) { disposeSceneResources(gltf.scene); signal.throwIfAborted(); }
    gltf.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow=true; object.receiveShadow=true;
      for (const mat of Array.isArray(object.material)?object.material:[object.material]) {
        if (mat instanceof THREE.MeshStandardMaterial) mat.envMapIntensity=.8;
        const materialName=mat.name.replaceAll("_"," ").replace(/\.\d+$/, "");
        if (mat instanceof THREE.MeshStandardMaterial && materialName==="Obsidian socket") mat.color.setHex(0x080a18);
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName==="Holographic glass") {
          mat.transmission=.2; mat.thickness=.55; mat.ior=1.52;
          mat.iridescence=.28; mat.iridescenceIOR=1.35; mat.iridescenceThicknessRange=[180,420];
          mat.clearcoat=1; mat.clearcoatRoughness=.035; mat.roughness=.075; mat.metalness=.18;
          mat.envMapIntensity=1.2; mat.emissiveIntensity=.035;
        }
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName.startsWith("Optical ")) {
          const wall=materialName==="Optical spectral walls";
          mat.transmission=wall?.40:.08; mat.thickness=wall?.42:.65; mat.ior=1.48;
          mat.iridescence=wall?.5:.28; mat.iridescenceIOR=1.3; mat.iridescenceThicknessRange=[220,440];
          mat.clearcoat=1; mat.clearcoatRoughness=wall?.035:.065; mat.roughness=wall?.06:.09;
          mat.envMapIntensity=1.35; mat.emissiveIntensity=.25;
        }
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName==="Optical blue crown") {
          mat.transmission=.16; mat.metalness=0; mat.roughness=.055;
          mat.clearcoat=1; mat.clearcoatRoughness=.025; mat.envMapIntensity=.85;
          mat.iridescence=.4; mat.dispersion=0; mat.thickness=.35; mat.emissiveIntensity=.04;
        }
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName==="Smooth spectral glass") {
          mat.transmission=.48; mat.thickness=.35; mat.ior=1.46;
          mat.dispersion=0; mat.iridescence=.45; mat.iridescenceThicknessRange=[180,400];
          mat.metalness=0; mat.roughness=.045; mat.clearcoat=1; mat.clearcoatRoughness=.025;
          mat.envMapIntensity=1.1;
        }
        if (materialName==="Optical lettering") {
          // Keep the inscription out of the glass transmission capture to avoid a second refracted copy.
          mat.transparent=true; mat.opacity=1; object.renderOrder=10;
        }
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName==="Clear dispersive crystal") {
          mat.color.setHex(0xf5fcff); mat.transmission=1; mat.thickness=.56;
          mat.ior=1.52; mat.roughness=.025; mat.metalness=0;
          mat.dispersion=.75;
          mat.iridescence=.7; mat.iridescenceIOR=1.3; mat.iridescenceThicknessRange=[260,580];
          mat.clearcoat=1; mat.clearcoatRoughness=.02; mat.envMapIntensity=1;
          mat.attenuationColor.setHex(0xc8f4ff); mat.attenuationDistance=2.4;
        }
        if (mat instanceof THREE.MeshPhysicalMaterial && materialName==="Pearl titanium") {
          mat.metalness=.32; mat.roughness=.2; mat.clearcoat=1; mat.clearcoatRoughness=.07;
        }
      }
      const objectName=object.name.replaceAll("_"," ").replace(/\.\d+$/, "");
      if (objectName==="Cyan lower optical edge" && !Array.isArray(object.material) && object.material instanceof THREE.MeshStandardMaterial) {
        const edge=object.material.clone(); edge.map=null; edge.emissiveMap=null;
        edge.color.setHex(0x72eeff); edge.emissive.setHex(0x28dbff); edge.emissiveIntensity=2.2;
        object.material=edge;edgeMaterial=edge;
      }
    });
    pivot.add(gltf.scene);
    const initialPress=press.position.y;
    press.position.y=0;
    scene.updateMatrixWorld(true);
    const moving: THREE.Object3D[] = [];
    gltf.scene.traverse(object => {
      const name=object.name.replaceAll("_"," ").replace(/\.\d+$/, "");
      if (["Glass button","Glass upper specular edge","Cyan lower optical edge","Start inscription","Optical inner core"].includes(name)) moving.push(object);
    });
    moving.forEach(object=>press.attach(object));
    // A taller cap: everything above the middle of its walls moves up, so the walls grow and the
    // bevels and the face keep their shape.
    press.updateMatrixWorld(true);
    const vertex=new THREE.Vector3(),toPress=new THREE.Matrix4(),fromPress=new THREE.Matrix4();
    press.traverse(object=>{
      if(!(object instanceof THREE.Mesh))return;
      toPress.copy(press.matrixWorld).invert().multiply(object.matrixWorld);fromPress.copy(toPress).invert();
      const position=object.geometry.attributes.position as THREE.BufferAttribute;
      for(let i=0;i<position.count;i++){
        vertex.fromBufferAttribute(position,i).applyMatrix4(toPress);
        if(vertex.y>CUT){vertex.y+=RAISE;vertex.applyMatrix4(fromPress);position.setXYZ(i,vertex.x,vertex.y,vertex.z);}
      }
      position.needsUpdate=true;object.geometry.computeBoundingBox();object.geometry.computeBoundingSphere();
    });
    // The brand beside the word: the Codaine app tile, its C in the cap's own lettering material.
    const inscription=press.getObjectByName("Start_inscription")??press.getObjectByName("Start inscription");
    if(inscription instanceof THREE.Mesh&&!Array.isArray(inscription.material)){
      const face=inscription.position.y+RAISE;
      const flat=(geometry:THREE.BufferGeometry)=>geometry.rotateX(Math.PI/2);
      const outline=new THREE.Shape(),h=TILE/2,r=TILE_RADIUS;
      outline.moveTo(-h+r,-h);outline.lineTo(h-r,-h);outline.quadraticCurveTo(h,-h,h,-h+r);outline.lineTo(h,h-r);outline.quadraticCurveTo(h,h,h-r,h);
      outline.lineTo(-h+r,h);outline.quadraticCurveTo(-h,h,-h,h-r);outline.lineTo(-h,-h+r);outline.quadraticCurveTo(-h,-h,-h+r,-h);
      // Kept out of the glass transmission capture, like the lettering, so it is not refracted twice.
      const tileMaterial=new THREE.MeshPhysicalMaterial({color:0x120b22,roughness:.42,metalness:0,clearcoat:.35,clearcoatRoughness:.2,envMapIntensity:.3,side:THREE.DoubleSide,transparent:true,opacity:1});
      const tile=new THREE.Mesh(flat(new THREE.ShapeGeometry(outline,8)),tileMaterial);
      tile.name="Codaine tile";tile.renderOrder=10;tile.position.set(MARK_X,face+.0006,MARK_Z);
      const shapes=new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${C_PATH}"/></svg>`).paths.flatMap(path=>SVGLoader.createShapes(path));
      const markGeometry=new THREE.ShapeGeometry(shapes,10),k=MARK_H/366;
      markGeometry.translate(-148.5,-198,0);markGeometry.scale(k,k,1);flat(markGeometry);
      const markMaterial=inscription.material.clone();markMaterial.side=THREE.DoubleSide;
      markMaterial.polygonOffset=true;markMaterial.polygonOffsetFactor=-2;markMaterial.polygonOffsetUnits=-2;
      const mark=new THREE.Mesh(markGeometry,markMaterial);
      mark.name="Codaine mark";mark.renderOrder=11;mark.position.set(MARK_X,face+.0012,MARK_Z);
      inscription.position.z+=TEXT_SHIFT_Z;
      press.add(tile,mark);
    }
    // The press ripples out over the still surface the key stands on (its foundation, in the world).
    impact.bind(scene,2.325*.64,0);
    press.position.y=initialPress;
    await yieldToMain(signal);
    // Three polls material programs until compilation settles. Keep them alive during route changes.
    signal.removeEventListener("abort", dispose);
    await cloudRenderer.compileAsync(clouds.scene, clouds.camera);
    await yieldToMain(signal);
    await prepareGlassPass(THREE, renderer, scene, camera, signal);
    await renderer.compileAsync(scene, camera);
    // The front clouds use the product context only after the key takes off.
    await renderer.compileAsync(clouds.foregroundScene, clouds.camera);
    await preparePrograms(cloudRenderer, signal);
    await preparePrograms(renderer, signal);
    signal.throwIfAborted();
    signal.addEventListener("abort", dispose, {once:true});
    modelReady = true;
    cloudDirty = true;
    syncRendering();
  } catch (error) { dispose(); throw error; }
}



