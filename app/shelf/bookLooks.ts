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

/** 1×1 단색 텍스처 — 비싼 per-pixel 맵 대신 */
function solidTex(
  hex: string,
  anisotropy: number,
  srgb: boolean,
): Texture {
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 1;
  const g = c.getContext("2d")!;
  g.fillStyle = hex;
  g.fillRect(0, 0, 1, 1);
  return canvasTex(c, anisotropy, srgb);
}

/**
 * 마스크(흰 글자) → 금장 PBR.
 * metal↑ / rough↓ + 디보스 노멀(눌린 박).
 */
function foilPbrFromMask(
  mask: HTMLCanvasElement,
  anisotropy: number,
  opts?: { includeClothGrain?: boolean },
): { roughnessMap: Texture; metalnessMap: Texture; normalMap: Texture } {
  const w = mask.width;
  const h = mask.height;

  // roughness: 천·박 모두 무광. 박만 아주 살짝 덜 거칠게
  const rough = document.createElement("canvas");
  rough.width = w;
  rough.height = h;
  const rg = rough.getContext("2d")!;
  rg.fillStyle = "#dcdcdc"; // cloth ~0.86
  rg.fillRect(0, 0, w, h);
  rg.globalCompositeOperation = "destination-out";
  rg.drawImage(mask, 0, 0);
  rg.globalCompositeOperation = "source-over";
  const roughGlyph = document.createElement("canvas");
  roughGlyph.width = w;
  roughGlyph.height = h;
  const rgg = roughGlyph.getContext("2d")!;
  rgg.fillStyle = "#c8c8c8"; // ~0.78 — 거의 천과 같은 무광
  rgg.fillRect(0, 0, w, h);
  rgg.globalCompositeOperation = "destination-in";
  rgg.drawImage(mask, 0, 0);
  rg.drawImage(roughGlyph, 0, 0);

  // metalness: 약하게만 — 촌스러운 크롬 금지
  const metal = document.createElement("canvas");
  metal.width = w;
  metal.height = h;
  const mt = metal.getContext("2d")!;
  mt.fillStyle = "#000000";
  mt.fillRect(0, 0, w, h);
  mt.globalAlpha = 0.12;
  mt.drawImage(mask, 0, 0);
  mt.globalAlpha = 1;

  // 디보스 노멀 — 글자가 천보다 파임
  const normal = makeDebossNormalFromMask(mask, anisotropy, opts?.includeClothGrain);

  return {
    roughnessMap: canvasTex(rough, anisotropy, false),
    metalnessMap: canvasTex(metal, anisotropy, false),
    normalMap: normal,
  };
}

/** 흰 마스크 → 눌린 깊이 노멀. 가죽 미세 결도 약하게 합성 */
function makeDebossNormalFromMask(
  mask: HTMLCanvasElement,
  anisotropy: number,
  withGrain = true,
): Texture {
  const w = mask.width;
  const h = mask.height;
  // 캔버스 블러로 소프트 마스크 (픽셀 박스블러 대비 훨씬 빠름)
  const soft = document.createElement("canvas");
  soft.width = w;
  soft.height = h;
  const sg = soft.getContext("2d", { willReadFrequently: true })!;
  sg.filter = `blur(${Math.max(1.2, Math.min(w, h) * 0.0035)}px)`;
  sg.drawImage(mask, 0, 0);
  sg.filter = "none";
  const mdata = sg.getImageData(0, 0, w, h).data;

  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const glyph = mdata[(y * w + x) * 4] / 255;
      // 글자 = 파임(디보스). 얕고 담백하게
      let ht = 1 - glyph * 0.55;
      if (withGrain) {
        const cell = 1.35;
        const u = ((((x % cell) + cell) % cell) / cell);
        const v = ((((y % cell) + cell) % cell) / cell);
        const bump =
          Math.max(0, 1 - Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2.1);
        ht += bump * bump * 0.04 * (1 - glyph);
      }
      heights[y * w + x] = ht;
    }
  }

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, h);
  const str = 2.4;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const hl = heights[y * w + Math.max(0, x - 1)];
      const hr = heights[y * w + Math.min(w - 1, x + 1)];
      const hd = heights[Math.max(0, y - 1) * w + x];
      const hu = heights[Math.min(h - 1, y + 1) * w + x];
      let dx = (hl - hr) * str;
      let dy = (hd - hu) * str;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      dx *= inv;
      dy *= inv;
      const dz = inv;
      const o = (y * w + x) * 4;
      img.data[o] = Math.round((dx * 0.5 + 0.5) * 255);
      img.data[o + 1] = Math.round((dy * 0.5 + 0.5) * 255);
      img.data[o + 2] = Math.round((dz * 0.5 + 0.5) * 255);
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c, anisotropy, false);
}

