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
  /** 천(클로스) — Stripe Press식 채도 있는 원단색 */
  cloth: string;
  /**
   * 벽 — 책과 페어로 고른 바탕.
   * 짙은 벽(네이비·버건디) 또는 밝은 뉴트럴 파스텔.
   */
  wall: string;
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
    hoverZ: number;
    hoverLift: number;
    hoverScale: number;
    hoverFollow: number;
    /** 호버 시 가운데를 향해 살짝 더 여는 각 (라디안) */
    hoverYaw: number;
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
  /** Stripe 실측: 책등 T/H ≈ 0.10, gap/spine ≈ 0.35. 스카이라인 ±4% */
  /** 높이 통일 — 들쭉날쭉 스카이라인 금지 */
  categories: [
    /* Stripe Press 레퍼런스 페어: 채도 있는 천 + 대비 벽(딥 or 라이트 뉴트럴) */
    { id: "law", label: "모세오경", cloth: "#6B3F2E", wall: "#E2D6C8", height: 1.1 },
    { id: "history", label: "역사서", cloth: "#4F5C40", wall: "#D6D8CE", height: 1.1 },
    { id: "poetry", label: "시가서", cloth: "#CDB89F", wall: "#EBE4DA", height: 1.1 },
    { id: "major", label: "대선지서", cloth: "#2A3A4E", wall: "#1A2740", height: 1.1 },
    { id: "minor", label: "소선지서", cloth: "#5E6F7E", wall: "#D5DBE2", height: 1.1 },
    { id: "gospel", label: "사복음서", cloth: "#E8E2D6", wall: "#2C2C30", height: 1.1 },
    { id: "acts", label: "사도행전", cloth: "#C4A02A", wall: "#E6E3DB", height: 1.1 },
    { id: "paul", label: "바울서신", cloth: "#355445", wall: "#D2D9D2", height: 1.1 },
    { id: "general", label: "공동서신", cloth: "#A0654E", wall: "#E5D8CC", height: 1.1 },
    { id: "revelation", label: "요한계시록", cloth: "#5C2438", wall: "#3D1528", height: 1.1 },
  ],
  variantAmpL: 0.11,
  variantAmpH: 14,
  toneMapping: "Neutral",
  exposure: 1.02,
  lights: {
    /** 키로 옆면 명암, 필은 과하지 않게 */
    ambient: 0.18,
    hemisphere: 0.3,
    directional: 1.15,
    environment: 0.32,
  },
  shadows: {
    mapSizeDesktop: 2048,
    mapSizeMobile: 1024,
    strength: 0.22,
    bias: -0.0004,
    normalBias: 0.02,
    radius: 6,
    floatDrop: 0.08,
    floatMaxDeltaL: 0.1,
    floatFocusScale: 1.25,
  },
  gapFromAvgThickness: 0.3,
  /** 틈 AO — 넓은 암부에서도 접촉면 명암 */
  gapDarkness: 0.85,
  /**
   * Stripe Press 벽 (배경 전용):
   * 레퍼런스 대비 우리 쪽이 밝고 채도 높은 그린 → 어둡고 차분한 올리브.
   * #2e3228 (rgb 46,50,40). 입자 유지.
   */
  bgBase: "#2e3228",
  bgMixFromCloth: 1,
  bgTransitionMs: 700,
  bg: {
    /** 책 계열 파스텔 벽 — 채도는 낮게, 밝기는 책과 대비 */
    chroma: 0.04,
    LDarkBook: 0.84,
    LMidBook: 0.8,
    LLightBook: 0.74,
    minDeltaL: 0.16,
    darkBookLMax: 0.48,
    lightBookLMin: 0.68,
  },
  layout: {
    /**
     * REF Hamming 표지 옆 암부 ~52px, 스파인 사이는 그보다 좁게.
     * 체감 0.6mm(헤어라인) → 뚜렷한 암부 칼럼.
     */
    gapPxDesktop: 16,
    gapPxMobile: 10,
    coverSideMarginPxDesktop: 16,
    coverSideMarginPxMobile: 10,
    cornerRadiusPx: 5,
    spineWidthRatioDesktop: 0.085,
    spineWidthRatioMobile: 0.15,
    maxSideFacePx: 16,
  },
  studyPaper: "#FBF7EE",
  studyFadeMs: 250,
  focus: {
    z: 0.26,
    /** 표지 + 오른쪽 속지 단면 — 속지 면이 충분히 열리게 */
    yaw: -Math.PI / 2 + 0.62,
    lift: 0.006,
    sigma: 0.055,
    /** Stripe: 이웃 ~24° — 표지 면·이름이 틈에서 분명히 읽힘 */
    maxNeighborTilt: 0.42,
    pushMargin: 0,
    /** 호버: 살짝 앞·살짝 열림 (장난감 점프 금지) */
    hoverZ: 0.035,
    hoverLift: 0.004,
    hoverScale: 0.012,
    hoverFollow: 0,
    hoverYaw: 0.1,
  },
  book: {
    /** 세로로 긴 표지 — depth 키우면 반쪽 화면에서 카메라가 밀려 작아짐 */
    depth: 0.72,
    minThickness: 0.145,
    maxThickness: 0.22,
    coverOverhang: 0.014,
    /** 모서리 끝만 아주 살짝 (실루엣은 거의 직각) */
    cornerRadius: 0.018,
    cornerSegments: 6,
  },
  ink: {
    /** Stripe Press 타이틀 골드 실측 median #ca9e4c */
    onDark: "#CA9E4C",
    onLight: "#2B2A28",
    opacity: 0.88,
    darkLThreshold: 0.55,
  },
  grain: {
    strength: 0.14,
    /** 고운 클로스 — 약하게만 */
    normalStrength: 0.22,
    roughness: 0.9,
    /** 3D 벽은 약하게. 고운 결은 CSS wall-grain-fine */
    wallStrength: 0.35,
  },
  coverTitlePlacement: "top",
  /** 싸구려 물결 패턴 끄기 — 천 결로만 */
  showSpecialPattern: false,
  tapSlopPx: 6,
  fallback: {
    windowMs: 3000,
    minAvgFps: 30,
  },
  framing: {
    /**
     * 분할 반폭(aspect≈1.18)에서도 높이 제약 승리 → 책 ~66–72%.
     * depth 키우면 폭 제약이 이겨 책이 작아짐(버그).
     */
    coverWidthRatioDesktop: 0.4,
    /** 폰: 포커스 표지가 화면 폭의 대부분을 차지 */
    coverWidthRatioMobile: 0.78,
    coverHeightRatioDesktop: 0.62,
    /** 폰: usable 밴드와 함께 쓰임 — 세로로 크게 */
    coverHeightRatioMobile: 0.7,
    focusGrowMax: 0.14,
    focusScaleBoost: 0.05,
    topClearancePx: 72,
    bottomClearancePx: 48,
  },
  camera: {
    fovDesktop: 13,
    fovMobile: 14,
    zDesktop: 8.6,
    zMobile: 7.8,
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
