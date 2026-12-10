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
 * Stripe식 원근: 포커스 왼쪽 책은 −yaw(안쪽 옆면), 오른쪽은 +yaw.
 * 열리면 focus.yaw 로 보간.
 */
export function bookYaw(
  index: number,
  focusFloat: number,
  expand: number,
  theme: ShelfTheme,
  hoverAmt = 0,
): number {
  const open = Math.max(0, Math.min(1, expand));
  const dist = index - focusFloat;
  const ad = Math.abs(dist);
  // Stripe: 이웃(|d|≈1)이 가장 많이 기울어 표지 안쪽이 보임. 멀수록 약해짐.
  // (예전 dist/3.5 는 이웃이 거의 안 기울어 납작해 보였음)
  const falloff =
    ad < 0.02 ? 0 : Math.max(0, Math.min(1, 1.05 - (ad - 1) * 0.22));
  const tilt =
    ad < 0.02 ? 0 : Math.sign(dist) * theme.focus.maxNeighborTilt * falloff;
  const hoverTilt =
    hoverAmt > 0 && ad >= 0.02
      ? Math.sign(dist) * theme.focus.hoverYaw * hoverAmt
      : hoverAmt > 0
        ? theme.focus.hoverYaw * 0.35 * hoverAmt
        : 0;
  return (tilt + hoverTilt) * (1 - open) + theme.focus.yaw * open;
}

/**
 * 왼쪽부터 이어 붙이기.
 * 각 책: [여유*e][화면 발자국 폭][여유*e] 뒤이어 [틈]
 * 발자국 = yaw 반영 AABB (이웃 원근 tilt 포함)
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
  yaws: Float32Array;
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
  const yaws = new Float32Array(books.length);
  /* 닫힌 책도 두께를 유지해야 기울였을 때 표지 띠가 보임 */
  const closedDepth = theme.book.depth * 0.94 * 0.9;
  let x = 0;
  for (let i = 0; i < books.length; i += 1) {
    const e = expands[i];
    const yaw = bookYaw(i, focusFloat, e, theme);
    yaws[i] = yaw;
    const scale = 1 + (scaleBoost - 1) * e;
    const depth = e > 0.02 ? theme.book.depth * 0.94 * scale : closedDepth;
    const face = 2 * halfWidthX(books[i].thickness, depth, yaw);
    /* 닫힌 책: 메시·기울기가 틈을 잠식하지 않게 */
    const closedSidePad = (1 - e) * books[i].thickness * 0.06;
    const side = margin * e;
    x += side + closedSidePad;
    lefts[i] = x;
    x += face;
    rights[i] = x;
    x += side + closedSidePad;
    centers[i] = (lefts[i] + rights[i]) / 2;
    widths[i] = face + 2 * side + 2 * closedSidePad;
    if (i < books.length - 1) {
      /* 열린 표지 옆만 추가 암부 — 스파인끼리는 gap 유지 */
      const openPad =
        gap *
        0.25 *
        Math.max(expands[i], expands[i + 1] ?? 0);
      x += gap + openPad;
    }
  }
  return { widths, centers, expands, lefts, rights, primary, yaws };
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
