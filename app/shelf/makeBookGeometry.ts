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
  Vector3,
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

function roundedRectShape(w: number, h: number, r: number): Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rr = Math.min(r, hw * 0.42, hh * 0.42);
  const s = new Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

/**
 * 책등 볼록 곡면 — 가장자리로 갈수록 보드에 자연스럽게 붙음.
 */
export function createCurvedSpineGeometry(
  thickness: number,
  height: number,
  depth: number,
  bulge: number,
  segX = 18,
  segY = 8,
): BufferGeometry {
  const T = thickness;
  const H = height;
  const z0 = depth / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy += 1) {
    const v = iy / segY;
    const y = (v - 0.5) * H;
    for (let ix = 0; ix <= segX; ix += 1) {
      const u = ix / segX;
      const x = (u - 0.5) * T;
      const t = u * 2 - 1;
      const curve = 1 - t * t;
      const z = z0 + bulge * curve;
      positions.push(x, y, z);
      const dzdx = -2 * t * (2 / T) * bulge;
      const n = new Vector3(-dzdx, 0, 1).normalize();
      normals.push(n.x, n.y, n.z);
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
 * 표지 보드 — 면 실루엣 라운드 (두께 축에 묶인 RoundedBox 반경 한계를 피함).
 * bevel 끄기: 베벨이 실루엣을 다시 각지게 만들던 문제.
 */
function createCoverBoardGeo(
  faceW: number,
  faceH: number,
  boardT: number,
  radius: number,
): BufferGeometry {
  const geo = new ExtrudeGeometry(roundedRectShape(faceW, faceH, radius), {
    depth: boardT,
    bevelEnabled: false,
    curveSegments: 16,
    steps: 1,
  });
  geo.translate(0, 0, -boardT / 2);
  return geo;
}

/**
 * 양장 — 표지 실루엣 라운드 + 메시 힌지 금지(텍스처 크리즈만).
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
  const overhang = Math.min(0.006, theme.book.coverOverhang);
  const bulge = Math.min(T * 0.22, 0.018);
  // 화면에서 양장처럼 읽히게 — 높이의 ~7.5% (레퍼런스 소프트 코너)
  const faceR = Math.max(
    theme.book.cornerRadius,
    Math.min(0.11, H * 0.075, depth * 0.12),
  );
  const coreT = Math.max(T - boardT * 2, T * 0.78);
  const coreD = depth - overhang * 0.35;

  const body = new Mesh(
    createCoverBoardGeo(coreT, H * 0.978, coreD, faceR * 0.7),
    mats.cloth,
  );
  body.position.z = -overhang * 0.1;
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // 앞표지 — Plane으로 UV 0..1 고정 (Extrude 캡 UV가 박 글씨를 못 비추던 문제)
  const cover = new Mesh(
    new PlaneGeometry(depth, H * 0.995),
    mats.cover,
  );
  cover.rotation.y = Math.PI / 2;
  cover.position.set(T / 2 + 0.001, 0, 0);
  cover.castShadow = true;
  cover.receiveShadow = true;
  root.add(cover);

  // 뒷표지(-X) — 기울이면 이름 보임
  const sideL = new Mesh(
    new PlaneGeometry(depth, H * 0.995),
    mats.backCover ?? mats.cover,
  );
  sideL.rotation.y = -Math.PI / 2;
  sideL.position.set(-T / 2 - 0.001, 0, 0);
  sideL.castShadow = true;
  sideL.receiveShadow = true;
  root.add(sideL);

  // 스파인 폭 = 두께 — 레이아웃 틈을 잠식하지 않게
  const spine = new Mesh(
    createCurvedSpineGeometry(T, H * 0.988, depth, bulge),
    mats.spine,
  );
  spine.castShadow = true;
  spine.receiveShadow = true;
  const spineMat = mats.spine as MeshStandardMaterial;
  if ("side" in spineMat) spineMat.side = DoubleSide;
  root.add(spine);

  const sideR = new Mesh(
    createCoverBoardGeo(coreT * 0.94, H * 0.94, 0.004, faceR * 0.45),
    mats.side,
  );
  sideR.position.set(0, 0, -depth / 2 + 0.002);
  sideR.castShadow = false;
  sideR.receiveShadow = true;
  root.add(sideR);

  const pageTop = new Mesh(
    new PlaneGeometry(coreT * 0.96, coreD * 0.96),
    mats.topBottom,
  );
  pageTop.rotation.x = -Math.PI / 2;
  pageTop.position.set(0, H / 2 - 0.0015, -overhang * 0.06);
  pageTop.castShadow = false;
  pageTop.receiveShadow = true;
  root.add(pageTop);

  const pageBottom = new Mesh(
    new PlaneGeometry(coreT * 0.96, coreD * 0.96),
    mats.topBottom,
  );
  pageBottom.rotation.x = Math.PI / 2;
  pageBottom.position.set(0, -H / 2 + 0.0015, -overhang * 0.06);
  pageBottom.castShadow = false;
  pageBottom.receiveShadow = true;
  root.add(pageBottom);

  const pageFore = new Mesh(new PlaneGeometry(0.01, 0.01), mats.pages);
  pageFore.visible = false;
  root.add(pageFore);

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
