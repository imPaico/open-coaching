import {
  compileExpression,
  parseExpression,
  usesRemovedVariables,
  usesRpeTable,
  type Calculation,
} from "./intensity.ts";
import type { ProgramRow } from "./model.ts";
export function suggestionFormula(
  row: ProgramRow,
  result: Calculation | undefined,
  maxCell: string,
  stepCell: string,
  table: string,
  options: {
    central?: boolean;
    referenceCell?: string;
  } = {},
): string | { formula: string } {
  // ExcelJS stores formulas in OOXML syntax, without a leading "=".
  const asText = (value: string) => `((${value})&"")`;
  if (result?.relative) {
    const source = result.relative.maximumId
      ? result.base === undefined
        ? undefined
        : String(result.base)
      : options.referenceCell;
    if (
      source === undefined ||
      result.error === "Riferimento mancante" ||
      result.error === "Scegli riferimento"
    )
      return result.error ?? "Riferimento mancante";
    const rounded = `(ROUND((${source}*(1-${result.relative.percent}/100))/${stepCell},0)*${stepCell})`;
    return {
      formula: `IFERROR(IF(AND(ISNUMBER(${source}),${source}>0),IF(${rounded}>0,${rounded},"Nessun carico positivo disponibile con questo passo"),"Carico di riferimento non disponibile"),"Carico di riferimento non disponibile")`,
    };
  }
  const match = result?.match;
  if (!match)
    return result?.error ?? (row.intensity.trim() ? "Testo libero" : "");
  try {
    const lookup = (reps: string, rpe: string) =>
      `INDEX(${table}!$B$1:$B$5000,MATCH((${reps})&"|"&SUBSTITUTE(${asText(rpe)},",","."),${table}!$A$1:$A$5000,0))`;
    const vars: Record<string, string> = Object.fromEntries(
      Object.entries(match.captures).map(([k, v]) => [k, String(v)]),
    );
    vars.reps = row.reps === null ? "NA()" : String(row.reps);
    vars.sets = row.sets === null ? "NA()" : String(row.sets);
    vars.max1rm = `IF(AND(ISNUMBER(${maxCell}),${maxCell}>0),${maxCell},NA())`;
    const rule = match.rule;
    const expr = (s: string) => {
      if (usesRemovedVariables(s))
        throw new Error("Le variabili e1RM/top set non sono più supportate.");
      return compileExpression(parseExpression(s), vars, lookup);
    };
    const load = rule.load.trim() ? expr(rule.load) : undefined,
      low = rule.low.trim() ? expr(rule.low) : undefined,
      high = rule.high.trim() ? expr(rule.high) : undefined,
      cap = rule.cap.trim() ? expr(rule.cap) : undefined;
    if ((low === undefined) !== (high === undefined) || (!load && !low))
      throw new Error("La regola non restituisce un carico");
    const roundLoad = (value: string) => {
      const rounded = `(ROUND((${value})/${stepCell},0)*${stepCell})`;
      return cap
        ? `MIN(${rounded},INT((${cap})/${stepCell})*${stepCell})`
        : rounded;
    };
    const rounded = load ? roundLoad(load) : undefined;
    const suggestedRange =
      load && usesRpeTable(parseExpression(rule.load))
        ? [roundLoad(`(${load})*0.975`), roundLoad(`(${load})*1.025`)]
        : undefined;
    const checks = [
      ...([load, low, high, cap].filter(Boolean) as string[]).map(
        (v) => `(${v})>0`,
      ),
      ...(low && high ? [`(${low})<=(${high})`] : []),
      ...(rounded ? [`(${rounded})>0`] : []),
      ...(suggestedRange?.map((v) => `(${v})>0`) ?? []),
    ];
    const numberText = (s: string) =>
      `SUBSTITUTE(${asText(`ROUND(${s},8)`)},".",",")`;
    const suggested = suggestedRange
      ? `${numberText(suggestedRange[0])}&"–"&${numberText(suggestedRange[1])}`
      : rounded
        ? numberText(rounded)
        : undefined;
    let output = suggestedRange ? `${suggested}&" kg"` : (rounded ?? '""');
    if (low && high)
      output = `${numberText(low)}&"–"&${numberText(high)}&" kg"${suggested ? `&" · "&${suggested}&" kg stimati"&IF(OR((${load})<(${low}),(${load})>(${high}))," · Fuori intervallo","")` : ""}`;
    if (options.central)
      output = rounded ?? '"Carico di riferimento non disponibile"';
    return {
      formula: `IFERROR(IF(AND(${checks.join(",")}),${output},"Carico o intervallo non valido"),"Dati mancanti o combinazione fuori tabella")`,
    };
  } catch (e) {
    return (e as Error).message;
  }
}
