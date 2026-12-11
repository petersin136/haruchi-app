import { BOOK_ORDER, BOOKS, type BookId } from "../bible-reading/books";
import { bookNameEn } from "./bookNamesEn";
import {
  backgroundFromClothRules,
  contrastRatio,
  hexToOklch,
  inkOnBackground,
  mixOklchHex,
  mutateCloth,
} from "./oklch";
import {
  DEFAULT_SHELF_THEME,
  SPECIAL_PATTERN_IDS,
  type CategoryId,
  type CategoryTheme,
  type ShelfTheme,
} from "./shelfTheme";

export type ShelfBook = {
  id: BookId;
  name: string;
  nameEn: string;
  shortName: string;
  chapters: number;
  categoryId: CategoryId;
  category: string;
  cloth: string;
  background: string;
  height: number;
  thickness: number;
  center: number;
  testament: "구약" | "신약";
  specialPattern: boolean;
  variantIndex: 0 | 1 | 2 | 3;
};

type Built = {
  books: ShelfBook[];
  sections: { label: string; id: CategoryId; books: ShelfBook[] }[];
  dividerXs: number[];
  bookGap: number;
  avgThickness: number;
};

const CATEGORY_GAP = 0.1;
const TESTAMENT_GAP = 0.28;

function thicknessOf(chapters: number, theme: ShelfTheme): number {
  const t = Math.pow(Math.max(1, chapters) / 150, 0.55);
  const { minThickness, maxThickness } = theme.book;
  return minThickness + t * (maxThickness - minThickness);
}

function pickVariant(iInCat: number, prev: number | null): 0 | 1 | 2 | 3 {
  const order: Array<0 | 1 | 2 | 3> = [0, 2, 1, 3];
  for (let k = 0; k < 4; k += 1) {
    const v = order[(iInCat + k) % 4];
    if (v !== prev) return v;
  }
  return 0;
}

/** Stripe식 페어: 갈래 wall을 중심으로, 책 천색을 살짝만 섞음 */
export function backgroundForCloth(
  cloth: string,
  theme: ShelfTheme,
  wall?: string,
): string {
  if (wall) return mixOklchHex(wall, cloth, 0.06);
  return backgroundFromClothRules(cloth, theme.bg);
}

export function backgroundForBook(
  book: { cloth: string; categoryId: CategoryId },
  theme: ShelfTheme,
): string {
  const cat = theme.categories.find((c) => c.id === book.categoryId);
  return backgroundForCloth(book.cloth, theme, cat?.wall);
}

export function buildCatalog(theme: ShelfTheme = DEFAULT_SHELF_THEME): Built {
  const thicknesses = BOOK_ORDER.map((id) =>
    thicknessOf(BOOKS[id].totalChapters, theme),
  );
  const avgThickness =
    thicknesses.reduce((a, b) => a + b, 0) / Math.max(1, thicknesses.length);
  const bookGap = avgThickness * theme.gapFromAvgThickness;

  const books: ShelfBook[] = [];
  const sections: Built["sections"] = [];
  const dividerXs: number[] = [];
  let x = 0;
  let cursor = 0;
  let prevVariant: number | null = null;

  theme.categories.forEach((cat, groupIndex) => {
    if (groupIndex > 0) {
      const gap = cat.id === "gospel" ? TESTAMENT_GAP : CATEGORY_GAP;
      if (cat.id === "gospel") dividerXs.push(x + gap / 2);
      x += gap;
    }
    const count =
      cat.id === "law"
        ? 5
        : cat.id === "history"
          ? 12
          : cat.id === "poetry"
            ? 5
            : cat.id === "major"
              ? 5
              : cat.id === "minor"
                ? 12
                : cat.id === "gospel"
                  ? 4
                  : cat.id === "acts"
                    ? 1
                    : cat.id === "paul"
                      ? 13
                      : cat.id === "general"
                        ? 8
                        : 1;
    const sectionBooks: ShelfBook[] = [];
    for (let i = 0; i < count; i += 1) {
      const id = BOOK_ORDER[cursor];
      if (!id) break;
      const meta = BOOKS[id];
      const variant = pickVariant(i, prevVariant);
      prevVariant = variant;
      const cloth = mutateCloth(
        cat.cloth,
        variant,
        theme.variantAmpL,
        theme.variantAmpH,
      );
      const thickness = thicknessOf(meta.totalChapters, theme);
      // 높이 거의 통일 — 들쭉날쭉 금지 (갈래 높이만 유지)
      const book: ShelfBook = {
        id,
        name: meta.name,
        nameEn: bookNameEn(id),
        shortName: meta.shortName,
        chapters: meta.totalChapters,
        categoryId: cat.id,
        category: cat.label,
        cloth,
        background: backgroundForCloth(cloth, theme, cat.wall),
        height: cat.height,
        thickness,
        center: x + thickness / 2,
        testament: cursor < 39 ? "구약" : "신약",
        specialPattern: (SPECIAL_PATTERN_IDS as readonly string[]).includes(id),
        variantIndex: variant,
      };
      books.push(book);
      sectionBooks.push(book);
      x += thickness + bookGap;
      cursor += 1;
    }
    sections.push({ label: cat.label, id: cat.id, books: sectionBooks });
  });

  if (books.length !== 66) {
    throw new Error(`책장 목록은 66권이어야 합니다 (${books.length})`);
  }
  return { books, sections, dividerXs, bookGap, avgThickness };
}

const built = buildCatalog();
export const SHELF_BOOKS: ShelfBook[] = built.books;
export const SHELF_SECTIONS = built.sections;
export const SHELF_DIVIDER_X = built.dividerXs;
export const SHELF_BOOK_GAP = built.bookGap;
export const SHELF_AVG_THICKNESS = built.avgThickness;

export function shelfBook(id: BookId): ShelfBook {
  const found = SHELF_BOOKS.find((b) => b.id === id);
  if (!found) throw new Error(`없는 책: ${id}`);
  return found;
}

export function rebuildCatalog(theme: ShelfTheme): Built {
  return buildCatalog(theme);
}

export function printAllClothHexTable(
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): Array<{
  id: BookId;
  name: string;
  category: string;
  cloth: string;
  background: string;
}> {
  return buildCatalog(theme).books.map((b) => ({
    id: b.id,
    name: b.name,
    category: b.category,
    cloth: b.cloth,
    background: b.background,
  }));
}

export function contrastReport(
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): { id: BookId; ratio: number; ink: string; bg: string }[] {
  return buildCatalog(theme).books.map((b) => {
    const ink = inkOnBackground(b.background, 4.5);
    return {
      id: b.id,
      ratio: contrastRatio(ink, b.background),
      ink,
      bg: b.background,
    };
  });
}

/** 메뉴 글자용 — 배경 L 기준 잉크 + 명암비. */
export function menuInkForBackground(
  bgHex: string,
  theme: ShelfTheme = DEFAULT_SHELF_THEME,
): string {
  const L = hexToOklch(bgHex).L;
  return L < theme.ink.darkLThreshold ? theme.ink.onDark : theme.ink.onLight;
}

export function shouldUseFlatShelf(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory <= 2) {
    return true;
  }
  if (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 2) {
    return true;
  }
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return true;
    const lose = gl.getExtension("WEBGL_lose_context");
    lose?.loseContext();
  } catch {
    return true;
  }
  return false;
}

export type { CategoryTheme };
