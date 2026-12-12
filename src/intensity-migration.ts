import {
  defaultCalculator,
  isRemovedRule,
  type Calculator,
} from "./intensity.ts";
import type { Program } from "./model.ts";

export type IntensityConversionReport = {
  clearedIntensities: number;
  removedRules: number;
};
export type IntensityConversionInput = {
  programs: Program[];
  calculator?: Calculator;
};
export type IntensityConversion = IntensityConversionInput & {
  report: IntensityConversionReport;
};

const number = "\\d+(?:[.,]\\d+)?";
const oldStandard = new RegExp(
  `^(?:(?:@|RPE\\s*)${number}|${number}\\s*%)\\s+(?:e1rm|1erm)(?:\\s+cap\\s+${number}\\s*kg|\\s+${number}\\s*[-–]\\s*${number}\\s*kg)?$`,
  "iu",
);

// Runs in the interruptible intensity worker: old user regexes may be expensive.
export function convertIntensity(
  input: IntensityConversionInput,
): IntensityConversion {
  const next = structuredClone(input);
  const report = { clearedIntensities: 0, removedRules: 0 };
  const cleanConfig = (config: Calculator) => {
    const rules = config.rules.filter((rule) => !isRemovedRule(rule));
    report.removedRules += config.rules.length - rules.length;
    return { ...config, rules };
  };
  for (const program of next.programs) {
    const config = program.calculation?.config ?? defaultCalculator();
    const patterns = config.rules.map((rule) => {
      try {
        return { rule, regex: new RegExp(`^(?:${rule.pattern})$`, "iu") };
      } catch {
        return { rule, regex: null };
      }
    });
    for (const week of program.weeks)
      for (const session of week.sessions)
        for (const row of session.rows) {
          const text = row.intensity.trim();
          const match = patterns.find(
            ({ regex }) => regex?.exec(text)?.[0] === text,
          );
          if (oldStandard.test(text) || (match && isRemovedRule(match.rule))) {
            row.intensity = "";
            report.clearedIntensities++;
          }
          if (row.calculation && "top_set" in row.calculation)
            delete row.calculation.top_set;
        }
    if (program.calculation)
      program.calculation.config = cleanConfig(program.calculation.config);
  }
  if (next.calculator) next.calculator = cleanConfig(next.calculator);
  return { ...next, report };
}
