import type { Metadata } from "next";
import { Cormorant_Garamond, Noto_Serif_KR } from "next/font/google";
import { Suspense } from "react";
import ShelfExperience from "./ShelfExperience";

export const metadata: Metadata = { title: "하루치 서재" };

/** /shelf 전용 영어 세리프. */
const shelfCormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-shelf-cormorant",
  display: "swap",
  preload: true,
});

/**
 * 루트 layout 의 Noto Serif KR 은 400·500·600·700.
 * 시안 300 을 쓰기 위해 /shelf 에서 300·500 을 추가로 불러온다.
 */
const shelfNotoSerif = Noto_Serif_KR({
  subsets: ["latin"],
  weight: ["300", "500"],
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
