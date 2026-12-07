export type SceneCleanup = () => void;
/** Yield between setup batches without adding a 32ms penalty for every texture
 * while the visitor scrolls. Input remains free to run between browser tasks. */
export async function yieldToMain(signal?:AbortSignal):Promise<void> {
  signal?.throwIfAborted();
  const scheduler=(globalThis as typeof globalThis & {scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  if(scheduler?.yield)await scheduler.yield();
  else await new Promise<void>(resolve=>setTimeout(resolve,0));
  signal?.throwIfAborted();
}
/** Glass captures opaque surfaces and the backs of double-sided glass into
 * a linear target. Three's default compile pass only prepares display shaders. */
export async function prepareGlassPass(
  three: typeof import("three"), renderer: import("three").WebGLRenderer,
  scene: import("three").Scene, camera: import("three").Camera, signal: AbortSignal,
) {
  const batch = new three.Scene();
  const backs = new Set<import("three").Material>();
  let hasGlass = false;
  scene.traverse(object => {
    if (!(object instanceof three.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const captured = materials.filter(material => {
      if (material.transmission > 0) {
        hasGlass = true;
        if (material.side !== three.DoubleSide) return false;
        backs.add(material);
        return true;
      }
      return !material.transparent;
    });
    if (captured.length) {
      const mesh = object.clone(false);
      mesh.material = captured;
      batch.add(mesh);
    }
  });
  if (!hasGlass) return;
  await yieldToMain(signal);
  const target = new three.WebGLRenderTarget(1, 1);
  const previous = renderer.getRenderTarget();
  try {
    backs.forEach(material => { material.side = three.BackSide; });
    renderer.setRenderTarget(target);
    await renderer.compileAsync(batch, camera, scene);
  } finally {
    backs.forEach(material => { material.side = three.DoubleSide; });
    renderer.setRenderTarget(previous);
    target.dispose();
  }
}

/** Three defers uniform discovery until first use. Resolve it before any
 * expensive draws, so each query cannot stall behind the previous mesh. */
export async function preparePrograms(renderer: import("three").WebGLRenderer, signal: AbortSignal) {
  for (const program of renderer.info.programs ?? []) {
    await yieldToMain(signal);
    program.getUniforms();
  }
}

/** Serialize expensive setup so two WebGL scenes never compile simultaneously. */
let setupQueue:Promise<unknown>=Promise.resolve();
export function queueSceneSetup<T>(signal:AbortSignal,setup:()=>Promise<T>):Promise<T> {
  const next=setupQueue.catch(()=>{}).then(async()=>{await yieldToMain(signal);return setup();});
  setupQueue=next.catch(()=>{});return next;
}
export class SceneScope {
  private cleanups:SceneCleanup[]=[];
  private disposed=false;
  private compiling=0;
  private disposalRequested=false;
  constructor(private signal:AbortSignal){if(signal.aborted)this.dispose();else signal.addEventListener("abort",this.dispose,{once:true});}
  defer(cleanup:SceneCleanup){if(this.disposed)cleanup();else this.cleanups.push(cleanup);}
  /** Three polls material programs until shader compilation settles, even after navigation. */
  async compile(prepare: () => Promise<unknown>) {
    this.signal.throwIfAborted();
    this.compiling++;
    try {
      await prepare();
      this.signal.throwIfAborted();
    } finally {
      this.compiling--;
      if (this.disposalRequested) this.dispose();
    }
  }
  dispose=()=>{
    if (this.disposed) return;
    if (this.compiling) { this.disposalRequested = true; return; }
    this.disposed = true;
    this.signal.removeEventListener("abort",this.dispose);
    for(const cleanup of this.cleanups.reverse())try{cleanup();}catch(error){console.warn("Scene cleanup failed",error);}
    this.cleanups=[];
  };
}
