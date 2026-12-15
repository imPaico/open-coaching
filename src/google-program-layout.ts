import type { Calculation } from "./intensity.ts";
import type { Program } from "./model.ts";
import { prepareProgramSheets } from "./program-sheet.ts";
import { dayLabel } from "./program-calendar.ts";

export const formats = {
  A: ["Schede", "Serie affiancate"],
  B: ["Diario", "Una serie per riga"],
  C: ["Panoramica", "Riepilogo e diario"],
} as const;
export type Layout = keyof typeof formats;
export const colors = {
  title: "#0C3028",
  exercise: "#116345",
  session: "#C3F56D",
  coach: "#EDF4EF",
  input: "#E0F2FE",
  plain: "#FFFFFF",
  label: "#DDEBE3",
};
export type Cell = {
  value: string | number;
  style: keyof typeof colors;
  span?: number;
  color?: string;
  link?: number;
};
export type Line = { cells: Cell[]; height: number };
export type Block = {
  id: string;
  exercise: string;
  label: string;
  context: string;
  count: number;
  start: number;
};
export type Week = {
  id: string;
  title: string;
  widths: number[];
  lines: Line[];
  blocks: Block[];
};
export type SheetPlan = {
  program: string;
  client: string;
  format: Layout;
  weeks: Week[];
};

const cell = (
  value: Cell["value"],
  style: Cell["style"] = "plain",
  span = 1,
): Cell => ({ value, style, span });
const input = (span = 1) => cell("", "input", span);
function load(result?: Calculation) {
  if (!result || !result.text || result.text === "Testo libero") return "—";
  if (result.error === "Dato mancante: max1rm") return "1RM assente";
  return result.text;
}

