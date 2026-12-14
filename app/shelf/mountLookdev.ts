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
  NeutralToneMapping,
  PCFSoftShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  ensureShelfFonts,
  makeCoverMaps,
  makePageEdgeMaps,
  makeSpineMaps,
  resetShelfFontCache,
} from "./bookLooks";
import { SHELF_BOOKS, backgroundForBook } from "./catalog";
import { makeCottonMaps } from "./cottonTexture";
import { makeBookParts } from "./makeBookGeometry";
import { pageTintFromCloth } from "./oklch";
import { DEFAULT_SHELF_THEME, type ShelfTheme } from "./shelfTheme";

export type LookdevHandle = {
  dispose: () => void;
  setBookIndex: (i: number) => void;
  setAngleDeg: (deg: 0 | 20 | 45) => void;
  setLightAzimuth: (deg: number) => void;
  getBookIndex: () => number;
  captureHint: () => string;
};

type Opts = {
  canvas: HTMLCanvasElement;
  serifKr: string;
  serifEn: string;
  theme?: ShelfTheme;
  onBackground: (hex: string) => void;
};

function softShadowMaterial(opacity: number) {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(
    s * 0.5,
    s * 0.5,
    s * 0.05,
    s * 0.5,
    s * 0.5,
    s * 0.48,
  );
  grd.addColorStop(0, `rgba(20,18,16,${opacity})`);
  grd.addColorStop(0.55, `rgba(20,18,16,${opacity * 0.35})`);
  grd.addColorStop(1, "rgba(20,18,16,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return { tex, mat: new MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    toneMapped: false,
  }) };
}

