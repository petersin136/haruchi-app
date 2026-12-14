import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  type Material,
} from "three";
import type { ShelfBook } from "./catalog";
import type { ShelfTheme } from "./shelfTheme";

export type BookParts = {
  root: Group;
  body: Mesh;
  spine: Mesh;
  cover: Mesh;
  sideL: Mesh;
  sideR: Mesh;
  pageTop: Mesh;
  pageBottom: Mesh;
  pageFore: Mesh;
  floatShadow: Mesh;
  wallShadow: Mesh;
};

/** 대칭 라운드 직사각 */
function roundedRectShape(w: number, h: number, r: number): Shape {
  return roundedRectShapeAsym(w, h, r, r);
}

/**
 * X축 비대칭 라운드 — 스파인쪽(-X 또는 +X)만 작게 해서 책등과 갈라지지 않게.
 * rNegX = local −X 모서리, rPosX = local +X 모서리.
 */
function roundedRectShapeAsym(
  w: number,
  h: number,
  rNegX: number,
  rPosX: number,
): Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cap = Math.min(hw * 0.42, hh * 0.42);
  const rl = Math.min(Math.max(0.0004, rNegX), cap);
  const rr = Math.min(Math.max(0.0004, rPosX), cap);
  const s = new Shape();
  s.moveTo(-hw + rl, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rl, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rl);
  s.lineTo(-hw, -hh + rl);
  s.quadraticCurveTo(-hw, -hh, -hw + rl, -hh);
  return s;
}

/**
 * 책등 볼록 곡면 — 가장자리로 갈수록 보드에 자연스럽게 붙음.
 * 위·아래 끝은 살짝 필렛(뾰족한 90° 그래픽 모서리 완화).
 */
