"use client";

import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  NeutralToneMapping,
  AgXToneMapping,
  ACESFilmicToneMapping,
  PCFSoftShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type Texture,
  type ToneMapping,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { BookId } from "../bible-reading/books";
import {
  ensureShelfFonts,
  makeCoverMaps,
  makeSpineMaps,
  resetShelfFontCache,
  type SpineFitReport,
} from "./bookLooks";
import {
  backgroundForBook,
  SHELF_BOOKS,
  type ShelfBook,
} from "./catalog";
import { makeCottonMaps } from "./cottonTexture";
import { makeBookParts } from "./makeBookGeometry";
import { makeWallTexture } from "./wallTexture";
import {
  darkenCloth,
  shadeClothForShadow,
  hexToOklch,
  mixOklchHex,
} from "./oklch";
import {
  DEFAULT_SHELF_THEME,
  type ShelfTheme,
} from "./shelfTheme";
import {
  bookYaw,
  focusCenterX,
  halfWidthX as slotHalfWidthX,
  slotWidths,
} from "./slotLayout";

export type ShelfStats = {
  avgFps: number;
  minFps: number;
  p95Ms: number;
  frames: number;
};

export type ColorProbe = {
  mode: "basic" | "lit";
  themeHex: string;
  pixelHex: string;
  pixel: [number, number, number];
  channelDelta: [number, number, number];
  within3: boolean;
  deltaL: number;
};

export type ShelfHandle = {
  dispose: () => void;
  stats: () => ShelfStats;
  setTheme: (theme: ShelfTheme) => void;
  setColorProbe: (on: boolean) => void;
  probeCenter: (mode: "basic" | "lit") => ColorProbe | null;
  goToIndex: (index: number) => void;
  getFocusIndex: () => number;
  fontFallbackCount: () => number;
  getMemory: () => { geometries: number; textures: number };
  debugCoverMaps: () => Array<{
    i: number;
    id: BookId | undefined;
    hasMap: boolean;
    hasBack: boolean;
    color: string;
  }>;
  debugBodyVis: () => Array<{
    i: number;
    id: BookId | undefined;
    vis: boolean;
    e: number;
  }>;
  forceCoverBasic: (index?: number) => boolean;
  debugCoverDataUrl: (index?: number) => string | null;
  countVisibleBooks: () => number;
  setScrollProgress: (fromIndex: number, toIndex: number, t: number) => void;
  debugLayout: () => Array<{
    i: number;
    name: string;
    x: number;
    z: number;
    yawDeg: number;
    center: number;
  }>;
  /** 가운데 표지의 화면 비율·여백 실측 */
  measureFocusCover: () => {
    widthRatio: number;
    heightRatio: number;
    topClearPx: number;
    bottomClearPx: number;
    spinesLeft: number;
    spinesRight: number;
    grow: number;
    camZ: number;
    focusZ: number;
    fov: number;
    maxSideFacePx: number;
    sideFaceSamples: Array<{ i: number; name: string; px: number }>;
  } | null;
  measureNeighborSideFacesPx: () => {
    maxPx: number;
    samples: Array<{ i: number; name: string; px: number }>;
  };
  /** 화면 투영 기반 배치 검사 */
  runLayoutCheck: (opts?: {
    settleIndices?: number[];
    transitionPairs?: Array<[number, number]>;
    wheelBursts?: number;
  }) => LayoutCheckResult;
  getSpineFits: () => SpineFitReport[];
  getBackgroundTable: () => Array<{ id: string; name: string; cloth: string; background: string; clothL: number; bgL: number; bgC: number }>;
};

export type LayoutCheckFrame = {
  label: string;
  focusFloat: number;
  orderOk: boolean;
  overlapPxMax: number;
  gapViolations: number;
  issues: string[];
};

export type LayoutCheckResult = {
  frames: LayoutCheckFrame[];
  violationFrames: number;
  spineOverlapCount: number;
  maxSideFacePx: number;
};

type MountOptions = {
  canvas: HTMLCanvasElement;
  serifKr: string;
  serifEn: string;
  debug?: boolean;
  theme?: ShelfTheme;
  onFocus: (id: BookId, background: string) => void;
  onRead: (id: BookId) => void;
  onFallback: () => void;
  onBackground: (hex: string) => void;
  /** 제목·메뉴가 차지하는 위·아래 px (풀블리드 여백용) */
  getChromeInsets?: () => { top: number; bottom: number };
};

function damp(a: number, b: number, lambda: number, dt: number) {
  return b + (a - b) * Math.exp(-lambda * dt);
}

function nearestIndex(scroll: number) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < SHELF_BOOKS.length; i += 1) {
    const d = Math.abs(SHELF_BOOKS[i].center - scroll);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function toneOf(name: ShelfTheme["toneMapping"]): ToneMapping {
  if (name === "AgX") return AgXToneMapping;
  if (name === "ACES") return ACESFilmicToneMapping;
  if (name === "None") return NoToneMapping;
  return NeutralToneMapping;
}

function emptyStats(): ShelfStats {
  return { avgFps: 0, minFps: 0, p95Ms: 0, frames: 0 };
}

function hexToByte(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: [number, number, number]) {
  return (
    "#" +
    rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")
  );
}

function stubHandle(): ShelfHandle {
  return {
    dispose() {},
    stats: emptyStats,
    setTheme() {},
    setColorProbe() {},
    probeCenter: () => null,
    goToIndex() {},
    getFocusIndex: () => 0,
    fontFallbackCount: () => 0,
    getMemory: () => ({ geometries: 0, textures: 0 }),
    debugCoverMaps: () => [],
    debugBodyVis: () => [],
    forceCoverBasic: () => false,
    debugCoverDataUrl: () => null,
    countVisibleBooks: () => 0,
    setScrollProgress() {},
    debugLayout: () => [],
    measureFocusCover: () => null,
    measureNeighborSideFacesPx: () => ({ maxPx: 0, samples: [] }),
    runLayoutCheck: () => ({
      frames: [],
      violationFrames: 0,
      spineOverlapCount: 0,
      maxSideFacePx: 0,
    }),
    getSpineFits: () => [],
    getBackgroundTable: () => [],
  };
}

/** 회전 yaw 후 X축 AABB 반폭 (두께·깊이). */
function halfWidthX(thickness: number, depth: number, yaw: number) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return (thickness / 2) * c + (depth / 2) * s;
}

