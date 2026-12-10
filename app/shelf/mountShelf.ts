"use client";

import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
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
  makeCoverTexture,
  makeSpineTexture,
  resetShelfFontCache,
  type SpineFitReport,
} from "./bookLooks";
import {
  backgroundForCloth,
  SHELF_BOOKS,
  type ShelfBook,
} from "./catalog";
import { makeCottonMaps } from "./cottonTexture";
import { makeBookParts } from "./makeBookGeometry";
import {
  darkenCloth,
  hexToOklch,
  mixOklchHex,
  pageTintFromCloth,
} from "./oklch";
import {
  DEFAULT_SHELF_THEME,
  type ShelfTheme,
} from "./shelfTheme";
import {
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
    typeof window !== "undefined" ? window.innerWidth < 800 : false;
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.08, 60);
  camera.position.set(0, 0.02, theme.camera.zDesktop);
  camera.lookAt(0, -0.02, 0);

  const hemi = new HemisphereLight("#fff8ef", "#d9d2c8", theme.lights.hemisphere);
  scene.add(hemi);
  const ambient = new AmbientLight("#fff6ea", theme.lights.ambient);
  scene.add(ambient);
  const sun = new DirectionalLight("#fff4e6", theme.lights.directional);
  sun.position.set(-1.8, 5.2, 3.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(
    narrow0 ? theme.shadows.mapSizeMobile : theme.shadows.mapSizeDesktop,
    narrow0 ? theme.shadows.mapSizeMobile : theme.shadows.mapSizeDesktop,
  );
  sun.shadow.bias = theme.shadows.bias;
  sun.shadow.normalBias = theme.shadows.normalBias;
  sun.shadow.radius = theme.shadows.radius;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 24;
  sun.shadow.camera.left = -6;
  sun.shadow.camera.right = 6;
  sun.shadow.camera.top = 4;
  sun.shadow.camera.bottom = -4;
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

  const wallMat = new MeshStandardMaterial({
    color: new Color(SHELF_BOOKS[0].background),
    roughness: 0.96,
    metalness: 0,
  });
  const wall = new Mesh(new PlaneGeometry(40, 10), wallMat);
  wall.position.set(0, 0.2, -1.35);
  // 텍스처 없는 단색 벽 + 부드러운 그림자만
  // 벽은 단색만 — 딱딱한 바닥 그림자 얼룩 방지. 공중 그림자는 책별 평면.
  wall.receiveShadow = false;
  scene.add(wall);

  const bookGroups: Group[] = [];
  const coverMats: MeshStandardMaterial[] = [];
  const spineMats: MeshStandardMaterial[] = [];
  const clothMats: MeshStandardMaterial[] = [];
  const coverMeshes: Mesh[] = [];
  const floatShadows: Mesh[] = [];
  const sideMeshes: Array<[Mesh, Mesh]> = [];
  const probeBasics: MeshBasicMaterial[] = [];
  const spineFits: SpineFitReport[] = [];
  let slotCenters: Float32Array = new Float32Array(
    SHELF_BOOKS.map((b) => b.center),
  );
  let slotExpand: Float32Array = new Float32Array(SHELF_BOOKS.length);

  let cottonColor: Texture | null = null;
  let cottonNormal: Texture | null = null;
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

  /** 부드러운 타원 그림자 텍스처 — 책마다 흐린 평면 (쉐도맵보다 싸고 Stripe에 가깝다) */
  const makeFloatShadowMap = (): Texture => {
    const s = 128;
    const c = document.createElement("canvas");
    c.width = s;
    c.height = s;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(
      s * 0.52,
      s * 0.4,
      s * 0.04,
      s * 0.5,
      s * 0.55,
      s * 0.5,
    );
    grd.addColorStop(0, "rgba(18,16,14,0.62)");
    grd.addColorStop(0.35, "rgba(18,16,14,0.28)");
    grd.addColorStop(0.7, "rgba(18,16,14,0.1)");
    grd.addColorStop(1, "rgba(18,16,14,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return track(tex);
  };

  let floatShadowMap: Texture | null = null;

  const applyCloth = (mat: MeshStandardMaterial, cloth: string) => {
    mat.color.set(cloth);
    if (cottonColor) {
      mat.map = cottonColor;
      mat.map.repeat.set(1, 1);
    }
    if (cottonNormal) {
      mat.normalMap = cottonNormal;
      mat.normalScale.set(
        theme.grain.normalStrength,
        theme.grain.normalStrength,
      );
    }
    mat.roughness = theme.grain.roughness;
    mat.metalness = 0;
    mat.needsUpdate = true;
  };

  const ensureLabels = async (index: number) => {
    if (builtLabels.has(index) || disposed) return;
    builtLabels.add(index);
    const book = SHELF_BOOKS[index];
    const [spine, cover] = await Promise.all([
      makeSpineTexture(book, fonts, anisotropy, theme),
      makeCoverTexture(book, fonts, anisotropy, theme),
    ]);
    if (spine.usedFallback) fontFallbacks += 1;
    if (cover.usedFallback) fontFallbacks += 1;
    if (disposed) {
      spine.texture.dispose();
      cover.texture.dispose();
      return;
    }
    track(spine.texture);
    track(cover.texture);
    spineFits[index] = spine.fit;
    // 텍스처에 천색이 이미 칠해져 있음 — 몸체와 같은 roughness/normal 로 림 제거
    for (const mat of [spineMats[index], coverMats[index]]) {
      mat.map = mat === spineMats[index] ? spine.texture : cover.texture;
      mat.color.set("#ffffff");
      mat.roughness = theme.grain.roughness;
      mat.metalness = 0;
      if (cottonNormal) {
        mat.normalMap = cottonNormal;
        mat.normalScale.set(
          theme.grain.normalStrength * 0.85,
          theme.grain.normalStrength * 0.85,
        );
      }
      mat.needsUpdate = true;
    }
  };

  const buildBooks = async () => {
    resetShelfFontCache();
    await ensureShelfFonts(fonts);
    const cotton = makeCottonMaps(512, anisotropy);
    cottonColor = track(cotton.color);
    cottonNormal = track(cotton.normal);
    wallMat.map = null;
    wallMat.normalMap = null;
    wallMat.needsUpdate = true;

    if (!floatShadowMap) floatShadowMap = makeFloatShadowMap();

    for (let i = 0; i < SHELF_BOOKS.length; i += 1) {
      const book = SHELF_BOOKS[i];
      const clothMat = track(
        new MeshStandardMaterial({ roughness: theme.grain.roughness, metalness: 0 }),
      );
      applyCloth(clothMat, book.cloth);
      // Basic — 조명에 씻겨 하얗게 뜨지 않게. 밝은 천은 더 깊게 눌러 옆면 과다 노출 방지
      const clothL = hexToOklch(book.cloth).L;
      const sideDelta = clothL >= 0.72 ? 0.16 : clothL >= 0.55 ? 0.11 : 0.09;
      const sideMat = track(
        new MeshBasicMaterial({
          color: darkenCloth(book.cloth, sideDelta),
          toneMapped: true,
        }),
      );
      const pageMat = track(
        new MeshStandardMaterial({
          color: pageTintFromCloth(book.cloth),
          roughness: 0.98,
          metalness: 0,
        }),
      );
      const spineMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
          color: book.cloth,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      const coverMat = track(
        new MeshStandardMaterial({
          roughness: theme.grain.roughness,
          metalness: 0,
          color: book.cloth,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      const shadowMat = track(
        new MeshBasicMaterial({
          map: floatShadowMap,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      const parts = makeBookParts(book, theme, {
        pages: pageMat,
        cloth: clothMat,
        side: sideMat,
        spine: spineMat,
        cover: coverMat,
        floatShadow: shadowMat,
      });
      // 그림자 위치: 책 높이의 floatDrop 만큼 아래
      const drop = book.height * theme.shadows.floatDrop;
      parts.floatShadow.position.y = -book.height * 0.5 - drop;
      parts.root.position.set(book.center, 0, 0);
      parts.root.userData.index = i;
      trackGroup.add(parts.root);
      bookGroups.push(parts.root);
      clothMats.push(clothMat);
      spineMats.push(spineMat);
      coverMats.push(coverMat);
      coverMeshes.push(parts.cover);
      floatShadows.push(parts.floatShadow);
      sideMeshes.push([parts.sideL, parts.sideR]);
      probeBasics.push(
        track(new MeshBasicMaterial({ color: book.cloth })),
      );
    }

    // 66권 라벨 전부(겹침 검사용). 초기 12권 우선.
    for (let i = 0; i < Math.min(12, SHELF_BOOKS.length); i += 1) {
      void ensureLabels(i);
    }
    for (let i = 12; i < SHELF_BOOKS.length; i += 1) {
      void ensureLabels(i);
    }
    applySlots(focusFloat);
    const hex0 = bookBg(0);
    wallMat.color.set(hex0);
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

  const bookBg = (i: number) =>
    backgroundForCloth(SHELF_BOOKS[i].cloth, theme);

  const isNarrow = () => opts.canvas.clientWidth < 800;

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
    const narrow = w < 800;
    const fov = narrow ? theme.camera.fovMobile : theme.camera.fovDesktop;
    camera.fov = fov;
    camera.aspect = w / h;

    const insets = opts.getChromeInsets?.() ?? { top: 0, bottom: 0 };
    const safeTop = insets.top + theme.framing.topClearancePx;
    const safeBottom = insets.bottom + theme.framing.bottomClearancePx;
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

    // 높이 목표는 전체 화면 비율과 safe band 중 더 빡센 쪽
    const heightRatioSafe = Math.min(ratioH, (safeH * 0.92) / h);
    const vFov = (fov * Math.PI) / 180;
    const tanHalf = Math.tan(vFov / 2);
    // 실측이 이론보다 조금 크게 나와 거리를 보정
    const projPad = 1.06;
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

    // 책을 safe band 세로 중심에 두도록 lookAt / camera.y 조정
    const fz = cappedFocusZ(camZ);
    const halfVisAtFocus = tanHalf * (camZ - fz);
    const coverHalfWorld = coverH / 2;
    const midNdcY =
      1 - (2 * (safeTop + safeH / 2)) / h; // 화면 mid of safe → NDC y
    // lookAt y such that book center (world y≈0) projects near midNdcY
    // NDC y ≈ (worldY - lookY) / halfVis  roughly when camera at y≈lookY
    // We want 0 projected to midNdcY → lookY ≈ -midNdcY * halfVis
    const lookY = -midNdcY * halfVisAtFocus;
    // keep a little lift so cover doesn't sit on contact
    camera.position.y = lookY;
    camera.updateProjectionMatrix();
    camera.lookAt(0, lookY, 0);

    // store for step()
    (camera.userData as { focusZCap?: number }).focusZCap = fz;
    void coverHalfWorld;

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

  const setBgTarget = (hex: string) => {
    bgFrom = mixOklchHex(bgFrom, bgTo, bgT);
    bgTo = hex;
    bgT = 0;
    bgClock = 0;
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
    for (let i = 0; i < bookGroups.length; i += 1) {
      const e = slotExpand[i];
      const open = e > 0.02;
      const group = bookGroups[i];
      group.position.x = slotCenters[i];
      group.position.y = open ? theme.focus.lift * e : 0;
      group.position.z = open ? focusZCap * e : 0;
      group.rotation.y = open ? theme.focus.yaw * e : 0;
      // 비포커스는 Z(깊이)를 강하게 눌러 옆면 ≤6px
      const sxy = open ? 1 + (focusScale - 1) * e : 1;
      const sz = 0.1 + 0.9 * e;
      group.scale.set(sxy, sxy, sz);
      const sh = floatShadows[i];
      if (sh) {
        const book = SHELF_BOOKS[i];
        const base = Math.max(book.thickness * 5.5, theme.book.depth * 1.1);
        const focusMul = 1 + (theme.shadows.floatFocusScale - 1) * e;
        // 부모 yaw를 상쇄해 그림자는 항상 벽에 평행
        sh.rotation.y = -group.rotation.y;
        sh.scale.set(
          base * focusMul,
          book.height * 0.75 * (0.9 + 0.35 * e),
          1,
        );
        const mat = sh.material as MeshBasicMaterial;
        mat.opacity = 0.5 + 0.35 * e;
      }
      // 표지로 돌 때 ±X 옆면 판이 커버 가장자리에 뜨지 않게
      const sides = sideMeshes[i];
      if (sides) {
        const showSide = e < 0.55;
        sides[0].visible = showSide;
        sides[1].visible = showSide;
      }
      if (e > 0.05) void ensureLabels(i);
    }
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
    const e = slotExpand[i] ?? 0;
    const isCover = Math.abs(group.rotation.y) > 0.01;
    const scale = isCover ? 1 + (focusScaleOf() - 1) * e : 1;
    return slotHalfWidthX(
      SHELF_BOOKS[i].thickness,
      theme.book.depth * 0.94 * scale,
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
      if (Math.abs(yaw) > 0.15) continue;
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
      const expected =
        gapTarget +
        marginTarget * ((slotExpand[i] ?? 0) + (slotExpand[i + 1] ?? 0));
      if (Math.abs(gapPx - expected) > 2.01) {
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

    // 넘기는 중: 배경을 두 책 사이 진행 비율로
    const i0 = Math.floor(focusFloat);
    const i1 = Math.min(SHELF_BOOKS.length - 1, Math.ceil(focusFloat));
    const ft = focusFloat - Math.floor(focusFloat);
    if (i0 !== i1 && ft > 0.001 && ft < 0.999) {
      const hex = mixOklchHex(bookBg(i0), bookBg(i1), ft);
      wallMat.color.set(hex);
      renderer.setClearColor(new Color(hex), 1);
      opts.onBackground(hex);
      bgT = 1;
      bgFrom = hex;
      bgTo = hex;
    } else if (bgT < 1) {
      bgClock += dt * 1000;
      bgT = Math.min(1, bgClock / theme.bgTransitionMs);
      const eased = 1 - Math.pow(1 - bgT, 3);
      const hex = mixOklchHex(bgFrom, bgTo, eased);
      wallMat.color.set(hex);
      renderer.setClearColor(new Color(hex), 1);
      opts.onBackground(hex);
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

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - pointerX;
    pointerX = e.clientX;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > theme.tapSlopPx) {
      dragged = true;
    }
    if (!dragged) return;
    const now = performance.now();
    const dtMs = Math.max(8, now - lastInput);
    // 화면 px → 칸 인덱스: 평균 칸 폭으로 나눔
    const avgSlot = Math.max(
      0.12,
      (slotCenters[slotCenters.length - 1] - slotCenters[0]) /
        Math.max(1, slotCenters.length - 1),
    );
    // 드래그 둔감 — 휠과 비슷한 체감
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
        targetFocus = hitIndex;
        vel = 0;
      }
    } else {
      targetFocus = Math.round(focusFloat);
      vel = 0;
    }
    hitIndex = null;
    lastInput = performance.now();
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
      // 배경 hex 재계산
      const hex = bookBg(focusIndex);
      bgFrom = hex;
      bgTo = hex;
      bgT = 1;
      wallMat.color.set(hex);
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
      const spineOverlapCount = spineFits.filter((s) => s?.overlap).length;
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
        const bg = backgroundForCloth(b.cloth, theme);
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
