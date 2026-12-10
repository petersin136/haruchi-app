/**
 * /shelf 조절값 전부. 숫자·색을 여기만 고치면 된다.
 * ?debug=1 「현재 값 복사」가 이 형태를 만든다.
 */

export type CategoryId =
  | "law"
  | "history"
  | "poetry"
  | "major"
  | "minor"
  | "gospel"
  | "acts"
  | "paul"
  | "general"
  | "revelation";

export type CoverTitlePlacement = "top" | "bottom";

export type CategoryTheme = {
  id: CategoryId;
  label: string;
  cloth: string;
  height: number;
};

export type ShelfTheme = {
  categories: CategoryTheme[];
  /** 같은 갈래 안 OKLCH 변형 폭 */
  variantAmpL: number;
  variantAmpH: number;
  toneMapping: "Neutral" | "AgX" | "ACES" | "None";
  exposure: number;
  lights: {
    ambient: number;
    hemisphere: number;
    directional: number;
    environment: number;
  };
  shadows: {
    mapSizeDesktop: number;
    mapSizeMobile: number;
    strength: number;
    bias: number;
    normalBias: number;
    radius: number;
    /** 공중 그림자: 책 높이 대비 아래로 내린 비율 */
    floatDrop: number;
    /** 공중 그림자 최대 ΔL (배경 대비) */
    floatMaxDeltaL: number;
    /** 포커스 책 그림자 추가 확대 */
    floatFocusScale: number;
  };
  /** @deprecated 칸 배치에서는 layout.gapPx* 사용 */
  gapFromAvgThickness: number;
  gapDarkness: number;
  bgBase: string;
  /** @deprecated 배경은 bg.* 규칙 사용 */
  bgMixFromCloth: number;
  bgTransitionMs: number;
  /** 가운데 책 H 유지 + 낮은 채도 + L 대비 */
  bg: {
    chroma: number;
    LDarkBook: number;
    LMidBook: number;
    LLightBook: number;
    minDeltaL: number;
    darkBookLMax: number;
    lightBookLMin: number;
  };
  layout: {
    gapPxDesktop: number;
    gapPxMobile: number;
    coverSideMarginPxDesktop: number;
    coverSideMarginPxMobile: number;
    /** 화면에서 모서리 반경 목표(px) — 월드 환산은 mount 시 */
    cornerRadiusPx: number;
    /** 책등 화면 폭 목표 (화면 폭 비율) */
    spineWidthRatioDesktop: number;
    spineWidthRatioMobile: number;
    /** 옆면 최대 허용 화면 폭(px) */
    maxSideFacePx: number;
  };
  studyPaper: string;
  studyFadeMs: number;
  focus: {
    z: number;
    yaw: number;
    lift: number;
    sigma: number;
    /** 바로 옆 책 기울기 상한 (라디안) */
    maxNeighborTilt: number;
    /** 표지 반폭 + 옆책 X반폭 위에 더하는 여유 */
    pushMargin: number;
  };
  book: {
    depth: number;
    minThickness: number;
    maxThickness: number;
    coverOverhang: number;
    cornerRadius: number;
    cornerSegments: number;
  };
  ink: {
    onDark: string;
    onLight: string;
    opacity: number;
    darkLThreshold: number;
  };
  grain: {
    strength: number;
    normalStrength: number;
    roughness: number;
    wallStrength: number;
  };
  coverTitlePlacement: CoverTitlePlacement;
  showSpecialPattern: boolean;
  tapSlopPx: number;
  fallback: {
    windowMs: number;
    minAvgFps: number;
  };
  /** 화면 비율 프레이밍 — 보이는 권수 기준 대신 이걸 씀 */
  framing: {
    /** 가운데 표지 폭 / 화면 폭 */
    coverWidthRatioDesktop: number;
    coverWidthRatioMobile: number;
    /** 가운데 표지 높이 / 화면 높이 */
    coverHeightRatioDesktop: number;
    coverHeightRatioMobile: number;
    /** 앞으로 나와 커지는 최대 비율 (0.08 = 8%) */
    focusGrowMax: number;
    /** 포커스 scale (1 + 이 값). grow와 합쳐 8% 이하 */
    focusScaleBoost: number;
    /** 제목 줄(한글 포함) 아래 ~ 책 윗끝 */
    topClearancePx: number;
    /** 책 아랫끝 ~ 아래 메뉴 */
    bottomClearancePx: number;
  };
  camera: {
    fovDesktop: number;
    fovMobile: number;
    /** resize 가 framing 으로 덮어씀. 초기값·폴백용 */
    zDesktop: number;
    zMobile: number;
  };
};

