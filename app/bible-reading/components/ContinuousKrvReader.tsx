"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BOOKS, BOOK_ORDER, type BookId } from "../books";
import { loadReaderChapter, type ReaderTextLayer } from "../bibleData";
import { isChapterDone } from "../../lib/readLog";
import StudyNotebook from "../../study/components/StudyNotebook";
import { subscribeStudySpread } from "../../study/lib/studySpread";
import "./continuous-krv.css";

type Props = {
  bookId: BookId;
  /** 부모의 현재 장 — 스크롤·검색·서랍 이동의 단일 소스 */
  chapter: number;
  flashVerse?: number | null;
  /**
   * 장 선택·검색·URL 진입 때마다 증가. 같은 장이어도 큰 장 번호를 상단에 맞춤.
   */
  alignNonce?: number;
  bookConfirmed: boolean;
  /** 장 제목이 상단에 닿아 현재 장이 바뀜 (스크롤) — 부모는 scrollTo 하지 말 것 */
  onActiveChapterChange: (chapter: number) => void;
  /** 센티널 완료 — 해당 {book, ch}만 */
  onChapterComplete: (bookId: BookId, chapter: number) => void;
  /** 다음 책으로 (1장) */
  onGoNextBook: (bookId: BookId) => void;
  /** 개역/어린이/영어 — StudyNotebook 본문 레이어 */
  textLayer?: ReaderTextLayer;
};

/** 보이는 본문 상단(고정 톱바 하단). 측정 실패 시 태블릿 52px. */
function topAnchorPx(): number {
  const bar = document.querySelector(
    ".brp-mobile-topbar, .brp-header",
  ) as HTMLElement | null;
  if (!bar) return 52;
  const st = getComputedStyle(bar);
  if (st.display === "none") return 52;
  // transform으로 숨겨도 본문 시작 자리는 그대로
  const h = bar.offsetHeight;
  return h > 0 ? Math.round(h) : 52;
}
const COMPLETE_GATE_MS = 3000;

function scrollRootOf(el: HTMLElement | null): HTMLElement | Window {
  const reader = el?.closest(".brp-reader") as HTMLElement | null;
  if (reader && reader.scrollHeight > reader.clientHeight + 4) return reader;
  return window;
}

function getScrollTop(root: HTMLElement | Window): number {
  return root === window ? window.scrollY : (root as HTMLElement).scrollTop;
}

function setScrollTop(root: HTMLElement | Window, y: number) {
  if (root === window) window.scrollTo({ top: y, behavior: "auto" });
  else (root as HTMLElement).scrollTop = y;
}

function nextBookId(bookId: BookId): BookId | null {
  const i = BOOK_ORDER.indexOf(bookId);
  if (i < 0 || i >= BOOK_ORDER.length - 1) return null;
  return BOOK_ORDER[i + 1] ?? null;
}

/**
 * 개역한글(StudyNotebook) 전용 장 이어 읽기.
 * 화면에 최대 3장(이전·현재·다음). 창 밖 장은 측정 높이 spacer.
 */
