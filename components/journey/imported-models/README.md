The final Journey stations use the capacity field and launch world scenes, built from `design/journey/capacity-field.blend` and `design/journey/launch-world.blend`. Their rigs are `components/journey/capacity-field.ts` and `components/journey/launch-world.ts`; both models load ahead of their station, warm shaders before mounting, share Journey lighting, and dispose their resources on unmount.

The generated Sora model and the snowy house are not mounted in the application.

The application has no runtime or build dependency on the donor folders 3d-models and 3d-model-3. They can be removed. scripts/import-phase-models.mjs is a one-time migration utility and needs the donor sources only if deliberately rerun; it is not part of npm build.

When editing either model, retain the named pivots when exporting the equipment collection from Blender. Compress the GLB with `compressSceneAsset(glb, { quantize: false })` from `scripts/scene-asset-codec.mjs` to preserve the node transforms.

Development-only `?journeyPerf=1` publishes rolling CPU render-work percentiles and draw/triangle counts on the journey canvas's `data-journey-perf` attribute. Counts include shadow/reflection passes; averages account for their throttled refresh. These are not GPU timings or Lighthouse scores. The profiling path and old global camera debug object are absent from normal rendering.
