import {
  CanvasTexture,
  LinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";

/**
 * Stripe Press 벽 — 뭉개 얼룩(저·중주파) 없이
 * 고운 픽셀 그레인만. 진폭은 MSAA 후에도 화면에 남게.
 */

function hash2(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 982451653;
  n = (n ^ (n >>> 13)) * 1274126177;
  n ^= n >>> 16;
  return (n & 0x7fffffff) / 0x7fffffff;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

export type WallTextureOpts = {
  baseHex: string;
  strength?: number;
  size?: number;
  anisotropy?: number;
};

export function makeWallTexture(opts: WallTextureOpts): Texture {
  const size = opts.size ?? 256;
  const strength = opts.strength ?? 0.7;
  const base = hexToRgb(opts.baseHex);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // 3D 벽은 아주 약하게 — 고운 결의 주역은 CSS 오버레이
  const amp = 6 * strength;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const n =
        (hash2(x, y, 17) - 0.5) * 0.72 +
        (hash2(x + 29, y + 3, 53) - 0.5) * 0.18 +
        (hash2(x * 2 + 1, y * 3 + 5, 97) - 0.5) * 0.1;

      const dL = n * amp;
      const dG = (hash2(x, y, 101) - 0.5) * amp * 0.3;
      const dB = (hash2(x, y, 131) - 0.5) * amp * 0.25;
      const dR = (hash2(x, y, 163) - 0.5) * amp * 0.2;

      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, base.r + dL + dR));
      data[i + 1] = Math.max(0, Math.min(255, base.g + dL + dG + amp * 0.06));
      data[i + 2] = Math.max(0, Math.min(255, base.b + dL + dB - amp * 0.1));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  // 촘촘히 — 화면에서 고운 입자. Linear로 블록 픽셀 느낌 제거
  tex.repeat.set(22, 11);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = Math.max(1, opts.anisotropy ?? 4);
  tex.needsUpdate = true;
  return tex;
}
