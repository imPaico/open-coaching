import { useMemo, useRef, useState, useEffect } from "react";
import { ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { Tabs } from "radix-ui";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import type { Program, Snapshot } from "./model";
import { useCalculations } from "./calculator-ui";
import type { Calculation } from "./intensity";
import {
  analyzeProgram,
  comparePrograms,
  comparisonOptions,
  mainClasses,
  reading,
  type AnalysisMetric,
  type AnalysisRow,
  type ClassId,
  type ProgramAnalysis,
} from "./program-analysis";
import { E1rmView, type E1rmViewState } from "./program-e1rm-view";
import "./program-analysis.css";

const format = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 2,
  useGrouping: true,
}).format;
const percent = new Intl.NumberFormat("it-IT", {
  style: "percent",
  signDisplay: "exceptZero",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
}).format;
const signed = new Intl.NumberFormat("it-IT", {
  signDisplay: "exceptZero",
  useGrouping: true,
  maximumFractionDigits: 2,
}).format;
const metrics = {
  sets: {
    label: "Serie",
    title: "Serie prescritte",
    unit: "serie",
    average: "Serie medie per settimana",
  },
  tonnage: {
    label: "Tonnellaggio",
    title: "Tonnellaggio (kg)",
    unit: "kg",
    average: "Tonnellaggio medio settimanale (kg)",
  },
  relativeVolume: {
    label: "Vol. relativo",
    title: "Volume relativo",
    unit: "eq.",
    average: "Volume relativo medio settimanale (eq.)",
  },
};
function display(
  value: number | null,
  partial = false,
  metric?: AnalysisMetric,
) {
  if (value === null) return "—";
  return (
    format(value) +
    (metric ? " " + metrics[metric].unit : "") +
    (partial ? "*" : "")
  );
}
function amount(result: ReturnType<typeof reading>, metric?: AnalysisMetric) {
  return display(result.value, result.partial, metric);
}
const key = (id: ClassId) => JSON.stringify(id);
type Detail = { id: ClassId; weekId: string };
type Visit = (week: string, row?: string, field?: "execution:0:weight") => void;
type Props = {
  draft: Program;
  calculations?: Record<string, Calculation>;
  data: Snapshot;
  weekId: string;
  detail?: Detail;
  onDetail: (value?: Detail) => void;
  onVisit: Visit;
  e1rm: E1rmViewState;
  onE1rm: (state: E1rmViewState) => void;
  tab: string;
  onTab: (value: string) => void;
  overlay: boolean;
  width: number;
  maxWidth: number;
  onResize: (width: number) => void;
  onClose: () => void;
};

function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="analysis-dot"
      style={{ background: color }}
    />
  );
}

