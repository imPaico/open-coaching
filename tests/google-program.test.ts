import test from "node:test";
import assert from "node:assert/strict";
import { newProgram, newSession, newRow, newWeek } from "../src/programs.ts";
import { calculateProgram, defaultCalculator } from "../src/intensity.ts";
import {
  googleLayout,
  slots,
  type Layout,
} from "../src/google-program-layout.ts";
import {
  ensureCompatible,
  readResults,
  lockRequests,
  releaseLocks,
  writeRequests,
  lockTime,
  blankBook,
} from "../src/google-program-sheet.ts";
import { applyBatch, emptyBook } from "./google-program-mock.ts";

function fixture() {
  const p = newProgram("Blocco", null, "client");
  p.calculation = {
    config: defaultCalculator(),
    client_name: "Atleta",
    captured_at: new Date().toISOString(),
    maxima: [{ exercise_id: "squat", kg: 160, date: "2026-10-10", step: 2.5 }],
  };
  const row = {
    ...newRow(),
    sets: 4,
    reps: 5,
    exercise_name: "Back Squat",
    exercise_id: "squat",
    intensity: "75%",
    notes: '=IMPORTXML("bad")',
    classification_name: "Squat",
    classification_color: "#116345",
    role_tag: { id: "tag", name: "Primario", number: 1 },
    execution: { sets: [], comment: "Commento privato", countManual: true },
  };
  const second = {
    ...newRow(),
    sets: 2,
    reps: 8,
    exercise_name: "Squat pausa",
    intensity: "-10%",
    calculation: { reference_row_id: row.id },
  };
  p.weeks[0].sessions = [
    { ...newSession("Gambe"), day_index: 0, rows: [row, second] },
  ];
  p.weeks.push(newWeek("Settimana 2", true));
  const book = emptyBook();
  const plan = (format: Layout) =>
    googleLayout(p, "Atleta", format, {}, calculateProgram(p));
  const read = () => readResults(book, p.id, "client");
  async function write(format: Layout) {
    const next = plan(format);
    const previous = blankBook(book) ? undefined : await read();
    const owner = Date.now() + "/abc";
    applyBatch(book, lockRequests(book, owner));
    const requests = await writeRequests(book, next, "file", owner, previous);
    applyBatch(book, requests);
    return next;
  }
  return { p, row, book, plan, read, write };
}

const formats = ["A", "B", "C"] as const;
for (const a of formats)
  for (const b of formats)
    test(
      "Google Fogli " +
        a +
        " → " +
        b +
        " conserva serie parziali, feedback e ID",
      async () => {
        const { p, row, book, write, read } = fixture();
        const first = await write(a);
        const entries = slots(first.weeks[0].blocks[0], a);
        const cells = book.sheets[0].data![0].rowData!;
        const json = JSON.stringify(cells);
        assert.match(json, /120 kg/);
        assert.match(json, /107,5 kg/);
        assert.match(json, /IMPORTXML/);
        assert.match(json, /Primario/);
        assert.doesNotMatch(
          json,
          /formulaValue|Commento privato|captured_at|max1rm/,
        );
        for (const entry of entries) {
          const c = cells[entry.y].values![entry.x];
          assert.equal(c.userEnteredValue, undefined);
          if (!entry.set) c.userEnteredValue = { stringValue: "Ottimo!" };
          else if (entry.set === 4 || entry.field === "rep")
            c.userEnteredValue = {
              numberValue:
                entry.field === "RPE" ? 8.5 : entry.field === "kg" ? 117.5 : 5,
            };
        }
        const old = await read();
        const recorded = old.results.get(row.id)!.values;
        assert.equal(recorded.get("4:kg")?.numberValue, 117.5);
        assert.equal(recorded.size, 7);
        p.weeks[0].sessions[0].rows.reverse();
        p.weeks.reverse();
        row.sets = 6;
        row.notes = "Nuova nota";
        await write(b);
        const saved = await read();
        assert.equal(saved.format, b);
        assert.deepEqual(saved.results.get(row.id)!.values, recorded);
        assert.equal(saved.weeks.get(p.weeks[1].id), 0);
        assert.equal(lockTime(book), 0);
      },
    );

