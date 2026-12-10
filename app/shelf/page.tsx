import type { Metadata } from "next";
import { Cormorant_Garamond, Noto_Serif_KR } from "next/font/google";
import { Suspense } from "react";
import ShelfExperience from "./ShelfExperience";

export const metadata: Metadata = { title: "하루치 서재" };

/** /shelf 전용 영어 세리프 — Stripe Press식 이탤릭 디스플레이 */
const shelfCormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-shelf-cormorant",
  display: "swap",
  preload: true,
});

/**
 * 루트 layout 의 Noto Serif KR 은 400·500·600·700.
 * 책등 박 글자는 400. UI 300·500 도 유지.
 */
const shelfNotoSerif = Noto_Serif_KR({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-shelf-noto-serif",
  display: "swap",
  preload: true,
});

export default function ShelfPage() {
  return (
    <Suspense fallback={<main className="shelf-page">불러오는 중</main>}>
      <div className={`${shelfCormorant.variable} ${shelfNotoSerif.variable}`}>
        <ShelfExperience
          cormorantFamily={shelfCormorant.style.fontFamily}
          notoSerifFamily={shelfNotoSerif.style.fontFamily}
        />
      </div>
    </Suspense>
  );
}
