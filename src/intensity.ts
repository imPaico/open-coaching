import type { Program, ProgramRow, ProgramSession } from "./model.ts";
import { clientLifts, isClientLift } from "./client-lifts.ts";

export type MaxRecord = {
  exercise_id: string;
  kg: number;
  date: string;
  step: number;
};
export type Client = {
  bodyMeasurements?: import("./body-measurements").BodyMeasurement[];
  rmCalculations?: Record<string, import("./client-rm").RmCalculation>;
  history?: import("./client-history").Measurement[]; // Missing only in pre-v7 archives.
  id: string;
  name: string;
  email: string;
  archived: boolean;
  maxima: MaxRecord[];
};
export type IntensityRule = {
  id: string;
  name: string;
  pattern: string;
  load: string;
  low: string;
  high: string;
  cap: string;
  example: string;
};
export type Calculator = {
  rules: IntensityRule[];
  chart: Record<string, number>;
  steps?: Record<string, number>;
  maximumReferences?: Record<string, string>;
};
export type CalculationSnapshot = {
  config: Calculator;
  maxima: MaxRecord[];
  client_name: string;
  captured_at: string;
};
export type RowCalculation = {
  maximum_id?: string;
  exercise_id?: string | null;
  reference_row_id?: string | null;
  reference_maximum_id?: string;
};
export class IntensityReferenceError extends Error {}
export type Performed = {
  weight: number | null;
  reps: number | null;
  rpe: number | null;
};
export type Performances = Record<string, Performed[]>;
export type Match = { rule: IntensityRule; captures: Record<string, number> };
export type Calculation = {
  text: string;
  error?: string;
  rule?: string;
  match?: Match;
  kg?: number;
  suggestedRange?: { low: number; high: number };
  low?: number;
  high?: number;
  outside?: boolean;
  base?: number;
  requiresMaximum?: boolean;
  maximumId?: string;
  relative?: { percent: number; sourceId?: string | null; maximumId?: string };
};
// RTS: https://store.reactivetrainingsystems.com/blogs/advanced-concepts/customizing-your-rpe-chart
// RPE 5–6 extension: PowerSheets, verified 2026-10-20.
const chartRows = [
  [10, 100, 95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68],
  [9.5, 97.8, 93.9, 90.7, 87.8, 85, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7],
  [9, 95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68, 65.3],
  [8.5, 93.9, 90.7, 87.8, 85, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64],
  [8, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68, 65.3, 62.6],
  [7.5, 90.7, 87.8, 85, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64, 61.3],
  [7, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68, 65.3, 62.6, 59.9],
  [6.5, 87.8, 85, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64, 61.3, 58.6],
  [6, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68, 65.3, 62.6],
  [5.5, 85, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64, 61.3],
  [5, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68, 65.3, 62.6, 59.9],
];
export function defaultCalculator(): Calculator {
  const chart: Record<string, number> = {};
  for (const [rpe, ...values] of chartRows)
    values.forEach(
      (p, i) => (chart[`${i + 1}|${rpe}`] = Number((p / 100).toFixed(3))),
    );
  const n = "\\d+(?:[.,]\\d+)?";
  const rpe = `(?:@|RPE\\s*)(?<rpe>${n})`;
  const rules: IntensityRule[] = [];
  const add = (
    id: string,
    name: string,
    pattern: string,
    load: string,
    example: string,
    extra: Partial<IntensityRule> = {},
  ) =>
    rules.push({
      id,
      name,
      pattern,
      load,
      example,
      low: "",
      high: "",
      cap: "",
      ...extra,
    });
  {
    const suffix = "";
    const base = "max1rm";
    const tag = "1rm";
    for (const kind of ["rpe", "percent"]) {
      const pattern = kind === "rpe" ? rpe : `(?<percent>${n})\\s*%`;
      const formula =
        kind === "rpe" ? `${base} * pct(reps, rpe)` : `${base} * percent / 100`;
      const ex = kind === "rpe" ? "@8" : "77%";
      add(
        `${kind}-${tag}-cap`,
        `${kind === "rpe" ? "RPE" : "Percentuale"} ${tag} con cap`,
        `${pattern}${suffix}\\s+cap\\s+(?<cap>${n})\\s*kg`,
        formula,
        `${ex} cap 90kg`,
        { cap: "cap" },
      );
      add(
        `${kind}-${tag}-range`,
        `${kind === "rpe" ? "RPE" : "Percentuale"} ${tag} con intervallo`,
        `${pattern}${suffix}\\s+(?<low>${n})\\s*[-–]\\s*(?<high>${n})\\s*kg`,
        formula,
        `${ex} 80–90kg`,
        { low: "low", high: "high" },
      );
      add(
        `${kind}-${tag}`,
        `${kind === "rpe" ? "RPE" : "Percentuale"} su ${tag}`,
        `${pattern}${suffix}`,
        formula,
        ex,
      );
    }
  }
  add(
    "range",
    "Intervallo in kg",
    `(?<low>${n})\\s*[-–]\\s*(?<high>${n})\\s*kg`,
    "",
    "80–90kg",
    { low: "low", high: "high" },
  );
  add("kg", "Carico in kg", `(?<kg>${n})\\s*kg`, "kg", "100kg");
  return { rules, chart, steps: {} };
}

