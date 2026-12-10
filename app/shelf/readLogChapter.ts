import { loadReadLog, READ_LOG_KEY } from "../lib/readLog";
import type { BookId } from "../bible-reading/books";

/**
 * haruchi/read-log 읽기 전용.
 * 형식: JSON 배열 [{ book: string, ch: number, at: ISO string }]
 * 예상과 다르면 1장.
 */
export function lastChapterFromReadLog(bookId: BookId): number {
  try {
    const raw =
      typeof window !== "undefined"
        ? window.localStorage.getItem(READ_LOG_KEY)
        : null;
    if (raw == null) return 1;
    const entries = loadReadLog().filter((row) => row.book === bookId);
    if (!entries.length) return 1;
    entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const ch = entries[0]?.ch;
    if (typeof ch !== "number" || !Number.isFinite(ch) || ch < 1) return 1;
    return Math.floor(ch);
  } catch {
    return 1;
  }
}

export function sampleReadLogRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(READ_LOG_KEY);
  } catch {
    return null;
  }
}
