import { lazy, Suspense, useId } from "react";
import { adaptiveChartDomain } from "./chart-domain";

const DetailChart = lazy(() =>
  import("./trend-detail").catch(() => ({
    default: () => (
      <p className="body-period-empty">
        Grafico non disponibile. Puoi consultare lo storico qui sotto.
      </p>
    ),
  })),
);

export type TrendData = {
  /** Oldest first, UTC milliseconds. A missing value belongs to the other side. */
  points: Array<{ time: number } & Record<string, number | undefined>>;
  lines: Array<{ key: string; label: string; color: string; dash?: string }>;
  unit: "cm" | "kg";
  format: (value: number) => string;
};

export const measurementDate = (date: string) =>
  date.split("-").reverse().join("/");

export const chartDate = (time: number) =>
  measurementDate(new Date(time).toISOString().slice(0, 10));

export function TrendChart({
  compact,
  ...data
}: TrendData & { compact: boolean }) {
  if (compact) return <Sparkline {...data} />;
  return (
    <Suspense fallback={<div className="body-detail-chart" aria-busy="true" />}>
      <DetailChart {...data} dateLabel={chartDate} />
    </Suspense>
  );
}

// A fixed coordinate system lets dozens of table rows resize without observers.
// Keep the line/dots class names shared with the detailed chart.
function Sparkline({ points, lines, unit }: TrendData) {
  const id = useId();
  if (!points.length || !lines.length) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    for (const line of lines) {
      const value = point[line.key];
      if (value === undefined) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (min === Infinity) return null;
  const [low, high] = adaptiveChartDomain([min, max]);
  const start = points[0].time;
  const duration = points[points.length - 1].time - start;
  return (
    <svg
      data-slot="chart"
      className="body-sparkline recharts-wrapper"
      aria-hidden="true"
      viewBox="0 0 300 100"
      preserveAspectRatio="none"
    >
      <defs>
        <clipPath id={`${id}-plot`}>
          <rect x="0" y="0" width="300" height="100" />
        </clipPath>
        <linearGradient id={`${id}-tint`} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={lines[0].color} stopOpacity="0.13" />
          <stop offset="1" stopColor={lines[0].color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-plot)`}>
        {lines.map(({ key, color, dash }) => {
          const coords = [];
          for (const point of points) {
            const value = point[key];
            if (value === undefined) continue;
            const x = duration
              ? 7 + (286 * (point.time - start)) / duration
              : 150;
            const y = (100 * (high - value)) / (high - low);
            coords.push({ x, y });
          }
          if (!coords.length) return null;
          const path = "M" + coords.map(({ x, y }) => `${x},${y}`).join("L");
          return (
            <g key={key}>
              {lines.length === 1 && coords.length > 1 && (
                <path
                  d={`${path} L293,100 L7,100 Z`}
                  fill={`url(#${id}-tint)`}
                />
              )}
              {coords.length > 1 && (
                <path
                  className="recharts-line-curve"
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={dash}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {unit === "cm" && (
                <g className="recharts-line-dots" fill="white" stroke={color}>
                  {coords.map(({ x, y }) => (
                    <circle
                      key={x}
                      cx={x}
                      cy={y}
                      r="3"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
