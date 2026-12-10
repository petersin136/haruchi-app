import {
  CanvasTexture,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from "three";

/** 방향 없는 고운 코튼 결 — 절차적 노이즈 (CC0 텍스처 대체). */
export function makeCottonMaps(
  size = 512,
  anisotropy = 1,
): { color: Texture; normal: Texture } {
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cg = colorCanvas.getContext("2d")!;
  const img = cg.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const n =
        hash2(x, y) * 0.55 +
        hash2(x * 2 + 3, y * 2 + 1) * 0.28 +
        hash2(x * 4 + 7, y * 4 + 9) * 0.17;
      const v = 210 + Math.floor(n * 36);
      const i = (y * size + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  cg.putImageData(img, 0, 0);

  const normalCanvas = document.createElement("canvas");
  normalCanvas.width = size;
  normalCanvas.height = size;
  const ng = normalCanvas.getContext("2d")!;
  const nimg = ng.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const hL = hash2(x - 1, y);
      const hR = hash2(x + 1, y);
      const hU = hash2(x, y - 1);
      const hD = hash2(x, y + 1);
      const dx = (hL - hR) * 0.35;
      const dy = (hU - hD) * 0.35;
      const i = (y * size + x) * 4;
      nimg.data[i] = Math.floor((dx * 0.5 + 0.5) * 255);
      nimg.data[i + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      nimg.data[i + 2] = 255;
      nimg.data[i + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);

  const color = new CanvasTexture(colorCanvas);
  color.colorSpace = SRGBColorSpace;
  color.wrapS = RepeatWrapping;
  color.wrapT = RepeatWrapping;
  color.repeat.set(1, 1);
  color.anisotropy = anisotropy;
  color.needsUpdate = true;

  const normal = new CanvasTexture(normalCanvas);
  normal.wrapS = RepeatWrapping;
  normal.wrapT = RepeatWrapping;
  normal.repeat.set(1, 1);
  normal.anisotropy = anisotropy;
  normal.needsUpdate = true;

  return { color, normal };
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