test("risultati bloccano riduzione, eliminazione o sostituzione. Le righe vuote si possono rimuovere", async () => {
  const { p, row, book, write, read, plan } = fixture();
  const first = await write("B");
  const { y, x } = slots(first.weeks[0].blocks[0], "B")[9];
  book.sheets[0].data![0].rowData![y].values![x].userEnteredValue = {
    numberValue: 120,
  };
  const old = await read();
  p.weeks[0].sessions[0].rows.pop();
  assert.doesNotThrow(() => ensureCompatible(plan("A"), old));
  row.sets = 3;
  assert.throws(
    () => ensureCompatible(plan("A"), old),
    /Back Squat.*Serie 4.*120.*3 serie/,
  );
  row.sets = 4;
  row.exercise_id = "deadlift";
  assert.throws(() => ensureCompatible(plan("A"), old), /sostituito/);
  p.weeks.shift();
  assert.throws(() => ensureCompatible(plan("A"), old), /eliminato/);
});

test("modifiche manuali, formule e assegnazione ad altro cliente bloccano la scrittura", async () => {
  const { p, book, write, read } = fixture();
  const plan = await write("C");
  await assert.rejects(readResults(book, p.id, "wrong"), /Struttura/);
  const rows = book.sheets[0].data![0].rowData!;
  const slot = slots(plan.weeks[0].blocks[0], "C")[0];
  const cell = rows[slot.y].values![slot.x];
  cell.userEnteredValue = { formulaValue: "=1+1" };
  await assert.rejects(read(), /formula/);
  delete cell.userEnteredValue;
  rows[2].values![0].userEnteredValue = { stringValue: "manuale" };
  await assert.rejects(read(), /Struttura/);
});

test("blocco esclusivo, ripristino attese e 100 serie senza troncamenti", async () => {
  const { row, book, plan, write, read } = fixture();
  row.sets = 101;
  assert.throws(() => plan("A"), /1 a 100/);
  row.sets = 100;
  await write("A");
  assert.equal((await read()).results.get(row.id)!.block.count, 100);
  applyBatch(book, lockRequests(book, "123/abc"));
  assert.equal(lockTime(book), 123);
  assert.throws(
    () => applyBatch(book, lockRequests(book, "124/xyz")),
    /collision/,
  );
  assert.deepEqual(releaseLocks(book, "124/xyz"), []);
  applyBatch(book, releaseLocks(book, "123/abc"));
  assert.equal(lockTime(book), 0);
  await read();
});

test("una settimana rimossa da Google o un'unione cambiata richiedono un controllo manuale", async () => {
  const { book, write, read } = fixture();
  await write("C");
  const week = book.sheets.pop()!;
  await assert.rejects(read(), /Struttura/);
  book.sheets.push(week);
  book.sheets[0].merges!.pop();
  await assert.rejects(read(), /Struttura/);
});

test("campi editabili, collegamenti interni e intervalli fissi con serie mancanti", async () => {
  const { p, book } = fixture();
  const row = p.weeks[0].sessions[0].rows[0];
  row.sets = null;
  row.reps = 8;
  row.intensity = "@8";
  const results = calculateProgram(p);
  assert.throws(() => googleLayout(p, "Cliente", "C", {}, results), /1 a 100/);
  const plan = googleLayout(p, "Cliente", "C", { [row.id]: 3 }, results);
  assert.equal(row.sets, null);
  assert.equal(plan.weeks[0].blocks[0].count, 3);
  assert.match(results[row.id].text, /–/);
  applyBatch(book, lockRequests(book, "1/test"));
  const body = await writeRequests(book, plan, "file", "1/test");
  const requests = JSON.stringify(body);
  assert.ok(requests.includes(results[row.id].text));
  assert.ok(
    requests.includes(
      "file#gid=0&range=A" + (plan.weeks[0].blocks[0].start + 1),
    ),
  );
  const protection = body.find((r: any) => r.addProtectedRange) as any;
  const { unprotectedRanges, warningOnly, editors } =
    protection.addProtectedRange.protectedRange;
  assert.equal(warningOnly, false);
  assert.deepEqual(editors, { users: [] });
  assert.equal(unprotectedRanges.length, 4);
  assert.equal(unprotectedRanges[0].startColumnIndex, 2);
  assert.equal(unprotectedRanges[0].endColumnIndex, 5);
  assert.equal(
    unprotectedRanges[0].endRowIndex - unprotectedRanges[0].startRowIndex,
    3,
  );
});

test("Google Fogli aggiorna il carico relativo da un’altra settimana in ogni layout", () => {
  const { p, row, plan } = fixture();
  const backoff = p.weeks[0].sessions[0].rows.pop()!;
  p.weeks[1].sessions.push({
    ...newSession("Richiamo"),
    day_index: 4,
    rows: [backoff],
  });
  for (const format of formats) {
    row.intensity = "75%";
    assert.match(JSON.stringify(plan(format).weeks[1].lines), /107,5 kg/);
    row.intensity = "100%";
    assert.match(JSON.stringify(plan(format).weeks[1].lines), /145 kg/);
  }
});