export const DEFAULT_SHELF_THEME: ShelfTheme = {
  categories: [
    { id: "law", label: "율법서", cloth: "#8C6A5D", height: 1.72 },
    { id: "history", label: "역사서", cloth: "#7D8270", height: 1.72 },
    { id: "poetry", label: "시가서", cloth: "#C9AFA3", height: 1.72 },
    { id: "major", label: "대선지서", cloth: "#3A4556", height: 1.72 },
    { id: "minor", label: "소선지서", cloth: "#8E9AA5", height: 1.72 },
    { id: "gospel", label: "복음서", cloth: "#EEEAE2", height: 1.72 },
    { id: "acts", label: "사도행전", cloth: "#B8956A", height: 1.72 },
    { id: "paul", label: "바울서신", cloth: "#6E8075", height: 1.72 },
    { id: "general", label: "공동서신", cloth: "#C2B6A6", height: 1.72 },
    { id: "revelation", label: "요한계시록", cloth: "#4E3F4B", height: 1.72 },
  ],
  variantAmpL: 0.09,
  variantAmpH: 6,
  toneMapping: "Neutral",
  exposure: 1.02,
  lights: {
    ambient: 0.34,
    hemisphere: 0.48,
    directional: 0.55,
    environment: 0.42,
  },
  shadows: {
    mapSizeDesktop: 1024,
    mapSizeMobile: 512,
    strength: 0.12,
    bias: -0.0005,
    normalBias: 0.025,
    radius: 10,
    floatDrop: 0.1,
    floatMaxDeltaL: 0.12,
    floatFocusScale: 1.55,
  },
  gapFromAvgThickness: 0.18,
  gapDarkness: 0.12,
  bgBase: "#E9E5DE",
  bgMixFromCloth: 0,
  bgTransitionMs: 600,
  bg: {
    chroma: 0.03,
    LDarkBook: 0.87,
    LMidBook: 0.83,
    LLightBook: 0.43,
    minDeltaL: 0.25,
    darkBookLMax: 0.5,
    lightBookLMin: 0.72,
  },
  layout: {
    gapPxDesktop: 8,
    gapPxMobile: 5,
    /** 옆면 ≤6px 위해 표지 여유를 최소화(이웃이 시야 밖으로 밀리지 않게) */
    coverSideMarginPxDesktop: 14,
    coverSideMarginPxMobile: 10,
    cornerRadiusPx: 2.5,
    spineWidthRatioDesktop: 0.06,
    spineWidthRatioMobile: 0.125,
    maxSideFacePx: 6,
  },
  studyPaper: "#FBF7EE",
  studyFadeMs: 250,
  focus: {
    z: 0.28,
    yaw: -Math.PI / 2,
    lift: 0.008,
    sigma: 0.055,
    maxNeighborTilt: 0,
    pushMargin: 0,
  },
  book: {
    /** 세로로 긴 책 — 책등 얇게 */
    depth: 0.82,
    minThickness: 0.055,
    maxThickness: 0.11,
    coverOverhang: 0.01,
    cornerRadius: 0.0035,
    cornerSegments: 3,
  },
  ink: {
    onDark: "#F3EFE7",
    onLight: "#2B2A28",
    opacity: 0.88,
    darkLThreshold: 0.55,
  },
  grain: {
    strength: 0.14,
    normalStrength: 0.12,
    roughness: 0.92,
    wallStrength: 0,
  },
  coverTitlePlacement: "top",
  showSpecialPattern: true,
  tapSlopPx: 6,
  fallback: {
    windowMs: 3000,
    minAvgFps: 30,
  },
  framing: {
    coverWidthRatioDesktop: 0.22,
    coverWidthRatioMobile: 0.42,
    coverHeightRatioDesktop: 0.7,
    coverHeightRatioMobile: 0.64,
    focusGrowMax: 0.08,
    focusScaleBoost: 0.012,
    topClearancePx: 24,
    bottomClearancePx: 40,
  },
  camera: {
    fovDesktop: 13,
    fovMobile: 14,
    zDesktop: 11,
    zMobile: 10,
  },
};

/** 「9~11권」 맞추려 카메라를 당기기 직전·직후 — 보고용 */
export const CAMERA_PULL_HISTORY = {
  beforeChaseZDesktop: 6.4,
  afterChaseZDesktop: 2.5,
  beforeChaseZMobile: 5.6,
  afterChaseZMobile: 2.7,
} as const;

/** SHELF-2(반려본) 조명 — 보고용 대비. */
export const PREVIOUS_LIGHTS = {
  ambient: 0.08,
  hemisphere: 0.16,
  directional: 1.35,
  environment: 0.32,
} as const;

export const SPECIAL_PATTERN_IDS = [
  "genesis",
  "psalms",
  "matthew",
  "mark",
  "luke",
  "john",
  "revelation",
] as const;

export type MarkVariant = "mark-a" | "mark-b";

export const HARUCHI_MARK: Record<
  MarkVariant,
  { id: MarkVariant; label: string; note: string }
> = {
  "mark-a": {
    id: "mark-a",
    label: "하루치 점·가로획",
    note: "작은 원 하나와 짧은 가로획.",
  },
  "mark-b": {
    id: "mark-b",
    label: "열린 책 실루엣",
    note: "두 면이 살짝 벌어진 V형.",
  },
};

export const ACTIVE_MARK: MarkVariant = "mark-a";