export function googleLayout(
  program: Program,
  clientName: string,
  format: Layout,
  counts: Record<string, number>,
  calculations: Record<string, Calculation>,
): SheetPlan {
  const horizontal = format === "A";
  const { weeks } = prepareProgramSheets(program, counts);
  return {
    program: program.id,
    client: program.client_id!,
    format,
    weeks: weeks.map((week, wi) => {
      const widths = horizontal
        ? [214, 148, ...Array(Math.max(3, week.columns - 3)).fill(94)]
        : [128, 112, 95, 98, 102];
      const width = widths.length;
      const lines: Line[] = [],
        blocks: Block[] = [];
      function line(cells: Cell[], height = 32) {
        let x = 0;
        for (const c of cells) {
          const end = x + (c.span ?? 1);
          const pixels = widths.slice(x, end).reduce((a, b) => a + b, 0);
          const wrapped = String(c.value)
            .split("\n")
            .reduce(
              (n, s) =>
                n +
                Math.max(
                  1,
                  Math.ceil(
                    s.length / Math.max(1, Math.floor((pixels - 12) / 8)),
                  ),
                ),
              0,
            );
          height = Math.max(height, Math.min(400, 12 + wrapped * 19));
          x = end;
        }
        lines.push({ cells, height });
      }
      const dates = program.start_date
        ? "   ·   " +
          [0, 6]
            .map(
              (day) => dayLabel(program.start_date!, wi, day).split(" – ")[1],
            )
            .join(" – ")
        : "";
      line([cell("OPEN COACHING   /   " + program.name, "title", width)], 42);
      line(
        [cell(clientName + "   ·   " + week.title + dates, "coach", width)],
        36,
      );
      for (const [si, session] of week.sessions.entries()) {
        const entries = week.blocks.filter(
          (b) =>
            b.start > session.start &&
            b.start < (week.sessions[si + 1]?.start ?? Infinity),
        );
        const top = lines.length;
        line([cell(session.name, "session", width)], 38);
        const links: Cell[] = [];
        if (format === "C" && entries.length) {
          line(
            ["Esercizio", "Sets", "Reps", "Intensità", "Carico"].map((v) =>
              cell(v, "label"),
            ),
          );
          for (const { row, count } of entries) {
            const link = cell((row.exercise_name || "Esercizio") + " ↘");
            links.push(link);
            line([
              link,
              cell(count),
              cell(row.reps ?? "—"),
              cell(row.intensity),
              cell(load(calculations[row.id])),
            ]);
          }
          line([
            cell("Totale serie", "coach"),
            cell(
              entries.reduce((n, b) => n + b.count, 0),
              "coach",
              4,
            ),
          ]);
        }
        for (const [i, { row, count }] of entries.entries()) {
          lines.push({ cells: [], height: 12 });
          const label = row.exercise_name || "Esercizio";
          blocks.push({
            id: row.id,
            exercise: row.exercise_id
              ? "catalog:" + row.exercise_id
              : "text:" + row.exercise_name.trim(),
            label,
            context: week.title + " · " + session.name,
            count,
            start: lines.length,
          });
          const role = row.role_tag
            ? row.role_tag.number + " · " + row.role_tag.name
            : "";
          const tag = cell(
            [row.classification_name, role].filter(Boolean).join("   ·   "),
            "coach",
            horizontal ? 1 : width,
          );
          if (/^#[0-9a-f]{6}$/i.test(row.classification_color ?? ""))
            tag.color = row.classification_color!;
          const sets = count + " × " + (row.reps ?? "—");
          const kg = load(calculations[row.id]);
          if (horizontal) {
            const series = Array.from({ length: count }, (_, j) => j + 1);
            line(
              [
                cell(label, "exercise"),
                cell("Serie", "title"),
                ...series.map((n) => cell(n, "title")),
              ],
              38,
            );
            line([
              tag,
              cell("Carico suggerito", "label"),
              ...series.map(() => cell(kg, "coach")),
            ]);
            for (const [j, name] of [
              "Carico eseguito",
              "Ripetizioni",
              "RPE",
            ].entries())
              line([
                cell([sets, row.intensity, row.notes][j], "coach"),
                cell(name, "label"),
                ...series.map(() => input()),
              ]);
          } else {
            if (format === "C") {
              links[i].link = lines.length;
              line(
                [
                  cell(
                    String(i + 1).padStart(2, "0") + "   " + label,
                    "exercise",
                    3,
                  ),
                  { ...cell("↑ Riepilogo", "exercise", 2), link: top },
                ],
                38,
              );
            } else line([cell(label, "exercise", width)], 38);
            line([tag]);
            line([
              cell(
                [sets, row.intensity, row.notes]
                  .filter(Boolean)
                  .join("   ·   "),
                "coach",
                width,
              ),
            ]);
            line(
              ["Serie", "Kg suggeriti", "Kg eseguiti", "Rep", "RPE"].map((v) =>
                cell(v, "label"),
              ),
            );
            for (let j = 1; j <= count; j++)
              line([cell(j), cell(kg, "coach"), input(), input(), input()]);
          }
          line([cell("Feedback", "label"), input(width - 1)], 46);
        }
        lines.push({ cells: [], height: 14 });
      }
      // Sheets requires at least one unfrozen row, even on an empty week.
      if (lines.length === 2) lines.push({ cells: [], height: 32 });
      return {
        id: program.weeks[wi].id,
        title: week.title,
        widths,
        lines,
        blocks,
      };
    }),
  };
}

// A result follows its original exercise row, even across weeks and layouts.
export function slots(block: Block, format: Layout) {
  const { start, count } = block;
  const cells: { y: number; x: number; set: number; field: string }[] = [];
  for (let n = 0; n < count; n++)
    for (const [j, field] of ["kg", "rep", "RPE"].entries())
      cells.push({
        y: start + (format === "A" ? 2 + j : 4 + n),
        x: 2 + (format === "A" ? n : j),
        set: n + 1,
        field,
      });
  cells.push({
    y: start + (format === "A" ? 5 : 4 + count),
    x: 1,
    set: 0,
    field: "feedback",
  });
  return cells;
}
