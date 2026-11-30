"use client";

import { useEffect, useState } from "react";
import type { IncomeBucket } from "@/lib/dashboard";

interface IncomeTrendChartProps {
  data: IncomeBucket[];
}

const VIEW_W = 560;
const VIEW_H = 220;
const CHART_LEFT = 48;
const CHART_RIGHT = VIEW_W - 10;
const CHART_TOP = 14;
const CHART_BOTTOM = VIEW_H - 28;
const CHART_W = CHART_RIGHT - CHART_LEFT;
const CHART_H = CHART_BOTTOM - CHART_TOP;
const BAR_MAX_WIDTH = 36;
const BAR_WIDTH_RATIO = 0.6;

function niceCeil(value: number): number {
  if (value <= 0) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / (magnitude / 2)) * (magnitude / 2);
}

function money(n: number): string {
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function axisMoney(n: number): string {
  return n >= 1000 ? `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(n)}`;
}

function pctChange(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

// Same pointer split as weekday-bar-chart.tsx: tap-to-toggle on touch,
// hover on a mouse.
function useIsCoarsePointer(): boolean {
  const [isCoarse, setIsCoarse] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsCoarse(query.matches);
    const onChange = (event: MediaQueryListEvent) => setIsCoarse(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return isCoarse;
}

// Single series (total earned per bucket), so no legend — the card title
// names it. The latest bucket is drawn at full strength as the one being
// compared; earlier ones are lighter context.
export function IncomeTrendChart({ data }: IncomeTrendChartProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const isCoarsePointer = useIsCoarsePointer();

  if (data.length === 0 || data.every((d) => d.total === 0)) {
    return (
      <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
        No shifts logged in this range yet.
      </div>
    );
  }

  const max = niceCeil(Math.max(...data.map((d) => d.total)));
  const slotWidth = CHART_W / data.length;
  const barWidth = Math.min(BAR_MAX_WIDTH, slotWidth * BAR_WIDTH_RATIO);
  const yFor = (v: number) => CHART_BOTTOM - (v / max) * CHART_H;
  const gridValues = [0, max / 2, max];

  const latest = data[data.length - 1];
  const previous = data.length > 1 ? data[data.length - 2] : null;
  const latestChange = previous ? pctChange(latest.total, previous.total) : null;

  const hoveredBucket = hovered !== null ? data[hovered] : null;
  const hoveredChange =
    hovered !== null && hovered > 0 ? pctChange(data[hovered].total, data[hovered - 1].total) : null;

  return (
    <div>
      <p className="text-sm text-foreground">
        <span className="text-lg font-semibold">{money(latest.total)}</span>{" "}
        <span className="text-muted-foreground">
          {latest.longLabel}
          {latest.inProgress && " so far"}
        </span>
      </p>
      {latestChange !== null && previous && (
        <p className="mt-0.5 text-xs text-muted-foreground">
          {latestChange >= 0 ? "▲" : "▼"} {Math.abs(latestChange).toFixed(0)}% vs{" "}
          {previous.longLabel}
          {latest.inProgress && " (still in progress)"}
        </p>
      )}

      <div className="relative mt-3 w-full" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="h-full w-full overflow-visible"
          role="img"
          aria-label="Total earned per period"
        >
          {gridValues.map((v) => (
            <line
              key={v}
              x1={CHART_LEFT}
              x2={CHART_RIGHT}
              y1={yFor(v)}
              y2={yFor(v)}
              className="stroke-border"
              strokeWidth={1}
            />
          ))}
          {gridValues.map((v) => (
            <text
              key={`l-${v}`}
              x={CHART_LEFT - 8}
              y={yFor(v)}
              dy="0.32em"
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {axisMoney(v)}
            </text>
          ))}
          {data.map((d, i) => {
            const center = CHART_LEFT + slotWidth * (i + 0.5);
            const top = yFor(d.total);
            const isLatest = i === data.length - 1;
            const isHovered = hovered === i;
            return (
              <g key={d.key}>
                {d.total > 0 && (
                  <path
                    // Rounded top corners only — the bar's base sits flat on
                    // the axis.
                    d={(() => {
                      const r = Math.min(4, barWidth / 2, CHART_BOTTOM - top);
                      const x = center - barWidth / 2;
                      const w = barWidth;
                      return `M${x},${CHART_BOTTOM} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${CHART_BOTTOM} Z`;
                    })()}
                    className="fill-accent"
                    opacity={isLatest || isHovered ? 1 : 0.45}
                  />
                )}
                <text
                  x={center}
                  y={CHART_BOTTOM + 16}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px]"
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="absolute inset-0">
          {data.map((d, i) => {
            const target = i;
            const isHovered = hovered === i;
            return (
              <button
                key={d.key}
                type="button"
                {...(isCoarsePointer
                  ? { onClick: () => setHovered(isHovered ? null : target) }
                  : {
                      onPointerEnter: () => setHovered(target),
                      onPointerLeave: () => setHovered((h) => (h === target ? null : h)),
                      onFocus: () => setHovered(target),
                      onBlur: () => setHovered((h) => (h === target ? null : h)),
                    })}
                className="absolute top-0 h-full cursor-default"
                style={{
                  left: `${((CHART_LEFT + slotWidth * i) / VIEW_W) * 100}%`,
                  width: `${(slotWidth / VIEW_W) * 100}%`,
                  touchAction: "manipulation",
                  WebkitUserSelect: "none",
                  userSelect: "none",
                }}
                aria-label={`${d.longLabel}: ${money(d.total)} earned`}
              />
            );
          })}
        </div>

        {hoveredBucket && hovered !== null && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm"
            style={{
              left: `${Math.min(85, Math.max(15, ((CHART_LEFT + slotWidth * (hovered + 0.5)) / VIEW_W) * 100))}%`,
              top: `${(Math.max(CHART_TOP, yFor(hoveredBucket.total)) / VIEW_H) * 100}%`,
              marginTop: -8,
            }}
          >
            <p className="font-semibold text-foreground">
              {money(hoveredBucket.total)}
              {hoveredBucket.inProgress && (
                <span className="font-normal text-muted-foreground"> so far</span>
              )}
            </p>
            <p className="text-muted-foreground">{hoveredBucket.longLabel}</p>
            <p className="mt-1 text-muted-foreground">
              {money(hoveredBucket.cashTips)} cash · {money(hoveredBucket.cardTips)} card ·{" "}
              {money(hoveredBucket.wages)} wages
            </p>
            {hoveredChange !== null && (
              <p className="text-muted-foreground">
                {hoveredChange >= 0 ? "+" : "−"}
                {Math.abs(hoveredChange).toFixed(0)}% vs the one before
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