/** 룩데브: 책 한 권, 책등 ≈ 화면 높이 70% */
export function mountLookdev(opts: Opts): LookdevHandle {
  let disposed = false;
  const theme = opts.theme ?? DEFAULT_SHELF_THEME;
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
      preserveDrawingBuffer: true,
    });
  } catch {
    return {
      dispose() {},
      setBookIndex() {},
      setAngleDeg() {},
      setLightAzimuth() {},
      getBookIndex: () => 0,
      captureHint: () => "",
    };
  }

  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = theme.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.05, 40);
  const hemi = new HemisphereLight("#fff8ef", "#d9d2c8", theme.lights.hemisphere);
  scene.add(hemi);
  const ambient = new AmbientLight("#fff6ea", theme.lights.ambient);
  scene.add(ambient);
  const sun = new DirectionalLight("#fff4e6", theme.lights.directional);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = theme.shadows.bias;
  sun.shadow.normalBias = theme.shadows.normalBias;
  sun.shadow.radius = theme.shadows.radius;
  scene.add(sun);

  try {
    const pmrem = new PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = theme.lights.environment;
    pmrem.dispose();
  } catch {
    /* ignore */
  }

  const wallMat = new MeshBasicMaterial({
    color: new Color(SHELF_BOOKS[0].background),
  });
  const wall = new Mesh(new PlaneGeometry(20, 12), wallMat);
  wall.position.z = -1.2;
  scene.add(wall);

  const root = new Group();
  scene.add(root);

  let bookIndex = SHELF_BOOKS.findIndex((b) => b.categoryId === "major");
  if (bookIndex < 0) bookIndex = 22;
  let angleDeg: 0 | 20 | 45 = 0;
  let lightAz = -25;
  let bookRoot: Group | null = null;
  let raf = 0;
  let running = true;
  let buildGen = 0;

  const fonts = { serifKr: opts.serifKr, serifEn: opts.serifEn };
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  const frameBook = () => {
    const book = SHELF_BOOKS[bookIndex];
    const w = opts.canvas.clientWidth;
    const h = opts.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    camera.aspect = w / h;
    camera.fov = 28;
    const vFov = (28 * Math.PI) / 180;
    const dist = book.height / (2 * Math.tan(vFov / 2) * 0.7);
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
  };

  const applyPose = () => {
    if (!bookRoot) return;
    bookRoot.rotation.set(0, (angleDeg * Math.PI) / 180, 0);
  };

  const applyLight = () => {
    const r = (lightAz * Math.PI) / 180;
    sun.position.set(Math.sin(r) * 3.2, 4.2, Math.cos(r) * 3.4);
  };

  const rebuild = async () => {
    const gen = ++buildGen;
    if (bookRoot) {
      root.remove(bookRoot);
      bookRoot.traverse((o) => {
        const m = o as Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      bookRoot = null;
    }
    resetShelfFontCache();
    await ensureShelfFonts(fonts);
    if (disposed || gen !== buildGen) return;

    const cotton = makeCottonMaps(512, anisotropy);
    track(cotton.color);
    track(cotton.normal);
    track(cotton.roughness);
    cotton.color.repeat.set(6.5, 6.5);
    cotton.normal.repeat.set(6.5, 6.5);
    cotton.roughness.repeat.set(6.5, 6.5);

    const book = SHELF_BOOKS[bookIndex];
    const bg = backgroundForBook(book, theme);
    wallMat.color.set(bg);
    renderer.setClearColor(new Color(bg), 1);
    opts.onBackground(bg);

    const clothMat = track(
      new MeshStandardMaterial({
        color: book.cloth,
        map: cotton.color,
        normalMap: cotton.normal,
        roughnessMap: cotton.roughness,
        roughness: theme.grain.roughness,
        metalness: 0,
        normalScale: new Vector2(
          theme.grain.normalStrength,
          theme.grain.normalStrength,
        ),
      }),
    );
    const pageTint = pageTintFromCloth(book.cloth);
    const foreMaps = makePageEdgeMaps(pageTint, anisotropy, "fore");
    const deckMaps = makePageEdgeMaps(pageTint, anisotropy, "deck");
    track(foreMaps.map);
    track(foreMaps.roughnessMap);
    track(deckMaps.map);
    track(deckMaps.roughnessMap);
    const sideMat = track(
      new MeshStandardMaterial({
        color: pageTint,
        map: foreMaps.map,
        roughnessMap: foreMaps.roughnessMap,
        roughness: 0.92,
        metalness: 0,
      }),
    );
    const topBottom = track(
      new MeshStandardMaterial({
        color: pageTint,
        map: deckMaps.map,
        roughnessMap: deckMaps.roughnessMap,
        roughness: 0.93,
        metalness: 0,
      }),
    );
    const spineMat = track(
      new MeshStandardMaterial({
        color: book.cloth,
        roughness: theme.grain.roughness,
        metalness: 0,
      }),
    );
    const coverMat = track(
      new MeshStandardMaterial({
        color: book.cloth,
        roughness: theme.grain.roughness,
        metalness: 0,
      }),
    );
    const floatPack = softShadowMaterial(0.28);
    track(floatPack.tex);
    track(floatPack.mat);
    const wallPack = softShadowMaterial(0.16);
    track(wallPack.tex);
    track(wallPack.mat);

    const parts = makeBookParts(book, theme, {
      pages: topBottom,
      cloth: clothMat,
      side: sideMat,
      spine: spineMat,
      cover: coverMat,
      topBottom,
      floatShadow: floatPack.mat,
      wallShadow: wallPack.mat,
    });
    bookRoot = parts.root;
    root.add(bookRoot);

    const [spineMaps, coverMaps] = await Promise.all([
      makeSpineMaps(book, fonts, anisotropy, theme),
      makeCoverMaps(book, fonts, anisotropy, theme),
    ]);
    if (disposed || gen !== buildGen) return;
    track(spineMaps.map);
    track(spineMaps.roughnessMap);
    track(spineMaps.metalnessMap);
    track(spineMaps.normalMap);
    track(coverMaps.map);
    track(coverMaps.roughnessMap);
    track(coverMaps.metalnessMap);
    track(coverMaps.normalMap);

    spineMat.map = spineMaps.map;
    spineMat.roughnessMap = spineMaps.roughnessMap;
    spineMat.metalnessMap = spineMaps.metalnessMap;
    spineMat.normalMap = spineMaps.normalMap;
    spineMat.normalScale.set(0.45, 0.45);
    spineMat.color.set("#ffffff");
    spineMat.roughness = 1;
    spineMat.metalness = 1;
    spineMat.needsUpdate = true;

    coverMat.map = coverMaps.map;
    coverMat.roughnessMap = coverMaps.roughnessMap;
    coverMat.metalnessMap = coverMaps.metalnessMap;
    coverMat.normalMap = coverMaps.normalMap;
    coverMat.normalScale.set(0.48, 0.48);
    coverMat.color.set("#ffffff");
    coverMat.roughness = 1;
    coverMat.metalness = 1;
    coverMat.needsUpdate = true;

    applyPose();
    applyLight();
    frameBook();
  };

  const loop = () => {
    if (disposed || !running) return;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };

  const onVis = () => {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(raf);
      return;
    }
    if (!running && !disposed) {
      running = true;
      raf = requestAnimationFrame(loop);
    }
  };
  document.addEventListener("visibilitychange", onVis);
  const ro = new ResizeObserver(() => frameBook());
  ro.observe(opts.canvas);

  void rebuild();
  applyLight();
  raf = requestAnimationFrame(loop);

  return {
    dispose() {
      disposed = true;
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
    setBookIndex(i) {
      bookIndex = Math.max(0, Math.min(SHELF_BOOKS.length - 1, i));
      void rebuild();
    },
    setAngleDeg(deg) {
      angleDeg = deg;
      applyPose();
    },
    setLightAzimuth(deg) {
      lightAz = deg;
      applyLight();
    },
    getBookIndex: () => bookIndex,
    captureHint: () =>
      `${SHELF_BOOKS[bookIndex].id}@${angleDeg}deg light=${lightAz}`,
  };
}
