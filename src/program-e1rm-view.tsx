import { useMemo, useRef } from "react";
import { ChevronRight, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  type LineDrawShapeProps,
  type LinePointItem,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adaptiveChartDomain } from "./chart-domain";
import { clientLifts } from "./client-lifts";
import type { Exercise, Program } from "./model";
import {
  analyzeE1rm,
  summarizeE1rm,
  type EstimatePoint,
  type ExerciseTrend,
} from "./program-e1rm";

export type E1rmViewState = {
  separate?: boolean;
  filter?: string;
  visibility?: Record<string, boolean>;
  selected?: { exercise: string; session: string };
};

const format = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 })
  .format;
const signed = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
}).format;
const colors = [
  "#137960",
  "#3868ad",
  "#a14c13",
  "#874dad",
  "#b52e60",
  "#007184",
  "#656c12",
];
type Trend = ExerciseTrend & { color: string };

function TrendChart({
  trends,
  labels,
  selected,
  onSelect,
}: {
  trends: Trend[];
  labels: string[];
  selected: E1rmViewState["selected"];
  onSelect: (trend: Trend, point: EstimatePoint) => void;
}) {
  const values = trends.flatMap((t) => t.points.map((p) => p.kg));
  const domain = adaptiveChartDomain([
    Math.min(...values),
    Math.max(...values),
  ]);
  const ticks = labels.map((_, i) => i);
  return (
    <div className="analysis-chart e1rm-chart">
      <div style={{ minWidth: Math.max(240, labels.length * 38) }}>
        <ResponsiveContainer width="100%" height={206}>
          <LineChart
            accessibilityLayer={false}
            margin={{ top: 12, right: 24, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              type="number"
              dataKey="index"
              domain={ticks.length === 1 ? [-1, 1] : [0, ticks.length - 1]}
              ticks={ticks}
              tickFormatter={(i) =>
                labels[i]?.split(" – ")[1]?.slice(0, 5) ??
                labels[i]?.slice(0, 14)
              }
              minTickGap={12}
              axisLine={false}
              tickLine={false}
              tickMargin={8}
            />
            <YAxis
              domain={domain}
              tickFormatter={format}
              width={46}
              axisLine={false}
              tickLine={false}
            />
            {trends.map((trend) => (
              <Line
                key={trend.id}
                data={trend.points}
                dataKey="kg"
                name={trend.name}
                stroke={trend.color}
                activeDot={false}
                isAnimationActive={false}
                shape={({ points = [] }: LineDrawShapeProps) => (
                  <g stroke={trend.color} strokeWidth={2.5}>
                    {points.map((to, i) => {
                      // Recharts may still be drawing the previous data during undo.
                      const from = points[i - 1];
                      if (
                        !from ||
                        from.x == null ||
                        from.y == null ||
                        to.x == null ||
                        to.y == null
                      )
                        return null;
                      return (
                        <line
                          key={i}
                          x1={from.x}
                          y1={from.y}
                          x2={to.x}
                          y2={to.y}
                          strokeDasharray={
                            (to as LinePointItem).payload.gapBefore
                              ? "5 5"
                              : undefined
                          }
                        />
                      );
                    })}
                  </g>
                )}
                dot={({ cx, cy, payload }) => {
                  const point: EstimatePoint = payload;
                  const label = `${trend.name}, ${point.label}, ${format(point.kg)} kg`;
                  const active =
                    selected?.exercise === trend.id &&
                    selected.session === point.sessionId;
                  return (
                    <g
                      key={point.sessionId}
                      role="button"
                      className="e1rm-point"
                      tabIndex={0}
                      aria-label={label}
                      aria-pressed={active}
                      transform={`translate(${cx} ${cy})`}
                      onClick={() => onSelect(trend, point)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelect(trend, point);
                        }
                      }}
                    >
                      <title>{label}</title>
                      <circle r={12} fill="transparent" />
                      <circle
                        r={active ? 6 : 4}
                        fill={active ? trend.color : "white"}
                        stroke={trend.color}
                        strokeWidth={2.5}
                      />
                    </g>
                  );
                }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Summary({
  trend,
  exercises,
}: {
  trend: Trend;
  exercises: Exercise[];
}) {
  const { first, best, last, change, fromMaximum } = summarizeE1rm(trend);
  const reference = last.maximum;
  const name =
    reference &&
    (clientLifts.find((l) => l.id === reference.exercise_id)?.name ??
      exercises.find((e) => e.id === reference.exercise_id)?.name ??
      reference.exercise_id);
  const delta = (value: typeof change) =>
    value ? `${signed(value.kg)} kg (${signed(value.percent)}%)` : "—";
  return (
    <section className="e1rm-summary" aria-label={trend.name}>
      <h3>
        <span className="analysis-dot" style={{ background: trend.color }} />
        {trend.name}
      </h3>
      <dl className="analysis-summary">
        <div>
          <dt>Primo</dt>
          <dd>{format(first)} kg</dd>
        </div>
        <div>
          <dt>Migliore</dt>
          <dd>{format(best)} kg</dd>
        </div>
        <div>
          <dt>Ultimo</dt>
          <dd>{format(last.kg)} kg</dd>
        </div>
      </dl>
      <div>
        <span>Dal primo e1RM</span>
        <strong>{delta(change)}</strong>
      </div>
      <div>
        <span>
          {reference
            ? `1RM ${name} · ${reference.kg.toLocaleString("it-IT")} kg`
            : last.differentMaxima
              ? "Massimali diversi a parità di e1RM"
              : "1RM non disponibile"}
        </span>
        <strong>{delta(fromMaximum)}</strong>
      </div>
    </section>
  );
}

export function E1rmView({
  draft,
  exercises,
  state,
  onChange,
  onVisit,
}: {
  draft: Program;
  exercises: Exercise[];
  state: E1rmViewState;
  onChange: (state: E1rmViewState) => void;
  onVisit: (week: string, row: string) => void;
}) {
  const { trends, labels } = useMemo(() => analyzeE1rm(draft), [draft]);
  const detail = useRef<HTMLDivElement>(null);
  if (!trends.length)
    return (
      <div className="e1rm-empty">
        <TrendingUp aria-hidden="true" size={30} />
        <h3>Nessuna stima disponibile</h3>
        <p>
          Indica l’esercizio e compila kg, ripetizioni e RPE della prima serie
          in Eseguito. Il grafico si aggiorna appena compare un e1RM in griglia.
        </p>
      </div>
    );
  const classes = new Map(trends.flatMap((t) => [...t.classes]));
  const filter =
    state.filter && classes.has(state.filter) ? state.filter : "all";
  const options = trends
    .map((t, i) => ({ ...t, color: colors[i % colors.length] }))
    .filter((t) => filter === "all" || t.classes.has(filter));
  const enabled = (t: Trend, i: number) =>
    state.visibility?.[t.id] ?? (filter !== "all" || i < 3);
  const visible = options.filter(enabled);
  const selected = visible.find((t) => t.id === state.selected?.exercise);
  const point = selected?.points.find(
    (p) => p.sessionId === state.selected?.session,
  );
  function select(trend: Trend, point: EstimatePoint) {
    onChange({
      ...state,
      selected: { exercise: trend.id, session: point.sessionId },
    });
    requestAnimationFrame(() =>
      detail.current?.focus({ preventScroll: false }),
    );
  }
  const chart = (lines: Trend[]) => (
    <TrendChart
      trends={lines}
      labels={labels}
      selected={state.selected}
      onSelect={select}
    />
  );
  return (
    <>
      <div
        className="analysis-metrics e1rm-mode"
        role="radiogroup"
        aria-label="Visualizzazione e1RM"
      >
        {[false, true].map((separate) => (
          <label key={String(separate)}>
            <input
              type="radio"
              name="e1rm-layout"
              checked={!!state.separate === separate}
              onChange={() => onChange({ ...state, separate })}
            />
            {separate ? "Grafici separati" : "Grafico unico"}
          </label>
        ))}
      </div>
      <Select
        value={filter}
        onValueChange={(filter) => onChange({ ...state, filter })}
      >
        <SelectTrigger
          aria-label="Filtra per classificazione"
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tutte le classificazioni</SelectItem>
          {[...classes].map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div
        className="analysis-legend"
        role="group"
        aria-label="Esercizi nel grafico"
      >
        {options.map((t, i) => (
          <button
            key={t.id}
            aria-pressed={enabled(t, i)}
            onClick={() =>
              onChange({
                ...state,
                visibility: { ...state.visibility, [t.id]: !enabled(t, i) },
              })
            }
          >
            <span className="analysis-dot" style={{ background: t.color }} />
            {t.name}
          </button>
        ))}
      </div>
      {!visible.length ? (
        <p>Seleziona un esercizio per mostrarne l’andamento.</p>
      ) : (
        <>
          <h3 className="e1rm-heading">Migliore e1RM per seduta (kg)</h3>
          {visible.some((t) => t.points.some((p) => p.gapBefore)) && (
            <small className="e1rm-gap">
              Il tratteggio indica una seduta senza stima.
            </small>
          )}
          {state.separate
            ? visible.map((t) => (
                <div key={t.id} className="e1rm-individual">
                  <strong>
                    <span
                      className="analysis-dot"
                      style={{ background: t.color }}
                    />
                    {t.name}
                  </strong>
                  {chart([t])}
                </div>
              ))
            : chart(visible)}
          {selected && point ? (
            <div
              className="analysis-detail e1rm-detail"
              tabIndex={-1}
              ref={detail}
              role="region"
              aria-label="Rilevazioni della seduta"
            >
              <h3>{selected.name}</h3>
              <small>{point.label} · Prima serie eseguita</small>
              {point.readings.map(({ row, number, kg }) => {
                const set = row.execution!.sets[0];
                return (
                  <button
                    key={row.id}
                    className="analysis-entry"
                    data-best={kg === point.kg}
                    onClick={() => onVisit(point.weekId, row.id)}
                  >
                    <span>
                      Riga {number} · {row.exercise_name}
                      <small>
                        {set.weight?.toLocaleString("it-IT")} kg × {set.reps} ·
                        RPE {set.rpe?.toLocaleString("it-IT")}
                      </small>
                    </span>
                    <strong>
                      {format(kg)} kg
                      {kg === point.kg && <small>Migliore</small>}
                    </strong>
                    <ChevronRight aria-hidden="true" size={16} />
                  </button>
                );
              })}
            </div>
          ) : (
            <small>
              Seleziona un punto per vedere le rilevazioni della seduta.
            </small>
          )}
          {visible.map((t) => (
            <Summary key={t.id} trend={t} exercises={exercises} />
          ))}
        </>
      )}
    </>
  );
}