export default function ContinuousKrvReader({
  bookId,
  chapter,
  flashVerse = null,
  alignNonce = 0,
  bookConfirmed,
  onActiveChapterChange,
  onChapterComplete,
  onGoNextBook,
  textLayer = "krv",
}: Props) {
  const total = BOOKS[bookId].totalChapters;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<number, number>>(new Map());
  const [heightTick, setHeightTick] = useState(0);
  const [spreadOn, setSpreadOn] = useState(false);
  const prevSpreadRef = useRef(false);
  useEffect(() => subscribeStudySpread(setSpreadOn), []);
  /**
   * 양면 연속 채움의 흐름 시작 장.
   * 톱바 URL 장(chapter)과 분리 — 스크롤·넘김으로 장이 바뀌어도 리마운트하지 않음.
   * 서랍·검색·URL 점프 때만 chapter 에 맞춤.
   */
  const [spreadBase, setSpreadBase] = useState(chapter);
  const [jumpEpoch, setJumpEpoch] = useState(0);
  const lastEmittedRef = useRef(chapter);
  /** 검색·URL·서랍 등 외부 점프 후 해당 장 앵커로 맞출 목표. null 이면 정렬 불필요 */
  const pendingAlignRef = useRef<number | null>(chapter);
  /**
   * 부모가 따라올 위치. 스크롤로 장이 바뀌면 emit 이 먼저 적어서
   * 부모의 setState 가 다시 점프로 보이지 않게 한다.
   * 서랍·검색은 여기가 따라오기 전까지 점프로 보고, 목표 장만 붙인다.
   */
  const acknowledgedRef = useRef(chapter);
  const acknowledgedBookRef = useRef(bookId);
  const acknowledgedNonceRef = useRef(alignNonce);
  const acknowledgedLayerRef = useRef(textLayer);
  const nonceAtJumpRef = useRef(alignNonce);
  /** 점프가 안정되기 전에는 다른 장을 현재 장으로 올리지 않음 */
  const jumpLockRef = useRef<number | null>(null);
  const compensateAboveUntilRef = useRef(0);
  const settleJumpRef = useRef<(target: number) => void>(() => {});
  const prevLoRef = useRef(Math.max(1, chapter - 1));
  const suppressScrollEmitRef = useRef(false);
  const enteredAtRef = useRef<Map<number, number>>(new Map());
  const endVisibleRef = useRef<Map<number, boolean>>(new Map());
  const endTimerRef = useRef<Map<number, number>>(new Map());
  const onActiveRef = useRef(onActiveChapterChange);
  onActiveRef.current = onActiveChapterChange;
  const onCompleteRef = useRef(onChapterComplete);
  onCompleteRef.current = onChapterComplete;
  const emitTimerRef = useRef<number | null>(null);
  const pendingEmitChRef = useRef<number | null>(null);
  /** 창 재구성 직후 짧은 동결 — 4↔5 진동 방지 */
  const freezeUntilRef = useRef(0);

  // 책·본문 레이어 높이 캐시는 페인트 전에 비움. effect 이후까지 남으면 위쪽 spacer가 빈 칸이 됨
  const heightsBookRef = useRef(bookId);
  const heightsLayerRef = useRef(textLayer);
  if (
    heightsBookRef.current !== bookId ||
    heightsLayerRef.current !== textLayer
  ) {
    heightsBookRef.current = bookId;
    heightsLayerRef.current = textLayer;
    heightsRef.current = new Map();
  }

  // 서랍·검색·책 변경. 이전 장을 위에 붙여 두면 그 높이가 늦게 커지면서
  // 고른 장이 아래로 밀리고, 스크롤 감지가 옆 장으로 현재 장을 바꿔 버린다.
  const externalJump =
    !spreadOn &&
    (bookId !== acknowledgedBookRef.current ||
      chapter !== acknowledgedRef.current ||
      textLayer !== acknowledgedLayerRef.current ||
      (alignNonce > 0 && alignNonce !== acknowledgedNonceRef.current));
  if (externalJump) {
    const n = Math.max(1, Math.min(total, chapter));
    pendingAlignRef.current = n;
    lastEmittedRef.current = n;
    jumpLockRef.current = n;
    nonceAtJumpRef.current = alignNonce;
    pendingEmitChRef.current = null;
    if (emitTimerRef.current != null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    suppressScrollEmitRef.current = true;
    freezeUntilRef.current = Math.max(
      freezeUntilRef.current,
      Date.now() + 1800,
    );
  }

  const lo = spreadOn
    ? spreadBase
    : externalJump
      ? Math.max(1, Math.min(total, chapter))
      : Math.max(1, chapter - 1);
  const hi = spreadOn ? spreadBase : Math.min(total, chapter + 1);
  const mounted = useMemo(() => {
    const list: number[] = [];
    for (let c = lo; c <= hi; c++) list.push(c);
    return list;
  }, [lo, hi]);

  const topSpacer = useMemo(() => {
    let h = 0;
    for (let c = 1; c < lo; c++) h += heightsRef.current.get(c) ?? 0;
    return h;
    // heightTick: spacer 높이 재계산
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lo, heightTick, bookId]);

  const bottomSpacer = useMemo(() => {
    let h = 0;
    for (let c = hi + 1; c <= total; c++) {
      const v = heightsRef.current.get(c);
      if (v) h += v;
    }
    return h;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hi, total, heightTick, bookId]);

  // 책·역본 바뀌면 높이·완료 게이트 초기화
  useEffect(() => {
    heightsRef.current = new Map();
    enteredAtRef.current = new Map();
    endVisibleRef.current = new Map();
    for (const t of endTimerRef.current.values()) window.clearTimeout(t);
    endTimerRef.current = new Map();
    setHeightTick((n) => n + 1);
    // chapter intentionally only initial for this book/layer switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, textLayer]);

  // 이전·다음 장 미리 받기 (창 이동 시 높이 0→본문 튀김 완화)
  useEffect(() => {
    for (const n of [chapter - 1, chapter + 1, chapter + 2]) {
      if (n >= 1 && n <= total) {
        void loadReaderChapter(bookId, n, textLayer).catch(() => {});
      }
    }
  }, [bookId, chapter, total, textLayer]);

  // 마운트된 장 높이 캐시 (spacer 용). 스크롤 보정은 lo 변경 useLayoutEffect 만.
  useEffect(() => {
    const root = wrapRef.current;
    if (!root) return;
    const nodes = root.querySelectorAll<HTMLElement>("[data-study-chapter]");
    let raf = 0;
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      let growAbove = 0;
      const active = lastEmittedRef.current;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const ch = Number(el.dataset.studyChapter);
        if (!Number.isFinite(ch)) continue;
        const h = Math.round(el.offsetHeight);
        const prev = heightsRef.current.get(ch) ?? 0;
        // 1px 단위 미세 변화는 무시
        if (Math.abs(prev - h) < 2) continue;
        heightsRef.current.set(ch, h);
        changed = true;
        // 점프 직후엔 위쪽 장이 화면을 뚫고 커져도 고른 장이 밀리지 않게 전부 보정.
        // 평소엔 이미 화면 위로 올라간 장만 — 읽는 중인 장을 끌어올리지 않음.
        const holding =
          jumpLockRef.current != null ||
          Date.now() < compensateAboveUntilRef.current;
        if (ch < active && h > prev + (holding ? 8 : 40)) {
          const rect = el.getBoundingClientRect();
          const anchor = topAnchorPx();
          const ok = holding
            ? rect.top < anchor + 8
            : rect.bottom <= anchor + 40;
          if (ok) growAbove += h - prev;
        }
      }
      if (growAbove > 0) {
        const sr = scrollRootOf(root);
        suppressScrollEmitRef.current = true;
        freezeUntilRef.current = Math.max(
          freezeUntilRef.current,
          Date.now() + 300,
        );
        setScrollTop(sr, getScrollTop(sr) + growAbove);
        requestAnimationFrame(() => {
          if (
            jumpLockRef.current == null &&
            Date.now() >= compensateAboveUntilRef.current
          ) {
            suppressScrollEmitRef.current = false;
          }
        });
      }
      if (!changed) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        setHeightTick((n) => n + 1);
      });
    });
    nodes.forEach((n) => ro.observe(n));
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [mounted, bookId]);

  // 창 위쪽 장 마운트/언마운트 시 스크롤 보정
  // - spacer 에 이미 높이가 잡혀 있으면 실장으로 바꾸기만 하므로 보정 불필요
  // - spacer 없이 새로 끼우면 scrollTop += 높이
  useLayoutEffect(() => {
    const prevLo = prevLoRef.current;
    const root = scrollRootOf(wrapRef.current);
    if (lo < prevLo) {
      let added = 0;
      for (let c = lo; c < prevLo; c++) {
        const el = wrapRef.current?.querySelector<HTMLElement>(
          `[data-study-chapter="${c}"]`,
        );
        const cached = heightsRef.current.get(c) ?? 0;
        const measured = el ? Math.round(el.offsetHeight) : 0;
        const h = measured > 80 ? measured : cached;
        // spacer 에 이미 포함돼 있던 장(cached>0)은 높이 치환만 — 보정 금지.
        // 점프 잠금 중에 실측이 캐시보다 크면 그 차이만 더한다.
        if (cached <= 0 && h > 0) added += h;
        else if (
          jumpLockRef.current != null &&
          measured > cached + 8
        ) {
          added += measured - cached;
        }
        if (measured > 80) heightsRef.current.set(c, measured);
        else if (cached <= 0 && h > 0) heightsRef.current.set(c, h);
      }
      if (added > 0) {
        suppressScrollEmitRef.current = true;
        setScrollTop(root, getScrollTop(root) + added);
        requestAnimationFrame(() => {
          if (jumpLockRef.current == null) {
            suppressScrollEmitRef.current = false;
          }
        });
      }
    } else if (lo > prevLo) {
      // 위에서 빠지는 장 → spacer. 언마운트 전 높이 기록.
      for (let c = prevLo; c < lo; c++) {
        const el = wrapRef.current?.querySelector<HTMLElement>(
          `[data-study-chapter="${c}"]`,
        );
        if (el) heightsRef.current.set(c, Math.round(el.offsetHeight));
      }
      setHeightTick((n) => n + 1);
    }
    prevLoRef.current = lo;
  }, [lo, mounted]);

  const measureMounted = useCallback(() => {
    const root = wrapRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>("[data-study-chapter]").forEach((el) => {
      const ch = Number(el.dataset.studyChapter);
      if (!Number.isFinite(ch)) return;
      heightsRef.current.set(ch, Math.round(el.offsetHeight));
    });
  }, []);

  const emitActive = useCallback(
    (ch: number) => {
      const clamped = Math.min(total, Math.max(1, ch));
      if (clamped === lastEmittedRef.current) {
        pendingEmitChRef.current = null;
        return;
      }
      // 서랍·검색 직후: cont 오른쪽 장(19 옆 20) emit 이 spreadBase 를 다시 바꿔 깜빡임
      if (suppressScrollEmitRef.current) return;
      if (Date.now() < freezeUntilRef.current) return;
      pendingEmitChRef.current = clamped;
      // 장 경계 진동 완화 — 짧게 디바운스
      if (emitTimerRef.current != null) {
        window.clearTimeout(emitTimerRef.current);
      }
      emitTimerRef.current = window.setTimeout(() => {
        emitTimerRef.current = null;
        const next = pendingEmitChRef.current;
        pendingEmitChRef.current = null;
        if (next == null) return;
        if (suppressScrollEmitRef.current) return;
        if (Date.now() < freezeUntilRef.current) return;
        if (next === lastEmittedRef.current) return;
        measureMounted();
        lastEmittedRef.current = next;
        acknowledgedRef.current = next;
        freezeUntilRef.current = Date.now() + 550;
        onActiveRef.current(next);
      }, 100);
    },
    [measureMounted, total],
  );

  /** 서랍·검색·URL 점프 — 흐름 시작장을 잠그고 cont emit 이 다시 옮기지 못하게 */
  const lockSpreadJump = useCallback(
    (target: number) => {
      const n = Math.max(1, Math.min(total, target));
      pendingAlignRef.current = n;
      lastEmittedRef.current = n;
      pendingEmitChRef.current = null;
      if (emitTimerRef.current != null) {
        window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = null;
      }
      suppressScrollEmitRef.current = true;
      freezeUntilRef.current = Date.now() + 1800;
      if (spreadOn) setSpreadBase(n);
    },
    [total, spreadOn],
  );

  // 부모가 chapter 를 바꾼 경우(검색·서랍·URL) → 정렬 예약
  // 스크롤 emit 으로 바꾼 경우는 lastEmitted 와 같아 pending 안 걸림
  useEffect(() => {
    if (chapter === lastEmittedRef.current) return;
    lockSpreadJump(chapter);
  }, [bookId, chapter, lockSpreadJump]);

  // 책 바뀌면 양면 흐름 시작점도 맞춤.
  // lastEmitted 를 여기서 덮으면 장 번호가 같은 책 이동(창세기 7 → 여호수아 7)이
  // 정렬을 건너뛴다. 세로 점프는 렌더의 externalJump 가 맡는다.
  useEffect(() => {
    setSpreadBase(chapter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // 양면만 nonce 로 흐름을 잠근다. 세로는 렌더의 externalJump 가 점프를 잡는다.
  // 여기서도 lock 하면 정렬이 끝난 뒤에 pending 이 다시 켜져 한 번 더 튕긴다.
  // chapter deps 금지 — 스크롤 emit 때마다 setSpreadBase 되면 화면이 깜빡인다.
  useEffect(() => {
    if (alignNonce <= 0 || !spreadOn) return;
    lockSpreadJump(chapter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alignNonce]);

  // 양쪽↔이어읽기 전환
  useEffect(() => {
    const was = prevSpreadRef.current;
    prevSpreadRef.current = spreadOn;
    if (was && !spreadOn) {
      pendingAlignRef.current = chapter;
    }
    if (!was && spreadOn) {
      // 양면 진입: 현재 장부터 연속 채움 시작
      setSpreadBase(chapter);
      lastEmittedRef.current = chapter;
    }
  }, [spreadOn, chapter]);

  settleJumpRef.current = (target: number) => {
    const first =
      acknowledgedRef.current !== target ||
      acknowledgedBookRef.current !== bookId ||
      acknowledgedNonceRef.current !== nonceAtJumpRef.current ||
      acknowledgedLayerRef.current !== textLayer;
    acknowledgedRef.current = target;
    acknowledgedBookRef.current = bookId;
    acknowledgedNonceRef.current = nonceAtJumpRef.current;
    acknowledgedLayerRef.current = textLayer;
    pendingAlignRef.current = null;
    if (!first) return;
    compensateAboveUntilRef.current = Date.now() + 1800;
    jumpLockRef.current = target;
    freezeUntilRef.current = Date.now() + 1800;
    suppressScrollEmitRef.current = true;
    window.setTimeout(() => {
      if (jumpLockRef.current === target) jumpLockRef.current = null;
      if (acknowledgedRef.current === target) {
        suppressScrollEmitRef.current = false;
      }
    }, 1600);
    setJumpEpoch((n) => n + 1);
  };

  const alignToChapter = useCallback((target: number) => {
    const root = wrapRef.current;
    if (!root) return false;
    // 양면: 세로 스크롤이 아니라 StudyNotebook spreadIndex — alignNonce 로 첫 쪽 점프
    if (spreadOn) {
      const host = root.querySelector<HTMLElement>(
        `[data-study-chapter="${target}"]`,
      );
      if (!host || host.offsetHeight < 40) return false;
      lastEmittedRef.current = target;
      pendingAlignRef.current = null;
      pendingEmitChRef.current = null;
      suppressScrollEmitRef.current = true;
      freezeUntilRef.current = Date.now() + 1800;
      settleJumpRef.current(target);
      return true;
    }
    // 본문·큰 장 번호가 그려진 뒤에만 정렬 (로딩 플레이스홀더면 재시도)
    const host = root.querySelector<HTMLElement>(
      `[data-study-chapter="${target}"]`,
    );
    // 큰 장 번호(.study-drop)를 화면 상단에. 제목 앵커만 있으면 그것으로.
    const anchor =
      host?.querySelector<HTMLElement>(".study-drop") ??
      host?.querySelector<HTMLElement>("[data-chapter-anchor]");
    const body = host?.querySelector<HTMLElement>(".study-body");
    if (!host || !anchor || !body || host.offsetHeight < 80) {
      const sr = scrollRootOf(root);
      suppressScrollEmitRef.current = true;
      if (host) {
        const y =
          getScrollTop(sr) + host.getBoundingClientRect().top - topAnchorPx();
        setScrollTop(sr, Math.max(0, y));
      } else if (acknowledgedBookRef.current !== bookId) {
        setScrollTop(sr, 0);
      }
      return false;
    }
    const sr = scrollRootOf(root);
    const topPx = topAnchorPx();
    const y =
      getScrollTop(sr) + anchor.getBoundingClientRect().top - topPx;
    suppressScrollEmitRef.current = true;
    freezeUntilRef.current = Date.now() + 1800;
    setScrollTop(sr, Math.max(0, y));
    lastEmittedRef.current = target;
    settleJumpRef.current(target);
    // 인접 장 높이 확정 후 한두 번 더 보정
    const refine = () => {
      const a =
        root.querySelector<HTMLElement>(
          `[data-study-chapter="${target}"] .study-drop`,
        ) ??
        root.querySelector<HTMLElement>(
          `[data-study-chapter="${target}"] [data-chapter-anchor]`,
        ) ??
        anchor;
      const y2 =
        getScrollTop(sr) + a.getBoundingClientRect().top - topAnchorPx();
      setScrollTop(sr, Math.max(0, y2));
    };
    requestAnimationFrame(() => {
      refine();
      window.setTimeout(refine, 400);
    });
    return true;
  }, [spreadOn, bookId]);

  // pending 정렬 — 장 본문이 준비될 때까지 재시도
  useLayoutEffect(() => {
    const target = pendingAlignRef.current;
    if (target == null) return;
    if (alignToChapter(target)) return;
    let tries = 0;
    const id = window.setInterval(() => {
      tries += 1;
      if (pendingAlignRef.current !== target) {
        window.clearInterval(id);
        return;
      }
      if (alignToChapter(target) || tries > 60) {
        window.clearInterval(id);
        if (tries > 60 && pendingAlignRef.current === target) {
          settleJumpRef.current(target);
        }
      }
    }, 50);
    return () => window.clearInterval(id);
    // heightTick 제외 — spacer 미세 갱신으로 정렬이 재시작되지 않게
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alignToChapter, bookId, chapter, alignNonce, spreadOn, jumpEpoch, mounted.join(",")]);

  // flashVerse — 현재 장 안에서만
  useEffect(() => {
    if (flashVerse == null) return;
    const root = wrapRef.current;
    let tries = 0;
    const id = window.setInterval(() => {
      tries += 1;
      const el = root?.querySelector<HTMLElement>(
        `[data-study-chapter="${chapter}"] [data-verse-num="${flashVerse}"]`,
      );
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        window.clearInterval(id);
      } else if (tries > 40) {
        window.clearInterval(id);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [flashVerse, bookId, chapter]);

  // 스크롤: 장 제목이 화면 상단 밴드에 걸린 가장 아래 장 = 현재 장
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const readActive = () => {
      if (jumpLockRef.current != null) return;
      if (suppressScrollEmitRef.current) return;
      if (pendingAlignRef.current != null) return;
      if (Date.now() < freezeUntilRef.current) return;
      const anchors = [
        ...wrap.querySelectorAll<HTMLElement>("[data-chapter-anchor]"),
      ];
      if (anchors.length === 0) return;
      const tops = anchors.map((a) => ({
        ch: Number(
          a.closest("[data-study-chapter]")?.getAttribute("data-study-chapter"),
        ),
        top: a.getBoundingClientRect().top,
      })).filter((x) => Number.isFinite(x.ch));
      if (tops.length === 0) return;

      // 진짜 책 맨 위(1장이 마운트)일 때만 첫 앵커를 현재 장으로.
      // lo>1 인데 scrollTop≈0 이면 spacer 누락·양쪽→이어읽기 직후라서
      // tops[0]=chapter-1 을 emit 하면 29→28→27 로 한 장씩 밀린다.
      const srNow = scrollRootOf(wrap);
      const topPx = topAnchorPx();
      if (getScrollTop(srNow) <= 4 && lo === 1) {
        emitActive(tops[0].ch);
        return;
      }

      // 상단 밴드를 지나친 가장 아래 장
      let passed = tops[0].ch;
      for (const row of tops) {
        if (row.top <= topPx + 8) passed = row.ch;
      }

      const cur = lastEmittedRef.current;
      if (passed === cur) return;
      if (passed > cur) {
        // 아래로: 바로 갱신
        emitActive(passed);
        return;
      }
      // 위로: 현재 장 제목이 밴드보다 충분히 아래로 내려간 뒤에만
      const curRow = tops.find((r) => r.ch === cur);
      if (curRow && curRow.top > topPx + 96) {
        emitActive(passed);
      }
    };

    // window + (데스크탑) .brp-reader 둘 다 — 스크롤 루트가 바뀌어도 놓치지 않음
    const reader = wrap.closest(".brp-reader");
    const onScroll = () => readActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    reader?.addEventListener("scroll", onScroll, { passive: true });

    const io = new IntersectionObserver(
      () => readActive(),
      {
        root: null,
        // 상단 톱바 근처 얇은 밴드
        rootMargin: `-${topAnchorPx()}px 0px -70% 0px`,
        threshold: [0, 0.01, 1],
      },
    );
    const observeAll = () => {
      wrap.querySelectorAll<HTMLElement>("[data-chapter-anchor]").forEach((a) => {
        io.observe(a);
      });
    };
    observeAll();
    const t0 = window.setTimeout(readActive, 50);
    const t1 = window.setTimeout(readActive, 300);
    const t2 = window.setTimeout(readActive, 800);

    return () => {
      window.removeEventListener("scroll", onScroll);
      reader?.removeEventListener("scroll", onScroll);
      io.disconnect();
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [emitActive, mounted, bookId, lo]);

  const attemptFinalize = useCallback(
    (ch: number) => {
      if (!bookConfirmed) return;
      if (!endVisibleRef.current.get(ch)) return;
      if (isChapterDone(bookId, ch, "reader")) return;

      const entered = enteredAtRef.current.get(ch) ?? Date.now();
      const wait = COMPLETE_GATE_MS - (Date.now() - entered);
      if (wait > 0) {
        const prev = endTimerRef.current.get(ch);
        if (prev != null) window.clearTimeout(prev);
        const id = window.setTimeout(() => {
          endTimerRef.current.delete(ch);
          attemptFinalize(ch);
        }, wait);
        endTimerRef.current.set(ch, id);
        return;
      }

      onCompleteRef.current(bookId, ch);
    },
    [bookConfirmed, bookId],
  );

  const handleEndVisibility = useCallback(
    (ch: number, visible: boolean) => {
      const was = endVisibleRef.current.get(ch) ?? false;
      endVisibleRef.current.set(ch, visible);
      if (visible && !was) {
        if (!enteredAtRef.current.has(ch)) {
          enteredAtRef.current.set(ch, Date.now());
        }
        attemptFinalize(ch);
      } else if (!visible) {
        const t = endTimerRef.current.get(ch);
        if (t != null) {
          window.clearTimeout(t);
          endTimerRef.current.delete(ch);
        }
      }
    },
    [attemptFinalize],
  );

  // 장 마운트 시 진입 시각
  useEffect(() => {
    const now = Date.now();
    for (const ch of mounted) {
      if (!enteredAtRef.current.has(ch)) {
        enteredAtRef.current.set(ch, now);
      }
    }
  }, [mounted]);

  const nextBook = nextBookId(bookId);
  const showNextBook = !spreadOn && hi >= total && nextBook != null;

  const goChapter = useCallback(
    (ch: number) => {
      const n = Math.max(1, Math.min(total, ch));
      lastEmittedRef.current = n;
      if (spreadOn) setSpreadBase(n);
      onActiveRef.current(n);
    },
    [total, spreadOn],
  );

  return (
    <div
      className={`brp-cont-krv${spreadOn ? " is-spread" : ""}`}
      ref={wrapRef}
    >
      {!spreadOn && topSpacer > 0 ? (
        <div
          className="brp-cont-spacer"
          style={{ height: topSpacer }}
          aria-hidden
        />
      ) : null}

      {mounted.map((ch) => {
        const minH = heightsRef.current.get(ch);
        return (
          <div
            key={`${bookId}-${ch}`}
            className="brp-cont-chapter"
            data-study-chapter={ch}
            style={
              spreadOn
                ? { height: "100%", minHeight: 0 }
                : minH && minH > 80
                  ? { minHeight: minH }
                  : undefined
            }
          >
            <StudyNotebook
              key={`${bookId}-${ch}-${textLayer}`}
              bookId={bookId}
              chapter={ch}
              embedded
              textLayer={textLayer}
              flashVerse={ch === chapter ? flashVerse : null}
              alignNonce={
                spreadOn && ch === spreadBase ? alignNonce : 0
              }
              onEndVisibilityChange={(vis) => handleEndVisibility(ch, vis)}
              onMoveChapter={spreadOn ? goChapter : undefined}
              onActiveChapterChange={spreadOn ? emitActive : undefined}
              onGoNextBook={
                spreadOn && nextBook
                  ? () => onGoNextBook(nextBook)
                  : undefined
              }
            />
          </div>
        );
      })}

      {showNextBook && nextBook ? (
        <div className="brp-cont-next-book">
          <button
            type="button"
            className="brp-cont-next-book-btn"
            onClick={() => onGoNextBook(nextBook)}
          >
            다음 책: {BOOKS[nextBook].name} →
          </button>
        </div>
      ) : null}

      {!spreadOn && bottomSpacer > 0 ? (
        <div
          className="brp-cont-spacer"
          style={{ height: bottomSpacer }}
          aria-hidden
        />
      ) : null}
    </div>
  );
}