// One AST drives both the local evaluator and the XLSX formula compiler.
export type Expr =
  | { kind: "number"; value: number }
  | { kind: "variable"; name: string }
  | { kind: "call"; name: string; args: Expr[] }
  | { kind: "binary"; op: string; left: Expr; right: Expr };
const arity: Record<string, [number, number]> = {
  min: [2, 32],
  max: [2, 32],
  abs: [1, 1],
  round: [1, 2],
  floor: [1, 1],
  ceil: [1, 1],
  if: [3, 3],
  pct: [2, 2],
};
export function parseExpression(source: string): Expr {
  if (source.length > 2000) throw new Error("Formula troppo lunga.");
  const tokens =
    source.match(
      /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_][a-zA-Z_0-9]*|<=|>=|==|!=|[+*/^(),<>\-]/g,
    ) ?? [];
  if (
    tokens.join("") !== source.replace(/\s/g, "") ||
    !tokens.length ||
    tokens.length > 512
  )
    throw new Error("Formula non valida.");
  let i = 0,
    depth = 0;
  const precedence: Record<string, number> = {
    "==": 1,
    "!=": 1,
    "<": 1,
    ">": 1,
    "<=": 1,
    ">=": 1,
    "+": 2,
    "-": 2,
    "*": 3,
    "/": 3,
    "^": 4,
  };
  function expression(min = 0): Expr {
    if (++depth > 40) throw new Error("Formula troppo complessa.");
    let left: Expr;
    const token = tokens[i++];
    if (token === "-" || token === "+")
      left = {
        kind: "binary",
        op: token,
        left: { kind: "number", value: 0 },
        right: expression(4),
      };
    else if (token === "(") {
      left = expression();
      if (tokens[i++] !== ")") throw new Error("Parentesi non valide.");
    } else if (token && /^\d|^\./.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error("Numero non valido.");
      left = { kind: "number", value };
    } else if (token && /^[a-zA-Z_]/.test(token)) {
      if (tokens[i] === "(") {
        i++;
        const args: Expr[] = [];
        if (tokens[i] !== ")") {
          do {
            args.push(expression());
            if (tokens[i] !== ",") break;
            i++;
          } while (true);
        }
        if (
          tokens[i++] !== ")" ||
          !Object.hasOwn(arity, token) ||
          args.length < arity[token][0] ||
          args.length > arity[token][1]
        )
          throw new Error("Funzione o argomenti non validi.");
        left = { kind: "call", name: token, args };
      } else left = { kind: "variable", name: token };
    } else throw new Error("Formula incompleta.");
    while (i < tokens.length && (precedence[tokens[i]] ?? -1) >= min) {
      const op = tokens[i++];
      left = {
        kind: "binary",
        op,
        left,
        right: expression(precedence[op] + (op === "^" ? 0 : 1)),
      };
    }
    depth--;
    return left;
  }
  const result = expression();
  if (i !== tokens.length) throw new Error("Formula non valida.");
  return result;
}
export function percent(chart: Calculator["chart"], reps: number, rpe: number) {
  const value = chart[`${reps}|${rpe}`];
  if (!value) throw new Error("Combinazione fuori tabella");
  return value;
}
export function usesRpeTable(expr: Expr): boolean {
  if (expr.kind === "call")
    return expr.name === "pct" || expr.args.some(usesRpeTable);
  if (expr.kind === "binary")
    return usesRpeTable(expr.left) || usesRpeTable(expr.right);
  return false;
}
export function evaluate(
  expr: Expr,
  variables: Record<string, number | undefined>,
  chart: Calculator["chart"],
): number {
  let result: number;
  if (expr.kind === "number") return expr.value;
  if (expr.kind === "variable") {
    const v = variables[expr.name];
    if (v === undefined) throw new Error(`Dato mancante: ${expr.name}`);
    if (!Number.isFinite(v)) throw new Error("Numero non valido");
    return v;
  }
  if (expr.kind === "binary") {
    const a = evaluate(expr.left, variables, chart),
      b = evaluate(expr.right, variables, chart);
    switch (expr.op) {
      case "+":
        result = a + b;
        break;
      case "-":
        result = a - b;
        break;
      case "*":
        result = a * b;
        break;
      case "/":
        result = a / b;
        break;
      case "^":
        result = a ** b;
        break;
      case "<":
        return +(a < b);
      case ">":
        return +(a > b);
      case "<=":
        return +(a <= b);
      case ">=":
        return +(a >= b);
      case "==":
        return +(a === b);
      default:
        return +(a !== b);
    }
  } else {
    if (expr.name === "if")
      return evaluate(
        expr.args[evaluate(expr.args[0], variables, chart) ? 1 : 2],
        variables,
        chart,
      );
    const v = expr.args.map((a) => evaluate(a, variables, chart));
    switch (expr.name) {
      case "pct":
        return percent(chart, v[0], v[1]);
      case "min":
        result = Math.min(...v);
        break;
      case "max":
        result = Math.max(...v);
        break;
      case "abs":
        result = Math.abs(v[0]);
        break;
      case "floor":
        result = Math.floor(v[0]);
        break;
      case "ceil":
        result = Math.ceil(v[0]);
        break;
      default: {
        if (v[1] !== undefined && !Number.isInteger(v[1]))
          throw new Error("Decimali di arrotondamento non validi");
        const scale = 10 ** (v[1] ?? 0);
        result = (Math.sign(v[0]) * Math.round(Math.abs(v[0]) * scale)) / scale;
      }
    }
  }
  if (!Number.isFinite(result)) throw new Error("Risultato non valido.");
  return result;
}
export function compileExpression(
  expr: Expr,
  variables: Record<string, string>,
  lookup: (reps: string, rpe: string) => string,
): string {
  if (expr.kind === "number") return String(expr.value);
  if (expr.kind === "variable") return variables[expr.name] ?? "NA()";
  if (expr.kind === "binary")
    return `(${compileExpression(expr.left, variables, lookup)}${expr.op === "==" ? "=" : expr.op === "!=" ? "<>" : expr.op}${compileExpression(expr.right, variables, lookup)})`;
  const args = expr.args.map((a) => compileExpression(a, variables, lookup));
  if (expr.name === "pct") return lookup(args[0], args[1]);
  if (expr.name === "floor") return `INT(${args[0]})`;
  if (expr.name === "ceil") return `(-INT(-(${args[0]})))`;
  if (expr.name === "round") {
    if (args.length === 1) return `ROUND(${args[0]},0)`;
    return `IF(${args[1]}=INT(${args[1]}),ROUND(${args.join(",")}),NA())`;
  }
  return `${expr.name.toUpperCase()}(${args.join(",")})`;
}
export function matchIntensity(
  text: string,
  config: Calculator,
): Match | undefined {
  for (const rule of config.rules) {
    let match: RegExpExecArray | null;
    try {
      match = new RegExp(`^(?:${rule.pattern})$`, "iu").exec(text.trim());
    } catch {
      throw new Error(`Regex non valida: ${rule.name}`);
    }
    if (!match || match[0] !== text.trim()) continue;
    const captures: Record<string, number> = {};
    for (const [key, value] of Object.entries(match.groups ?? {}))
      if (value !== undefined) {
        if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value))
          throw new Error(`Gruppo non numerico: ${key}`);
        if (
          [
            "reps",
            "sets",
            "max1rm",
            "e1rm",
            "top_weight",
            "top_reps",
            "top_rpe",
          ].includes(key)
        )
          throw new Error(`Nome riservato: ${key}`);
        captures[key] = Number(value.replace(",", "."));
        if (!Number.isFinite(captures[key]))
          throw new Error(`Numero non valido: ${key}`);
      }
    return { rule, captures };
  }
}
export const exerciseReference = (row: ProgramRow) =>
  row.calculation?.exercise_id ?? row.exercise_id;