export function createCurvedSpineGeometry(
  thickness: number,
  height: number,
  depth: number,
  bulge: number,
  segX = 18,
  segY = 16,
): BufferGeometry {
  const T = thickness;
  const H = height;
  const z0 = depth / 2;
  // 위·아래 끝만 아주 약하게 — 스파인 폭을 깎아 육각처럼 만들지 않음
  const endBand = 0.018;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const posAt = (u: number, v: number) => {
    const end = Math.max(0, 1 - Math.min(v, 1 - v) / endBand);
    const fillet = end * end * (3 - 2 * end);
    const t = u * 2 - 1;
    const curve = 1 - t * t;
    const x = (u - 0.5) * T;
    const y = (v - 0.5) * H;
    const z = z0 + bulge * curve * (1 - fillet * 0.08);
    return { x, y, z, fillet, t };
  };

  for (let iy = 0; iy <= segY; iy += 1) {
    const v = iy / segY;
    for (let ix = 0; ix <= segX; ix += 1) {
      const u = ix / segX;
      const p = posAt(u, v);
      positions.push(p.x, p.y, p.z);
      const du = 1 / segX;
      const dv = 1 / segY;
      const pl = posAt(Math.max(0, u - du), v);
      const pr = posAt(Math.min(1, u + du), v);
      const pd = posAt(u, Math.max(0, v - dv));
      const pu = posAt(u, Math.min(1, v + dv));
      const ax = pl.x - pr.x;
      const ay = pl.y - pr.y;
      const az = pl.z - pr.z;
      const bx = pd.x - pu.x;
      const by = pd.y - pu.y;
      const bz = pd.z - pu.z;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const nlen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nlen, ny / nlen, nz / nlen);
      uvs.push(u, v);
    }
  }
  for (let iy = 0; iy < segY; iy += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * 표지/본문 보드 — 실루엣 라운드.
 * bevel 끄면 끝단이 다시 칼날처럼 보임 → 극소 bevel 만.
 */
function createCoverBoardGeo(
  faceW: number,
  faceH: number,
  boardT: number,
  radius: number,
  softEdge = false,
  /** 비대칭: 주면 roundedRectShapeAsym(rNegX, rPosX) */
  radiusPosX?: number,
): BufferGeometry {
  const rNeg = Math.max(0.0004, radius);
  const rPos = Math.max(0.0004, radiusPosX ?? radius);
  // bevel 크기는 작은 쪽 반경에 맞춤 — 스파인쪽 갈라짐 유발 방지
  const rBevel = Math.min(rNeg, rPos);
  const bevel = softEdge
    ? {
        bevelEnabled: true as const,
        bevelThickness: Math.min(boardT * 0.2, 0.0016),
        bevelSize: Math.min(boardT * 0.14, rBevel * 0.5, 0.0012),
        bevelSegments: 1,
      }
    : { bevelEnabled: false as const };
  const shape =
    radiusPosX == null
      ? roundedRectShape(faceW, faceH, rNeg)
      : roundedRectShapeAsym(faceW, faceH, rNeg, rPos);
  const geo = new ExtrudeGeometry(shape, {
    depth: boardT,
    curveSegments: 12,
    steps: 1,
    ...bevel,
  });
  geo.translate(0, 0, -boardT / 2);
  return geo;
}

/**
 * 앞/뒷표지 — 평판(ShapeGeometry). Extrude 끝단 면이 앞날에서
 * 스파인 힌지와 같은 세로 홈으로 읽히므로 두께 면을 만들지 않음.
 * French groove 는 텍스처 스파인쪽(u≈0.1)만.
 */
function createTexturedCoverBoard(
  faceW: number,
  faceH: number,
  _boardT: number,
  rNegX: number,
  rPosX: number,
): BufferGeometry {
  const shape = roundedRectShapeAsym(faceW, faceH, rNegX, rPosX);
  const geo = new ShapeGeometry(shape, 12);
  const pos = geo.attributes.position as BufferAttribute;
  let uv = geo.attributes.uv as BufferAttribute | undefined;
  if (!uv) {
    geo.setAttribute("uv", new BufferAttribute(new Float32Array(pos.count * 2), 2));
    uv = geo.attributes.uv as BufferAttribute;
  }
  const pa = pos.array as Float32Array;
  const ua = uv.array as Float32Array;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pa[i * 3];
    const y = pa[i * 3 + 1];
    ua[i * 2] = x / faceW + 0.5;
    ua[i * 2 + 1] = y / faceH + 0.5;
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * 양장 — 표지 French groove(끝↔끝) + 스파인/표지 높이 맞춤.
 */
export function makeBookParts(
  book: ShelfBook,
  theme: ShelfTheme,
  mats: {
    pages: Material;
    cloth: MeshStandardMaterial;
    side: Material;
    spine: MeshStandardMaterial;
    cover: MeshStandardMaterial;
    /** 뒷표지 — cover 맵 복제본 */
    backCover?: MeshStandardMaterial;
    topBottom: Material;
    floatShadow: Material;
    wallShadow: Material;
  },
): BookParts {
  const root = new Group();
  root.userData.index = -1;
  const { depth } = theme.book;
  const T = book.thickness;
  const H = book.height;
  const boardT = Math.min(0.014, T * 0.08);
  const overhang = Math.min(0.009, Math.max(0.005, theme.book.coverOverhang));
  const bulge = Math.min(T * 0.22, 0.018);
  // 앞날 모서리만 아주 약하게 — 세로 끝단 라운드가 크면 힌지처럼 보임
  const tipR = Math.min(H * 0.007, depth * 0.01, 0.007);
  const spineR = 0.0006;
  const faceR = Math.min(Math.max(theme.book.cornerRadius, 0.01), tipR);
  // 너무 두꺼우면 앞날 끝단 면이 세로로 보여 힌지처럼 읽힘
  const coverBoardT = Math.min(0.0055, Math.max(0.0035, T * 0.028));
  /**
   * 홈(스파인·왼쪽) ↔ 앞날(속지·오른쪽).
   * 표지가 depth 전체를 덮으면 앞날 끝이 두 번째 힌지처럼 보임 →
   * 표지는 스파인쪽에만, 앞날은 종이 단면만.
   */
  const spineInset = Math.max(overhang * 1.2, 0.014);
  const foreInset = Math.max(overhang * 0.22, 0.0035);
  const coreT = Math.max(T - coverBoardT * 2.1, T * 0.9);
  const coreD = depth - spineInset - foreInset;
  const coreH = H * 0.95;
  const spineSeat = 0.003;
  const bodyZ = (foreInset - spineInset) * 0.5;
  const paperForeZ = -depth / 2 + foreInset;

  // 속지 블록 — 두께의 대부분 (양 표지 보드만 얇게)
  const body = new Mesh(
    createCoverBoardGeo(coreT, coreH, coreD, faceR * 0.3),
    mats.pages,
  );
  body.position.z = bodyZ;
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  /**
   * 표지는 거의 전면 — 앞날만 속지보다 살짝 짧게.
   * 많이 짧게 자르면 표지 끝단(보드 두께 면)이 세로로 보이며
   * 스파인 힌지와 같은 “접힘 홈”으로 읽힘. 최소 reveal 만.
   */
  const foreReveal = Math.max(depth * 0.055, 0.04);
  const coverDepth = depth - foreReveal + spineSeat;
  const coverZ = depth / 2 - coverDepth / 2 + spineSeat * 0.35;

  // 앞표지: 평판. Ry+90° 후 스파인(+Z)=local −X → rNegX=spineR
  const cover = new Mesh(
    createTexturedCoverBoard(coverDepth, H, coverBoardT, spineR, tipR),
    mats.cover,
  );
  cover.rotation.y = Math.PI / 2;
  cover.position.set(T / 2 - coverBoardT * 0.35, 0, coverZ);
  cover.castShadow = true;
  cover.receiveShadow = true;
  root.add(cover);

  // 뒷표지: 평판. Ry−90° 후 스파인(+Z)=local +X → rPosX=spineR
  const sideL = new Mesh(
    createTexturedCoverBoard(coverDepth, H, coverBoardT, tipR, spineR),
    mats.backCover ?? mats.cover,
  );
  sideL.rotation.y = -Math.PI / 2;
  sideL.position.set(-T / 2 + coverBoardT * 0.35, 0, coverZ);
  sideL.castShadow = true;
  sideL.receiveShadow = true;
  root.add(sideL);

  // 스파인 — 표지 높이 맞춤
  const spine = new Mesh(
    createCurvedSpineGeometry(T, H, depth, bulge, 20, 14),
    mats.spine,
  );
  spine.castShadow = true;
  spine.receiveShadow = true;
  const spineMat = mats.spine as MeshStandardMaterial;
  if ("side" in spineMat) spineMat.side = DoubleSide;
  root.add(spine);

  // 앞날(오른쪽·−Z) — 평평한 종이 단면만. bevel/홈 금지(힌지로 오인됨).
  const pageMat = mats.pages as MeshStandardMaterial;
  if ("side" in pageMat) pageMat.side = DoubleSide;
  const sideMat = mats.side as MeshStandardMaterial;
  if ("side" in sideMat) sideMat.side = DoubleSide;

  const sideR = new Mesh(
    new PlaneGeometry(coreT * 0.99, coreH * 0.995),
    mats.side,
  );
  sideR.rotation.y = Math.PI;
  sideR.position.set(0, 0, paperForeZ - 0.003);
  sideR.castShadow = false;
  // 표지 tip 그림자가 속지에 세로 홈처럼 생김 — 받지 않음
  sideR.receiveShadow = false;
  sideR.renderOrder = 4;
  root.add(sideR);

  const pageTop = new Mesh(
    new PlaneGeometry(coreT * 0.98, coreD * 0.99),
    mats.topBottom,
  );
  pageTop.rotation.x = -Math.PI / 2;
  pageTop.position.set(0, coreH / 2 - 0.0004, bodyZ);
  pageTop.castShadow = false;
  pageTop.receiveShadow = false;
  root.add(pageTop);

  const pageBottom = new Mesh(
    new PlaneGeometry(coreT * 0.98, coreD * 0.99),
    mats.topBottom,
  );
  pageBottom.rotation.x = Math.PI / 2;
  pageBottom.position.set(0, -coreH / 2 + 0.0004, bodyZ);
  pageBottom.castShadow = false;
  pageBottom.receiveShadow = false;
  root.add(pageBottom);

  // pageFore = sideR 와 동일 역할 — 호환용 참조
  const pageFore = sideR;

  /* Stripe: 벽면 접촉 그림자 — 카메라 향, 책 아래로 ~책높이 20% */
  const floatShadow = new Mesh(new PlaneGeometry(1, 1), mats.floatShadow);
  floatShadow.rotation.set(0, 0, 0);
  floatShadow.position.set(
    0,
    -H * 0.5 - H * 0.1,
    -depth * 0.5 - 0.04,
  );
  floatShadow.scale.set(
    Math.max(T * 3.2, 0.14),
    Math.max(H * 0.22, 0.12),
    1,
  );
  floatShadow.castShadow = false;
  floatShadow.receiveShadow = false;
  floatShadow.renderOrder = 3;
  root.add(floatShadow);

  const wallShadow = new Mesh(new PlaneGeometry(1, 1), mats.wallShadow);
  wallShadow.position.set(0.02, -H * 0.01, -depth * 0.5 - 0.1);
  wallShadow.scale.set(Math.max(T * 1.65, 0.08), H * 1.0, 1);
  wallShadow.castShadow = false;
  wallShadow.receiveShadow = false;
  wallShadow.renderOrder = -3;
  root.add(wallShadow);

  return {
    root,
    body,
    cover,
    spine,
    sideL,
    sideR,
    pageTop,
    pageBottom,
    pageFore,
    floatShadow,
    wallShadow,
  };
}
