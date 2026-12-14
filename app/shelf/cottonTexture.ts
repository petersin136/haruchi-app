import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";

/**
 * 고운 북클로스 / 미세 가죽 결.
 * 자잘한 기공만 — 굵은 사피아노 격자 금지.
 */
export function makeCottonMaps(
  size = 512,
  anisotropy = 1,
): { color: Texture; normal: Texture; roughness: Texture } {
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cg = colorCanvas.getContext("2d", { willReadFrequently: true })!;
  const img = cg.createImageData(size, size);

  const normalCanvas = document.createElement("canvas");
  normalCanvas.width = size;
  normalCanvas.height = size;
  const ng = normalCanvas.getContext("2d", { willReadFrequently: true })!;
  const nimg = ng.createImageData(size, size);

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rg = roughCanvas.getContext("2d", { willReadFrequently: true })!;
  const rimg = rg.createImageData(size, size);

  // 더 가는 셀 — 자잘한 입자만
  const cell = 1.0;
  const skew = 0.1;

  const heightAt = (x: number, y: number): number => {
    const xs = x + y * skew;
    const ys = y - x * skew * 0.3;
    const cx = Math.floor(xs / cell);
    const cy = Math.floor(ys / cell);
    const u = (((xs % cell) + cell) % cell) / cell;
    const v = (((ys % cell) + cell) % cell) / cell;

    const jx = (hash2(cx, cy) - 0.5) * 0.08;
    const jy = (hash2(cx + 3, cy + 7) - 0.5) * 0.08;
    const du = u - 0.5 - jx;
    const dv = v - 0.5 - jy;
    const ax = Math.abs(du) * 2.15;
    const ay = Math.abs(dv) * 2.15;
    const soft = Math.max(0, 1 - Math.max(ax, ay));
    const bump = soft * soft * (3 - 2 * soft);

    // 기공·섬유 위주 (격자감 약하게)
    const pore =
      hash2(x, y) * 0.4 +
      hash2(Math.floor(x * 0.55), Math.floor(y * 0.55)) * 0.35 +
      hash2(x + 17, y * 3) * 0.25;

    return bump * 0.35 + pore * 0.55 + 0.22;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const h = Math.max(0, Math.min(1, heightAt(x, y)));
      const brightJitter = (hash2(x + 19, y + 7) - 0.5) * 10;
      const v = Math.max(
        0,
        Math.min(255, Math.floor(162 + h * 28 + brightJitter)),
      );
      const i = (y * size + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;

      const hL = heightAt(x - 1, y);
      const hR = heightAt(x + 1, y);
      const hU = heightAt(x, y - 1);
      const hD = heightAt(x, y + 1);
      // 기울기 약하게 — 굵게 안 튀게
      let dx = (hL - hR) * 0.95;
      let dy = (hU - hD) * 0.95;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      dx *= inv;
      dy *= inv;
      const dz = inv;
      nimg.data[i] = Math.floor((dx * 0.5 + 0.5) * 255);
      nimg.data[i + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      nimg.data[i + 2] = Math.floor((dz * 0.5 + 0.5) * 255);
      nimg.data[i + 3] = 255;

      const rough =
        0.86 + (0.5 - h) * 0.04 + (hash2(x, y) - 0.5) * 0.03;
      const rv = Math.max(0, Math.min(255, Math.floor(rough * 255)));
      rimg.data[i] = rv;
      rimg.data[i + 1] = rv;
      rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  cg.putImageData(img, 0, 0);
  ng.putImageData(nimg, 0, 0);
  rg.putImageData(rimg, 0, 0);

  const prep = (tex: Texture, srgb: boolean) => {
    if (srgb) tex.colorSpace = SRGBColorSpace;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(8.5, 8.5);
    tex.anisotropy = anisotropy;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    color: prep(new CanvasTexture(colorCanvas), true),
    normal: prep(new CanvasTexture(normalCanvas), false),
    roughness: prep(new CanvasTexture(roughCanvas), false),
  };
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
