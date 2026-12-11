"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BookId } from "../bible-reading/books";
import {
  contrastReport,
  menuInkForBackground,
  SHELF_BOOKS,
  SHELF_SECTIONS,
  shelfBook,
  shouldUseFlatShelf,
} from "./catalog";
import type { LookdevHandle } from "./mountLookdev";
import type { ShelfHandle } from "./mountShelf";
import { lastChapterFromReadLog } from "./readLogChapter";
import ShelfDebug from "./ShelfDebug";
import {
  DEFAULT_SHELF_THEME,
  type ShelfTheme,
} from "./shelfTheme";
import "./shelf.css";

type Props = {
  cormorantFamily: string;
  notoSerifFamily: string;
};

export default function ShelfExperience({
  cormorantFamily,
  notoSerifFamily,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lookdev = searchParams.get("lookdev") === "1";
  const debug = searchParams.has("debug");
  const pageRef = useRef<HTMLElement>(null);
  const titlesRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<ShelfHandle | null>(null);
  const [engine, setEngine] = useState<ShelfHandle | null>(null);
  const [theme, setTheme] = useState<ShelfTheme>(DEFAULT_SHELF_THEME);
  const [focusId, setFocusId] = useState<BookId>("genesis");
  const [bg, setBg] = useState(SHELF_BOOKS[0].background);
  const [mode, setMode] = useState<"3d" | "flat">("3d");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [fading, setFading] = useState(false);

  const focus = shelfBook(focusId);
  const ink = menuInkForBackground(bg, theme);
  const titleStrip = useMemo(() => {
    const i = SHELF_BOOKS.findIndex((b) => b.id === focusId);
    // Stripe: 포커스 ±2~3 — 크게 읽히게
    const from = Math.max(0, i - 3);
    const to = Math.min(SHELF_BOOKS.length, i + 4);
    return SHELF_BOOKS.slice(from, to).map((b, idx) => {
      const abs = from + idx;
      return {
        ...b,
        active: abs === i,
        dist: Math.abs(abs - i),
      };
    });
  }, [focusId]);

  const goStudyRef = useRef<(id: BookId) => void>(() => {});
  goStudyRef.current = (id: BookId) => {
    if (fading) return;
    const ch = lastChapterFromReadLog(id);
    setFading(true);
    window.setTimeout(() => {
      engineRef.current?.dispose();
      engineRef.current = null;
      setEngine(null);
      router.push(`/study/${id}/${ch}`);
    }, theme.studyFadeMs);
  };
  const goStudy = (id: BookId) => goStudyRef.current(id);

  useEffect(() => {
    if (lookdev) return;
    if (mode === "flat") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dead = false;
    let handle: ShelfHandle | null = null;
    void import("./mountShelf").then((mod) => {
      if (dead) return;
      handle = mod.mountShelf({
        canvas,
        serifKr: notoSerifFamily,
        serifEn: cormorantFamily,
        debug,
        theme: DEFAULT_SHELF_THEME,
        getChromeInsets: () => {
          const page = pageRef.current?.getBoundingClientRect();
          const titles = titlesRef.current?.getBoundingClientRect();
          const bottom = bottomRef.current?.getBoundingClientRect();
          const narrow =
            typeof window !== "undefined" &&
            (window.innerWidth < 800 || window.innerHeight < 520);
          if (!page) return { top: narrow ? 128 : 72, bottom: 56 };
          const bot = bottom
            ? Math.max(0, page.bottom - bottom.top) + (narrow ? 8 : 0)
            : 56;
          if (!narrow) {
            // Stripe 데스크탑: 타이틀은 오버레이 — 책 framing에서 빼지 않음
            return { top: 72, bottom: bot };
          }
          // 모바일: 타이틀·하단 바 사이 밴드에 책 배치
          const top = titles
            ? Math.max(0, titles.bottom - page.top) + 10
            : 128;
          return { top, bottom: bot };
        },
        onFocus: (id, background) => {
          if (dead) return;
          setFocusId(id);
          setBg(background);
        },
        onRead: (id) => {
          if (!dead) goStudyRef.current(id);
        },
        onFallback: () => {
          // WebGL 초기화 실패 시에만. FPS 렉으로는 더 이상 flat 전환 안 함.
          console.warn("[shelf] fallback → flat");
          if (!dead) setMode("flat");
        },
        onBackground: (hex) => {
          if (!dead) setBg(hex);
        },
      });
      if (dead) {
        handle.dispose();
        return;
      }
      engineRef.current = handle;
      setEngine(handle);
      // 오버레이 제목·푸터가 레이아웃된 뒤 프레이밍 재계산
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!dead) handle?.setTheme(DEFAULT_SHELF_THEME);
        });
      });
    });
    return () => {
      dead = true;
      handle?.dispose();
      engineRef.current = null;
      setEngine(null);
    };
  }, [lookdev, mode, cormorantFamily, notoSerifFamily]);

  useEffect(() => {
    if (shouldUseFlatShelf()) setMode("flat");
  }, []);

  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  // 모바일: 타이틀 줄 높이 변하면 책 framing 다시 (ResizeObserver는 canvas만 봄)
  useEffect(() => {
    const engine = engineRef.current;
    const el = titlesRef.current;
    if (!engine || !el || mode === "flat") return;
    const ro = new ResizeObserver(() => {
      engine.setTheme(theme);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [engine, theme, mode]);

  const badContrast = contrastReport(theme).filter((r) => r.ratio < 4.5);

  if (lookdev) {
    return (
      <LookdevExperience
        cormorantFamily={cormorantFamily}
        notoSerifFamily={notoSerifFamily}
      />
    );
  }

  return (
    <main
      ref={pageRef}
      className={`shelf-page${catalogOpen ? " is-catalog" : ""}${fading ? " is-fading" : ""}`}
        style={{
          background: fading ? theme.studyPaper : bg,
          color: ink,
          ["--shelf-cormorant" as string]: cormorantFamily,
          ["--shelf-noto" as string]: notoSerifFamily,
          transition: fading
            ? `background ${theme.studyFadeMs}ms ease`
            : undefined,
        }}
    >
      {mode === "flat" ? (
        <FlatList
          onOpen={goStudy}
          ink={ink}
          onRetry3d={() => setMode("3d")}
        />
      ) : (
        <div className="shelf-stage">
          <canvas
            ref={canvasRef}
            className="shelf-canvas"
            aria-label="성경 66권 책장"
          />
        </div>
      )}

      <header className="shelf-top">
        <div className="shelf-brand-row">
          <p className="shelf-brand-name">
            <span className="shelf-en">Haruchi Library</span>
          </p>
          <button
            type="button"
            className="shelf-link shelf-catalog-btn"
            onClick={() => setCatalogOpen(true)}
          >
            전체 목록
          </button>
        </div>
        <nav className="shelf-tabs" aria-label="성경 분류">
          {SHELF_SECTIONS.map((section) => {
            const active = focus.categoryId === section.id;
            return (
              <button
                key={section.id}
                type="button"
                className={`shelf-tab${active ? " is-active" : ""}`}
                aria-current={active ? "true" : undefined}
                onClick={() => {
                  const idx = SHELF_BOOKS.findIndex(
                    (b) => b.categoryId === section.id,
                  );
                  if (idx < 0) return;
                  setFocusId(SHELF_BOOKS[idx].id);
                  engineRef.current?.goToIndex(idx);
                }}
              >
                {section.label}
              </button>
            );
          })}
        </nav>
        {/* 금색 선은 타이틀 위 — 글자와 겹치지 않게 */}
        <div className="shelf-rule" aria-hidden />
        {mode !== "flat" ? (
          <div className="shelf-titles" ref={titlesRef} aria-hidden>
            {titleStrip.map((b) => (
              <span
                key={b.id}
                className={`shelf-title-item${b.active ? " is-active" : ""}`}
                style={{
                  opacity: b.active ? 1 : Math.max(0.5, 0.88 - b.dist * 0.06),
                }}
              >
                {b.active ? (
                  <>
                    <span className="shelf-title-en">{b.nameEn}</span>
                    <span className="shelf-title-kr">
                      {b.name}
                      <sup className="shelf-sup">{b.testament}</sup>
                    </span>
                  </>
                ) : (
                  <span className="shelf-title-side">{b.nameEn}</span>
                )}
              </span>
            ))}
          </div>
        ) : null}
      </header>

      <footer className="shelf-bottom" ref={bottomRef}>
        <p className="shelf-now">
          <span className="shelf-en">{focus.nameEn}</span>
          <span className="shelf-brand-dot"> · </span>
          <span className="shelf-kr">{focus.name}</span>
        </p>
        <button
          type="button"
          className="shelf-link shelf-read"
          onClick={() => goStudy(focusId)}
        >
          읽기 →
        </button>
      </footer>

      {catalogOpen ? (
        <CatalogOverlay
          onClose={() => setCatalogOpen(false)}
          onPick={(id) => {
            setCatalogOpen(false);
            goStudy(id);
          }}
          ink={ink}
          bg={bg}
        />
      ) : null}

      {debug ? (
        <ShelfDebug theme={theme} onTheme={setTheme} engine={engine} />
      ) : null}

      {debug && badContrast.length > 0 ? (
        <p className="shelf-debug-warn">
          명암비 4.5 미만 {badContrast.length}권
        </p>
      ) : null}
    </main>
  );
}

function FlatList({
  onOpen,
  ink,
  onRetry3d,
}: {
  onOpen: (id: BookId) => void;
  ink: string;
  onRetry3d: () => void;
}) {
  return (
    <div className="shelf-flat" style={{ color: ink }}>
      <h1 className="shelf-flat-title">책장</h1>
      <p className="shelf-flat-note">
        3D 책장을 불러오지 못했습니다.{" "}
        <button type="button" className="shelf-link" onClick={onRetry3d}>
          다시 시도
        </button>
      </p>
      {SHELF_SECTIONS.map((section) => (
        <section key={section.id}>
          <h2 className="shelf-flat-cat">{section.label}</h2>
          <ul>
            {section.books.map((book) => (
              <li key={book.id}>
                <button type="button" onClick={() => onOpen(book.id)}>
                  <span
                    className="shelf-pip"
                    style={{ background: book.cloth }}
                  />
                  <span className="shelf-flat-name">{book.name}</span>
                  <span className="shelf-flat-en">{book.nameEn}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CatalogOverlay({
  onClose,
  onPick,
  ink,
  bg,
}: {
  onClose: () => void;
  onPick: (id: BookId) => void;
  ink: string;
  bg: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="shelf-catalog" style={{ color: ink, background: bg }}>
      <header className="shelf-catalog-head">
        <h2>전체 목록</h2>
        <button type="button" className="shelf-link" onClick={onClose}>
          닫기
        </button>
      </header>
      <div className="shelf-catalog-body">
        {SHELF_SECTIONS.map((section) => (
          <section key={section.id}>
            <h3>{section.label}</h3>
            <ul>
              {section.books.map((book) => (
                <li key={book.id}>
                  <button type="button" onClick={() => onPick(book.id)}>
                    <span
                      className="shelf-pip"
                      style={{ background: book.cloth }}
                    />
                    <span>{book.name}</span>
                    <span className="shelf-flat-en">{book.nameEn}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function LookdevExperience({
  cormorantFamily,
  notoSerifFamily,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<LookdevHandle | null>(null);
  const [bg, setBg] = useState(SHELF_BOOKS[0].background);
  const [bookIndex, setBookIndex] = useState(() => {
    const i = SHELF_BOOKS.findIndex((b) => b.categoryId === "major");
    return i >= 0 ? i : 22;
  });
  const [angle, setAngle] = useState<0 | 20 | 45>(0);
  const [lightAz, setLightAz] = useState(-25);
  const ink = menuInkForBackground(bg, DEFAULT_SHELF_THEME);

  const majorIdx = SHELF_BOOKS.findIndex((b) => b.categoryId === "major");
  const gospelIdx = SHELF_BOOKS.findIndex((b) => b.categoryId === "gospel");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dead = false;
    let handle: LookdevHandle | null = null;
    void import("./mountLookdev").then((mod) => {
      if (dead) return;
      handle = mod.mountLookdev({
        canvas,
        serifKr: notoSerifFamily,
        serifEn: cormorantFamily,
        theme: DEFAULT_SHELF_THEME,
        onBackground: (hex) => {
          if (!dead) setBg(hex);
        },
      });
      handleRef.current = handle;
      handle.setBookIndex(bookIndex);
      handle.setAngleDeg(angle);
      handle.setLightAzimuth(lightAz);
    });
    return () => {
      dead = true;
      handle?.dispose();
      handleRef.current = null;
    };
    // mount once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cormorantFamily, notoSerifFamily]);

  useEffect(() => {
    handleRef.current?.setBookIndex(bookIndex);
  }, [bookIndex]);
  useEffect(() => {
    handleRef.current?.setAngleDeg(angle);
  }, [angle]);
  useEffect(() => {
    handleRef.current?.setLightAzimuth(lightAz);
  }, [lightAz]);

  return (
    <main
      className="shelf-page shelf-lookdev"
      style={{
        background: bg,
        color: ink,
        ["--shelf-cormorant" as string]: cormorantFamily,
        ["--shelf-noto" as string]: notoSerifFamily,
      }}
    >
      <div className="shelf-stage">
        <canvas
          ref={canvasRef}
          className="shelf-canvas"
          aria-label="룩데브 책 한 권"
        />
      </div>
      <aside className="lookdev-panel">
        <p className="lookdev-title">SHELF-4 Lookdev</p>
        <label className="lookdev-label">
          책
          <select
            value={bookIndex}
            onChange={(e) => setBookIndex(Number(e.target.value))}
          >
            {SHELF_BOOKS.map((b, i) => (
              <option key={b.id} value={i}>
                {b.name} · {b.nameEn}
              </option>
            ))}
          </select>
        </label>
        <div className="lookdev-row">
          <button
            type="button"
            className="lookdev-chip"
            onClick={() => setBookIndex(Math.max(0, majorIdx))}
          >
            대선지서
          </button>
          <button
            type="button"
            className="lookdev-chip"
            onClick={() => setBookIndex(Math.max(0, gospelIdx))}
          >
            복음서
          </button>
        </div>
        <p className="lookdev-label">각도</p>
        <div className="lookdev-row">
          {([0, 20, 45] as const).map((d) => (
            <button
              key={d}
              type="button"
              className={`lookdev-chip${angle === d ? " is-on" : ""}`}
              onClick={() => setAngle(d)}
            >
              {d}°
            </button>
          ))}
        </div>
        <label className="lookdev-label">
          빛 방향 {lightAz}°
          <input
            type="range"
            min={-90}
            max={90}
            value={lightAz}
            onChange={(e) => setLightAz(Number(e.target.value))}
          />
        </label>
        <p className="lookdev-note">
          {SHELF_BOOKS[bookIndex]?.name} · 책등 ≈ 화면 높이 70%
        </p>
      </aside>
    </main>
  );
}
