import {
  CubeUVReflectionMapping,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from "three";

// Three.js r165 PMREM atlas for a 256 px cube face. The asset preserves the
// original linear RGBA half-floats, with row deltas and byte planes for gzip.
const WIDTH = 768;
const HEIGHT = 1024;
const PIXELS = WIDTH * HEIGHT;

export async function loadStudioLighting(url: string, signal: AbortSignal) {
  if (typeof DecompressionStream === "undefined") return undefined;
  try {
    const response = await fetch(url, {signal});
    if (!response.ok || !response.body) return undefined;
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    if (bytes.length !== PIXELS * 8) return undefined;
    signal.throwIfAborted();

    const pixels = new Uint16Array(PIXELS * 4);
    for (let channel = 0; channel < 4; channel++) {
      const low = channel * PIXELS * 2;
      const high = low + PIXELS;
      for (let y = 0; y < HEIGHT; y++) {
        let value = 0;
        const row = y * WIDTH;
        for (let x = 0; x < WIDTH; x++) {
          const index = row + x;
          value = (value + bytes[low + index] + (bytes[high + index] << 8)) & 0xffff;
          pixels[index * 4 + channel] = value;
        }
      }
    }
    const texture = new DataTexture(pixels, WIDTH, HEIGHT, RGBAFormat, HalfFloatType);
    texture.mapping = CubeUVReflectionMapping;
    texture.colorSpace = LinearSRGBColorSpace;
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Using live studio lighting", error);
    return undefined;
  }
}
