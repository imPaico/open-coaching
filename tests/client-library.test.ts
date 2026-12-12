import { test } from "node:test";
import assert from "node:assert/strict";
import {
  upgradeClientLibrary,
  validateClientLibrary,
} from "../src/client-library.ts";
import { newProgram } from "../src/programs.ts";
import type { Snapshot } from "../src/model.ts";

const fixture = (): Snapshot => ({
  clients: ["a", "b"].map((id) => ({
    id,
    name: id,
    email: "",
    archived: false,
    maxima: [],
  })),
  exercises: [],
  tags: [],
  classifications: [],
  folders: [
    { id: "root", name: "Root", parent_id: null, updated_at: "" },
    { id: "nested", name: "Nested", parent_id: "root", updated_at: "" },
    { id: "empty", name: "Empty", parent_id: null, updated_at: "" },
  ],
  programs: [
    newProgram("A", "nested", "a"),
    newProgram("B", "nested", "b"),
    newProgram("Old", null),
  ],
});
test("conversione: percorsi separati, ID programmi conservati, esclusione non assegnati", () => {
  const original = fixture(),
    before = structuredClone(original);
  const next = upgradeClientLibrary(original);
  assert.deepEqual(original, before);
  assert.equal(next.programs.length, 2);
  assert.equal(next.folders.length, 4);
  assert.notEqual(next.programs[0].folder_id, next.programs[1].folder_id);
  next.programs.forEach((p, i) => {
    assert.deepEqual(
      { ...p, folder_id: original.programs[i].folder_id },
      original.programs[i],
    );
    const leaf = next.folders.find((f) => f.id === p.folder_id)!;
    assert.equal(leaf.client_id, p.client_id);
    assert.equal(
      next.folders.find((f) => f.id === leaf.parent_id)!.client_id,
      p.client_id,
    );
  });
  assert.doesNotThrow(() => validateClientLibrary(next));
});
test("isolamento: riferimenti tra clienti o cliente mancante vengono rifiutati", () => {
  const data = upgradeClientLibrary(fixture());
  assert.throws(() =>
    validateClientLibrary({
      ...data,
      programs: [{ ...data.programs[0], client_id: "b" }],
    }),
  );
  assert.throws(() =>
    validateClientLibrary({
      ...data,
      programs: [{ ...data.programs[0], client_id: null }],
    }),
  );
  const folders = structuredClone(data.folders);
  folders[1].parent_id = folders[2].id;
  assert.throws(() => validateClientLibrary({ ...data, folders }));
});
