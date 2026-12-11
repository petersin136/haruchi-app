import type { Metadata } from "next";
import { Cormorant_Garamond, Gowun_Batang } from "next/font/google";
import { Suspense } from "react";
import ShelfExperience from "./ShelfExperience";

export const metadata: Metadata = { title: "하루치 서재" };

/** /shelf 전용 영어 세리프 — Stripe Press식 이탤릭 디스플레이 */
const shelfCormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-shelf-cormorant",
  display: "swap",
  preload: true,
});

/** 한글 디스플레이 — 고운바탕(명조), Noto보다 단정한 서재 톤 */
const shelfGowun = Gowun_Batang({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-shelf-noto-serif",
  display: "swap",
  preload: true,
});

export default function ShelfPage() {
  return (
    <Suspense fallback={<main className="shelf-page">불러오는 중</main>}>
      <div className={`${shelfCormorant.variable} ${shelfGowun.variable}`}>
        <ShelfExperience
          cormorantFamily={shelfCormorant.style.fontFamily}
          notoSerifFamily={shelfGowun.style.fontFamily}
        />
      </div>
    </Suspense>
  );
}
