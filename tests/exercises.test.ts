import test from "node:test";
import assert from "node:assert/strict";
import { catalog, catalogTags } from "../src/catalog.ts";
import { filterExercises } from "../src/exercises.ts";
import source from "../src/catalog/exercises.json" with { type: "json" };
import movements from "../src/catalog/movements.json" with { type: "json" };

test("snapshot completo: identità, nomi, tag e ruoli validi", () => {
  assert.equal(catalog.length, 876);
  assert.equal(new Set(catalog.map((e) => e.id)).size, source.length);
  assert.equal(new Set(catalog.map((e) => e.source_id)).size, source.length);
  assert.equal(
    new Set(catalog.map((e) => e.name.trim().toLowerCase())).size,
    source.length,
  );
  const tags = new Map(catalogTags.map((t) => [t.id, t]));
  for (const e of catalog) {
    assert.ok(e.id.length <= 100 && e.name.length <= 150);
    assert.ok(e.tags.length);
    assert.equal(new Set(e.tags.map((t) => t.tag_id)).size, e.tags.length);
    for (const link of e.tags) {
      const tag = tags.get(link.tag_id);
      assert.ok(tag);
      assert.ok(
        tag.category === "muscle"
          ? ["primary", "secondary"].includes(link.role!)
          : link.role === null,
      );
    }
  }
  for (const ids of Object.values(movements))
    for (const id of ids) assert.ok(source.some((e) => e.id === id));
});

test("filtri AND: nome, movimenti e muscoli secondari", () => {
  assert.ok(
    filterExercises(catalog, "squat", [
      "muscle:quadriceps",
      "muscle:glutes",
    ]).some((e) => e.source_id === "Barbell_Full_Squat"),
  );
  const lat = filterExercises(catalog, " wide-grip lat pulldown ", [
    "movement:vertical pull",
    "muscle:lats",
    "muscle:biceps",
  ]);
  assert.equal(lat.length, 1);
  assert.equal(
    lat[0].tags.find((t) => t.tag_id === "muscle:biceps")?.role,
    "secondary",
  );
  assert.equal(
    filterExercises(catalog, "", ["movement:vertical pull", "movement:squat"])
      .length,
    0,
  );
  assert.equal(filterExercises(catalog, "", []).length, 876);
  assert.equal(filterExercises(catalog, "", ["unknown"]).length, 0);
});

test("nessuna classificazione del movimento dal solo nome o push/pull", () => {
  for (const id of [
    "Push_Press",
    "Leverage_Deadlift",
    "Upright_Barbell_Row",
    "Straight-Arm_Pulldown",
    "Cuban_Press",
    "Pallof_Press",
    "Lying_Triceps_Press",
  ])
    assert.ok(
      !catalog
        .find((e) => e.source_id === id)!
        .tags.some((t) => t.tag_id.startsWith("movement:")),
    );
});
