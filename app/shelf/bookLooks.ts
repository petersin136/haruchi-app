import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { ShelfBook } from "./catalog";
import { hexToOklch, hexToRgb, oklchToHex } from "./oklch";
import {
  ACTIVE_MARK,
  DEFAULT_SHELF_THEME,
  type ShelfTheme,
} from "./shelfTheme";

export type FontFamilies = {
  serifKr: string;
  serifEn: string;
};

export type FontReport = {
  waited: boolean;
  serifKr: string;
  serifEn: string;
  fallbackUsed: number;
};

let fontReady: Promise<FontReport> | null = null;
let fontsLoadedOk = false;

export function resetShelfFontCache() {
  fontReady = null;
  fontsLoadedOk = false;
}

function primaryFamily(family: string): string {
  const raw = family.split(",")[0]?.trim() || family;
  return raw.replace(/^['"]|['"]$/g, "");
}

export function ensureShelfFonts(families: FontFamilies): Promise<FontReport> {
  if (fontReady) return fontReady;
  fontReady = (async () => {
    let waited = false;
    const kr = primaryFamily(families.serifKr);
    const en = primaryFamily(families.serifEn);
    try {
      if (document.fonts?.load) {
        await Promise.all([
          document.fonts.load(`400 64px "${kr}"`),
          document.fonts.load(`700 64px "${kr}"`),
          document.fonts.load(`300 64px "${en}"`),
          document.fonts.load(`400 64px "${en}"`),
          document.fonts.load(`500 64px "${en}"`),
          document.fonts.load(`700 64px "${en}"`),
        ]);
        waited = true;
      }
    } catch {
      waited = false;
    }
    fontsLoadedOk = waited;
    return {
      waited,
      serifKr: families.serifKr,
      serifEn: families.serifEn,
      fallbackUsed: 0,
    };
  })();
  return fontReady;
}

/** 톤온톤 박 색 — 같은 H, L 규칙 */
export function foilHex(clothHex: string): string {
  const o = hexToOklch(clothHex);
  if (o.L < 0.45) {
    // 짙은 책: 박 대비↑ — 흐릿한 금박 금지
    return oklchToHex({
      L: Math.min(0.82, o.L + 0.28),
      C: Math.max(0.012, o.C * 0.55),
      H: o.H,
    });
  }
  return oklchToHex({
    L: Math.max(0.1, o.L - 0.36),
    C: Math.max(0.014, o.C * 0.85),
    H: o.H,
  });
}

function drawMark(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
) {
  g.lineWidth = Math.max(1.2, size * 0.1);
  if (ACTIVE_MARK === "mark-a") {
    g.beginPath();
    g.arc(cx, cy - size * 0.12, size * 0.16, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(cx - size * 0.32, cy + size * 0.26);
    g.lineTo(cx + size * 0.32, cy + size * 0.26);
    g.stroke();
  } else {
    g.beginPath();
    g.moveTo(cx - size * 0.38, cy + size * 0.22);
    g.quadraticCurveTo(cx - size * 0.08, cy - size * 0.32, cx, cy - size * 0.08);
    g.quadraticCurveTo(cx + size * 0.08, cy - size * 0.32, cx + size * 0.38, cy + size * 0.22);
    g.stroke();
  }
}

/** 위→아래 세로쓰기. top baseline. 잘리면 clipped 반환 */
function drawVerticalText(
  g: CanvasRenderingContext2D,
  text: string,
  cx: number,
  top: number,
  bottom: number,
  size: number,
  tracking: number,
): { clipped: boolean; lastBottom: number } {
  const chars = Array.from(text);
  if (!chars.length) return { clipped: false, lastBottom: top };
  const gap = size * tracking;
  const prev = g.textBaseline;
  g.textBaseline = "top";
  let y = top;
  let clipped = false;
  for (const ch of chars) {
    if (y + size > bottom + 0.5) {
      clipped = true;
      break;
    }
    g.fillText(ch, cx, y);
    y += gap;
  }
  g.textBaseline = prev;
  return { clipped, lastBottom: y - gap + size };
}

function usedFallback(family: string, sample: string): boolean {
  if (fontsLoadedOk) return false;
  try {
    const primary = primaryFamily(family);
    if (document.fonts.check(`400 24px "${primary}"`, sample)) return false;
    if (document.fonts.check(`400 24px ${primary}`, sample)) return false;
    return true;
  } catch {
    return true;
  }
}

function specialTone(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  cloth: string,
) {
  const rgb = hexToRgb(cloth);
  const base = `${Math.round(rgb.r * 255)},${Math.round(rgb.g * 255)},${Math.round(rgb.b * 255)}`;
  for (let i = 0; i < 10; i += 1) {
    g.strokeStyle = `rgba(${base},${0.03 + (i % 3) * 0.02})`;
    g.lineWidth = 1;
    g.beginPath();
    const y0 = h * (0.18 + (i / 10) * 0.6);
    g.moveTo(0, y0);
    for (let x = 0; x <= w; x += 12) {
      g.lineTo(
        x,
        y0 + Math.sin(x * 0.028 + i) * 5 + Math.sin(x * 0.01 + i * 0.6) * 7,
      );
    }
    g.stroke();
  }
}

export type SpineFitReport = {
  id: string;
  overlap: boolean;
  droppedEn: boolean;
  krSize: number;
  enSize: number;
  clipped: boolean;
  marginOk: boolean;
};

export type SpineMaps = {
  map: Texture;
  roughnessMap: Texture;
  metalnessMap: Texture;
  normalMap: Texture;
  usedFallback: boolean;
  fit: SpineFitReport;
};

function canvasTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  srgb: boolean,
): Texture {
  const t = new CanvasTexture(canvas);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * 책등 맵 세트: albedo(천+박색) · 거칠기 · 금속 · 노멀(눌린 깊이).
 * 글자 영역은 위·아래 각 높이 6% 여백 안.
 */
export async function makeSpineMaps(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<SpineMaps> {
  await ensureShelfFonts(families);
  /* 해상도↑ — 책등 박 글씨 흐림 완화 */
  const w = 384;
  const h = 1536;
  const margin = h * 0.08;

  const color = document.createElement("canvas");
  color.width = w;
  color.height = h;
  const cg = color.getContext("2d")!;

  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mg = mask.getContext("2d")!;

  cg.fillStyle = book.cloth;
  cg.fillRect(0, 0, w, h);
  {
    // 얇은 모직 — 미세 결만 (굵은 격자 금지)
    const img = cg.getImageData(0, 0, w, h);
    const period = 2.4;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const cellX = Math.floor(x / period);
        const cellY = Math.floor(y / period);
        const u = (x / period) % 1;
        const v = (y / period) % 1;
        const warpOnTop = (cellX + cellY) % 2 === 0;
        const threadU = Math.abs(u - 0.5) * 2;
        const threadV = Math.abs(v - 0.5) * 2;
        const raised = warpOnTop
          ? Math.sqrt(Math.max(0, 1 - threadV * threadV))
          : Math.sqrt(Math.max(0, 1 - threadU * threadU));
        const fiber = Math.sin(x * 19.1 + y * 7.3) * 0.5;
        const n = raised * 0.55 + fiber * 0.2 + 0.35;
        const j = (y * w + x) * 4;
        const d = (n - 0.5) * 10;
        img.data[j] = Math.max(0, Math.min(255, img.data[j] + d));
        img.data[j + 1] = Math.max(0, Math.min(255, img.data[j + 1] + d));
        img.data[j + 2] = Math.max(0, Math.min(255, img.data[j + 2] + d));
      }
    }
    cg.putImageData(img, 0, 0);
  }
  if (book.specialPattern && theme.showSpecialPattern) {
    specialTone(cg, w, h, book.cloth);
  }
  mg.fillStyle = "#000";
  mg.fillRect(0, 0, w, h);

  const foil = foilHex(book.cloth);
  const kr = primaryFamily(families.serifKr);
  const enFam = primaryFamily(families.serifEn);
  const en = book.nameEn.toUpperCase();

  const markY = h - margin - w * 0.07;
  const markSize = w * 0.11;

  // Stripe식: 옆으로 눕혀(−90°). 스파인에서 영문이 또렷히
  let enSize = Math.round(w * 0.155);
  let krSize = Math.round(w * 0.1);
  let droppedEn = false;
  let overlap = false;
  const usable = h - margin * 2 - markSize * 1.6;

  const fitSideways = (es: number, ks: number) => {
    cg.font = `500 ${es}px ${enFam}`;
    const enW = cg.measureText(en).width;
    cg.font = `600 ${ks}px ${kr}`;
    const krW = cg.measureText(book.name).width;
    const gap = w * 0.1;
    return { enW, krW, total: enW + gap + krW, hit: enW + gap + krW > usable };
  };

  for (let attempt = 0; attempt < 14; attempt += 1) {
    const trial = fitSideways(enSize, krSize);
    if (!trial.hit) {
      overlap = false;
      break;
    }
    overlap = true;
    enSize = Math.max(Math.round(w * 0.11), Math.round(enSize * 0.9));
    krSize = Math.max(Math.round(w * 0.078), Math.round(krSize * 0.9));
  }
  {
    const finalFit = fitSideways(enSize, krSize);
    if (finalFit.hit) {
      droppedEn = true;
      overlap = false;
    }
  }

  const paintGlyphs = (g: CanvasRenderingContext2D, fill: string) => {
    g.fillStyle = fill;
    g.strokeStyle = fill;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let clipped = false;

    // 영문 — 상단, 스파인에서 읽히게
    g.save();
    g.translate(w / 2, h * 0.26);
    g.rotate(-Math.PI / 2);
    g.font = `500 ${enSize}px ${enFam}`;
    const enW = g.measureText(en).width;
    if (enW > usable * 0.55) clipped = true;
    g.fillText(en, 0, 0);
    g.restore();

    // 한글 — 영문 아래
    g.save();
    g.translate(w / 2, h * 0.52);
    g.rotate(-Math.PI / 2);
    g.font = `600 ${krSize}px ${kr}`;
    const krW = g.measureText(book.name).width;
    if (krW > usable * 0.38) clipped = true;
    g.fillText(book.name, 0, 0);
    g.restore();

    drawMark(g, w / 2, markY, markSize);
    return { clipped };
  };

  const colorPaint = paintGlyphs(cg, foil);
  paintGlyphs(mg, "#ffffff");

  // roughness / metalness / normal from mask
  const rough = document.createElement("canvas");
  rough.width = w;
  rough.height = h;
  const rg = rough.getContext("2d", { willReadFrequently: true })!;
  const metal = document.createElement("canvas");
  metal.width = w;
  metal.height = h;
  const mt = metal.getContext("2d", { willReadFrequently: true })!;
  const norm = document.createElement("canvas");
  norm.width = w;
  norm.height = h;
  const ng = norm.getContext("2d", { willReadFrequently: true })!;

  const maskData = mg.getImageData(0, 0, w, h);
  const roughImg = rg.createImageData(w, h);
  const metalImg = mt.createImageData(w, h);
  const heightField = new Float32Array(w * h);

  for (let i = 0; i < w * h; i += 1) {
    const a = maskData.data[i * 4] / 255; // white mask
    // 박: roughness 0.25~0.4, 천: ~0.9
    const r = 0.9 * (1 - a) + (0.25 + a * 0.15) * a;
    const rv = Math.floor(r * 255);
    roughImg.data[i * 4] = rv;
    roughImg.data[i * 4 + 1] = rv;
    roughImg.data[i * 4 + 2] = rv;
    roughImg.data[i * 4 + 3] = 255;
    // 박 metalness 0.5~0.7
    const m = a * (0.5 + 0.2 * a);
    const mv = Math.floor(m * 255);
    metalImg.data[i * 4] = mv;
    metalImg.data[i * 4 + 1] = mv;
    metalImg.data[i * 4 + 2] = mv;
    metalImg.data[i * 4 + 3] = 255;
    // 눌린 깊이: 박 영역이 낮음
    heightField[i] = 0.5 - a * 0.42;
  }
  rg.putImageData(roughImg, 0, 0);
  mt.putImageData(metalImg, 0, 0);

  const nimg = ng.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const hL = heightField[y * w + Math.max(0, x - 1)];
      const hR = heightField[y * w + Math.min(w - 1, x + 1)];
      const hU = heightField[Math.max(0, y - 1) * w + x];
      const hD = heightField[Math.min(h - 1, y + 1) * w + x];
      const dx = (hL - hR) * 3.2;
      const dy = (hU - hD) * 3.2;
      const o = i * 4;
      nimg.data[o] = Math.floor((dx * 0.5 + 0.5) * 255);
      nimg.data[o + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      nimg.data[o + 2] = 255;
      nimg.data[o + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);

  // 여백·잘림 검사: 마스크 흰 픽셀이 margin 밖이면 clipped
  let inkOutside = false;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (maskData.data[(y * w + x) * 4] < 40) continue;
      if (y < margin - 1 || y > h - margin + 1) inkOutside = true;
      if (x < w * 0.08 || x > w * 0.92) inkOutside = true;
    }
  }
  const clipped = colorPaint.clipped || inkOutside;
  const marginOk = !inkOutside;

  const fallback =
    usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn);

  return {
    map: canvasTex(color, anisotropy, true),
    roughnessMap: canvasTex(rough, anisotropy, false),
    metalnessMap: canvasTex(metal, anisotropy, false),
    normalMap: canvasTex(norm, anisotropy, false),
    usedFallback: fallback,
    fit: {
      id: book.id,
      overlap,
      droppedEn,
      krSize: Math.round(krSize),
      enSize,
      clipped,
      marginOk,
    },
  };
}

