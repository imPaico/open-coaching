import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/components/ui/chart";
import { adaptiveChartDomain } from "./chart-domain";
import type { TrendData } from "./trend-chart";

export default function DetailChart({
  points,
  lines,
  unit,
  format,
  dateLabel,
}: TrendData & { dateLabel: (time: number) => string }) {
  const body = unit === "cm";
  const config = Object.fromEntries(lines.map((line) => [line.key, line]));
  return (
    <ChartContainer className="body-detail-chart" config={config}>
      <LineChart
        accessibilityLayer
        data={points}
        margin={{ top: body ? 12 : 16, right: 16, bottom: 8, left: 0 }}
      >
        <CartesianGrid
          strokeDasharray={body ? "3 3" : undefined}
          vertical={false}
        />
        <XAxis
          dataKey="time"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          minTickGap={body ? 45 : 40}
          tickFormatter={dateLabel}
          tickLine={body}
          axisLine={body}
          tickMargin={body ? 0 : 8}
        />
        <YAxis
          width={body ? 62 : 64}
          unit={` ${unit}`}
          domain={adaptiveChartDomain}
          tickLine={body}
          axisLine={body}
          tickFormatter={(value) =>
            Number(value).toLocaleString("it-IT", {
              maximumFractionDigits: body ? 2 : 3,
            })
          }
        />
        <Tooltip
          labelFormatter={(value) => dateLabel(Number(value))}
          formatter={(value) => format(Number(value))}
        />
        {body && <Legend />}
        {lines.map(({ key, label, color, dash }) => (
          <Line
            key={key}
            dataKey={key}
            name={label}
            type="linear"
            stroke={color}
            strokeDasharray={dash}
            strokeWidth={2}
            dot={body ? { r: 4 } : false}
            activeDot={body}
            connectNulls
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
