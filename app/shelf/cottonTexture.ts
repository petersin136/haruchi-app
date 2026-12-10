import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";

/**
 * 얇은 모직/북클로스 — Stripe처럼 미세한 결만, 굵은 격자·트윌 금지.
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

  // 아주 가는 평직 — 화면에서 살짝만 읽히는 모직
  const period = 2.2;

  const heightAt = (x: number, y: number): number => {
    const cellX = Math.floor(x / period);
    const cellY = Math.floor(y / period);
    const u = (((x % period) + period) % period) / period;
    const v = (((y % period) + period) % period) / period;
    const warpOnTop = (cellX + cellY) % 2 === 0;
    const threadU = Math.abs(u - 0.5) * 2;
    const threadV = Math.abs(v - 0.5) * 2;
    const warpR = Math.sqrt(Math.max(0, 1 - threadV * threadV));
    const weftR = Math.sqrt(Math.max(0, 1 - threadU * threadU));
    const raised = (warpOnTop ? warpR : weftR) * 0.55 + 0.45;
    // 미세 섬유 — 대비 낮게
    const fiber =
      hash2(x, y) * 0.35 +
      hash2(Math.floor(x * 0.5), Math.floor(y * 0.5)) * 0.35 +
      hash2(x + 17, y * 3) * 0.3;
    return raised * 0.55 + fiber * 0.45;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const h = heightAt(x, y);
      const brightJitter = (hash2(x + 19, y + 7) - 0.5) * 14;
      const v = Math.max(
        0,
        Math.min(255, Math.floor(168 + h * 28 + brightJitter)),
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
      const dx = (hL - hR) * 1.4;
      const dy = (hU - hD) * 1.4;
      nimg.data[i] = Math.floor((dx * 0.5 + 0.5) * 255);
      nimg.data[i + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      nimg.data[i + 2] = 255;
      nimg.data[i + 3] = 255;

      const rough = 0.82 + (h - 0.5) * 0.06 + (hash2(x, y) - 0.5) * 0.04;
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
    tex.repeat.set(3.2, 3.2);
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
