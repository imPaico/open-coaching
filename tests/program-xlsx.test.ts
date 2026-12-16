import { googleLayout } from "../src/google-program-layout.ts";
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildProgramWorkbook, workbookFilename } from "../src/program-xlsx.ts";
import { exportRows, prepareProgramSheets } from "../src/program-sheet.ts";
import { newProgram, newRow } from "../src/programs.ts";
import { calculateProgram, defaultCalculator } from "../src/intensity.ts";
import type { Program } from "../src/model.ts";
import { clientLifts } from "../src/client-lifts.ts";

export function workbookFixture(): Program {
  return {
    ...newProgram("Forza", null, "client"),
    start_date: "2026-10-26",
    calculation: {
      config: defaultCalculator(),
      maxima: [
        { exercise_id: "squat", kg: 100, step: 2.5, date: "2026-10-20" },
      ],
      client_name: "Cliente test",
      captured_at: "2026-10-20T10:00:00Z",
    },
    weeks: [
      {
        id: "week",
        name: "Settimana 1",
        sessions: [
          {
            id: "session",
            name: "Lower",
            day_index: 0,
            rows: [
              {
                ...newRow(),
                id: "squat-row",
                exercise_id: "squat",
                exercise_name: "Back Squat",
                sets: 3,
                reps: 8,
                intensity: "@8",
                classification_name: "Squat",
                classification_color: "#23634B",
                role_tag: { id: "secondary", name: "Secondario", number: 2 },
                notes: '=IMPORTXML("example")',
                execution: {
                  sets: [
                    {
                      weight: 999,
                      reps: 99,
                      rpe: 10,
                      manual: { weight: true },
                    },
                  ],
                  comment: "Privato",
                  countManual: true,
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

async function read(
  program = workbookFixture(),
  counts: Record<string, number> = {},
) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    (await buildProgramWorkbook(
      program,
      counts,
      calculateProgram(program),
    )) as never,
  );
  return workbook;
}

test("XLSX usa il massimale associato e il passo della variante nelle formule e nei risultati", async () => {
  const program = workbookFixture();
  const calc = program.calculation!;
  const press = "fedb:Bench_Press_-_Powerlifting";
  const bench = clientLifts[1].id;
  calc.config.maximumReferences = { [press]: bench };
  calc.config.steps = { [press]: 2.5 };
  calc.maxima[0] = { ...calc.maxima[0], exercise_id: bench, step: 5 };
  const row = program.weeks[0].sessions[0].rows[0];
  Object.assign(row, {
    exercise_id: press,
    exercise_name: "Bench Press - Powerlifting",
    reps: 5,
  });
  const book = await read(program);
  const cells = book.getWorksheet("_Calcoli")!;
  assert.equal(cells.getCell("D1").value, 100);
  assert.equal(cells.getCell("E1").value, 2.5);
  const load = book.worksheets[0].getCell("D4");
  assert.match(load.formula, /'_Calcoli'!\$D\$1/);
  assert.equal(load.result, "80–82,5 kg");
  row.intensity = "80%";
  calc.maxima.push({ ...calc.maxima[0], exercise_id: press, kg: 90, step: 1 });
  const specific = await read(program);
  assert.equal(specific.getWorksheet("_Calcoli")!.getCell("D1").value, 90);
  assert.equal(specific.worksheets[0].getCell("D4").result, 72);
});

test("XLSX contiene prescrizione, classificazione e tag; campi cliente vuoti e sbloccati", async () => {
  const program = workbookFixture(),
    before = JSON.stringify(program);
  const book = await read(program),
    sheet = book.worksheets[0];
  assert.equal(sheet.name, "Settimana 1");
  assert.match(sheet.getCell("A1").text, /26\/10\/2026.*Lower/);
  assert.equal(sheet.getCell("A3").text, "Back Squat");
  assert.match(
    sheet.getCell("A4").text,
    /Squat\n2 · Secondario\nSets: 3\nReps: 8/,
  );
  assert.match(sheet.getCell("A4").text, /=IMPORTXML/);
  assert.equal(sheet.getCell("A4").formula, undefined);
  assert.equal(
    (sheet.getCell("A4").value as ExcelJS.CellRichTextValue).richText[0].font
      ?.color?.argb,
    "FF23634B",
  );
  assert.equal(sheet.getCell("A7").master.address, "A4");
  assert.equal(sheet.getCell("F8").master.address, "C8");
  assert.equal(sheet.getCell("D4").result, "72,5–75 kg");
  assert.equal(sheet.getCell("F4").formula, sheet.getCell("D4").formula);
  assert.equal(sheet.getCell("F4").result, sheet.getCell("D4").result);
  assert.notEqual(sheet.getCell("D4").protection?.locked, false);
  for (const address of ["D5", "F5", "D6", "D7", "C8", "F8"]) {
    assert.equal(sheet.getCell(address).value, null);
    assert.equal(sheet.getCell(address).protection.locked, false);
  }
  assert.equal((sheet.model as any).sheetProtection.sheet, true);
  assert.equal(book.getWorksheet("_Calcoli")!.state, "hidden");
  assert.equal(book.getWorksheet("_Calcoli")!.getCell("D1").value, 100);
  assert.equal(book.getWorksheet("_Calcoli")!.getCell("F1").result, 75);
  assert.doesNotMatch(
    JSON.stringify(book.model),
    /Privato|coach_comment|count_manual|999/,
  );
  assert.equal(JSON.stringify(program), before);
});

test("XLSX usa formule native portabili e risultati fotografati per RPE, cap, percentuali e regole personalizzate", async () => {
  const p = workbookFixture(),
    template = p.weeks[0].sessions[0].rows[0];
  p.calculation!.config.rules.unshift({
    id: "custom",
    name: "Custom",
    pattern: "personalizzato",
    load: "max1rm * 0.625",
    low: "",
    high: "",
    cap: "",
    example: "personalizzato",
  });
  p.weeks[0].sessions[0].rows = [
    "@8",
    "@8 cap 73kg",
    "77%",
    "72,5kg",
    "60-80kg",
    "personalizzato",
    "@8.5",
  ].map((intensity, i) => ({ ...template, id: `r${i}`, intensity }));
  const book = await read(p),
    sheet = book.worksheets[0],
    calculations = calculateProgram(p);
  for (const [i, { row, start }] of prepareProgramSheets(
    p,
    {},
  ).weeks[0].blocks.entries()) {
    const cell = sheet.getCell(start + 2, 4);
    assert.ok(cell.formula, row.intensity);
    assert.doesNotMatch(cell.formula, /^=|TO_TEXT|;|0,975|1,025/);
    assert.equal(
      cell.result,
      [
        "72,5–75 kg",
        "72,5–72,5 kg",
        77.5,
        72.5,
        "60–80 kg",
        62.5,
        calculations[row.id].text,
      ][i],
    );
  }
  assert.doesNotMatch(sheet.getCell("D4").formula, /TEXT\(/);
  assert.match(sheet.getCell("D4").formula, /&""/);
  assert.match(sheet.getCell("D4").formula, /0\.975/);
  assert.match(sheet.getCell("D4").formula, /SUBSTITUTE/);
});

test("riferimenti relativi in avanti, catene e massimali conservano formule e passi", async () => {
  const p = workbookFixture(),
    row = p.weeks[0].sessions[0].rows[0];
  p.weeks[0].sessions[0].rows = [
    {
      ...row,
      id: "c",
      intensity: "-10%",
      calculation: { reference_row_id: "b" },
    },
    {
      ...row,
      id: "b",
      intensity: "-10%",
      calculation: { reference_row_id: "a" },
    },
    { ...row, id: "a", intensity: "@8" },
    {
      ...row,
      id: "max",
      intensity: "-10%",
      calculation: { reference_maximum_id: "squat" },
    },
    {
      ...row,
      id: "missing",
      intensity: "-10%",
      calculation: { reference_row_id: "absent" },
    },
  ];
  const book = await read(p),
    technical = book.getWorksheet("_Calcoli")!,
    sheet = book.worksheets[0];
  assert.match(technical.getCell("F1").formula, /'_Calcoli'!\$F\$2/);
  assert.match(technical.getCell("F2").formula, /'_Calcoli'!\$F\$3/);
  assert.deepEqual(
    [1, 2, 3, 4].map((i) => technical.getCell(i, 6).result),
    [60, 67.5, 75, 90],
  );
  assert.match(technical.getCell("F4").formula, /100\*\(1-10\/100\)/);
  assert.equal(technical.getCell("F5").value, "Riferimento mancante");
  assert.equal(sheet.getCell("D4").result, 60);
});

test("nomi XLSX validi, univoci e tab vuoti conservati; ordine giorni e legacy", async () => {
  const p = workbookFixture();
  const session = p.weeks[0].sessions[0];
  p.weeks[0].name = "x".repeat(60);
  p.weeks[0].sessions = [
    { ...session, id: "fri", name: "Venerdì", day_index: 4, rows: [] },
    session,
  ];
  p.weeks.push(
    ...[
      "X".repeat(60),
      "_Calcoli",
      "[]:/?*\\",
      " 'Nome' ",
      "History",
      "' 'Titolo' '",
      "a".repeat(30) + "'fine",
      "😀".repeat(25),
      "😀".repeat(25),
    ].map((name, i) => ({
      id: `w${i}`,
      name,
      sessions: [],
    })),
  );
  const book = await read(p);
  assert.equal(book.worksheets.length, 11);
  const names = book.worksheets.map((s) => s.name);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
  assert.ok(names.includes("History (2)"));
  assert.ok(names.includes("Titolo"));
  assert.ok(
    names.every(
      (n) =>
        n.length <= 31 && !/[\[\]:*?/\\]|^'|'$/.test(n) && n.isWellFormed(),
    ),
  );
  assert.match(book.worksheets[0].getCell("A1").text, /Lower/);
  assert.equal(book.worksheets[1].rowCount, 0);
  delete p.start_date;
  for (const session of p.weeks[0].sessions) delete session.day_index;
  const legacy = await read(p);
  assert.equal(legacy.worksheets[0].getCell("A1").text, "Venerdì");
});

test("serie mancanti richieste, 100 consentite, 101 rifiutate; testi liberi non diventano formule", async () => {
  const p = workbookFixture(),
    row = p.weeks[0].sessions[0].rows[0];
  row.sets = null;
  row.exercise_name = '=HYPERLINK("example")';
  row.intensity = "testo libero";
  await assert.rejects(read(p), /numero di serie/);
  await assert.rejects(read(p, { [row.id]: 101 }), /numero di serie/);
  const book = await read(p, { [row.id]: 100 }),
    sheet = book.worksheets[0];
  assert.equal(sheet.getCell(3, 103).text, "100");
  assert.equal(sheet.getCell("A3").formula, undefined);
  assert.equal(sheet.getCell("A3").text, row.exercise_name);
  assert.equal(sheet.getCell("D4").text, "Testo libero");
  assert.equal(row.sets, null);
  row.sets = 101;
  await assert.rejects(read(p, { [row.id]: 4 }), /numero di serie/);
});

test("testi lunghi hanno altezza sufficiente e nomi file sicuri", async () => {
  const p = workbookFixture(),
    row = p.weeks[0].sessions[0].rows[0];
  row.notes = "Nota lunga ".repeat(400);
  row.intensity = "Testo lungo\n".repeat(400);
  const sheet = (await read(p)).worksheets[0];
  assert.ok(sheet.getRow(4).height! > 100);
  const block = prepareProgramSheets(p, {}).weeks[0].blocks[0];
  assert.ok(block.detailRows > 4);
  assert.ok(sheet.getRow(4).height! <= 409);
  assert.equal(sheet.getCell(4 + block.detailRows, 1).value, "Feedback");
  assert.equal(sheet.getCell(4 + block.detailRows, 3).protection.locked, false);
  assert.equal(sheet.getCell("A4").alignment.wrapText, true);
  assert.equal(
    workbookFilename("Forza / Test", new Date(2026, 9, 30, 14, 5, 6)),
    "Forza   Test_2026-10-30_14-05-06.xlsx",
  );
  assert.ok(workbookFilename("a".repeat(99) + "🏋️").isWellFormed());
});

test("una riga con il solo tag resta esportabile", async () => {
  const p = workbookFixture();
  p.weeks[0].sessions[0].rows = [
    {
      ...newRow(),
      id: "tag-only",
      role_tag: { id: "secondary", name: "Secondario", number: 2 },
    },
  ];
  assert.equal(exportRows(p).length, 1);
  const sheet = (await read(p, { "tag-only": 2 })).worksheets[0];
  assert.match(sheet.getCell("A4").text, /2 · Secondario/);
});

test("Excel e Google Fogli usano lo stesso riferimento per categoria e manuale", async () => {
  const p = workbookFixture();
  const r = p.weeks[0].sessions[0].rows[0];
  Object.assign(r, {
    classification_id: "classification:stacco",
    exercise_id: "fedb:Sumo_Deadlift",
    exercise_name: "Sumo Deadlift",
    intensity: "80%",
  });
  const calc = p.calculation!;
  calc.maxima = [
    { ...calc.maxima[0], exercise_id: clientLifts[2].id, kg: 200 },
    { ...calc.maxima[0], exercise_id: "fedb:Pullups", kg: 40 },
  ];
  for (const [id, kg] of [
    [undefined, 200],
    ["fedb:Pullups", 40],
  ] as const) {
    r.calculation = { maximum_id: id };
    const book = await read(p);
    assert.equal(book.getWorksheet("_Calcoli")!.getCell("D1").value, kg);
    const expected = id ? 32.5 : 160;
    assert.equal(book.worksheets[0].getCell("D4").result, expected);
    const sheet = googleLayout(p, "Cliente", "C", {}, calculateProgram(p));
    assert.ok(
      sheet.weeks[0].lines.some((line) =>
        line.cells.some(
          (cell) => cell.value === expected.toLocaleString("it-IT") + " kg",
        ),
      ),
    );
  }
});