/** @deprecated makeSpineMaps 사용 */
export async function makeSpineTexture(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<{ texture: Texture; usedFallback: boolean; fit: SpineFitReport }> {
  const m = await makeSpineMaps(book, families, anisotropy, theme);
  return { texture: m.map, usedFallback: m.usedFallback, fit: m.fit };
}

export async function makeCoverMaps(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<{
  map: Texture;
  roughnessMap: Texture;
  metalnessMap: Texture;
  normalMap: Texture;
  usedFallback: boolean;
}> {
  await ensureShelfFonts(families);
  const w = 512;
  const h = 768;
  const color = document.createElement("canvas");
  color.width = w;
  color.height = h;
  const cg = color.getContext("2d")!;
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mg = mask.getContext("2d")!;

  cg.fillStyle = book.cloth;
  cg.fillRect(0, 0, w, h);
  {
    const img = cg.getImageData(0, 0, w, h);
    const period = 2.6;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const cellX = Math.floor(x / period);
        const cellY = Math.floor(y / period);
        const u = (x / period) % 1;
        const v = (y / period) % 1;
        const warpOnTop = (cellX + cellY) % 2 === 0;
        const threadU = Math.abs(u - 0.5) * 2;
        const threadV = Math.abs(v - 0.5) * 2;
        const raised = warpOnTop
          ? Math.sqrt(Math.max(0, 1 - threadV * threadV))
          : Math.sqrt(Math.max(0, 1 - threadU * threadU));
        const fiber = Math.sin(x * 17.3 + y * 5.1) * 0.5;
        const d = (raised * 0.5 + fiber * 0.2 - 0.35) * 9;
        const j = (y * w + x) * 4;
        img.data[j] = Math.max(0, Math.min(255, img.data[j] + d));
        img.data[j + 1] = Math.max(0, Math.min(255, img.data[j + 1] + d));
        img.data[j + 2] = Math.max(0, Math.min(255, img.data[j + 2] + d));
      }
    }
    cg.putImageData(img, 0, 0);
  }
  if (book.specialPattern && theme.showSpecialPattern) {
    specialTone(cg, w, h, book.cloth);
  }
  mg.fillStyle = "#000";
  mg.fillRect(0, 0, w, h);

  /* 표지 박: 천과 대비를 강하게 — 기울여도 이름이 죽지 않게 */
  const foilBase = foilHex(book.cloth);
  const foilO = hexToOklch(foilBase);
  const clothO = hexToOklch(book.cloth);
  const foil =
    Math.abs(foilO.L - clothO.L) < 0.22
      ? oklchToHex({
          L: clothO.L > 0.5 ? Math.max(0.12, clothO.L - 0.45) : Math.min(0.88, clothO.L + 0.4),
          C: Math.max(0.04, clothO.C * 0.5),
          H: clothO.L > 0.5 ? 85 : clothO.H,
        })
      : foilBase;
  const kr = primaryFamily(families.serifKr);
  const enFam = primaryFamily(families.serifEn);
  const top = theme.coverTitlePlacement === "top";
  const titleY = top ? h * 0.22 : h * 0.78;
  const enY = top ? h * 0.3 : h * 0.84;

  // 힌지 — 좁고 진한 크리즈 + 얇은 하이라이트
  {
    const hx = w * 0.1;
    const soft = cg.createLinearGradient(hx - 18, 0, hx + 28, 0);
    soft.addColorStop(0, "rgba(0,0,0,0)");
    soft.addColorStop(0.35, "rgba(0,0,0,0.04)");
    soft.addColorStop(0.48, "rgba(0,0,0,0.14)");
    soft.addColorStop(0.55, "rgba(0,0,0,0.2)");
    soft.addColorStop(0.62, "rgba(255,255,255,0.06)");
    soft.addColorStop(0.78, "rgba(0,0,0,0.03)");
    soft.addColorStop(1, "rgba(0,0,0,0)");
    cg.fillStyle = soft;
    cg.fillRect(hx - 20, h * 0.02, 50, h * 0.96);
  }

  const paint = (g: CanvasRenderingContext2D, fill: string) => {
    g.fillStyle = fill;
    g.textBaseline = "middle";
    g.textAlign = "center";
    /* 표지 중앙 — Extrude UV에서 확실히 보이는 영역 */
    const tx = w * 0.55;
    const krPx = Math.round(w * 0.09);
    const enPx = Math.round(w * 0.06);
    g.font = `700 ${krPx}px "${kr}", "Gowun Batang", serif`;
    g.fillText(book.name, tx, titleY);
    g.font = `italic 400 ${enPx}px "${enFam}", "Cormorant Garamond", serif`;
    g.fillText(book.nameEn, tx, enY);
  };
  paint(cg, foil);
  paint(mg, "#ffffff");
  /* 박 대비 보강 */
  {
    const o = hexToOklch(foil);
    const boost = oklchToHex({
      L: o.L > 0.5 ? Math.min(0.92, o.L + 0.08) : Math.max(0.08, o.L - 0.08),
      C: Math.min(0.12, o.C + 0.02),
      H: o.H,
    });
    cg.globalAlpha = 0.9;
    paint(cg, boost);
    cg.globalAlpha = 1;
  }

  const rough = document.createElement("canvas");
  rough.width = w;
  rough.height = h;
  const rg = rough.getContext("2d", { willReadFrequently: true })!;
  const metal = document.createElement("canvas");
  metal.width = w;
  metal.height = h;
  const mtg = metal.getContext("2d", { willReadFrequently: true })!;
  const norm = document.createElement("canvas");
  norm.width = w;
  norm.height = h;
  const ng = norm.getContext("2d", { willReadFrequently: true })!;

  const maskData = mg.getImageData(0, 0, w, h);
  const roughImg = rg.createImageData(w, h);
  const metalImg = mtg.createImageData(w, h);
  const heightField = new Float32Array(w * h);
  const hingeX = w * 0.1;
  for (let i = 0; i < w * h; i += 1) {
    const a = maskData.data[i * 4] / 255;
    const x = i % w;
    // 또렷한 힌지 선 — 좁고 깊게
    const hingeD = Math.exp(-((x - hingeX) ** 2) / 55);
    const r = 0.9 * (1 - a) + 0.32 * a;
    const rv = Math.floor(r * 255);
    roughImg.data[i * 4] = rv;
    roughImg.data[i * 4 + 1] = rv;
    roughImg.data[i * 4 + 2] = rv;
    roughImg.data[i * 4 + 3] = 255;
    const m = a * 0.58;
    const mv = Math.floor(m * 255);
    metalImg.data[i * 4] = mv;
    metalImg.data[i * 4 + 1] = mv;
    metalImg.data[i * 4 + 2] = mv;
    metalImg.data[i * 4 + 3] = 255;
    heightField[i] = 0.5 - a * 0.4 - hingeD * 0.11;
  }
  rg.putImageData(roughImg, 0, 0);
  mtg.putImageData(metalImg, 0, 0);
  const nimg = ng.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const hL = heightField[y * w + Math.max(0, x - 1)];
      const hR = heightField[y * w + Math.min(w - 1, x + 1)];
      const hU = heightField[Math.max(0, y - 1) * w + x];
      const hD = heightField[Math.min(h - 1, y + 1) * w + x];
      const o = i * 4;
      nimg.data[o] = Math.floor(((hL - hR) * 3 * 0.5 + 0.5) * 255);
      nimg.data[o + 1] = Math.floor(((hU - hD) * 3 * 0.5 + 0.5) * 255);
      nimg.data[o + 2] = 255;
      nimg.data[o + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);

  return {
    map: canvasTex(color, anisotropy, true),
    roughnessMap: canvasTex(rough, anisotropy, false),
    metalnessMap: canvasTex(metal, anisotropy, false),
    normalMap: canvasTex(norm, anisotropy, false),
    usedFallback:
      usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn),
  };
}

export async function makeCoverTexture(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<{ texture: Texture; usedFallback: boolean }> {
  const m = await makeCoverMaps(book, families, anisotropy, theme);
  return { texture: m.map, usedFallback: m.usedFallback };
}