/** 공유 가죽/버크럼 결 — 책마다 getImageData 직조 금지 */
let weaveGrain: HTMLCanvasElement | null = null;
function getWeaveGrain(): HTMLCanvasElement {
  // HMR에서 이전 굵은 결 캐시 쓰지 않게 — 모듈 리로드 시 null
  if (weaveGrain) return weaveGrain;
  const s = 192;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d")!;
  const img = g.createImageData(s, s);
  const cell = 1.0;
  const skew = 0.1;
  for (let y = 0; y < s; y += 1) {
    for (let x = 0; x < s; x += 1) {
      const xs = x + y * skew;
      const ys = y - x * skew * 0.3;
      const u = (((xs % cell) + cell) % cell) / cell;
      const v = (((ys % cell) + cell) % cell) / cell;
      const ax = Math.abs(u - 0.5) * 2.15;
      const ay = Math.abs(v - 0.5) * 2.15;
      const soft = Math.max(0, 1 - Math.max(ax, ay));
      const bump = soft * soft * (3 - 2 * soft);
      const pore =
        (((Math.sin(x * 12.9 + y * 78.2) * 43758.5) % 1) + 1) % 1;
      const n = bump * 0.35 + pore * 0.45 + 0.3;
      const d = Math.floor(162 + (n - 0.5) * 36);
      const j = (y * s + x) * 4;
      img.data[j] = d;
      img.data[j + 1] = d;
      img.data[j + 2] = d;
      img.data[j + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  weaveGrain = c;
  return c;
}

function fillClothWithGrain(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  cloth: string,
) {
  g.fillStyle = cloth;
  g.fillRect(0, 0, w, h);
  g.save();
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.2;
  const grain = getWeaveGrain();
  for (let y = 0; y < h; y += grain.height) {
    for (let x = 0; x < w; x += grain.width) {
      g.drawImage(grain, x, y);
    }
  }
  g.restore();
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

/**
 * 담백한 무광 박.
 * 짙은 천 → 옅은 앤틱 골드(채도↓). 밝은 천 → 톤온톤 다크.
 */
export function foilHex(clothHex: string): string {
  const o = hexToOklch(clothHex);
  if (o.L < 0.55) {
    // 옅은 앤틱 — 채도·명도 낮춰 촌스러움 제거
    return oklchToHex({
      L: 0.5,
      C: 0.028,
      H: 80,
    });
  }
  return oklchToHex({
    L: Math.max(0.2, o.L - 0.28),
    C: Math.max(0.01, o.C * 0.4),
    H: o.H,
  });
}

/** 무광·눌린 박 — 담백한 디보스만 */
function paintFoilGlyphAlbedo(
  g: CanvasRenderingContext2D,
  paint: (ctx: CanvasRenderingContext2D, fill: string) => void,
  foil: string,
) {
  const o = hexToOklch(foil);
  const deep = oklchToHex({
    L: Math.max(0.08, o.L - 0.16),
    C: o.C * 0.75,
    H: o.H,
  });

  // 본체 (무광 단색) — 아래쪽 드롭섀도 넣으면 볼록해 보임 → 금지
  paint(g, foil);

  // 빛 쪽(위·왼) 안쪽만 어둡게 — 파여 들어간 벽
  g.save();
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.38;
  g.translate(-1.0, -1.0);
  paint(g, deep);
  g.restore();

  // 본체 약하게 다시 — 가장자리 림만
  g.save();
  g.globalAlpha = 0.7;
  paint(g, foil);
  g.restore();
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
  /* 해상도 — 체감 품질 유지, CPU 부담 축소 */
  const w = 256;
  const h = 1024;
  const margin = h * 0.08;

  const color = document.createElement("canvas");
  color.width = w;
  color.height = h;
  const cg = color.getContext("2d")!;

  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mg = mask.getContext("2d")!;

  fillClothWithGrain(cg, w, h, book.cloth);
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

  // 마스크 먼저 (디보스·메탈용)
  paintGlyphs(mg, "#ffffff");
  // 알베도 금장 — 디보스 림 + 에나멜 하이라이트
  let clipped = false;
  paintFoilGlyphAlbedo(cg, (ctx, fill) => {
    const r = paintGlyphs(ctx, fill);
    if (r.clipped) clipped = true;
  }, foil);

  const pbr = foilPbrFromMask(mask, anisotropy, { includeClothGrain: true });
  const marginOk = !clipped;

  const fallback =
    usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn);

  return {
    map: canvasTex(color, anisotropy, true),
    roughnessMap: pbr.roughnessMap,
    metalnessMap: pbr.metalnessMap,
    normalMap: pbr.normalMap,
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
  const w = 384;
  const h = 576;
  const color = document.createElement("canvas");
  color.width = w;
  color.height = h;
  const cg = color.getContext("2d")!;
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mg = mask.getContext("2d")!;

  fillClothWithGrain(cg, w, h, book.cloth);
  if (book.specialPattern && theme.showSpecialPattern) {
    specialTone(cg, w, h, book.cloth);
  }
  mg.fillStyle = "#000";
  mg.fillRect(0, 0, w, h);

  const foil = foilHex(book.cloth);
  const kr = primaryFamily(families.serifKr);
  const enFam = primaryFamily(families.serifEn);
  const top = theme.coverTitlePlacement === "top";
  const titleY = top ? h * 0.22 : h * 0.78;
  const enY = top ? h * 0.3 : h * 0.84;

  // French groove — 위·아래 끝까지(여백 금지). AO + 어깨 하이라이트
  paintFrenchGrooveAlbedo(cg, w, h);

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
  paint(mg, "#ffffff");
  paintFoilGlyphAlbedo(cg, paint, foil);

  // 홈 노멀 + 금장 디보스 노멀 합성
  const grooveN = makeFrenchGrooveNormalMap(w, h, anisotropy);
  const foilPbr = foilPbrFromMask(mask, anisotropy, { includeClothGrain: true });
  const mergedNormal = mergeNormalMaps(
    grooveN,
    foilPbr.normalMap,
    w,
    h,
    anisotropy,
  );

  return {
    map: canvasTex(color, anisotropy, true),
    roughnessMap: foilPbr.roughnessMap,
    metalnessMap: foilPbr.metalnessMap,
    normalMap: mergedNormal,
    usedFallback:
      usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn),
  };
}

/** 두 노멀맵 합성 — A 위에 B의 기울기를 더함 */
function mergeNormalMaps(
  base: Texture,
  overlay: Texture,
  w: number,
  h: number,
  anisotropy: number,
): Texture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  // base
  const bImg = (base as CanvasTexture).image as HTMLCanvasElement | undefined;
  const oImg = (overlay as CanvasTexture).image as HTMLCanvasElement | undefined;
  if (bImg) g.drawImage(bImg, 0, 0, w, h);
  else {
    g.fillStyle = "#8080ff";
    g.fillRect(0, 0, w, h);
  }
  if (!oImg) return canvasTex(c, anisotropy, false);

  const baseData = g.getImageData(0, 0, w, h);
  const oc = document.createElement("canvas");
  oc.width = w;
  oc.height = h;
  const og = oc.getContext("2d")!;
  og.drawImage(oImg, 0, 0, w, h);
  const overData = og.getImageData(0, 0, w, h);

  for (let i = 0; i < baseData.data.length; i += 4) {
    // unpack normals from [0,1] to [-1,1]
    const bx = baseData.data[i] / 255 * 2 - 1;
    const by = baseData.data[i + 1] / 255 * 2 - 1;
    const bz = baseData.data[i + 2] / 255 * 2 - 1;
    const ox = overData.data[i] / 255 * 2 - 1;
    const oy = overData.data[i + 1] / 255 * 2 - 1;
    const oz = overData.data[i + 2] / 255 * 2 - 1;
    // 화이트아웃 합성 (UDN 근사)
    let nx = bx + ox;
    let ny = by + oy;
    let nz = bz * oz;
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-6);
    nx *= inv;
    ny *= inv;
    nz *= inv;
    baseData.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
    baseData.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    baseData.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
  }
  g.putImageData(baseData, 0, 0);
  base.dispose();
  overlay.dispose();
  return canvasTex(c, anisotropy, false);
}

/** 접힘 홈 albedo — 가늘고 얕게(전 높이). 과한 트렌치 금지 */
function paintFrenchGrooveAlbedo(
  cg: CanvasRenderingContext2D,
  w: number,
  h: number,
) {
  const hx = w * 0.1;
  const soft = cg.createLinearGradient(hx - 12, 0, hx + 16, 0);
  soft.addColorStop(0, "rgba(0,0,0,0)");
  soft.addColorStop(0.3, "rgba(0,0,0,0.04)");
  soft.addColorStop(0.48, "rgba(0,0,0,0.14)");
  soft.addColorStop(0.55, "rgba(0,0,0,0.18)");
  soft.addColorStop(0.62, "rgba(255,255,255,0.05)");
  soft.addColorStop(0.82, "rgba(0,0,0,0.03)");
  soft.addColorStop(1, "rgba(0,0,0,0)");
  cg.fillStyle = soft;
  cg.fillRect(hx - 12, 0, 28, h);
}

/**
 * 높이장 → 노멀. French groove 는 스파인쪽(u≈0.1)만.
 * 앞날(u→1)에 edge 패임을 넣으면 오른쪽이 두 번째 힌지로 보임 — 금지.
 */
function makeFrenchGrooveNormalMap(
  w: number,
  h: number,
  anisotropy: number,
): Texture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, h);
  const hx = w * 0.1;
  const half = Math.max(4, w * 0.032);
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const v = h <= 1 ? 0.5 : y / (h - 1);
    const edge = Math.max(0, Math.abs(v * 2 - 1) - 0.96) / 0.04;
    const edgeS = edge * edge * (3 - 2 * edge);
    for (let x = 0; x < w; x += 1) {
      const t = (x - hx) / half;
      const groove =
        Math.abs(t) < 1 ? Math.cos(t * Math.PI) * 0.5 + 0.5 : 0;
      // 스파인쪽 모서리만 아주 약하게 — 앞날(u high)은 평평
      const u = w <= 1 ? 0.5 : x / (w - 1);
      const spineEdge = Math.max(0, (0.025 - u) / 0.025);
      const spineEdgeS = spineEdge * spineEdge * (3 - 2 * spineEdge);
      heights[y * w + x] =
        1 - groove * 0.45 - edgeS * 0.18 - spineEdgeS * 0.1;
    }
  }
  const str = 2.1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const hl = heights[y * w + Math.max(0, x - 1)];
      const hr = heights[y * w + Math.min(w - 1, x + 1)];
      const hd = heights[Math.max(0, y - 1) * w + x];
      const hu = heights[Math.min(h - 1, y + 1) * w + x];
      let dx = (hl - hr) * str;
      let dy = (hd - hu) * str;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      dx *= inv;
      dy *= inv;
      const dz = inv;
      const o = i * 4;
      img.data[o] = Math.round((dx * 0.5 + 0.5) * 255);
      img.data[o + 1] = Math.round((dy * 0.5 + 0.5) * 255);
      img.data[o + 2] = Math.round((dz * 0.5 + 0.5) * 255);
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c, anisotropy, false);
}

