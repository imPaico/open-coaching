import ExcelJS from "exceljs";
import { defaultCalculator, type Calculation } from "./intensity.ts";
import { suggestionFormula } from "./intensity-sheet.ts";
import {
  prepareProgramSheets,
  prescriptionText,
  textHeight,
} from "./program-sheet.ts";
import type { Program, ProgramRow } from "./model.ts";

const green = "FF23634B",
  charcoal = "FF424744",
  sage = "FFEDF4EF",
  white = "FFFFFFFF";
const border = { style: "thin" as const, color: { argb: "FFB3BAB5" } };

export async function buildProgramWorkbook(
  program: Program,
  counts: Record<string, number>,
  calculations: Record<string, Calculation>,
) {
  const prepared = prepareProgramSheets(program, counts);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Open Coaching";
  workbook.calcProperties.fullCalcOnLoad = true;
  // Visible weeks first, so Excel opens on the program.
  const weeks = prepared.weeks.map((week) =>
    workbook.addWorksheet(week.title, { views: [{ showGridLines: false }] }),
  );
  const technical = workbook.addWorksheet("_Calcoli", { state: "hidden" });
  Object.entries(
    program.calculation?.config.chart ?? defaultCalculator().chart,
  ).forEach(([key, value], index) => {
    technical.getCell(index + 1, 1).value = key;
    technical.getCell(index + 1, 2).value = value;
  });
  function suggestion(row: ProgramRow, central = false): ExcelJS.CellValue {
    const index = prepared.references.get(row.id)! + 1;
    const reference = prepared.references.get(
      row.calculation?.reference_row_id ?? "",
    );
    const result = calculations[row.id];
    const value = suggestionFormula(
      row,
      result,
      `'_Calcoli'!$D$${index}`,
      `'_Calcoli'!$E$${index}`,
      "'_Calcoli'",
      {
        central,
        referenceCell:
          reference === undefined
            ? undefined
            : `'_Calcoli'!$F$${reference + 1}`,
      },
    );
    if (typeof value === "string") return value;
    const cached = result?.error
      ? result.relative
        ? "Carico di riferimento non disponibile"
        : "Dati mancanti o combinazione fuori tabella"
      : central
        ? (result?.kg ?? "Carico di riferimento non disponibile")
        : result?.low !== undefined || result?.suggestedRange
          ? result.text
          : (result?.kg ?? "");
    return { formula: value.formula, result: cached };
  }
  prepared.technical.forEach(({ row, maximum, step }, index) => {
    technical.getCell(index + 1, 3).value = row.id;
    technical.getCell(index + 1, 4).value = maximum ?? null;
    technical.getCell(index + 1, 5).value = step;
    technical.getCell(index + 1, 6).value = suggestion(row, true);
  });
  for (const [wi, week] of prepared.weeks.entries()) {
    const sheet = weeks[wi];
    sheet.properties.defaultRowHeight = 31.5;
    [60, 5, 21, ...Array.from({ length: week.columns - 3 }, () => 15)].forEach(
      (width, index) => {
        sheet.getColumn(index + 1).width = width;
      },
    );
    function area(
      r: number,
      last: number,
      c: number,
      end: number,
      background: string,
      light = false,
      bold = false,
      outlined = true,
    ) {
      for (let y = r; y <= last; y++)
        for (let x = c; x <= end; x++) {
          const cell = sheet.getCell(y, x);
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: background },
          };
          cell.font = {
            name: "Arial",
            size: 11,
            bold,
            color: { argb: light ? white : charcoal },
          };
          cell.alignment = { vertical: "middle", wrapText: true };
          if (outlined)
            cell.border = {
              top: border,
              bottom: border,
              left: border,
              right: border,
            };
        }
    }
    for (const session of week.sessions) {
      sheet.getCell(session.start + 1, 1).value = session.name;
      area(
        session.start + 1,
        session.start + 1,
        1,
        1,
        sage,
        false,
        true,
        false,
      );
      sheet.getRow(session.start + 1).height =
        textHeight(session.name, 50) * 0.75;
    }
    for (const { row, start, count, detailRows } of week.blocks) {
      const r = start + 1,
        end = count + 3;
      sheet.getCell(r, 1).value = row.exercise_name || "Esercizio";
      area(r, r, 1, 1, green, true, true);
      sheet.getRow(r).height = Math.min(
        409,
        textHeight(row.exercise_name, 50) * 0.75,
      );
      area(r + 1, r + detailRows + 1, 1, 1, sage);
      sheet.mergeCells(r + 1, 1, r + detailRows, 1);
      const text = prescriptionText(row, count);
      const color = /^#[0-9a-f]{6}$/i.test(row.classification_color ?? "")
        ? `FF${row.classification_color!.slice(1).toUpperCase()}`
        : charcoal;
      sheet.getCell(r + 1, 1).value = row.classification_name
        ? {
            richText: [
              {
                text: row.classification_name,
                font: { bold: true, color: { argb: color } },
              },
              {
                text: text.slice(row.classification_name.length),
                font: { color: { argb: charcoal } },
              },
            ],
          }
        : text;
      const rowHeight = Math.min(
        409,
        Math.max(31.5, (textHeight(text, 50) * 0.75) / detailRows),
      );
      for (let y = r + 1; y <= r + detailRows; y++)
        sheet.getRow(y).height = rowHeight;
      sheet.getCell(r + detailRows + 1, 1).value = "Feedback";
      sheet.getCell(r, 3).value = "Serie";
      ["Carico suggerito", "Carico eseguito", "Ripetizioni", "RPE"].forEach(
        (label, i) => {
          sheet.getCell(r + 1 + i, 3).value = label;
        },
      );
      area(r, r + 4, 3, end, white);
      area(r, r, 3, end, charcoal, true, true);
      area(r + 1, r + 4, 3, 3, charcoal, true, true);
      // Every set uses the same formula and absolute references.
      const suggestedLoad = suggestion(row);
      for (let i = 1; i <= count; i++) {
        sheet.getCell(r, i + 3).value = String(i);
        const cell = sheet.getCell(r + 1, i + 3);
        cell.value = suggestedLoad;
        cell.numFmt = '0.0#" kg"';
        for (let y = r + 2; y <= r + 4; y++)
          sheet.getCell(y, i + 3).protection = { locked: false };
      }
      area(r + detailRows + 1, r + detailRows + 1, 3, end, white);
      sheet.mergeCells(r + detailRows + 1, 3, r + detailRows + 1, end);
      for (let x = 3; x <= end; x++)
        sheet.getCell(r + detailRows + 1, x).protection = { locked: false };
    }
    // No password: this prevents accidental edits, not access to the prescription.
    await sheet.protect("", {
      selectLockedCells: true,
      selectUnlockedCells: true,
    });
  }
  await technical.protect("", {});
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export function workbookFilename(name: string, date = new Date()) {
  const safe =
    name
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, 100)
      .replace(/[\uD800-\uDBFF]$/, "") || "programma";
  const timestamp =
    [
      date.getFullYear(),
      ...[date.getMonth() + 1, date.getDate()].map((n) =>
        String(n).padStart(2, "0"),
      ),
    ].join("-") +
    "_" +
    [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
  return `${safe}_${timestamp}.xlsx`;
}
