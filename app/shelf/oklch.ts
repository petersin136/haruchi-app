/** OKLCH / sRGB 변환·보간·명암비. 외부 라이브러리 없음. */

export type RGB = { r: number; g: number; b: number }; // 0..1
export type OKLCH = { L: number; C: number; H: number }; // H in degrees

function srgbToLinear(c: number): number {
  const x = c;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const x = Math.max(0, c);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "").trim();
  const n = h.length === 3
    ? parseInt(h.split("").map((c) => c + c).join(""), 16)
    : parseInt(h, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clamp = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

export function rgbToOklch(rgb: RGB): OKLCH {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.sqrt(a * a + bb * bb);
  let H = (Math.atan2(bb, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function oklchToRgb({ L, C, H }: OKLCH): RGB {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return {
    r: linearToSrgb(r),
    g: linearToSrgb(g),
    b: linearToSrgb(bl),
  };
}

export function hexToOklch(hex: string): OKLCH {
  return rgbToOklch(hexToRgb(hex));
}

export function oklchToHex(c: OKLCH): string {
  return rgbToHex(oklchToRgb(c));
}

function lerpHue(a: number, b: number, t: number): number {
  let d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

/** OKLCH 공간에서 섞음 — 중간에 진흙색이 끼지 않게. */
export function mixOklchHex(a: string, b: string, t: number): string {
  const A = hexToOklch(a);
  const B = hexToOklch(b);
  const u = Math.max(0, Math.min(1, t));
  return oklchToHex({
    L: A.L + (B.L - A.L) * u,
    C: A.C + (B.C - A.C) * u,
    H: lerpHue(A.H, B.H, u),
  });
}

/**
 * 책 천색과 같은 계열의 파스텔 벽.
 * 짙은 책 → 밝은 파스텔, 밝은 책 → 살짝 깊은 더스티 파스텔(대비).
 * 항상 파스텔 대역(L≈0.70–0.88)을 유지한다.
 */
export function backgroundFromClothRules(
  clothHex: string,
  bg: {
    chroma: number;
    LDarkBook: number;
    LMidBook: number;
    LLightBook: number;
    minDeltaL: number;
    darkBookLMax: number;
    lightBookLMin: number;
  },
): string {
  if (!clothHex) return "#e4ddd4";
  const cloth = hexToOklch(clothHex);
  const chroma = bg?.chroma ?? 0.038;
  let L: number;
  if (cloth.L < (bg?.darkBookLMax ?? 0.45)) {
    L = bg?.LDarkBook ?? 0.84;
  } else if (cloth.L > (bg?.lightBookLMin ?? 0.7)) {
    L = bg?.LLightBook ?? 0.74;
  } else {
    L = bg?.LMidBook ?? 0.8;
  }
  // 책과 최소 밝기 차이 — 파스텔 밖으로 나가지 않게 클램프
  const minDelta = bg?.minDeltaL ?? 0.16;
  if (Math.abs(L - cloth.L) < minDelta) {
    L = cloth.L < 0.55 ? Math.min(0.88, cloth.L + minDelta) : Math.max(0.7, cloth.L - minDelta);
  }
  L = Math.max(0.7, Math.min(0.88, L));
  const C = Math.min(
    0.065,
    Math.max(chroma, Math.min(0.055, cloth.C * 0.48 + 0.02)),
  );
  return oklchToHex({ L, C, H: cloth.H });
}

/** @deprecated 6~10% 섞기 — 사용 중단 */
export function backgroundFromCloth(clothHex: string, baseBgHex: string): string {
  const cloth = hexToOklch(clothHex);
  const base = hexToOklch(baseBgHex);
  const L = Math.max(0.1, Math.min(0.92, base.L + (cloth.L - 0.5) * -0.04));
  const C = Math.min(base.C * 1.05, Math.max(base.C * 0.7, cloth.C * 0.35));
  return oklchToHex({ L, C, H: lerpHue(base.H, cloth.H, 0.2) });
}

export function relativeLuminance(rgb: RGB): number {
  const R = srgbToLinear(rgb.r);
  const G = srgbToLinear(rgb.g);
  const B = srgbToLinear(rgb.b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const L1 = relativeLuminance(hexToRgb(fgHex));
  const L2 = relativeLuminance(hexToRgb(bgHex));
  const light = Math.max(L1, L2);
  const dark = Math.min(L1, L2);
  return (light + 0.05) / (dark + 0.05);
}

/** 배경에 대해 명암비 ≥ minRatio 인 글자색. */
export function inkOnBackground(bgHex: string, minRatio = 4.5): string {
  const candidates = ["#1c1917", "#0a0908", "#000000", "#f6f1e7", "#fffaf2", "#ffffff"];
  let best = candidates[0];
  let bestRatio = 0;
  for (const ink of candidates) {
    const r = contrastRatio(ink, bgHex);
    if (r >= minRatio) return ink;
    if (r > bestRatio) {
      bestRatio = r;
      best = ink;
    }
  }
  return best;
}

export function mutateCloth(
  baseHex: string,
  variant: 0 | 1 | 2 | 3,
  ampL: number,
  ampH: number,
): string {
  const o = hexToOklch(baseHex);
  const Loffs = [-ampL, ampL * 0.55, -ampL * 0.4, ampL] as const;
  const Hoffs = [-ampH, ampH * 0.7, ampH, -ampH * 0.55] as const;
  const Coff = [1, 0.88, 0.78, 0.92] as const;
  return oklchToHex({
    L: Math.max(0.12, Math.min(0.92, o.L + Loffs[variant])),
    C: Math.max(0, o.C * Coff[variant]),
    H: (o.H + Hoffs[variant] + 360) % 360,
  });
}

/** 옆면용 — 천색보다 L 만큼 어둡게 */
export function darkenCloth(clothHex: string, deltaL = 0.08): string {
  const o = hexToOklch(clothHex);
  return oklchToHex({
    L: Math.max(0.08, Math.min(0.92, o.L - deltaL)),
    C: o.C,
    H: o.H,
  });
}

/**
 * 그림자/틈 AO용 — H·온기 유지한 채 L만 내림.
 * 노란 책은 그림자에서도 검게 죽지 않고, 어두운 책은 더 깊게.
 */
export function shadeClothForShadow(clothHex: string, amount = 0.55): string {
  const o = hexToOklch(clothHex);
  const t = Math.max(0, Math.min(1, amount));
  // 밝은 천 바닥 L 높게 → 머스타드가 그림자에서도 살아남음
  const floor = o.L >= 0.6 ? 0.24 : o.L >= 0.45 ? 0.14 : 0.06;
  const L = Math.max(floor, o.L * (1 - t * 0.7));
  return oklchToHex({
    L,
    C: Math.max(0.006, o.C * (0.88 - t * 0.18)),
    H: o.H,
  });
}

/**
 * 속지 단면 — 표지 천과 분리된 웜 크림.
 * 천 H를 물려받으면 갈색/세이지 표지에서 속지가 “표지 접힘”처럼 보임.
 */
export function pageTintFromCloth(clothHex: string): string {
  const o = hexToOklch(clothHex);
  const L = Math.min(0.93, Math.max(0.88, 0.92 - Math.max(0, 0.45 - o.L) * 0.06));
  return oklchToHex({
    L,
    C: 0.02,
    H: 82,
  });
}
