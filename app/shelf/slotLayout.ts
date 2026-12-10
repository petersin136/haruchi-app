import type { ShelfBook } from "./catalog";
import type { ShelfTheme } from "./shelfTheme";

/** focusFloat 기준으로 각 책의 확장 비율 0..1 (칸 폭 보간용) */
export function expandWeights(focusFloat: number, count: number): Float32Array {
  const w = new Float32Array(count);
  const i0 = Math.max(0, Math.min(count - 1, Math.floor(focusFloat)));
  const i1 = Math.max(0, Math.min(count - 1, Math.ceil(focusFloat)));
  const t = focusFloat - Math.floor(focusFloat);
  if (i0 === i1) {
    w[i0] = 1;
  } else {
    w[i0] = 1 - t;
    w[i1] = t;
  }
  return w;
}

export function halfWidthX(thickness: number, depth: number, yaw: number) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return (thickness / 2) * c + (depth / 2) * s;
}

export function pickPrimary(expands: Float32Array, focusFloat: number): number {
  let primary = Math.ceil(focusFloat);
  let bestE = -1;
  for (let i = 0; i < expands.length; i += 1) {
    if (expands[i] > bestE + 1e-6) {
      bestE = expands[i];
      primary = i;
    } else if (
      Math.abs(expands[i] - bestE) <= 1e-6 &&
      i === Math.ceil(focusFloat)
    ) {
      primary = i;
    }
  }
  return primary;
}

/**
 * 왼쪽부터 이어 붙이기.
 * 각 책: [여유*e][화면 발자국 폭][여유*e] 뒤이어 [틈]
 * 발자국 = yaw 반영 AABB (primary만 회전)
 */
export function slotWidths(
  books: ShelfBook[],
  theme: ShelfTheme,
  focusFloat: number,
  worldPerPx: number,
  narrow: boolean,
): {
  widths: Float32Array;
  centers: Float32Array;
  expands: Float32Array;
  lefts: Float32Array;
  rights: Float32Array;
  primary: number;
} {
  const gapPx = narrow ? theme.layout.gapPxMobile : theme.layout.gapPxDesktop;
  const marginPx = narrow
    ? theme.layout.coverSideMarginPxMobile
    : theme.layout.coverSideMarginPxDesktop;
  const gap = gapPx * worldPerPx;
  const margin = marginPx * worldPerPx;
  const scaleBoost = 1 + theme.framing.focusScaleBoost;
  const expands = expandWeights(focusFloat, books.length);
  const primary = pickPrimary(expands, focusFloat);
  const widths = new Float32Array(books.length);
  const centers = new Float32Array(books.length);
  const lefts = new Float32Array(books.length);
  const rights = new Float32Array(books.length);
  let x = 0;
  for (let i = 0; i < books.length; i += 1) {
    const e = expands[i];
    // primary만 열면 0.5 경계에서 yaw가 한 책에 붙었다 떨어져 끊김 — e>0인 책은 모두 보간
    const open = e > 0.02;
    const yaw = open ? theme.focus.yaw * e : 0;
    const scale = open ? 1 + (scaleBoost - 1) * e : 1;
    const face =
      2 *
      halfWidthX(books[i].thickness, theme.book.depth * 0.94 * scale, yaw);
    const side = margin * e;
    x += side;
    lefts[i] = x;
    x += face;
    rights[i] = x;
    x += side;
    centers[i] = (lefts[i] + rights[i]) / 2;
    widths[i] = face + 2 * side;
    if (i < books.length - 1) x += gap;
  }
  return { widths, centers, expands, lefts, rights, primary };
}

export function focusCenterX(centers: Float32Array, focusFloat: number): number {
  const n = centers.length;
  if (n === 0) return 0;
  const i0 = Math.max(0, Math.min(n - 1, Math.floor(focusFloat)));
  const i1 = Math.max(0, Math.min(n - 1, Math.ceil(focusFloat)));
  const t = focusFloat - Math.floor(focusFloat);
  if (i0 === i1) return centers[i0];
  return centers[i0] + (centers[i1] - centers[i0]) * t;
}