const classificationLifts = new Map<string, string>([
  ["classification:squat", clientLifts[0].id],
  ["classification:panca", clientLifts[1].id],
  ["classification:stacco", clientLifts[2].id],
]);

export function resolveMaximumId(
  row: ProgramRow,
  snapshot?: CalculationSnapshot,
) {
  const selected =
    row.calculation?.maximum_id ??
    classificationLifts.get(row.classification_id ?? "");
  if (selected) return selected;
  const id = exerciseReference(row);
  if (!id) return;
  if (snapshot?.maxima.some((m) => m.exercise_id === id)) return id;
  const refs = snapshot?.config.maximumReferences;
  return refs && Object.hasOwn(refs, id) ? refs[id] : id;
}

export function resolveMaximum(
  row: ProgramRow,
  snapshot?: CalculationSnapshot,
) {
  const id = resolveMaximumId(row, snapshot);
  return snapshot?.maxima.find((m) => m.exercise_id === id);
}
const format = (n: number) =>
  n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
export function relativePercent(text: string): number | undefined {
  const match = /^-\s*(\d+(?:[.,]\d+)?)\s*%$/.exec(text.trim());
  if (!match) return;
  const value = Number(match[1].replace(",", "."));
  return value > 0 && value < 100 ? value : undefined;
}
export function loadStep(row: ProgramRow, snapshot?: CalculationSnapshot) {
  const exercise = exerciseReference(row);
  return (
    snapshot?.maxima.find((m) => m.exercise_id === exercise)?.step ??
    snapshot?.config.steps?.[exercise ?? ""] ??
    2.5
  );
}
export function relativeLoad(source: number, percent: number, step: number) {
  const kg = Math.round((source * (1 - percent / 100)) / step) * step;
  if (!Number.isFinite(kg) || kg <= 0)
    throw new Error("Nessun carico positivo disponibile con questo passo");
  return kg;
}
// A source that already depends on the target would close a cycle.
export function dependentRows(rows: ProgramRow[], targetId: string) {
  const dependents = new Map<string, string[]>();
  for (const row of rows) {
    const source = row.calculation?.reference_row_id;
    if (!source || relativePercent(row.intensity) === undefined) continue;
    const list = dependents.get(source);
    if (list) list.push(row.id);
    else dependents.set(source, [row.id]);
  }
  const blocked = new Set([targetId]);
  for (const id of blocked)
    for (const child of dependents.get(id) ?? []) blocked.add(child);
  return blocked;
}

