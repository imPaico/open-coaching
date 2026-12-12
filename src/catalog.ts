import source from "./catalog/exercises.json" with { type: "json" };
import movements from "./catalog/movements.json" with { type: "json" };
import type { Exercise, ExerciseTag, Tag } from "./model.ts";

import { unclassified } from "./exercises.ts";
const movementByExercise = new Map<string, string[]>();
for (const [name, ids] of Object.entries(movements))
  for (const id of ids)
    movementByExercise.set(id, [...(movementByExercise.get(id) ?? []), name]);

const vocabulary = new Map<string, Tag>([[unclassified.id, unclassified]]);
export const catalog: Exercise[] = source.map((entry) => {
  const tags = new Map<string, ExerciseTag>();
  function add(
    category: Tag["category"],
    name: string,
    role: ExerciseTag["role"] = null,
  ) {
    const tag_id = `${category}:${name}`;
    vocabulary.set(tag_id, { id: tag_id, category, name });
    if (!tags.has(tag_id)) tags.set(tag_id, { tag_id, role });
  }
  entry.primaryMuscles.forEach((name) => add("muscle", name, "primary"));
  entry.secondaryMuscles.forEach((name) => add("muscle", name, "secondary"));
  if (entry.equipment) add("equipment", entry.equipment);
  add("category", entry.category);
  movementByExercise.get(entry.id)?.forEach((name) => add("movement", name));
  return {
    id: `fedb:${entry.id}`,
    source_id: entry.id,
    name: entry.name,
    tags: [...tags.values()],
  };
});
export const catalogTags = [...vocabulary.values()];
