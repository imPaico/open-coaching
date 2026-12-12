import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyRow,
  newRow,
  fillCells,
  copyProgram,
  newProgram,
  newWeek,
} from "../src/programs.ts";
import {
  initialProgramTags,
  validClassificationColor,
  validateProgramTag,
  validateRowAppearance,
} from "../src/classifications.ts";
import { programFingerprint } from "../src/intensity.ts";

test("colore della classificazione, ruolo della riga, rimozione e riempimento", () => {
  const squat = {
    id: "squat",
    name: "Squat",
    group: "technique",
    group_name: "Tecnica",
    color: "#1D4ED8",
    active: true,
  };
  let row = classifyRow(newRow(), squat, []);
  row.role_tag = { id: "primary", name: "primary", number: 1 };
  const next = classifyRow(
    row,
    { ...squat, id: "bench", name: "Panca", color: "#15803D" },
    [],
  );
  assert.equal(next.role_tag?.number, 1);
  assert.equal(next.classification_color, "#15803D");
  assert.equal(row.classification_color, "#1D4ED8");
  assert.equal(classifyRow(row, null, []).role_tag, null);
  const filled = fillCells(
    [row, newRow()],
    { top: 1, bottom: 1, left: 0, right: 0 },
    "down",
    [squat],
    [],
  );
  assert.deepEqual(filled[1].role_tag, row.role_tag);
  assert.equal(filled[1].classification_group_name, "Tecnica");
  assert.equal(filled[1].classification_color, "#1D4ED8");
});

test("tag validi, contrasto sul bianco e tag senza classificazione", () => {
  assert.deepEqual(
    initialProgramTags.map((t) => t.number),
    [1, 2, 3],
  );
  for (const number of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() =>
      validateProgramTag({ ...initialProgramTags[0], number }),
    );
  for (const color of ["#1D4ED8", "#15803D", "#B45309", "#000000"])
    assert.equal(validClassificationColor(color), true);
  for (const color of ["#fff", "red", "#ffffff", "#ffff00", "#xyzxyz"])
    assert.equal(validClassificationColor(color), false);
  assert.throws(() =>
    validateRowAppearance({
      ...newRow(),
      role_tag: { id: "primary", name: "primary", number: 1 },
    }),
  );
});

test("la duplicazione conserva gli indicatori e le modifiche visuali non invalidano i calcoli", () => {
  const p = {
    ...newProgram("Programma", null),
    start_date: undefined,
    weeks: [newWeek()],
  };
  const row = p.weeks[0].sessions[0].rows[0];
  const oldFingerprint = programFingerprint(p);
  row.classification_color = "#000000";
  row.classification_group_name = "Tecnica";
  row.role_tag = { id: "p", name: "primary", number: 1 };
  assert.equal(programFingerprint(p), oldFingerprint);
  const copy = copyProgram(p);
  assert.deepEqual(copy.weeks[0].sessions[0].rows[0].role_tag, row.role_tag);
  assert.notEqual(copy.weeks[0].sessions[0].rows[0].id, row.id);
  assert.equal(
    copy.weeks[0].sessions[0].rows[0].classification_color,
    row.classification_color,
  );
});