/**
 * 속지 단면 — 앞날(세로 줄무늬=장 겹침) / 위·아래(가로 줄).
 * axis: "fore" = u=두께·v=높이, "deck" = u=두께·v=깊이.
 */
export function makePageEdgeMaps(
  tintHex: string,
  anisotropy: number,
  axis: "fore" | "deck" = "fore",
): { map: Texture; roughnessMap: Texture } {
  const w = axis === "fore" ? 96 : 128;
  const h = axis === "fore" ? 512 : 128;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const rgb = hexToRgb(tintHex);
  const base = {
    r: Math.round(rgb.r * 255),
    g: Math.round(rgb.g * 255),
    b: Math.round(rgb.b * 255),
  };
  const img = g.createImageData(w, h);
  const rough = g.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      // 장 겹침 줄 — fore는 가로 줄(높이 방향), deck은 두께 방향 줄
      const line =
        axis === "fore"
          ? y % 2 === 0
            ? 0.14
            : y % 5 === 0
              ? 0.08
              : 0.02
          : x % 3 === 0
            ? 0.12
            : y % 4 === 0
              ? 0.06
              : 0.015;
      const n =
        ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      const grain = (n - 0.5) * 0.04;
      const shade = 1 - line + grain;
      const o = (y * w + x) * 4;
      img.data[o] = Math.max(0, Math.min(255, Math.round(base.r * shade)));
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(base.g * shade)));
      img.data[o + 2] = Math.max(0, Math.min(255, Math.round(base.b * shade)));
      img.data[o + 3] = 255;
      const rv = Math.round((0.78 + line * 1.4 + grain * 0.5) * 255);
      rough.data[o] = rv;
      rough.data[o + 1] = rv;
      rough.data[o + 2] = rv;
      rough.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const map = canvasTex(c, anisotropy, true);
  const c2 = document.createElement("canvas");
  c2.width = w;
  c2.height = h;
  c2.getContext("2d")!.putImageData(rough, 0, 0);
  const roughnessMap = canvasTex(c2, anisotropy, false);
  return { map, roughnessMap };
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