function Details({
  rows,
  onVisit,
  metric,
}: {
  rows: AnalysisRow[];
  onVisit: Visit;
  metric: AnalysisMetric;
}) {
  const groups = new Map<string, AnalysisRow[]>();
  for (const row of rows) {
    const id = JSON.stringify([row.sessionId, row.exerciseId, row.exercise]);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  function line(
    row: AnalysisRow,
    value: number,
    expanded = false,
    grouped = false,
  ) {
    return (
      <>
        <span>{expanded ? "Riga " + row.number : row.day}</span>
        <strong>
          {row.exercise}
          {!grouped && row.kg !== undefined && (
            <small>
              {row.sets} × {row.reps} × {format(row.kg)} kg
              {row.maximum &&
                " · " + format((row.kg / row.maximum) * 100) + "% 1RM"}
            </small>
          )}
        </strong>
        <span>{display(value, false, metric)}</span>
      </>
    );
  }
  function button(row: AnalysisRow, expanded = false) {
    return (
      <button
        key={row.rowId}
        className="analysis-entry"
        onClick={() => onVisit(row.weekId, row.rowId)}
      >
        {line(row, row.value, expanded)}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    );
  }
  if (!rows.length)
    return <p>Nessuna riga disponibile per questa metrica nella settimana.</p>;
  return [...groups].map(([id, items]) =>
    items.length === 1 ? (
      button(items[0])
    ) : (
      <details key={id}>
        <summary className="analysis-entry">
          {line(
            items[0],
            items.reduce((sum, r) => sum + r.value, 0),
            false,
            true,
          )}
          <ChevronRight size={16} aria-hidden="true" />
        </summary>
        {items.map((row) => button(row, true))}
      </details>
    ),
  );
}

function VolumeChart({
  analysis,
  draft,
  onDetail,
  enabled,
  setEnabled,
}: {
  analysis: ProgramAnalysis;
  draft: Program;
  onDetail: (detail: Detail) => void;
  enabled?: ClassId[];
  setEnabled: (ids: ClassId[]) => void;
}) {
  const { classes, metric } = analysis;
  const title = metrics[metric].title;
  const primary = classes.filter((c) => c.id && mainClasses.includes(c.id));
  const defaults = (primary.length ? primary : classes.slice(0, 3)).map(
    (c) => c.id,
  );
  const ids = enabled ?? defaults;
  const shown = classes.filter((c) => ids.includes(c.id));
  const legend = classes.filter(
    (c) => defaults.includes(c.id) || ids.includes(c.id),
  );
  const values = draft.weeks.map((week, i) => ({
    name: "S" + (i + 1),
    week: week.name,
    ...Object.fromEntries(
      shown.flatMap((c, j) => {
        const { value, partial } = reading(c, i);
        return [
          ["v" + j, value],
          ["v" + j + "Partial", partial],
        ];
      }),
    ),
  }));
  function toggle(id: ClassId) {
    setEnabled(ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id]);
  }
  return (
    <>
      <div className="analysis-chart-heading">
        <h3>{title}</h3>
        <details className="analysis-filter">
          <summary
            title="Classificazioni nel grafico"
            aria-label="Classificazioni nel grafico"
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
          </summary>
          <div>
            {classes.map((c) => (
              <label key={key(c.id)}>
                <input
                  type="checkbox"
                  checked={ids.includes(c.id)}
                  onChange={() => toggle(c.id)}
                />
                {c.name}
              </label>
            ))}
          </div>
        </details>
      </div>
      {shown.length ? (
        <div
          className="analysis-chart"
          role="region"
          aria-label={"Grafico " + title.toLowerCase()}
          tabIndex={0}
        >
          <div
            style={{
              minWidth: draft.weeks.length * (shown.length * 26 + 16),
              height: 195,
            }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={values}
                margin={{ top: 22, right: 8, left: 0, bottom: 0 }}
                accessibilityLayer={false}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="name" tickLine={false} interval={0} />
                <YAxis
                  width={metric === "sets" ? 35 : 60}
                  allowDecimals={metric !== "sets"}
                  tickFormatter={format}
                  domain={[0, "auto"]}
                  tickLine={false}
                />
                <Tooltip
                  labelFormatter={(_, payload) => payload[0]?.payload?.week}
                  formatter={(value, name, item) => [
                    display(
                      Number(value),
                      item.payload[item.dataKey + "Partial"],
                      metric,
                    ),
                    name,
                  ]}
                />
                {shown.map((c, j) => (
                  <Bar
                    key={key(c.id)}
                    dataKey={"v" + j}
                    name={c.name}
                    fill={c.color}
                    maxBarSize={34}
                    cursor="pointer"
                    isAnimationActive={false}
                    onClick={(_, index) =>
                      onDetail({ id: c.id, weekId: draft.weeks[index].id })
                    }
                  >
                    <LabelList
                      position="top"
                      fill="#172b24"
                      valueAccessor={({ payload, viewBox }) => {
                        const value = payload["v" + j];
                        const label = display(
                          value,
                          payload["v" + j + "Partial"],
                        );
                        return value > 0 &&
                          "width" in viewBox &&
                          label.length * 7 <= viewBox.width + 2
                          ? label
                          : "";
                      }}
                    />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <p>Seleziona le classificazioni da mostrare nel grafico.</p>
      )}
      <div className="analysis-legend">
        {legend.map((c) => (
          <button
            key={key(c.id)}
            aria-pressed={ids.includes(c.id)}
            onClick={() => toggle(c.id)}
          >
            <Dot color={c.color} />
            {c.name}
          </button>
        ))}
      </div>
    </>
  );
}

function Volume({
  draft,
  weekId,
  detail,
  onDetail,
  onVisit,
  analysis,
  enabled,
  setEnabled,
}: Pick<Props, "draft" | "weekId" | "detail" | "onDetail" | "onVisit"> & {
  analysis: ProgramAnalysis;
  enabled?: ClassId[];
  setEnabled: (ids: ClassId[]) => void;
}) {
  const { classes, totals, metric } = analysis;
  const selected = classes.find((c) => c.id === detail?.id);
  const index = draft.weeks.findIndex((w) => w.id === detail?.weekId);
  const scroller = useRef<HTMLDivElement>(null);
  const activeWeek = draft.weeks.findIndex((w) => w.id === weekId);
  useEffect(() => {
    const viewport = scroller.current;
    const header = viewport?.querySelector("thead tr");
    const cell = header?.children[activeWeek + 1];
    if (!viewport || !header || !cell) return;
    const bounds = cell.getBoundingClientRect();
    const left = header.firstElementChild!.getBoundingClientRect().right;
    const right = header.lastElementChild!.getBoundingClientRect().left;
    if (bounds.left < left) viewport.scrollLeft += bounds.left - left;
    else if (bounds.right > right) viewport.scrollLeft += bounds.right - right;
  }, [activeWeek, classes.length, metric]);
  function select(next: Detail) {
    onDetail(
      next.id === detail?.id && next.weekId === detail.weekId
        ? undefined
        : next,
    );
  }
  if (!classes.length)
    return (
      <p>Aggiungi esercizi e serie al programma per visualizzare il volume.</p>
    );
  return (
    <>
      <dl className="analysis-summary">
        <div>
          <dt>Totale blocco</dt>
          <dd>{amount(reading(totals, "total"), metric)}</dd>
        </div>
        <div>
          <dt>Media settimanale</dt>
          <dd>{amount(reading(totals, "average"), metric)}</dd>
        </div>
      </dl>
      <VolumeChart
        analysis={analysis}
        draft={draft}
        onDetail={select}
        enabled={enabled}
        setEnabled={setEnabled}
      />
      <div
        ref={scroller}
        className="analysis-scroll"
        role="region"
        aria-label="Tabella del volume"
        tabIndex={0}
      >
        <table
          className="analysis-volume"
          aria-label={metrics[metric].title + " per classificazione"}
        >
          <thead>
            <tr>
              <th scope="col">Classe</th>
              {draft.weeks.map((w, i) => (
                <th key={w.id} scope="col" data-current={weekId === w.id}>
                  <button
                    title={w.name}
                    aria-label={"Apri " + w.name}
                    onClick={() => onVisit(w.id)}
                  >
                    S{i + 1}
                  </button>
                </th>
              ))}
              <th scope="col">Media</th>
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => (
              <tr key={key(c.id)}>
                <th scope="row">
                  <Dot color={c.color} />
                  {c.name}
                </th>
                {c.weeks.map((_, i) => {
                  const w = draft.weeks[i];
                  const result = reading(c, i);
                  return (
                    <td key={w.id} data-current={weekId === w.id}>
                      <button
                        aria-pressed={selected === c && index === i}
                        aria-label={`${c.name}, ${w.name}, ${display(result.value, false, metric)}`}
                        aria-description={
                          result.partial ? "Dato parziale" : undefined
                        }
                        onClick={() => select({ id: c.id, weekId: w.id })}
                      >
                        {amount(result)}
                      </button>
                    </td>
                  );
                })}
                <td>{amount(reading(c, "average"))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Totale</th>
              {totals.weeks.map((_, i) => (
                <td
                  key={draft.weeks[i].id}
                  data-current={weekId === draft.weeks[i].id}
                >
                  {amount(reading(totals, i))}
                </td>
              ))}
              <td>{amount(reading(totals, "average"))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {selected && index >= 0 && (
        <section className="analysis-detail">
          <h3>
            <span>
              <Dot color={selected.color} />
              {selected.name} · {draft.weeks[index].name}
            </span>
            <span>{amount(reading(selected, index), metric)}</span>
          </h3>
          <Details
            metric={metric}
            rows={selected.rows.filter((r) => r.weekId === detail?.weekId)}
            onVisit={onVisit}
          />
        </section>
      )}
    </>
  );
}

function Exclusions({
  analysis,
  program,
  onVisit,
}: {
  analysis: ProgramAnalysis;
  program: Program;
  onVisit?: Visit;
}) {
  const { incomplete, metric } = analysis;
  if (!incomplete.length) return null;
  return (
    <details className="analysis-incomplete">
      <summary>
        {!onVisit && program.name + " · "}
        {metric === "sets"
          ? "Righe senza Sets escluse: " + incomplete.length
          : `${incomplete.length} ${incomplete.length === 1 ? "riga esclusa" : "righe escluse"} dal calcolo del ${metric === "tonnage" ? "tonnellaggio" : "volume relativo"}`}
      </summary>
      {incomplete.map((r) => {
        const label = `${program.weeks.find((w) => w.id === r.weekId)?.name} · ${r.day} · ${r.exercise} · Riga ${r.number} — ${r.reason}`;
        return onVisit ? (
          <button key={r.rowId} onClick={() => onVisit(r.weekId, r.rowId)}>
            {label}
          </button>
        ) : (
          <div key={r.rowId}>{label}</div>
        );
      })}
    </details>
  );
}

function Comparison({
  analysis,
  draft,
  reference,
  metric,
}: {
  analysis: ProgramAnalysis | null;
  draft: Program;
  reference: Program;
  metric: AnalysisMetric;
}) {
  const { calculations, pending } = useCalculations(
    reference,
    metric !== "sets",
  );
  const base = useMemo(
    () => (pending ? null : analyzeProgram(reference, metric, calculations)),
    [reference, metric, calculations, pending],
  );
  const comparison = useMemo(
    () => analysis && base && comparePrograms(analysis, base),
    [analysis, base],
  );
  if (!base || !comparison) return <p role="status">Calcolo in corso…</p>;
  const { classes, totals } = comparison;
  const rows = [...classes, { name: "Totale", id: undefined, ...totals }];
  const from = reference.name;
  const to = draft.name;
  const header = (last: string) => (
    <thead>
      <tr>
        <th scope="col">Classe</th>
        <th scope="col">{from}</th>
        <th scope="col">{to}</th>
        <th scope="col">{last}</th>
      </tr>
    </thead>
  );
  if (!classes.length) return <p>Non ci sono ancora serie da confrontare.</p>;
  return (
    <>
      <Exclusions program={reference} analysis={base} />
      {base.incomplete.length > 0 && !analysis?.incomplete.length && (
        <small>* Dato parziale</small>
      )}
      <h3>{metrics[metric].average}</h3>
      <div className="analysis-legend">
        <span>
          <Dot color="#9bb9a7" />
          {from}
        </span>
        <span>
          <Dot color="#116345" />
          {to}
        </span>
      </div>
      <div
        className="analysis-chart"
        style={{ height: classes.length * 64 + 12 }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={classes}
            layout="vertical"
            margin={{ right: metric === "sets" ? 50 : 86 }}
            accessibilityLayer={false}
          >
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="name"
              tickLine={false}
              axisLine={false}
              width={92}
              interval={0}
              tickFormatter={(name) =>
                name.length > 13 ? name.slice(0, 12) + "…" : name
              }
            />
            <Tooltip
              formatter={(v, _, item) =>
                display(
                  Number(v),
                  item.payload[item.dataKey + "Partial"],
                  metric,
                )
              }
            />
            <Bar
              dataKey="reference"
              name={from}
              fill="#9bb9a7"
              isAnimationActive={false}
              maxBarSize={18}
            >
              <LabelList
                position="right"
                fill="#172b24"
                valueAccessor={({ payload }) =>
                  display(payload.reference, payload.referencePartial)
                }
              />
            </Bar>
            <Bar
              dataKey="current"
              name={to}
              fill="#116345"
              isAnimationActive={false}
              maxBarSize={18}
            >
              <LabelList
                position="right"
                fill="#172b24"
                valueAccessor={({ payload }) =>
                  display(payload.current, payload.currentPartial)
                }
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table
        className="analysis-compare"
        aria-label="Confronto medie settimanali"
      >
        {header("Var. %")}
        <tbody>
          {rows.map((r) => (
            <tr key={r.id === undefined ? "total" : key(r.id)}>
              <th scope="row">{r.name}</th>
              <td>{display(r.reference, r.referencePartial)}</td>
              <td>{display(r.current, r.currentPartial)}</td>
              <td>{r.variation === null ? "—" : percent(r.variation)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="analysis-weekly">
        <summary>Confronto per settimana</summary>
        {totals.weeks.map((_, i) => (
          <table className="analysis-compare" key={i}>
            <caption>Settimana {i + 1}</caption>
            {header("Diff. " + metrics[metric].unit)}
            <tbody>
              {rows.map((r) => {
                const w = r.weeks[i];
                return (
                  <tr key={r.id === undefined ? "total" : key(r.id)}>
                    <th scope="row">{r.name}</th>
                    <td>{display(w.reference, w.referencePartial)}</td>
                    <td>{display(w.current, w.currentPartial)}</td>
                    <td>
                      {w.difference === null ? "—" : signed(w.difference)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </details>
    </>
  );
}

function ReferencePicker({
  draft,
  data,
  analysis,
  chosen,
  setChosen,
  metric,
}: {
  draft: Program;
  data: Snapshot;
  analysis: ProgramAnalysis | null;
  metric: AnalysisMetric;
  chosen?: string;
  setChosen: (id: string) => void;
}) {
  const { options, previous } = comparisonOptions(data.programs, draft);
  const reference = options.find((p) => p.id === chosen) ?? previous;
  const folders = new Map(
    data.folders
      .filter((f) => f.client_id === draft.client_id)
      .map((f) => [f.id, f]),
  );
  function path(program: Program) {
    const parts = [];
    let folder = program.folder_id ? folders.get(program.folder_id) : undefined;
    while (folder) {
      parts.unshift(folder.name);
      folder = folder.parent_id ? folders.get(folder.parent_id) : undefined;
    }
    return (
      ["Programmi", ...parts].join(" / ") +
      (program.start_date
        ? " · " + program.start_date.split("-").reverse().join("/")
        : "")
    );
  }
  if (!options.length)
    return (
      <p>
        Crea un altro programma per questo cliente per confrontare i blocchi.
      </p>
    );
  return (
    <>
      <label htmlFor="analysis-reference">Confronta con</label>
      <Select value={reference?.id ?? ""} onValueChange={setChosen}>
        <SelectTrigger id="analysis-reference" className="w-full">
          <SelectValue placeholder="Seleziona un blocco">
            {reference?.name}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((p) => (
            <SelectItem key={p.id} value={p.id} textValue={p.name}>
              <span className="analysis-option">
                {p.name}
                <small>{path(p)}</small>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {reference && (
        <>
          <small>{path(reference)}</small>
          <Comparison
            analysis={analysis}
            draft={draft}
            reference={reference}
            metric={metric}
          />
        </>
      )}
    </>
  );
}

function ResizeHandle({
  width,
  maxWidth,
  onResize,
}: Pick<Props, "width" | "maxWidth" | "onResize">) {
  const origin = useRef(0);
  function resize(next: number) {
    onResize(Math.min(maxWidth, Math.max(400, Math.round(next))));
  }
  return (
    <div
      role="separator"
      aria-label="Larghezza analisi"
      aria-orientation="vertical"
      tabIndex={0}
      aria-valuemin={400}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      aria-valuetext={width + " pixel"}
      className="analysis-resize"
      onPointerDown={(e) => {
        origin.current = width + e.clientX;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(origin.current - e.clientX);
      }}
      onKeyDown={(e) => {
        const next = {
          ArrowLeft: width + 20,
          ArrowRight: width - 20,
          Home: 400,
          End: maxWidth,
        }[e.key];
        if (next != null) {
          e.preventDefault();
          resize(next);
        }
      }}
    />
  );
}

export default function ProgramAnalysisPanel(props: Props) {
  const { draft, tab, onTab, onClose, overlay, onVisit } = props;
  const [metric, setMetric] = useState<AnalysisMetric>("sets");
  const [enabled, setEnabled] = useState<ClassId[]>();
  const isE1rm = tab === "e1rm";
  const calculations = metric === "sets" ? undefined : props.calculations;
  const analysis = useMemo(
    () =>
      !isE1rm && (metric === "sets" || calculations)
        ? analyzeProgram(draft, metric, calculations)
        : null,
    [draft, metric, calculations, isE1rm],
  );
  const close = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    if (!overlay) close.current?.focus({ preventScroll: true });
  }, [overlay]);
  const body = (
    <>
      <div className="analysis-heading">
        {overlay ? (
          <DialogTitle>Analisi blocco</DialogTitle>
        ) : (
          <h2>Analisi blocco</h2>
        )}
        <Button
          ref={close}
          variant="ghost"
          size="icon"
          aria-label="Chiudi analisi"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <Tabs.Root value={tab} onValueChange={onTab} className="analysis-tabs">
        <Tabs.List aria-label="Analisi del blocco">
          <Tabs.Trigger value="volume">Volume</Tabs.Trigger>
          <Tabs.Trigger value="comparison">Confronto</Tabs.Trigger>
          <Tabs.Trigger value="e1rm">e1RM</Tabs.Trigger>
        </Tabs.List>
        {!isE1rm && (
          <div
            className="analysis-metrics"
            role="radiogroup"
            aria-label="Metrica"
          >
            {(Object.keys(metrics) as AnalysisMetric[]).map((id) => (
              <label key={id}>
                <input
                  type="radio"
                  name="analysis-metric"
                  value={id}
                  aria-label={
                    id === "relativeVolume"
                      ? "Volume relativo"
                      : metrics[id].label
                  }
                  checked={metric === id}
                  onChange={() => setMetric(id)}
                />
                {metrics[id].label}
              </label>
            ))}
          </div>
        )}
        <div className="analysis-body" key={tab}>
          {!isE1rm && metric === "relativeVolume" && (
            <small className="analysis-definition">
              1 eq. = una ripetizione al 100% del massimale di riferimento.
            </small>
          )}
          {analysis && (
            <Exclusions program={draft} analysis={analysis} onVisit={onVisit} />
          )}
          {!!analysis?.incomplete.length && (
            <small className="analysis-definition">* Dato parziale</small>
          )}
          <Tabs.Content value="e1rm">
            <E1rmView
              draft={draft}
              exercises={props.data.exercises}
              state={props.e1rm}
              onChange={props.onE1rm}
              onVisit={(week, row) => onVisit(week, row, "execution:0:weight")}
            />
          </Tabs.Content>
          <Tabs.Content value="volume">
            {analysis ? (
              <Volume
                {...props}
                analysis={analysis}
                enabled={enabled}
                setEnabled={setEnabled}
              />
            ) : (
              <p role="status">Calcolo in corso…</p>
            )}
          </Tabs.Content>
          <Tabs.Content value="comparison">
            <ReferencePicker
              metric={metric}
              chosen={chosen}
              setChosen={setChosen}
              draft={draft}
              data={props.data}
              analysis={analysis}
            />
          </Tabs.Content>
        </div>
      </Tabs.Root>
    </>
  );
  return overlay ? (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className="analysis-panel analysis-overlay"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {body}
      </DialogContent>
    </Dialog>
  ) : (
    <aside
      aria-label="Analisi blocco"
      className="analysis-panel"
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node)
        ) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <ResizeHandle {...props} />
      {body}
    </aside>
  );
}