export function mountShelf(opts: MountOptions): ShelfHandle {
  let disposed = false;
  let theme = opts.theme ?? DEFAULT_SHELF_THEME;
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(r: T): T => {
    disposables.push(r);
    return r;
  };

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas: opts.canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
      preserveDrawingBuffer: !!opts.debug,
    });
  } catch {
    opts.onFallback();
    return stubHandle();
  }
  if (!renderer.getContext()) {
    opts.onFallback();
    return stubHandle();
  }

  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = toneOf(theme.toneMapping);
  renderer.toneMappingExposure = theme.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setClearColor(new Color(SHELF_BOOKS[0].background), 1);

  const narrow0 =
    typeof window !== "undefined"
      ? window.innerWidth < 800 || window.innerHeight < 520
      : false;
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.08, 60);
  camera.position.set(0, 0.02, theme.camera.zDesktop);
  camera.lookAt(0, -0.02, 0);

  const hemi = new HemisphereLight("#fff8ef", "#d9d2c8", theme.lights.hemisphere);
  scene.add(hemi);
  const ambient = new AmbientLight("#fff6ea", theme.lights.ambient);
  scene.add(ambient);
  // 정면·약간 위 — 하단 드롭이 짧게 붙게
  const sun = new DirectionalLight("#fff1e0", theme.lights.directional);
  sun.position.set(-0.4, 2.8, 8.5);
  sun.target.position.set(0, -0.02, 0);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(
    narrow0 ? theme.shadows.mapSizeMobile : theme.shadows.mapSizeDesktop,
    narrow0 ? theme.shadows.mapSizeMobile : theme.shadows.mapSizeDesktop,
  );
  sun.shadow.bias = theme.shadows.bias;
  sun.shadow.normalBias = theme.shadows.normalBias;
  sun.shadow.radius = theme.shadows.radius;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 28;
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -5;
  sun.shadow.radius = theme.shadows.radius;
  scene.add(sun);

  let envTexture: Texture | null = null;
  try {
    const pmrem = new PMREMGenerator(renderer);
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    scene.environmentIntensity = theme.lights.environment;
    pmrem.dispose();
  } catch (err) {
    console.warn("[shelf] RoomEnvironment failed", err);
  }

  const trackGroup = new Group();
  scene.add(trackGroup);

  // 벽: 풀컬러 다층 그레인 맵. color=#fff 고정 (곱셈 틴트 금지).
  // toneMapped:false — 톤맵이 올리브를 진한 그레이로 죽이던 원인
  const wallTex = track(
    makeWallTexture({
      baseHex: theme.bgBase,
      strength: theme.grain.wallStrength,
      size: 512,
      anisotropy: Math.min(4, anisotropy),
    }),
  );
  /* Standard + receiveShadow — 키라이트가 벽에 소프트 드롭을 그림.
     MeshBasic는 그림자를 못 받아서 책이 벽에 붙어 보였음. */
  const wallMat = new MeshStandardMaterial({
    map: wallTex,
    color: new Color("#ffffff"),
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0,
    toneMapped: false,
  });
  const wall = new Mesh(new PlaneGeometry(28, 14), wallMat);
  wall.position.set(0, 0.1, -1.35);
  /* 실사영 그림자는 하단을 길게 뭉개므로 벽은 받지 않음 */
  wall.receiveShadow = false;
  wall.castShadow = false;
  scene.add(wall);

  // 포커스 책 뒤 소프트 드롭 — 작고 은은히 (일자 밴드 금지)
  const shelfDropCanvas = document.createElement("canvas");
  shelfDropCanvas.width = 256;
  shelfDropCanvas.height = 128;
  {
    const g = shelfDropCanvas.getContext("2d")!;
    const grd = g.createRadialGradient(128, 72, 6, 128, 64, 100);
    grd.addColorStop(0, "rgba(255,255,255,0.5)");
    grd.addColorStop(0.4, "rgba(255,255,255,0.18)");
    grd.addColorStop(0.75, "rgba(255,255,255,0.04)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
  }
  const shelfDropTex = new CanvasTexture(shelfDropCanvas);
  shelfDropTex.colorSpace = SRGBColorSpace;
  const shelfDrop = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      map: shelfDropTex,
      color: new Color("#12140f"),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  /* 전체 드롭은 하단을 길게 뭉개므로 끔 — 책별 짧은 접촉만 */
  shelfDrop.visible = false;
  shelfDrop.position.set(0, -0.08, -1.33);
  shelfDrop.scale.set(2.2, 1.5, 1);
  shelfDrop.renderOrder = -5;
  scene.add(shelfDrop);

  const bookGroups: Group[] = [];
  const coverMats: MeshStandardMaterial[] = [];
  const backCoverMats: MeshStandardMaterial[] = [];
  const spineMats: MeshStandardMaterial[] = [];
  const clothMats: MeshStandardMaterial[] = [];
  const coverMeshes: Mesh[] = [];
  const bodyMeshes: Mesh[] = [];
  const floatShadows: Mesh[] = [];
  const wallShadows: Mesh[] = [];
  /** 책 사이 틈 암부(AO) — 밝은 젓가락 금지, 어두운 소프트만 */
  const gapAOs: Mesh[] = [];
  const sideMeshes: Array<[Mesh, Mesh]> = [];
  const probeBasics: MeshBasicMaterial[] = [];
  const spineFits: SpineFitReport[] = [];
  let slotCenters: Float32Array = new Float32Array(
    SHELF_BOOKS.map((b) => b.center),
  );
  let slotExpand: Float32Array = new Float32Array(SHELF_BOOKS.length);

  let cottonColor: Texture | null = null;
  let cottonNormal: Texture | null = null;
  let cottonRough: Texture | null = null;
  let fontFallbacks = 0;
  let colorProbe = false;
  let fonts: { serifKr: string; serifEn: string } = {
    serifKr: opts.serifKr,
    serifEn: opts.serifEn,
  };

  let focusFloat = 0;
  let vel = 0;
  let targetFocus: number | null = null;
  let focusIndex = 0;
  let bgBlendT = 1; // 1 = settled on bgTo
  let pointerId: number | null = null;
  let pointerX = 0;
  let downX = 0;
  let downY = 0;
  let dragged = false;
  let hitIndex: number | null = null;
  let hoverIndex: number | null = null;
  let hoverSmooth = 0;
  let hoverTarget = 0;
  let cursorNx = 0;
  let cursorNy = 0;
  const dts: number[] = [];
  let frameIndex = 0;
  let fpsWindow: number[] = [];
  let bgFrom = SHELF_BOOKS[0].background;
  let bgTo = SHELF_BOOKS[0].background;
  let bgT = 1;
  let bgClock = 0;
  let lastInput = performance.now();
  let lastTime = performance.now();
  let raf = 0;
  let running = true;
  const pointer = new Vector2();
  const raycaster = new Raycaster();
  const builtLabels = new Set<number>();

  /** Stripe 하단 — 책마다 짧은 타원. 가로로 안 이어지게 */
  const makeFloatShadowMap = (): Texture => {
    const s = 256;
    const c = document.createElement("canvas");
    c.width = s;
    c.height = s;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, s, s);
    g.save();
    g.translate(s * 0.5, s * 0.28);
    g.scale(0.92, 0.55);
    const grd = g.createRadialGradient(0, 0, 1, 0, s * 0.02, s * 0.38);
    grd.addColorStop(0, "rgba(255,255,255,0.9)");
    grd.addColorStop(0.22, "rgba(255,255,255,0.42)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.12)");
    grd.addColorStop(0.78, "rgba(255,255,255,0.03)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, s * 0.48, 0, Math.PI * 2);
    g.fill();
    g.restore();
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return track(tex);
  };

  /** 책 뒤 벽 그림자 — 위·아래 페이드로 일자 밴드 방지 */
  const makeWallShadowMap = (): Texture => {
    const s = 256;
    const c = document.createElement("canvas");
    c.width = s;
    c.height = s;
    const g = c.getContext("2d")!;
    // 세로로 길쭉한 타원 + 상단 더 빨리 사라짐
    const grd = g.createRadialGradient(
      s * 0.5,
      s * 0.55,
      s * 0.015,
      s * 0.5,
      s * 0.52,
      s * 0.48,
    );
    grd.addColorStop(0, "rgba(255,255,255,0.42)");
    grd.addColorStop(0.35, "rgba(255,255,255,0.16)");
    grd.addColorStop(0.65, "rgba(255,255,255,0.04)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    // 상단 페이드 — 책 윗선이 일자로 안 끊기게
    const topFade = g.createLinearGradient(0, 0, 0, s * 0.35);
    topFade.addColorStop(0, "rgba(0,0,0,1)");
    topFade.addColorStop(0.55, "rgba(0,0,0,0.35)");
    topFade.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = topFade;
    g.fillRect(0, 0, s, s * 0.35);
    g.globalCompositeOperation = "source-over";
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return track(tex);
  };

  let floatShadowMap: Texture | null = null;
  let focusShadowMap: Texture | null = null;
  let wallShadowMap: Texture | null = null;

  const applyCloth = (mat: MeshStandardMaterial, cloth: string) => {
    mat.color.set(cloth);
    if (cottonColor) {
      mat.map = cottonColor;
      mat.map.repeat.set(3.2, 3.2);
    }
    if (cottonNormal) {
      mat.normalMap = cottonNormal;
      mat.normalMap.repeat.set(3.2, 3.2);
      mat.normalScale.set(
        theme.grain.normalStrength,
        theme.grain.normalStrength,
      );
    }
    if (cottonRough) {
      mat.roughnessMap = cottonRough;
    }
    mat.roughness = theme.grain.roughness;
    mat.metalness = 0;
    mat.needsUpdate = true;
  };

  const applyFaceMaps = (
    mat: MeshStandardMaterial,
    maps: {
      map: Texture;
      roughnessMap: Texture;
      metalnessMap: Texture;
      normalMap: Texture;
    },
    opts?: { keepAlbedoContrast?: boolean },
  ) => {
    mat.map = maps.map;
    mat.roughnessMap = maps.roughnessMap;
    mat.normalMap = maps.normalMap;
    mat.normalScale.set(0.55, 0.55);
    mat.color.set("#ffffff");
    if (opts?.keepAlbedoContrast) {
      /* 표지 박 글씨 — metalnessMap·조명에 알베도가 묻히지 않게 */
      mat.metalnessMap = null;
      mat.metalness = 0;
      mat.roughness = 0.88;
      mat.roughnessMap = null;
      mat.emissiveMap = maps.map;
      mat.emissive.set("#ffffff");
      mat.emissiveIntensity = 0.35;
    } else {
      mat.metalnessMap = maps.metalnessMap;
      mat.roughness = 1;
      mat.metalness = 1;
      mat.emissiveMap = null;
      mat.emissiveIntensity = 0;
    }
    mat.needsUpdate = true;
  };

  const ensureLabels = async (index: number) => {
    if (builtLabels.has(index) || disposed) return;
    builtLabels.add(index);
    const book = SHELF_BOOKS[index];
    const [spine, cover] = await Promise.all([
      makeSpineMaps(book, fonts, anisotropy, theme),
      makeCoverMaps(book, fonts, anisotropy, theme),
    ]);
    if (spine.usedFallback) fontFallbacks += 1;
    if (cover.usedFallback) fontFallbacks += 1;
    if (disposed) {
      spine.map.dispose();
      spine.roughnessMap.dispose();
      spine.metalnessMap.dispose();
      spine.normalMap.dispose();
      cover.map.dispose();
      cover.roughnessMap.dispose();
      cover.metalnessMap.dispose();
      cover.normalMap.dispose();
      return;
    }
    track(spine.map);
    track(spine.roughnessMap);
    track(spine.metalnessMap);
    track(spine.normalMap);
    track(cover.map);
    track(cover.roughnessMap);
    track(cover.metalnessMap);
    track(cover.normalMap);
    spineFits[index] = spine.fit;
    applyFaceMaps(spineMats[index], spine);
    applyFaceMaps(coverMats[index], cover, { keepAlbedoContrast: true });
    applyFaceMaps(backCoverMats[index], cover, { keepAlbedoContrast: true });
  };

  const buildBooks = async () => {
    resetShelfFontCache();
    await ensureShelfFonts(fonts);
    const cotton = makeCottonMaps(512, anisotropy);
    cottonColor = track(cotton.color);
    cottonNormal = track(cotton.normal);
    cottonRough = track(cotton.roughness);
    wallMat.needsUpdate = true;

    if (!floatShadowMap) floatShadowMap = makeFloatShadowMap();
    if (!focusShadowMap) {
      // 열린 표지용 — 알파 코어를 크게 (넓은 판에서도 진하게)
      const s = 256;
      const c = document.createElement("canvas");
      c.width = s;
      c.height = s;
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, s, s);
      const grd = g.createRadialGradient(
        s * 0.5,
        s * 0.2,
        4,
        s * 0.5,
        s * 0.35,
        s * 0.62,
      );
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.3, "rgba(255,255,255,0.95)");
      grd.addColorStop(0.55, "rgba(255,255,255,0.55)");
      grd.addColorStop(0.8, "rgba(255,255,255,0.15)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
      focusShadowMap = track(new CanvasTexture(c));
      focusShadowMap.colorSpace = SRGBColorSpace;
      focusShadowMap.needsUpdate = true;
    }
    if (!wallShadowMap) wallShadowMap = makeWallShadowMap();

    for (let i = 0; i < SHELF_BOOKS.length; i += 1) {
      const book = SHELF_BOOKS[i];
      const clothMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
        }),
      );
      applyCloth(clothMat, book.cloth);
      // 옆면 = 천색 그대로. 그림자는 조명으로만 → 노란 책은 그림자에서도 머스타드 유지
      const sideMat = track(
        new MeshStandardMaterial({
          color: book.cloth,
          roughness: Math.min(0.95, theme.grain.roughness + 0.04),
          metalness: 0,
          map: cottonColor ?? undefined,
          normalMap: cottonNormal ?? undefined,
          roughnessMap: cottonRough ?? undefined,
          normalScale: cottonNormal
            ? new Vector2(
                theme.grain.normalStrength * 0.7,
                theme.grain.normalStrength * 0.7,
              )
            : undefined,
        }),
      );
      // 위·아래 단면: 천보다 어둡게 (띠처럼 튀지 않게)
      const topBottomMat = track(
        new MeshStandardMaterial({
          color: darkenCloth(book.cloth, 0.14),
          roughness: 0.94,
          metalness: 0,
          map: cottonColor ?? undefined,
          normalMap: cottonNormal ?? undefined,
          normalScale: cottonNormal
            ? new Vector2(0.1, 0.1)
            : undefined,
        }),
      );
      const pageMat = track(
        new MeshStandardMaterial({
          color: darkenCloth(book.cloth, 0.18),
          roughness: 0.96,
          metalness: 0,
        }),
      );
      const spineMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
          color: book.cloth,
        }),
      );
      const coverMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
          color: book.cloth,
        }),
      );
      const backCoverMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
          color: book.cloth,
        }),
      );
      const shadowMat = track(
        new MeshBasicMaterial({
          map: floatShadowMap,
          color: new Color("#0c0e0a"),
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
          depthTest: false,
          toneMapped: false,
          side: 2, // DoubleSide — 벽·책 깊이와 무관하게 접촉부 표시
        }),
      );
      const wallShMat = track(
        new MeshBasicMaterial({
          map: wallShadowMap,
          color: new Color("#12140f"),
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
          depthTest: true,
          toneMapped: false,
        }),
      );
      const parts = makeBookParts(book, theme, {
        pages: pageMat,
        cloth: clothMat,
        side: sideMat,
        spine: spineMat,
        cover: coverMat,
        backCover: backCoverMat,
        topBottom: topBottomMat,
        floatShadow: shadowMat,
        wallShadow: wallShMat,
      });
      const shadowH = book.height * 0.2;
      // 책 yaw에 안 묶이게 — trackGroup 직속으로 벽면 접촉 그림자
      parts.root.remove(parts.floatShadow);
      parts.floatShadow.position.set(
        book.center,
        -book.height * 0.5 - shadowH * 0.42,
        -1.28,
      );
      parts.floatShadow.rotation.set(0, 0, 0);
      trackGroup.add(parts.floatShadow);
      parts.root.position.set(book.center, 0, 0);
      parts.root.userData.index = i;
      trackGroup.add(parts.root);
      bookGroups.push(parts.root);
      clothMats.push(clothMat);
      spineMats.push(spineMat);
      coverMats.push(coverMat);
      backCoverMats.push(backCoverMat);
      coverMeshes.push(parts.cover);
      bodyMeshes.push(parts.body);
      parts.cover.renderOrder = 2;
      floatShadows.push(parts.floatShadow);
      wallShadows.push(parts.wallShadow);
      sideMeshes.push([parts.sideL, parts.sideR]);
      probeBasics.push(
        track(new MeshBasicMaterial({ color: book.cloth })),
      );
    }

    // 틈 AO: 접촉면 진하고, 틈 안쪽으로 빠르게 감쇠
    const aoCanvas = document.createElement("canvas");
    aoCanvas.width = 64;
    aoCanvas.height = 8;
    const aoCtx = aoCanvas.getContext("2d")!;
    const aoGrad = aoCtx.createLinearGradient(0, 0, 64, 0);
    aoGrad.addColorStop(0, "rgba(255,255,255,1)");
    aoGrad.addColorStop(0.12, "rgba(255,255,255,0.82)");
    aoGrad.addColorStop(0.32, "rgba(255,255,255,0.38)");
    aoGrad.addColorStop(0.55, "rgba(255,255,255,0.1)");
    aoGrad.addColorStop(0.82, "rgba(255,255,255,0.02)");
    aoGrad.addColorStop(1, "rgba(255,255,255,0)");
    aoCtx.fillStyle = aoGrad;
    aoCtx.fillRect(0, 0, 64, 8);
    const aoMap = track(new CanvasTexture(aoCanvas));
    aoMap.colorSpace = SRGBColorSpace;
    for (let i = 0; i < SHELF_BOOKS.length - 1; i += 1) {
      for (let k = 0; k < 2; k += 1) {
        const cloth =
          k === 0 ? SHELF_BOOKS[i].cloth : SHELF_BOOKS[i + 1].cloth;
        const aoMat = track(
          new MeshBasicMaterial({
            map: aoMap,
            color: new Color(shadeClothForShadow(cloth, 0.62)),
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
            toneMapped: false,
            side: DoubleSide,
          }),
        );
        const ao = new Mesh(new PlaneGeometry(1, 1), aoMat);
        ao.renderOrder = -1;
        ao.userData.gapEdge = k; // 0=right of i, 1=left of i+1
        ao.userData.cloth = cloth;
        trackGroup.add(ao);
        gapAOs.push(ao);
      }
    }

    for (let i = 0; i < Math.min(12, SHELF_BOOKS.length); i += 1) {
      void ensureLabels(i);
    }
    for (let i = 12; i < SHELF_BOOKS.length; i += 1) {
      void ensureLabels(i);
    }
    applySlots(focusFloat);
    const hex0 = bookBg(0);
    // 벽은 책 계열 파스텔로 다시 칠함
    wallMat.color.set("#ffffff");
    paintWall(hex0);
    renderer.setClearColor(new Color(hex0), 1);
    opts.onBackground(hex0);
  };

  void buildBooks().catch((err) => {
    console.warn("[shelf] build failed, retrying once", err);
    void buildBooks().catch((err2) => {
      console.warn("[shelf] build retry failed", err2);
      if (!disposed) opts.onFallback();
    });
  });

  const clampFocus = (v: number) =>
    Math.max(0, Math.min(SHELF_BOOKS.length - 1, v));

  const bookBg = (i: number) => backgroundForBook(SHELF_BOOKS[i], theme);

  /** 세로 폰 + 가로 폰(낮은 높이) — 데스크탑 Stripe 프레이밍과 분리 */
  const isNarrow = () => {
    const w = opts.canvas.clientWidth;
    const h = opts.canvas.clientHeight;
    return w < 800 || h < 520;
  };

  const focusScaleOf = () => 1 + theme.framing.focusScaleBoost;

  /** growMax·scaleBoost를 지키며 쓸 수 있는 focus.z 상한 */
  const cappedFocusZ = (camZ: number) => {
    const growCap = 1 + theme.framing.focusGrowMax;
    const scale = focusScaleOf();
    // scale * camZ / (camZ - fz) ≤ growCap
    const maxFz = camZ * (1 - scale / growCap);
    return Math.max(0, Math.min(theme.focus.z, maxFz));
  };

  const resize = () => {
    const w = opts.canvas.clientWidth;
    const h = opts.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const narrow = isNarrow();
    const fov = narrow ? theme.camera.fovMobile : theme.camera.fovDesktop;
    camera.fov = fov;
    camera.aspect = w / h;

    const insets = opts.getChromeInsets?.() ?? { top: 0, bottom: 0 };
    // 인셋 = 실측 크롬(+소패딩). theme clearance 는 더하지 않음(이중 차감 방지)
    const safeTop = Math.max(0, insets.top);
    const safeBottom = Math.max(0, insets.bottom);
    const safeH = Math.max(1, h - safeTop - safeBottom);

    const focusBook =
      SHELF_BOOKS[Math.max(0, Math.min(SHELF_BOOKS.length - 1, focusIndex))];
    const scale = focusScaleOf();
    const coverW = theme.book.depth * 0.94 * scale;
    const coverH = focusBook.height * 0.94 * scale;

    const ratioW = narrow
      ? theme.framing.coverWidthRatioMobile
      : theme.framing.coverWidthRatioDesktop;
    const ratioH = narrow
      ? theme.framing.coverHeightRatioMobile
      : theme.framing.coverHeightRatioDesktop;

    // 좁은 화면: 책 높이를 타이틀~하단 바 사이(usable) 비율로 — 위 잘림·아래 공백 방지
    const usableFrac = Math.max(0.35, safeH / h);
    const heightRatioSafe = narrow
      ? Math.min(ratioH, usableFrac * 0.82)
      : ratioH;
    const vFov = (fov * Math.PI) / 180;
    const tanHalf = Math.tan(vFov / 2);
    // 실측이 이론보다 조금 크게 나와 거리를 보정
    const projPad = 1.02;
    const distForW = (coverW * projPad) / (ratioW * 2 * tanHalf * camera.aspect);
    const distForH = (coverH * projPad) / (heightRatioSafe * 2 * tanHalf);
    let dist = Math.max(distForW, distForH);

    // 임시 camZ로 focusZ 캡 → dist = camZ - focusZ 이므로 한 번 풀기
    let camZ =
      (narrow ? theme.camera.zMobile : theme.camera.zDesktop) || dist + 0.3;
    for (let i = 0; i < 4; i += 1) {
      const fz = cappedFocusZ(camZ);
      camZ = dist + fz;
    }
    camera.position.z = camZ;

    const fz = cappedFocusZ(camZ);
    const halfVisAtFocus = tanHalf * (camZ - fz);
    // 데스크탑: Stripe ≈ 0.49 + ~1.5cm(57px) 아래로. 모바일: 크롬 사이 밴드 중앙
    const bookDownPx = 57;
    const visualCenterFromTop = narrow
      ? (safeTop + safeH * 0.5 + bookDownPx) / h
      : 0.49 + bookDownPx / h;
    const midNdcY = 1 - 2 * visualCenterFromTop;
    const lookY = -midNdcY * halfVisAtFocus;
    camera.position.y = lookY;
    camera.updateProjectionMatrix();
    camera.lookAt(0, lookY, 0);

    // store for step()
    (camera.userData as { focusZCap?: number }).focusZCap = fz;

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    const map = narrow
      ? theme.shadows.mapSizeMobile
      : theme.shadows.mapSizeDesktop;
    sun.shadow.mapSize.set(map, map);
  };

  const worldPerPx = () => {
    const vFov = (camera.fov * Math.PI) / 180;
    const visibleH = 2 * Math.tan(vFov / 2) * camera.position.z;
    return (visibleH * camera.aspect) / Math.max(1, opts.canvas.clientWidth);
  };

  const pick = (clientX: number, clientY: number): number | null => {
    const rect = opts.canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(bookGroups, true);
    for (const hit of hits) {
      let node: Object3D | null = hit.object;
      while (node) {
        const index = (node.userData as { index?: number }).index;
        if (typeof index === "number") return index;
        node = node.parent;
      }
    }
    return null;
  };

  let wallBgHex = theme.bgBase;
  const paintWall = (hex: string) => {
    if (hex === wallBgHex) return;
    wallBgHex = hex;
    try {
      wallMat.map?.dispose();
    } catch {
      /* ignore */
    }
    wallMat.map = track(
      makeWallTexture({
        baseHex: hex,
        strength: theme.grain.wallStrength,
        size: 512,
        anisotropy: Math.min(4, anisotropy),
      }),
    );
    wallMat.needsUpdate = true;
  };

  const setBgTarget = (hex: string) => {
    bgFrom = mixOklchHex(bgFrom, bgTo, bgT);
    bgTo = hex;
    bgT = 0;
    bgClock = 0;
    paintWall(hex);
  };

  const applySlots = (f: number) => {
    if (!bookGroups.length) return;
    const wpp = worldPerPx();
    const slots = slotWidths(SHELF_BOOKS, theme, f, wpp, isNarrow());
    slotCenters = slots.centers;
    slotExpand = slots.expands;
    const camZ = camera.position.z;
    const focusZCap = cappedFocusZ(camZ);
    const focusScale = focusScaleOf();
    void slots.primary;
    // 호버는 느리게 댐핑 — 튀는 장난감 느낌 제거
    hoverSmooth += (hoverTarget - hoverSmooth) * 0.08;
    for (let i = 0; i < bookGroups.length; i += 1) {
      const e = slotExpand[i];
      const open = e > 0.02;
      const group = bookGroups[i];
      const isHover = hoverIndex === i && pointerId == null;
      const hov = isHover ? hoverSmooth : 0;
      const yaw = bookYaw(i, f, e, theme, hov);
      // 커서 따라다니기 없음 — 앞으로 살짝 + 기울기만 (3D)
      group.position.x = slotCenters[i];
      group.position.y =
        (open ? theme.focus.lift * e : 0) + theme.focus.hoverLift * hov;
      group.position.z =
        (open ? focusZCap * e : 0) + theme.focus.hoverZ * hov;
      group.rotation.y = yaw;
      const sxy =
        (open ? 1 + (focusScale - 1) * e : 1) *
        (1 + theme.focus.hoverScale * hov);
      /* 닫힌 책 depth.z≈1 — 납작하면 기울여도 표지 안쪽이 안 보임 */
      const sz = 0.9 + 0.1 * e;
      group.scale.set(sxy, sxy, sz);
      const book = SHELF_BOOKS[i];
      const zInv = 1 / Math.max(0.25, group.scale.z);
      const wallZ = -1.32;
      const sh = floatShadows[i];
      if (sh) {
        /* Stripe: 책마다 짧은 접촉 그림자 — 기울기 발자국 폭 반영 */
        const focusMul = 1 + (theme.shadows.floatFocusScale - 1) * e * 0.2;
        const yBookBot = group.position.y - book.height * 0.5 * sxy;
        const shadowH = book.height * (0.14 + 0.06 * e) * sxy;
        const yawAbs = Math.abs(yaw);
        const faceW =
          e > 0.35
            ? theme.book.depth * 0.85 * sxy
            : (book.thickness * Math.cos(yawAbs) +
                theme.book.depth * sz * Math.sin(yawAbs)) *
              (2.4 + 0.5 * e) *
              sxy;
        sh.visible = true;
        sh.renderOrder = 10;
        sh.rotation.set(0, 0, 0);
        sh.position.set(
          slotCenters[i],
          yBookBot - shadowH * 0.35,
          group.position.z + 0.14,
        );
        sh.scale.set(
          Math.max(faceW * focusMul * (1 + 0.04 * hov), 0.12),
          Math.max(shadowH, 0.09),
          1,
        );
        const mat = sh.material as MeshBasicMaterial;
        if (mat.map !== floatShadowMap) {
          mat.map = floatShadowMap;
          mat.needsUpdate = true;
        }
        mat.color.set("#050605");
        mat.opacity = 0.72 + 0.14 * e + 0.05 * hov;
        mat.transparent = true;
        mat.depthTest = false;
        mat.depthWrite = false;
      }
      const wsh = wallShadows[i];
      if (wsh) {
        /* 기울인 책 뒤 벽 접촉 그림자 */
        const yawAbs = Math.abs(yaw);
        wsh.visible = e > 0.35 || yawAbs > 0.06;
        wsh.rotation.y = -group.rotation.y;
        wsh.scale.set(
          Math.max(
            book.thickness * 1.2 + theme.book.depth * sz * Math.sin(yawAbs) * 0.8,
            0.07,
          ) * (1.02 + 0.1 * e),
          book.height * (0.75 + 0.05 * e),
          1,
        );
        wsh.position.z = (wallZ - group.position.z) * zInv;
        wsh.position.x = 0.01;
        wsh.position.y = -book.height * 0.02;
        const mat = wsh.material as MeshBasicMaterial;
        mat.opacity = 0.12 + 0.1 * e + yawAbs * 0.25;
      }
      const sides = sideMeshes[i];
      if (sides) {
        /* 기울이면 표지/뒷표지 보드가 보여야 함 */
        sides[0].visible = true;
        sides[1].visible = e > 0.08 && e < 0.6;
      }
      const body = bodyMeshes[i];
      if (body) {
        /* 열리면 body 옆벽이 표지를 가림 — 포커스에선 숨김 */
        body.visible = e < 0.55;
      }
      void ensureLabels(i);
    }

    // 틈 AO — 넓은 틈에서도 양쪽 접촉 명암이 읽히게
    const gapCount = SHELF_BOOKS.length - 1;
    for (let i = 0; i < gapCount; i += 1) {
      const h0 = faceHalfWorld(i);
      const h1 = faceHalfWorld(i + 1);
      const right0 = slotCenters[i] + h0;
      const left1 = slotCenters[i + 1] - h1;
      const gw = Math.max(0.002, left1 - right0);
      const avgH =
        (SHELF_BOOKS[i].height + SHELF_BOOKS[i + 1].height) * 0.5;
      const pinch = Math.max(0, 1 - gw / 0.14);
      const edgeW = Math.min(
        Math.max(gw * 0.38 + 0.01, 0.014),
        Math.max(gw * 0.55, 0.02),
      );
      const op = Math.min(
        0.92,
        0.45 + theme.gapDarkness * 0.55 + pinch * 0.15,
      );
      const leftAo = gapAOs[i * 2];
      const rightAo = gapAOs[i * 2 + 1];
      if (leftAo) {
        leftAo.position.set(right0 + edgeW * 0.35, 0, 0.035);
        leftAo.scale.set(edgeW, avgH * 0.97, 1);
        leftAo.rotation.y = 0;
        const lm = leftAo.material as MeshBasicMaterial;
        lm.opacity = op;
        /* 틈 안은 천 틴트보다 어두운 접촉 명암 */
        lm.color.set("#0c0e0a");
        leftAo.visible = gw > 0.0015;
      }
      if (rightAo) {
        rightAo.position.set(left1 - edgeW * 0.35, 0, 0.035);
        rightAo.scale.set(edgeW, avgH * 0.97, 1);
        rightAo.rotation.y = Math.PI;
        const rm = rightAo.material as MeshBasicMaterial;
        rm.opacity = op;
        rm.color.set("#0c0e0a");
        rightAo.visible = gw > 0.0015;
      }
    }

    if (shelfDrop) shelfDrop.visible = false;

    trackGroup.position.x = -focusCenterX(slotCenters, f);
  };

  /** 각 책 화면상 왼쪽·오른쪽 x (canvas CSS px) — yaw 반영 AABB */
  const projectBookScreenX = (i: number): { left: number; right: number } => {
    const w = opts.canvas.clientWidth;
    const book = SHELF_BOOKS[i];
    const group = bookGroups[i];
    const e = slotExpand[i] ?? 0;
    const scale = 1 + (focusScaleOf() - 1) * e;
    const half =
      halfWidthX(book.thickness, theme.book.depth * 0.94, group.rotation.y) *
      scale;
    const wx = group.position.x + trackGroup.position.x;
    const wz = group.position.z;
    const left = new Vector3(wx - half, 0, wz);
    const right = new Vector3(wx + half, 0, wz);
    left.project(camera);
    right.project(camera);
    return {
      left: (left.x * 0.5 + 0.5) * w,
      right: (right.x * 0.5 + 0.5) * w,
    };
  };

  const faceHalfWorld = (i: number) => {
    const group = bookGroups[i];
    // 닫힌 책은 scale.z≈0.42 — full depth로 잡으면 틈이 사라진 것처럼 계산됨
    return slotHalfWidthX(
      SHELF_BOOKS[i].thickness * group.scale.x,
      theme.book.depth * 0.94 * group.scale.z,
      group.rotation.y,
    );
  };

  /** 가운데 옆 보이는 책의 옆면(표지 면) 실측 폭 — 앞·뒤 모서리 화면 x 차 */
  const measureNeighborSideFacesPx = () => {
    const w = opts.canvas.clientWidth;
    const samples: Array<{ i: number; name: string; px: number }> = [];
    let maxPx = 0;
    const primary = Math.round(focusFloat);
    for (let i = 0; i < bookGroups.length; i += 1) {
      if (Math.abs(i - primary) > 6 || i === primary) continue;
      const book = SHELF_BOOKS[i];
      const group = bookGroups[i];
      const yaw = group.rotation.y;
      if (Math.abs(yaw) > 0.45) continue;
      const wx = group.position.x + trackGroup.position.x;
      const wz = group.position.z;
      const T = book.thickness * group.scale.x;
      const D = theme.book.depth * group.scale.z;
      // 카메라에 더 가까운 쪽 옆면(가운데를 향하는 면)
      const side = wx > 0 ? -1 : 1;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const projectX = (lx: number, lz: number) => {
        const rx = lx * c + lz * s;
        const rz = -lx * s + lz * c;
        const v = new Vector3(wx + rx, group.position.y, wz + rz);
        v.project(camera);
        return (v.x * 0.5 + 0.5) * w;
      };
      const front = projectX(side * (T / 2), D / 2);
      const back = projectX(side * (T / 2), -D / 2);
      const px = Math.abs(front - back);
      // 화면 밖이면 무시
      if (front < -40 || front > w + 40) continue;
      samples.push({ i, name: book.name, px });
      if (px > maxPx) maxPx = px;
    }
    samples.sort((a, b) => b.px - a.px);
    return { maxPx, samples: samples.slice(0, 8) };
  };

  const evaluateLayoutFrame = (label: string, f: number): LayoutCheckFrame => {
    applySlots(f);
    const issues: string[] = [];
    const edges = SHELF_BOOKS.map((_, i) => projectBookScreenX(i));
    // (a) 순서 — 화면 왼쪽 가장자리
    let orderOk = true;
    for (let i = 1; i < edges.length; i += 1) {
      if (edges[i].left + 0.5 < edges[i - 1].left) {
        orderOk = false;
        issues.push(`order ${i - 1}>${i}`);
        break;
      }
    }
    // (b) 겹침 — 화면
    let overlapPxMax = 0;
    for (let i = 0; i < edges.length - 1; i += 1) {
      const ov = edges[i].right - edges[i + 1].left;
      if (ov > overlapPxMax) overlapPxMax = ov;
    }
    if (overlapPxMax > 0.5) issues.push(`overlap ${overlapPxMax.toFixed(1)}px`);
    // (c) 틈 — 월드 칸 설계값을 px로 (원근 왜곡으로 화면 틈이 줄어드는 것 보정)
    const wpp = worldPerPx();
    const gapTarget = isNarrow()
      ? theme.layout.gapPxMobile
      : theme.layout.gapPxDesktop;
    const marginTarget = isNarrow()
      ? theme.layout.coverSideMarginPxMobile
      : theme.layout.coverSideMarginPxDesktop;
    let gapViolations = 0;
    for (let i = 0; i < SHELF_BOOKS.length - 1; i += 1) {
      const rightW = slotCenters[i] + faceHalfWorld(i);
      const leftW = slotCenters[i + 1] - faceHalfWorld(i + 1);
      const gapPx = (leftW - rightW) / wpp;
      const padWorld =
        (1 - (slotExpand[i] ?? 0)) * SHELF_BOOKS[i].thickness * 0.1 +
        (1 - (slotExpand[i + 1] ?? 0)) * SHELF_BOOKS[i + 1].thickness * 0.1;
      const expected =
        gapTarget +
        marginTarget * ((slotExpand[i] ?? 0) + (slotExpand[i + 1] ?? 0)) +
        padWorld / wpp;
      if (Math.abs(gapPx - expected) > 3.5) {
        gapViolations += 1;
        if (gapViolations <= 3) {
          issues.push(`gap[${i}] ${gapPx.toFixed(1)}≠${expected.toFixed(1)}`);
        }
      }
    }
    return {
      label,
      focusFloat: f,
      orderOk,
      overlapPxMax,
      gapViolations,
      issues,
    };
  };

  const step = (dt: number) => {
    if (targetFocus != null) {
      // 부드러운 스냅 — λ 낮을수록 덜 끊김
      focusFloat = damp(focusFloat, targetFocus, 5.2, dt);
      vel = 0;
      if (Math.abs(focusFloat - targetFocus) < 0.0015) {
        focusFloat = targetFocus;
        targetFocus = null;
      }
    } else if (pointerId == null) {
      focusFloat = clampFocus(focusFloat + vel * dt);
      vel *= Math.exp(-3.6 * dt);
      if (Math.abs(vel) < 0.045 && performance.now() - lastInput > 180) {
        targetFocus = Math.round(focusFloat);
        vel = 0;
      }
    }

    focusFloat = clampFocus(focusFloat);
    applySlots(focusFloat);

    const nearest = Math.round(focusFloat);
    if (nearest !== focusIndex) {
      const prev = focusIndex;
      focusIndex = nearest;
      const hex = bookBg(nearest);
      setBgTarget(hex);
      opts.onFocus(SHELF_BOOKS[nearest].id, hex);
      if (SHELF_BOOKS[nearest].height !== SHELF_BOOKS[prev]?.height) {
        resize();
        applySlots(focusFloat);
      }
    }

    // 넘기는 중: 배경을 두 책 사이 진행 비율로 · 정착 시 가운데 책 hex 강제
    const i0 = Math.floor(focusFloat);
    const i1 = Math.min(SHELF_BOOKS.length - 1, Math.ceil(focusFloat));
    const ft = focusFloat - Math.floor(focusFloat);
    if (i0 !== i1 && ft > 0.001 && ft < 0.999) {
      const hex = mixOklchHex(bookBg(i0), bookBg(i1), ft);
      renderer.setClearColor(new Color(hex), 1);
      opts.onBackground(hex);
      bgT = 1;
      bgFrom = hex;
      bgTo = hex;
      paintWall(hex);
    } else if (bgT < 1) {
      bgClock += dt * 1000;
      bgT = Math.min(1, bgClock / theme.bgTransitionMs);
      const eased = 1 - Math.pow(1 - bgT, 3);
      const hex = mixOklchHex(bgFrom, bgTo, eased);
      renderer.setClearColor(new Color(hex), 1);
      opts.onBackground(hex);
      if (bgT >= 1) paintWall(hex);
    } else {
      const hex = bookBg(Math.round(focusFloat));
      if (bgTo !== hex) {
        bgFrom = hex;
        bgTo = hex;
        renderer.setClearColor(new Color(hex), 1);
        opts.onBackground(hex);
        paintWall(hex);
      }
    }
  };

  const loop = (now: number) => {
    if (disposed || !running) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    step(dt);
    renderer.render(scene, camera);
    const ms = dt * 1000;
    dts.push(ms);
    if (dts.length > 180) dts.shift();
    fpsWindow.push(ms);
    const windowMs = theme.fallback.windowMs;
    while (fpsWindow.reduce((a, b) => a + b, 0) > windowMs && fpsWindow.length > 15) {
      fpsWindow.shift();
    }
    frameIndex += 1;
    // FPS는 통계만 — 잠깐 렉 나도 목록(flat)으로 절대 떨어지지 않음
    void windowMs;
    raf = requestAnimationFrame(loop);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointerId = e.pointerId;
    pointerX = e.clientX;
    downX = e.clientX;
    downY = e.clientY;
    dragged = false;
    hitIndex = pick(e.clientX, e.clientY);
    targetFocus = null;
    lastInput = performance.now();
    try {
      opts.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const updateHoverFromEvent = (e: PointerEvent) => {
    const rect = opts.canvas.getBoundingClientRect();
    cursorNx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    cursorNy = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const hit = pick(e.clientX, e.clientY);
    if (hit != null) {
      hoverIndex = hit;
      hoverTarget = 1;
      opts.canvas.style.cursor = "pointer";
    } else {
      hoverIndex = null;
      hoverTarget = 0;
      opts.canvas.style.cursor = "grab";
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    // 드래그 중이 아니면 호버 팝아웃 + 커서 추적
    if (pointerId == null) {
      updateHoverFromEvent(e);
      return;
    }
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - pointerX;
    pointerX = e.clientX;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > theme.tapSlopPx) {
      dragged = true;
      hoverTarget = 0;
      hoverIndex = null;
    }
    if (!dragged) return;
    const now = performance.now();
    const dtMs = Math.max(8, now - lastInput);
    const avgSlot = Math.max(
      0.12,
      (slotCenters[slotCenters.length - 1] - slotCenters[0]) /
        Math.max(1, slotCenters.length - 1),
    );
    const dFocus = ((-dx * worldPerPx()) / avgSlot) / 2.4;
    focusFloat = clampFocus(focusFloat + dFocus);
    vel = Math.max(-1.2, Math.min(1.2, dFocus / (dtMs / 1000)));
    lastInput = now;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    const moving = Math.abs(vel) > 0.35;
    if (!dragged && !moving && hitIndex != null) {
      if (hitIndex === focusIndex) {
        opts.onRead(SHELF_BOOKS[hitIndex].id);
      } else {
        // 클릭 → 해당 책이 중앙으로 오며 표지 정면
        targetFocus = hitIndex;
        vel = 0;
        hoverIndex = null;
        hoverTarget = 0;
      }
    } else {
      targetFocus = Math.round(focusFloat);
      vel = 0;
    }
    hitIndex = null;
    lastInput = performance.now();
    updateHoverFromEvent(e);
  };

  const onPointerLeave = () => {
    if (pointerId != null) return;
    hoverIndex = null;
    hoverTarget = 0;
    opts.canvas.style.cursor = "";
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const raw =
      Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!raw) return;
    // deltaMode: 0=px, 1=line, 2=page
    let delta = raw;
    if (e.deltaMode === 1) delta *= 16;
    if (e.deltaMode === 2) delta *= 600;
    // 연속 스크롤: ~240px ≈ 1권. 칸 단위 양자화 제거 → 끊김 해소
    const pxPerBook = 240;
    const impulse = delta / pxPerBook;
    targetFocus = null;
    focusFloat = clampFocus(focusFloat + impulse * 0.42);
    vel = Math.max(-16, Math.min(16, vel + impulse * 10));
    lastInput = performance.now();
  };

  const onKey = (e: KeyboardEvent) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "Enter") {
      e.preventDefault();
      opts.onRead(SHELF_BOOKS[focusIndex].id);
      return;
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const base = targetFocus == null ? Math.round(focusFloat) : targetFocus;
    targetFocus = clampFocus(base + dir);
    vel = 0;
    lastInput = performance.now();
  };

  const onContextLost = (e: Event) => {
    e.preventDefault();
    // 컨텍스트 손실은 복구 시도 — 목록으로 강제 전환하지 않음
    console.warn("[shelf] webgl context lost");
  };

  const onVis = () => {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(raf);
      return;
    }
    if (!running && !disposed) {
      running = true;
      lastTime = performance.now();
      raf = requestAnimationFrame(loop);
    }
  };

  const applyProbeMaterials = (on: boolean) => {
    colorProbe = on;
    for (let i = 0; i < coverMeshes.length; i += 1) {
      if (on) {
        probeBasics[i].color.set(SHELF_BOOKS[i].cloth);
        probeBasics[i].map = null;
        coverMeshes[i].material = probeBasics[i];
        spineMats[i].map = null;
        spineMats[i].color.set(SHELF_BOOKS[i].cloth);
        clothMats[i].map = null;
        clothMats[i].normalMap = null;
        clothMats[i].color.set(SHELF_BOOKS[i].cloth);
      } else {
        coverMeshes[i].material = coverMats[i];
        applyCloth(clothMats[i], SHELF_BOOKS[i].cloth);
      }
    }
    hemi.intensity = on ? 0 : theme.lights.hemisphere;
    ambient.intensity = on ? 0 : theme.lights.ambient;
    sun.intensity = on ? 0 : theme.lights.directional;
    scene.environmentIntensity = on ? 0 : theme.lights.environment;
  };

  opts.canvas.addEventListener("pointerdown", onPointerDown);
  opts.canvas.addEventListener("pointermove", onPointerMove);
  opts.canvas.addEventListener("pointerup", onPointerUp);
  opts.canvas.addEventListener("pointercancel", onPointerUp);
  opts.canvas.addEventListener("pointerleave", onPointerLeave);
  opts.canvas.addEventListener("wheel", onWheel, { passive: false });
  opts.canvas.addEventListener("webglcontextlost", onContextLost);
  window.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVis);
  const ro = new ResizeObserver(() => resize());
  ro.observe(opts.canvas);
  resize();
  raf = requestAnimationFrame(loop);

  if (typeof window !== "undefined") {
    (window as unknown as { __shelfEngine?: ShelfHandle }).__shelfEngine =
      undefined;
  }

  const handle: ShelfHandle = {
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      opts.canvas.removeEventListener("pointerdown", onPointerDown);
      opts.canvas.removeEventListener("pointermove", onPointerMove);
      opts.canvas.removeEventListener("pointerup", onPointerUp);
      opts.canvas.removeEventListener("pointercancel", onPointerUp);
      opts.canvas.removeEventListener("pointerleave", onPointerLeave);
      opts.canvas.removeEventListener("wheel", onWheel);
      opts.canvas.removeEventListener("webglcontextlost", onContextLost);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVis);
      scene.traverse((obj) => {
        const mesh = obj as Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          for (const m of mats) m?.dispose?.();
        }
      });
      for (const r of disposables) {
        try {
          r.dispose();
        } catch {
          /* ignore */
        }
      }
      envTexture?.dispose();
      renderer.dispose();
      if (
        (window as unknown as { __shelfEngine?: ShelfHandle }).__shelfEngine ===
        handle
      ) {
        (window as unknown as { __shelfEngine?: ShelfHandle }).__shelfEngine =
          undefined;
      }
    },
    stats() {
      const sample = dts.slice(-120);
      if (!sample.length) return emptyStats();
      const sorted = [...sample].sort((a, b) => a - b);
      const avg = sample.reduce((s, ms) => s + ms, 0) / sample.length;
      return {
        avgFps: 1000 / avg,
        minFps: 1000 / (sorted[sorted.length - 1] ?? avg),
        p95Ms:
          sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ??
          avg,
        frames: frameIndex,
      };
    },
    setTheme(next) {
      theme = next;
      renderer.toneMapping = toneOf(theme.toneMapping);
      renderer.toneMappingExposure = theme.exposure;
      hemi.intensity = colorProbe ? 0 : theme.lights.hemisphere;
      ambient.intensity = colorProbe ? 0 : theme.lights.ambient;
      sun.intensity = colorProbe ? 0 : theme.lights.directional;
      scene.environmentIntensity = colorProbe ? 0 : theme.lights.environment;
      sun.shadow.radius = theme.shadows.radius;
      sun.shadow.bias = theme.shadows.bias;
      sun.shadow.normalBias = theme.shadows.normalBias;
      // 배경: CSS/clear만. 벽 질감 맵은 theme.bgBase 유지
      const hex = theme.bgBase;
      bgFrom = hex;
      bgTo = hex;
      bgT = 1;
      wallMat.color.set("#ffffff");
      if (wallMat.map) {
        wallMat.map.dispose();
        wallMat.map = track(
          makeWallTexture({
            baseHex: theme.bgBase,
            strength: theme.grain.wallStrength,
            size: 512,
            anisotropy: Math.min(4, anisotropy),
          }),
        );
        wallMat.needsUpdate = true;
      }
      renderer.setClearColor(new Color(hex), 1);
      opts.onBackground(hex);
      resize();
      applySlots(focusFloat);
    },
    setColorProbe(on) {
      applyProbeMaterials(on);
    },
    probeCenter(mode) {
      const was = colorProbe;
      const prevTone = renderer.toneMapping;
      const prevExposure = renderer.toneMappingExposure;
      if (mode === "basic") {
        applyProbeMaterials(true);
        renderer.toneMapping = NoToneMapping;
        renderer.toneMappingExposure = 1;
      } else if (colorProbe) {
        applyProbeMaterials(false);
      }
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      if (!gl) return null;
      const x = Math.floor(opts.canvas.width / 2);
      const y = Math.floor(opts.canvas.height / 2);
      const pix = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pix);
      const themeHex = SHELF_BOOKS[focusIndex].cloth;
      const themeRgb = hexToByte(themeHex);
      const pixel: [number, number, number] = [pix[0], pix[1], pix[2]];
      const channelDelta: [number, number, number] = [
        pixel[0] - themeRgb[0],
        pixel[1] - themeRgb[1],
        pixel[2] - themeRgb[2],
      ];
      const pixelHex = toHex(pixel);
      const deltaL = hexToOklch(pixelHex).L - hexToOklch(themeHex).L;
      const result: ColorProbe = {
        mode,
        themeHex,
        pixelHex,
        pixel,
        channelDelta,
        within3:
          Math.abs(channelDelta[0]) <= 3 &&
          Math.abs(channelDelta[1]) <= 3 &&
          Math.abs(channelDelta[2]) <= 3,
        deltaL,
      };
      renderer.toneMapping = prevTone;
      renderer.toneMappingExposure = prevExposure;
      if (mode === "basic") applyProbeMaterials(was);
      else if (was) applyProbeMaterials(true);
      return result;
    },
    goToIndex(index) {
      const i = Math.max(0, Math.min(SHELF_BOOKS.length - 1, index));
      targetFocus = i;
      focusFloat = i;
      vel = 0;
      applySlots(focusFloat);
      void ensureLabels(i);
      const hex = bookBg(i);
      setBgTarget(hex);
      focusIndex = i;
      opts.onFocus(SHELF_BOOKS[i].id, hex);
    },
    getFocusIndex: () => focusIndex,
    fontFallbackCount: () => fontFallbacks,
    debugCoverMaps: () =>
      coverMats.map((m, i) => ({
        i,
        id: SHELF_BOOKS[i]?.id,
        hasMap: !!m.map,
        hasBack: !!backCoverMats[i]?.map,
        color: m.color.getHexString(),
      })),
    debugBodyVis: () =>
      bodyMeshes.map((m, i) => ({
        i,
        id: SHELF_BOOKS[i]?.id,
        vis: m.visible,
        e: slotExpand[i],
      })),
    forceCoverBasic: (index = 0) => {
      const mat = coverMats[index];
      if (!mat?.map) return false;
      const basic = track(
        new MeshBasicMaterial({
          map: mat.map,
          toneMapped: false,
        }),
      );
      coverMeshes[index].material = basic;
      coverMeshes[index].visible = true;
      return true;
    },
    debugCoverDataUrl: (index = 0) => {
      const m = coverMats[index];
      const img = m?.map?.image as
        | HTMLCanvasElement
        | HTMLImageElement
        | undefined;
      if (!img) return null;
      if (img instanceof HTMLCanvasElement) return img.toDataURL("image/png");
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")!.drawImage(img, 0, 0);
      return c.toDataURL("image/png");
    },
    getMemory() {
      const info = (
        renderer as unknown as {
          info?: { memory?: { geometries: number; textures: number } };
        }
      ).info?.memory;
      return {
        geometries: info?.geometries ?? 0,
        textures: info?.textures ?? 0,
      };
    },
    countVisibleBooks() {
      const vFov = (camera.fov * Math.PI) / 180;
      const halfH = Math.tan(vFov / 2) * camera.position.z;
      const halfW = halfH * camera.aspect;
      let n = 0;
      for (let i = 0; i < SHELF_BOOKS.length; i += 1) {
        const x = bookGroups[i].position.x + trackGroup.position.x;
        if (Math.abs(x) - SHELF_BOOKS[i].thickness / 2 < halfW) n += 1;
      }
      return n;
    },
    setScrollProgress(fromIndex, toIndex, t) {
      const a = Math.max(0, Math.min(SHELF_BOOKS.length - 1, fromIndex));
      const b = Math.max(0, Math.min(SHELF_BOOKS.length - 1, toIndex));
      focusFloat = a + (b - a) * t;
      targetFocus = null;
      vel = 0;
      step(1 / 60);
      renderer.render(scene, camera);
    },
    debugLayout() {
      return bookGroups.map((g, i) => ({
        i,
        name: SHELF_BOOKS[i].name,
        x: g.position.x,
        z: g.position.z,
        yawDeg: (g.rotation.y * 180) / Math.PI,
        center: slotCenters[i] ?? SHELF_BOOKS[i].center,
        height: SHELF_BOOKS[i].height,
        thickness: SHELF_BOOKS[i].thickness,
      }));
    },
    runLayoutCheck(checkOpts) {
      const settle =
        checkOpts?.settleIndices ?? [0, 6, 34, 18, 39, 65];
      const pairs =
        checkOpts?.transitionPairs ??
        ([
          [0, 1],
          [33, 34],
          [34, 35],
          [38, 39],
          [64, 65],
        ] as Array<[number, number]>);
      const frames: LayoutCheckFrame[] = [];
      const saved = focusFloat;
      for (const i of settle) {
        frames.push(
          evaluateLayoutFrame(`settle:${SHELF_BOOKS[i]?.id ?? i}`, i),
        );
      }
      for (const [a, b] of pairs) {
        for (const t of [0.25, 0.5, 0.75]) {
          frames.push(
            evaluateLayoutFrame(
              `trans:${SHELF_BOOKS[a]?.id}->${SHELF_BOOKS[b]?.id}@${t}`,
              a + (b - a) * t,
            ),
          );
        }
      }
      const bursts = checkOpts?.wheelBursts ?? 10;
      let f = Math.round(saved);
      for (let k = 0; k < bursts; k += 1) {
        f = clampFocus(f + 1);
        frames.push(evaluateLayoutFrame(`wheel:${k}->${f}`, f));
        // 중간 프레임도
        frames.push(
          evaluateLayoutFrame(`wheel:${k}-mid`, f - 0.5),
        );
      }
      focusFloat = saved;
      applySlots(focusFloat);
      const violationFrames = frames.filter(
        (fr) =>
          !fr.orderOk || fr.overlapPxMax > 0.5 || fr.gapViolations > 0,
      ).length;
      const spineOverlapCount = spineFits.filter(
        (s) => s?.overlap || s?.clipped || s?.marginOk === false,
      ).length;
      const side = measureNeighborSideFacesPx();
      return {
        frames,
        violationFrames,
        spineOverlapCount,
        maxSideFacePx: side.maxPx,
      };
    },
    getSpineFits: () => spineFits.filter(Boolean),
    getBackgroundTable: () =>
      SHELF_BOOKS.map((b) => {
        const bg = backgroundForBook(b, theme);
        const clothO = hexToOklch(b.cloth);
        const bgO = hexToOklch(bg);
        return {
          id: b.id,
          name: b.name,
          cloth: b.cloth,
          background: bg,
          clothL: clothO.L,
          bgL: bgO.L,
          bgC: bgO.C,
        };
      }),
    measureFocusCover() {
      if (!bookGroups.length) return null;
      const i = focusIndex;
      const book = SHELF_BOOKS[i];
      const group = bookGroups[i];
      const w = opts.canvas.clientWidth;
      const h = opts.canvas.clientHeight;
      if (w < 2 || h < 2) return null;

      const camZ = camera.position.z;
      const focusZ = group.position.z;
      const scale = focusScaleOf();
      const coverW = theme.book.depth * 0.94 * scale;
      const coverH = book.height * 0.94 * scale;
      const lookY = camera.position.y;
      // 표지 네 모서리 (포커스 yaw −90° 후 월드: 폭=depth, 높이=height, z=focusZ)
      const halfD = coverW / 2;
      const halfH = coverH / 2;
      const y0 = group.position.y;
      const corners = [
        new Vector3(-halfD, y0 - halfH, focusZ),
        new Vector3(halfD, y0 - halfH, focusZ),
        new Vector3(-halfD, y0 + halfH, focusZ),
        new Vector3(halfD, y0 + halfH, focusZ),
      ];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of corners) {
        c.project(camera);
        const sx = (c.x * 0.5 + 0.5) * w;
        const sy = (-c.y * 0.5 + 0.5) * h;
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
      }
      const grow = scale * (camZ / Math.max(0.2, camZ - focusZ)) - 1;

      const vFov = (camera.fov * Math.PI) / 180;
      const halfVisH = Math.tan(vFov / 2) * camZ;
      const halfVisW = halfVisH * camera.aspect;
      let spinesLeft = 0;
      let spinesRight = 0;
      for (let j = 0; j < SHELF_BOOKS.length; j += 1) {
        if (j === i) continue;
        const g = bookGroups[j];
        const x = g.position.x + trackGroup.position.x;
        const half = SHELF_BOOKS[j].thickness / 2;
        if (Math.abs(x) - half >= halfVisW) continue;
        if (j < i) spinesLeft += 1;
        else spinesRight += 1;
      }
      void lookY;
      const sideFaces = measureNeighborSideFacesPx();
      return {
        widthRatio: (maxX - minX) / w,
        heightRatio: (maxY - minY) / h,
        topClearPx: minY,
        bottomClearPx: h - maxY,
        spinesLeft,
        spinesRight,
        grow,
        camZ,
        focusZ,
        fov: camera.fov,
        maxSideFacePx: sideFaces.maxPx,
        sideFaceSamples: sideFaces.samples,
      };
    },
    measureNeighborSideFacesPx: () => measureNeighborSideFacesPx(),
  };

  if (typeof window !== "undefined") {
    (window as unknown as { __shelfEngine?: ShelfHandle }).__shelfEngine = handle;
  }

  applySlots(focusFloat);
  return handle;
}