function programRows(program: Program) {
  return program.weeks.flatMap((w) => w.sessions.flatMap((s) => s.rows));
}
export function calculateRow(
  row: ProgramRow,
  session: ProgramSession,
  snapshot: CalculationSnapshot | undefined,
): Calculation {
  if (relativePercent(row.intensity) !== undefined) {
    // Callers may pass a draft row which is not yet in the session.
    const rows = session.rows.filter((r) => r.id !== row.id).concat(row);
    return calculateSession({ ...session, rows }, snapshot)[row.id];
  }
  return calculateIndependentRow(row, snapshot);
}
function calculateIndependentRow(
  row: ProgramRow,
  snapshot?: CalculationSnapshot,
): Calculation {
  const result: Calculation = { text: "" };
  try {
    // Reserve incomplete/invalid relative notation too: custom rules must not
    // accidentally turn a negative percentage into an unrelated load.
    if (/^-\s*[\d.,]*\s*%?$/.test(row.intensity.trim()))
      return { text: "Testo libero" };
    const config = snapshot?.config ?? defaultCalculator();
    const matched = matchIntensity(row.intensity, config);
    if (!matched) return { text: row.intensity.trim() ? "Testo libero" : "" };
    result.match = matched;
    result.rule = matched.rule.name;
    result.requiresMaximum = [
      matched.rule.load,
      matched.rule.cap,
      matched.rule.low,
      matched.rule.high,
    ].some((formula) => /\bmax1rm\b/.test(formula));
    const max = resolveMaximum(row, snapshot);
    const variables: Record<string, number | undefined> = {
      ...matched.captures,
      reps: row.reps ?? undefined,
      sets: row.sets ?? undefined,
      // Only report a source when the formula actually reads max1rm.
      get max1rm() {
        result.maximumId = max?.exercise_id;
        return max?.kg;
      },
    };
    result.base = max?.kg;
    const resolve = (formula: string) => {
      if (usesRemovedVariables(formula))
        throw new Error("Le variabili e1RM/top set non sono più supportate.");
      return evaluate(parseExpression(formula), variables, config.chart);
    };
    const rule = matched.rule;
    const load = rule.load.trim() ? resolve(rule.load) : undefined;
    const cap = rule.cap.trim() ? resolve(rule.cap) : undefined;
    const low = rule.low.trim() ? resolve(rule.low) : undefined;
    const high = rule.high.trim() ? resolve(rule.high) : undefined;
    if (
      [load, cap, low, high].some((v) => v !== undefined && v <= 0) ||
      (low === undefined) !== (high === undefined) ||
      (low !== undefined && high !== undefined && low > high)
    )
      throw new Error("Carico o intervallo non valido");
    const step = loadStep(row, snapshot);
    const roundLoad = (value: number) => {
      let rounded = Math.round(value / step) * step;
      if (cap !== undefined)
        rounded = Math.min(rounded, Math.floor(cap / step) * step);
      if (!Number.isFinite(rounded) || rounded <= 0)
        throw new Error("Nessun carico positivo disponibile con questo passo");
      return rounded;
    };
    const kg = load === undefined ? undefined : roundLoad(load);
    const suggestedRange =
      load !== undefined && usesRpeTable(parseExpression(rule.load))
        ? { low: roundLoad(load * 0.975), high: roundLoad(load * 1.025) }
        : undefined;
    Object.assign(result, {
      kg,
      suggestedRange,
      low,
      high,
      outside:
        load !== undefined &&
        low !== undefined &&
        high !== undefined &&
        (load < low || load > high),
    });
    result.text = [
      low !== undefined ? `${format(low)}–${format(high!)} kg` : null,
      suggestedRange
        ? `${format(suggestedRange.low)}–${format(suggestedRange.high)} kg${low !== undefined ? " stimati" : ""}`
        : kg !== undefined
          ? `${format(kg)} kg${low !== undefined ? " stimati" : ""}`
          : null,
    ]
      .filter(Boolean)
      .join(" · ");
    if (result.outside) result.text += " · Fuori intervallo";
    if (!result.text) throw new Error("La regola non restituisce un carico");
  } catch (e) {
    result.error = (e as Error).message;
    result.text = result.error;
  }
  return result;
}
export function calculateSession(
  session: ProgramSession,
  snapshot?: CalculationSnapshot,
) {
  return calculateRows(session.rows, snapshot);
}
function calculateRows(input: ProgramRow[], snapshot?: CalculationSnapshot) {
  const result: Record<string, Calculation> = Object.create(null);
  const rows = new Map(input.map((row) => [row.id, row]));
  for (const start of input) {
    if (result[start.id]) continue;
    const path: ProgramRow[] = [];
    const visiting = new Set<string>();
    let row: ProgramRow | undefined = start;
    while (row && !result[row.id]) {
      if (visiting.has(row.id)) {
        for (const item of path)
          result[item.id] = {
            text: "Riferimento circolare",
            error: "Riferimento circolare",
          };
        break;
      }
      const percent = relativePercent(row.intensity);
      if (percent === undefined) {
        result[row.id] = calculateIndependentRow(row, snapshot);
        break;
      }
      visiting.add(row.id);
      path.push(row);
      row = rows.get(row.calculation?.reference_row_id ?? "");
    }
    for (const item of path.reverse()) {
      if (result[item.id]) continue;
      const percent = relativePercent(item.intensity)!;
      const sourceId = item.calculation?.reference_row_id;
      const maximumId = item.calculation?.reference_maximum_id;
      const relative = {
        percent,
        sourceId,
        ...(maximumId ? { maximumId } : {}),
      };
      const source = maximumId
        ? snapshot?.maxima.find((max) => max.exercise_id === maximumId)
        : sourceId
          ? result[sourceId]
          : undefined;
      try {
        if (maximumId === undefined) {
          if (sourceId === undefined) throw new Error("Scegli riferimento");
          if (!sourceId || !rows.has(sourceId))
            throw new Error("Riferimento mancante");
        }
        if (
          !source ||
          ("error" in source && source.error) ||
          source.kg === undefined
        )
          throw new Error("Carico di riferimento non disponibile");
        const kg = relativeLoad(source.kg, percent, loadStep(item, snapshot));
        result[item.id] = {
          text: `${format(kg)} kg`,
          kg,
          base: source.kg,
          relative,
        };
      } catch (error) {
        const message = (error as Error).message;
        result[item.id] = { text: message, error: message, relative };
      }
    }
  }
  return result;
}
export function calculateProgram(program: Program) {
  return calculateRows(programRows(program), program.calculation);
}

