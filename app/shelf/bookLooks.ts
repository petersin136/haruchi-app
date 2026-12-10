import { CanvasTexture, SRGBColorSpace, type Texture } from "three";
import type { ShelfBook } from "./catalog";
import { hexToOklch, hexToRgb } from "./oklch";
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
          document.fonts.load(`300 48px ${kr}`),
          document.fonts.load(`500 48px ${kr}`),
          document.fonts.load(`400 48px ${en}`),
          document.fonts.load(`500 48px ${en}`),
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

function inkRgba(book: ShelfBook, theme: ShelfTheme): string {
  const L = hexToOklch(book.cloth).L;
  const hex =
    L < theme.ink.darkLThreshold ? theme.ink.onDark : theme.ink.onLight;
  const rgb = hexToRgb(hex);
  const a = theme.ink.opacity;
  return `rgba(${Math.round(rgb.r * 255)},${Math.round(rgb.g * 255)},${Math.round(rgb.b * 255)},${a})`;
}

function drawMark(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
) {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1, size * 0.1);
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

/** 위→아래 세로쓰기. top baseline으로 그려 첫 글자 상단 잘림 방지. */
function drawVerticalText(
  g: CanvasRenderingContext2D,
  text: string,
  cx: number,
  top: number,
  bottom: number,
  size: number,
  tracking: number,
) {
  const chars = Array.from(text);
  if (!chars.length) return;
  const gap = size * tracking;
  const prev = g.textBaseline;
  g.textBaseline = "top";
  let y = top;
  for (const ch of chars) {
    if (y + size * 0.92 > bottom) break;
    g.fillText(ch, cx, y);
    y += gap;
  }
  g.textBaseline = prev;
}

function usedFallback(family: string, sample: string): boolean {
  // load 가 끝난 뒤에는 next/font 해시를 check 가 놓치는 경우가 있어
  // 로딩 성공을 우선하고, 실패했을 때만 check 로 판정한다.
  if (fontsLoadedOk) return false;
  try {
    const primary = primaryFamily(family);
    if (document.fonts.check(`500 24px "${primary}"`, sample)) return false;
    if (document.fonts.check(`500 24px ${primary}`, sample)) return false;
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
  for (let i = 0; i < 16; i += 1) {
    g.strokeStyle = `rgba(${base},${0.04 + (i % 3) * 0.025})`;
    g.lineWidth = 1.2;
    g.beginPath();
    const y0 = h * (0.15 + (i / 16) * 0.7);
    g.moveTo(0, y0);
    for (let x = 0; x <= w; x += 10) {
      g.lineTo(
        x,
        y0 + Math.sin(x * 0.03 + i) * 8 + Math.sin(x * 0.011 + i * 0.7) * 12,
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
};

/** 한글 세로(위) · 영어 90° 한 줄(아래) · 마크(맨 아래). 글자 잘림 없이 맞춤 */
export async function makeSpineTexture(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<{ texture: Texture; usedFallback: boolean; fit: SpineFitReport }> {
  await ensureShelfFonts(families);
  const w = 256;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = book.cloth;
  g.fillRect(0, 0, w, h);
  if (book.specialPattern && theme.showSpecialPattern) {
    specialTone(g, w, h, book.cloth);
  }
  const ink = inkRgba(book, theme);
  g.fillStyle = ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const kr = primaryFamily(families.serifKr);
  const enFam = primaryFamily(families.serifEn);
  const en = book.nameEn.toUpperCase();
  const markY = h * 0.93;
  const markSize = w * 0.16;
  const markTop = markY - markSize * 0.5;

  const krChars = Array.from(book.name);
  const krRegionTop = h * 0.05;
  const krRegionBottom = h * 0.52;
  const krAvail = krRegionBottom - krRegionTop;
  const tracking = 1.28;

  // 글자 수에 맞춰 영역 안에 전부 들어가게 크기 결정 (첫 글자 잘림·가로 과도한 확장 금지)
  const fitSize = krAvail / Math.max(1, krChars.length * tracking);
  let krSize = Math.min(w * 0.3, fitSize);
  krSize = Math.max(w * 0.15, Math.min(krSize, fitSize));
  let enSize = Math.round(w * 0.13);
  let droppedEn = false;
  let overlap = false;

  const fitOnce = (ks: number, es: number, useEn: boolean) => {
    const krGap = ks * tracking;
    const krBlock = krChars.length * krGap;
    const krTop = krRegionTop;
    const krBottom = krTop + krBlock;
    let enTop = markTop;
    let enBottom = markTop;
    if (useEn) {
      g.font = `400 ${es}px ${enFam}`;
      const enW = g.measureText(en).width;
      enBottom = markTop - h * 0.015;
      enTop = enBottom - enW;
    }
    const hitKrEn = useEn && krBottom > enTop - 6;
    const hitRegion = krBottom > krRegionBottom + 1;
    return { krTop, krBottom, enTop, enBottom, hit: hitKrEn || hitRegion };
  };

  for (let attempt = 0; attempt < 14; attempt += 1) {
    const trial = fitOnce(krSize, enSize, !droppedEn);
    if (!trial.hit) {
      overlap = false;
      break;
    }
    overlap = true;
    if (krSize > w * 0.2) {
      krSize = Math.max(w * 0.2, krSize * 0.9);
      enSize = Math.max(Math.round(w * 0.07), Math.round(enSize * 0.92));
      continue;
    }
    if (!droppedEn) {
      droppedEn = true;
      continue;
    }
    break;
  }
  const final = fitOnce(krSize, enSize, !droppedEn);
  overlap = final.hit;

  g.font = `500 ${Math.round(krSize)}px ${kr}`;
  drawVerticalText(
    g,
    book.name,
    w / 2,
    final.krTop,
    Math.min(final.krBottom, krRegionBottom),
    krSize,
    tracking,
  );

  if (!droppedEn) {
    g.save();
    g.font = `400 ${enSize}px ${enFam}`;
    g.translate(w / 2, (final.enTop + final.enBottom) / 2);
    g.rotate(-Math.PI / 2);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(en, 0, 0);
    g.restore();
  }

  drawMark(g, w / 2, markY, markSize, ink);
  const fallback =
    usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return {
    texture,
    usedFallback: fallback,
    fit: {
      id: book.id,
      overlap,
      droppedEn,
      krSize: Math.round(krSize),
      enSize,
    },
  };
}

export async function makeCoverTexture(
  book: ShelfBook,
  families: FontFamilies,
  anisotropy: number,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Promise<{ texture: Texture; usedFallback: boolean }> {
  await ensureShelfFonts(families);
  const w = 512;
  const h = 768;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = book.cloth;
  g.fillRect(0, 0, w, h);
  if (book.specialPattern && theme.showSpecialPattern) {
    specialTone(g, w, h, book.cloth);
  }
  const ink = inkRgba(book, theme);
  g.fillStyle = ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const top = theme.coverTitlePlacement === "top";
  const titleY = top ? h * 0.28 : h * 0.72;
  const enY = top ? h * 0.36 : h * 0.8;
  const kr = primaryFamily(families.serifKr);
  const enFam = primaryFamily(families.serifEn);
  g.font = `500 ${Math.round(w * 0.07)}px ${kr}`;
  g.fillText(book.name, w / 2, titleY);
  g.font = `400 ${Math.round(w * 0.045)}px ${enFam}`;
  g.fillText(book.nameEn, w / 2, enY);
  const fallback =
    usedFallback(kr, book.name) || usedFallback(enFam, book.nameEn);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return { texture, usedFallback: fallback };
}
