"use client";

import { useState } from "react";
import type { ColorProbe, ShelfHandle } from "./mountShelf";
import { DEFAULT_SHELF_THEME, type ShelfTheme } from "./shelfTheme";

export default function ShelfDebug({
  theme,
  onTheme,
  engine,
}: {
  theme: ShelfTheme;
  onTheme: (t: ShelfTheme) => void;
  engine: ShelfHandle | null;
}) {
  const [probe, setProbe] = useState<ColorProbe | null>(null);
  const [probeOn, setProbeOn] = useState(false);
  const lights = theme.lights;

  const patch = (partial: Partial<ShelfTheme>) =>
    onTheme({ ...theme, ...partial });
  const patchLights = (key: keyof ShelfTheme["lights"], v: number) =>
    patch({ lights: { ...theme.lights, [key]: v } });
  const patchBook = (key: keyof ShelfTheme["book"], v: number) =>
    patch({ book: { ...theme.book, [key]: v } });
  const patchFocus = (key: keyof ShelfTheme["focus"], v: number) =>
    patch({ focus: { ...theme.focus, [key]: v } });
  const patchInk = (key: keyof ShelfTheme["ink"], v: number | string) =>
    patch({ ink: { ...theme.ink, [key]: v } as ShelfTheme["ink"] });
  const patchGrain = (key: keyof ShelfTheme["grain"], v: number) =>
    patch({ grain: { ...theme.grain, [key]: v } });

  return (
    <aside className="shelf-debug">
      <p className="shelf-debug-title">?debug=1</p>
      <label>
        toneMapping
        <select
          value={theme.toneMapping}
          onChange={(e) =>
            patch({
              toneMapping: e.target.value as ShelfTheme["toneMapping"],
            })
          }
        >
          <option>Neutral</option>
          <option>AgX</option>
          <option>ACES</option>
          <option>None</option>
        </select>
      </label>
      <Slider
        label="exposure"
        value={theme.exposure}
        min={0.6}
        max={1.6}
        step={0.01}
        onChange={(v) => patch({ exposure: v })}
      />
      <Slider
        label="ambient"
        value={lights.ambient}
        min={0}
        max={1}
        step={0.01}
        onChange={(v) => patchLights("ambient", v)}
      />
      <Slider
        label="hemisphere"
        value={lights.hemisphere}
        min={0}
        max={1.2}
        step={0.01}
        onChange={(v) => patchLights("hemisphere", v)}
      />
      <Slider
        label="directional"
        value={lights.directional}
        min={0}
        max={2}
        step={0.01}
        onChange={(v) => patchLights("directional", v)}
      />
      <Slider
        label="environment"
        value={lights.environment}
        min={0}
        max={1}
        step={0.01}
        onChange={(v) => patchLights("environment", v)}
      />
      <Slider
        label="틈 px(PC)"
        value={theme.layout.gapPxDesktop}
        min={14}
        max={18}
        step={1}
        onChange={(v) =>
          patch({ layout: { ...theme.layout, gapPxDesktop: v } })
        }
      />
      <Slider
        label="틈 px(375)"
        value={theme.layout.gapPxMobile}
        min={8}
        max={10}
        step={1}
        onChange={(v) =>
          patch({ layout: { ...theme.layout, gapPxMobile: v } })
        }
      />
      <Slider
        label="모서리 반경(월드)"
        value={theme.book.cornerRadius}
        min={0.004}
        max={0.02}
        step={0.001}
        onChange={(v) => patchBook("cornerRadius", v)}
      />
      <p className="shelf-debug-cat">배경 L / 채도</p>
      <Slider
        label="bg chroma"
        value={theme.bg.chroma}
        min={0.02}
        max={0.04}
        step={0.001}
        onChange={(v) => patch({ bg: { ...theme.bg, chroma: v } })}
      />
      <Slider
        label="L 짙은책→배경"
        value={theme.bg.LDarkBook}
        min={0.84}
        max={0.9}
        step={0.01}
        onChange={(v) => patch({ bg: { ...theme.bg, LDarkBook: v } })}
      />
      <Slider
        label="L 중간책→배경"
        value={theme.bg.LMidBook}
        min={0.8}
        max={0.86}
        step={0.01}
        onChange={(v) => patch({ bg: { ...theme.bg, LMidBook: v } })}
      />
      <Slider
        label="L 밝은책→배경"
        value={theme.bg.LLightBook}
        min={0.38}
        max={0.48}
        step={0.01}
        onChange={(v) => patch({ bg: { ...theme.bg, LLightBook: v } })}
      />
      <Slider
        label="잉크 불투명도"
        value={theme.ink.opacity}
        min={0.7}
        max={1}
        step={0.01}
        onChange={(v) => patchInk("opacity", v)}
      />
      <Slider
        label="결 세기(노멀)"
        value={theme.grain.normalStrength}
        min={0}
        max={0.4}
        step={0.01}
        onChange={(v) => patchGrain("normalStrength", v)}
      />
      <Slider
        label="그림자 진하기"
        value={theme.shadows.strength}
        min={0.05}
        max={0.5}
        step={0.01}
        onChange={(v) =>
          patch({ shadows: { ...theme.shadows, strength: v } })
        }
      />
      <label>
        표지 글자 위치
        <select
          value={theme.coverTitlePlacement}
          onChange={(e) =>
            patch({
              coverTitlePlacement: e.target.value as "top" | "bottom",
            })
          }
        >
          <option value="top">위쪽 1/3</option>
          <option value="bottom">아래쪽</option>
        </select>
      </label>
      <label className="shelf-debug-check">
        <input
          type="checkbox"
          checked={theme.showSpecialPattern}
          onChange={(e) => patch({ showSpecialPattern: e.target.checked })}
        />
        특별 무늬
      </label>
      {theme.categories.map((cat) => (
        <div key={cat.id} className="shelf-debug-cat">
          <span>{cat.label}</span>
          <input
            type="color"
            value={cat.cloth}
            onChange={(e) =>
              patch({
                categories: theme.categories.map((c) =>
                  c.id === cat.id ? { ...c, cloth: e.target.value } : c,
                ),
              })
            }
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          const next = !probeOn;
          setProbeOn(next);
          engine?.setColorProbe(next);
        }}
      >
        색 확인 모드 {probeOn ? "ON" : "OFF"}
      </button>
      <button
        type="button"
        onClick={() =>
          setProbe(engine?.probeCenter(probeOn ? "basic" : "lit") ?? null)
        }
      >
        가운데 픽셀 측정 ({probeOn ? "basic" : "lit"})
      </button>
      {probe ? (
        <pre className="shelf-debug-pre">{JSON.stringify(probe, null, 2)}</pre>
      ) : null}
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(JSON.stringify(theme, null, 2));
        }}
      >
        현재 값 복사
      </button>
      <button type="button" onClick={() => onTheme(DEFAULT_SHELF_THEME)}>
        기본값
      </button>
    </aside>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="range"
        aria-label={`${label} ${value}`}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span>{Number(value.toFixed(3))}</span>
    </label>
  );
}