// Structural validation deliberately allows unfinished regex/formulas to be saved.
export const usesRemovedVariables = (formula: string) =>
  /\b(?:e1rm|top_weight|top_reps|top_rpe)\b/i.test(formula);
export const isRemovedRule = (rule: IntensityRule) =>
  /^(?:rpe|percent)-e1rm(?:-cap|-range)?$/.test(rule.id) ||
  [rule.load, rule.low, rule.high, rule.cap].some(usesRemovedVariables) ||
  /\(\?<(?:e1rm|top_weight|top_reps|top_rpe)>/i.test(rule.pattern);
export function validateCalculator(value: Calculator, legacy = false) {
  if (
    !value ||
    !Array.isArray(value.rules) ||
    value.rules.length > 100 ||
    !value.chart ||
    typeof value.chart !== "object" ||
    Array.isArray(value.chart) ||
    Object.keys(value.chart).length > 5000
  )
    throw new Error("Configurazione calcolatore non valida");
  if (
    value.steps &&
    (typeof value.steps !== "object" ||
      Array.isArray(value.steps) ||
      Object.keys(value.steps).length > 2000 ||
      Object.entries(value.steps).some(
        ([id, step]) =>
          !id ||
          id.length > 100 ||
          typeof step !== "number" ||
          !Number.isFinite(step) ||
          step <= 0,
      ))
  )
    throw new Error("Passi di carico non validi");
  const references = value.maximumReferences;
  if (
    references !== undefined &&
    (!references ||
      typeof references !== "object" ||
      Array.isArray(references) ||
      Object.entries(references).some(
        ([id, lift]) => !id.trim() || id.length > 100 || !isClientLift(lift),
      ))
  )
    throw new Error("Massimale di riferimento non valido");
  const ids = new Set<string>();
  for (const r of value.rules) {
    if (
      !r ||
      typeof r.id !== "string" ||
      !r.id ||
      r.id.length > 100 ||
      ids.has(r.id)
    )
      throw new Error("Regola non valida");
    ids.add(r.id);
    for (const key of [
      "name",
      "pattern",
      "load",
      "low",
      "high",
      "cap",
      "example",
    ] as const)
      if (
        typeof r[key] !== "string" ||
        r[key].length > (key === "name" ? 150 : 5106)
      )
        throw new Error("Regola non valida");
  }
  if (!legacy && value.rules.some(isRemovedRule))
    throw new Error(
      "Le regole e1RM/top set non sono più supportate: usa max1rm.",
    );
  for (const [key, p] of Object.entries(value.chart)) {
    const [reps, rpe] = key.split("|").map(Number);
    if (
      !/^\d+\|\d+(?:\.\d+)?$/.test(key) ||
      !Number.isSafeInteger(reps) ||
      reps < 1 ||
      rpe < 0 ||
      rpe > 10 ||
      typeof p !== "number" ||
      !Number.isFinite(p) ||
      p <= 0 ||
      p > 1
    )
      throw new Error("Tabella RPE non valida");
  }
}
export function validateClient(c: Client) {
  if (
    !c ||
    typeof c.id !== "string" ||
    !c.id ||
    c.id.length > 100 ||
    typeof c.name !== "string" ||
    !c.name.trim() ||
    c.name.length > 150 ||
    typeof c.email !== "string" ||
    c.email.length > 254 ||
    (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) ||
    typeof c.archived !== "boolean" ||
    !Array.isArray(c.maxima) ||
    c.maxima.length > 2000
  )
    throw new Error("Cliente non valido");
  validateMaxima(c.maxima);
}
export function validateMaxima(maxima: MaxRecord[]) {
  const ids = new Set<string>();
  for (const m of maxima) {
    if (
      !m ||
      typeof m.exercise_id !== "string" ||
      !m.exercise_id ||
      m.exercise_id.length > 100 ||
      ids.has(m.exercise_id) ||
      !Number.isFinite(m.kg) ||
      m.kg <= 0 ||
      !Number.isFinite(m.step) ||
      m.step <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(m.date) ||
      new Date(m.date).toISOString().slice(0, 10) !== m.date
    )
      throw new Error("Massimale non valido");
    ids.add(m.exercise_id);
  }
}
export function validateProgramCalculation(p: Program, legacy = false) {
  if (
    p.client_id != null &&
    (typeof p.client_id !== "string" ||
      !p.client_id ||
      p.client_id.length > 100)
  )
    throw new Error("Cliente non valido");
  if (p.calculation) {
    validateCalculator(p.calculation.config, legacy);
    if (
      !Array.isArray(p.calculation.maxima) ||
      p.calculation.maxima.length > 2000 ||
      typeof p.calculation.client_name !== "string" ||
      p.calculation.client_name.length > 150 ||
      !Number.isFinite(Date.parse(p.calculation.captured_at))
    )
      throw new Error("Dati di calcolo non validi");
    validateMaxima(p.calculation.maxima);
  }
  const rows = programRows(p);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const checked = new Set<string>();
  for (const r of rows) {
    const c = r.calculation;
    if (!c) continue;
    if (
      c.maximum_id !== undefined &&
      (typeof c.maximum_id !== "string" ||
        !c.maximum_id.trim() ||
        c.maximum_id.length > 100)
    )
      throw new IntensityReferenceError("Massimale della riga non valido");
    if (
      c.reference_maximum_id !== undefined &&
      (typeof c.reference_maximum_id !== "string" ||
        !c.reference_maximum_id ||
        c.reference_maximum_id.length > 100 ||
        "reference_row_id" in c)
    )
      throw new IntensityReferenceError("Massimale di riferimento non valido");
    if (c.reference_row_id != null) {
      if (
        typeof c.reference_row_id !== "string" ||
        !c.reference_row_id ||
        c.reference_row_id.length > 100 ||
        !byId.has(c.reference_row_id)
      )
        throw new IntensityReferenceError(
          "Riferimento di carico non valido per questo programma",
        );
      if (!checked.has(r.id)) {
        const path = new Set<string>([r.id]);
        let id: string | null | undefined = c.reference_row_id;
        while (id && !checked.has(id)) {
          if (path.has(id))
            throw new IntensityReferenceError("Riferimento circolare");
          path.add(id);
          const source = byId.get(id);
          if (!source || relativePercent(source.intensity) === undefined) break;
          id = source.calculation?.reference_row_id;
        }
        for (const item of path) checked.add(item);
      }
    }
    if (
      c.exercise_id != null &&
      (typeof c.exercise_id !== "string" ||
        !c.exercise_id ||
        c.exercise_id.length > 100)
    )
      throw new Error("Esercizio di riferimento non valido");
    if ("top_set" in c) {
      if (!legacy)
        throw new Error("Il riferimento top set non è più supportato.");
      const link = c.top_set as { row_id: string; set: number } | null;
      if (
        link &&
        (typeof link.row_id !== "string" ||
          !link.row_id ||
          link.row_id.length > 100 ||
          !Number.isSafeInteger(link.set) ||
          link.set < 1)
      )
        throw new Error("Riferimento top set non valido");
    }
  }
}
export function programFingerprint(program: Program) {
  return JSON.stringify({
    ...(program.start_date ? { start_date: program.start_date } : {}),
    client_id: program.client_id ?? null,
    calculation: program.calculation ?? null,
    weeks: program.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => ({
        ...s,
        rows: s.rows.map(
          ({
            execution,
            role_tag,
            classification_color,
            classification_group_name,
            ...row
          }) => row,
        ),
      })),
    })),
  });
}
