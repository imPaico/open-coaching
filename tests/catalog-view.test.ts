import test from "node:test";
import assert from "node:assert/strict";
import {
  sortCatalog,
  columnTags,
  catalogColumns,
} from "../src/catalog-view.ts";
import type { Exercise, Tag } from "../src/model.ts";

const tags = new Map<string, Tag>([
  ["a", { id: "a", name: "Alpha", category: "muscle" }],
  ["z", { id: "z", name: "Zulu", category: "muscle" }],
]);
const exercises: Exercise[] = [
  {
    id: "b",
    name: "Squat 10",
    source_id: null,
    tags: [
      { tag_id: "z", role: "primary" },
      { tag_id: "a", role: "secondary" },
    ],
  },
  {
    id: "a",
    name: "Squat 2",
    source_id: null,
    tags: [
      { tag_id: "a", role: "primary" },
      { tag_id: "z", role: "secondary" },
    ],
  },
  { id: "c", name: "Squat 2", source_id: null, tags: [] },
];
test("ordinamento naturale, spareggio per ID e nessuna modifica dei dati", () => {
  assert.deepEqual(
    sortCatalog(exercises, tags, "name", "asc").map((e) => e.id),
    ["a", "c", "b"],
  );
  assert.deepEqual(
    sortCatalog(exercises, tags, "name", "desc").map((e) => e.id),
    ["b", "a", "c"],
  );
  assert.deepEqual(
    exercises.map((e) => e.id),
    ["b", "a", "c"],
  );
  const ties = ["a", "A"].map((id) => ({ ...exercises[0], id }));
  for (const direction of ["asc", "desc"] as const)
    assert.deepEqual(
      sortCatalog(ties, tags, "name", direction).map((e) => e.id),
      ["A", "a"],
    );
});
test("muscoli distinti e celle vuote sempre in fondo", () => {
  assert.deepEqual(
    sortCatalog(exercises, tags, "primary", "asc").map((e) => e.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    sortCatalog(exercises, tags, "primary", "desc").map((e) => e.id),
    ["b", "a", "c"],
  );
  const secondary = catalogColumns.find((c) => c.key === "secondary")!;
  assert.deepEqual(
    columnTags(exercises[0], secondary, tags).map((t) => t.name),
    ["Alpha"],
  );
});
test("classificazioni multiple ordinate prima del confronto", () => {
  const rows: Exercise[] = [
    {
      ...exercises[0],
      id: "b",
      tags: [
        { tag_id: "z", role: "primary" },
        { tag_id: "a", role: "primary" },
      ],
    },
    {
      ...exercises[1],
      id: "a",
      tags: [
        { tag_id: "a", role: "primary" },
        { tag_id: "z", role: "primary" },
      ],
    },
  ];
  assert.deepEqual(
    sortCatalog(rows, tags, "primary", "desc").map((e) => e.id),
    ["a", "b"],
  );
});
