import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  BoxGeometry,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { ShelfBook } from "./catalog";
import type { ShelfTheme } from "./shelfTheme";

export type BookParts = {
  root: Group;
  body: Mesh;
  cover: Mesh;
  spine: Mesh;
  /** 앞·뒤 표지 면(±X) — 천색보다 어둡게 */
  sideL: Mesh;
  sideR: Mesh;
  /** 위·아래·앞쪽(책배) 속지 단면만 */
  pageTop: Mesh;
  pageBottom: Mesh;
  pageFore: Mesh;
  /** 공중 그림자 평면 */
  floatShadow: Mesh;
};

/**
 * 양장 오브제 (Stripe 맞춤).
 * - 옆면(±X)은 천색(어둡게). 속지 흰 판 없음.
 * - 속지는 위·아래·앞(책배)에만.
 * - pageEdge(왼쪽 흰 판) 제거.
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
    floatShadow: Material;
  },
): BookParts {
  const root = new Group();
  root.userData.index = -1;
  const { depth, coverOverhang, cornerRadius, cornerSegments } = theme.book;
  const T = book.thickness;
  const H = book.height;
  const r = Math.min(cornerRadius, T * 0.22, depth * 0.04, H * 0.02);
  const seg = Math.max(2, cornerSegments);

  // 내부 속지 블록 — 옆면(±X)이 셸에 완전히 가리도록 더 깊게 인셋
  const body = new Mesh(
    new RoundedBoxGeometry(
      Math.max(0.03, T - coverOverhang * 3.2),
      H - coverOverhang * 2.6,
      depth - coverOverhang * 2.4,
      seg,
      Math.max(0.002, r * 0.45),
    ),
    mats.pages,
  );
  body.castShadow = false;
  body.receiveShadow = false;
  body.visible = false; // 옆에서 안 보이게 — 단면 스트립만 사용
  root.add(body);

  const shell = new Mesh(
    new RoundedBoxGeometry(T, H, depth, seg, r),
    mats.cloth,
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  root.add(shell);

  // ±X 옆면: 천색보다 어두운 판으로 완전 덮기 (옆에서 속지/흰색 0)
  const sideH = H * 1.001;
  const sideD = depth * 1.001;
  const sideL = new Mesh(new PlaneGeometry(sideD, sideH), mats.side);
  sideL.rotation.y = -Math.PI / 2;
  sideL.position.set(-T / 2 - 0.0005, 0, 0);
  sideL.castShadow = false;
  sideL.receiveShadow = false;
  root.add(sideL);

  const sideR = new Mesh(new PlaneGeometry(sideD, sideH), mats.side);
  sideR.rotation.y = Math.PI / 2;
  sideR.position.set(T / 2 + 0.0005, 0, 0);
  sideR.castShadow = false;
  sideR.receiveShadow = false;
  root.add(sideR);

  // 속지 단면: 위·아래에만. 앞(책배)·옆에는 두지 않음 — 옆면 흰 줄 원인 제거
  const pageT = Math.max(0.004, T * 0.7);
  const pageD = Math.max(0.004, depth * 0.55);
  const pageTop = new Mesh(
    new BoxGeometry(pageT, 0.0035, pageD),
    mats.pages,
  );
  pageTop.position.set(0, H / 2 - 0.002, 0);
  pageTop.castShadow = false;
  root.add(pageTop);

  const pageBottom = new Mesh(
    new BoxGeometry(pageT, 0.0035, pageD),
    mats.pages,
  );
  pageBottom.position.set(0, -H / 2 + 0.002, 0);
  pageBottom.castShadow = false;
  root.add(pageBottom);

  // 자리만 유지 (비활성) — 옆·앞에서 속지 노출 금지
  const pageFore = new Mesh(
    new BoxGeometry(pageT, H * 0.7, 0.003),
    mats.pages,
  );
  pageFore.position.set(0, 0, -depth / 2 + coverOverhang * 0.4);
  pageFore.visible = false;
  pageFore.castShadow = false;
  root.add(pageFore);

  // 책등 라벨
  const spine = new Mesh(
    new PlaneGeometry(T * 0.88, H * 0.9),
    mats.spine,
  );
  spine.position.set(0, 0, depth / 2 + 0.00035);
  spine.castShadow = false;
  spine.receiveShadow = false;
  root.add(spine);

  // 앞표지 라벨
  const cover = new Mesh(
    new PlaneGeometry(depth * 0.9, H * 0.9),
    mats.cover,
  );
  cover.rotation.y = Math.PI / 2;
  cover.position.set(T / 2 + 0.00035, 0, 0);
  cover.castShadow = false;
  cover.receiveShadow = false;
  root.add(cover);

  // 공중 그림자 — 벽과 평행(XY), 책 아래·오른쪽 뒤로 크게 번짐 (Stripe)
  const floatShadow = new Mesh(new PlaneGeometry(1, 1), mats.floatShadow);
  floatShadow.position.set(T * 0.55, -H * 0.58, -depth * 0.35 - 0.65);
  floatShadow.scale.set(Math.max(T * 7.5, depth * 1.4), H * 0.95, 1);
  floatShadow.castShadow = false;
  floatShadow.receiveShadow = false;
  floatShadow.renderOrder = -2;
  root.add(floatShadow);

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
  };
}
