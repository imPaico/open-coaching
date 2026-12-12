import type { Exercise, Tag } from "./model.ts";

export const unclassified: Tag = {
  id: "custom:unclassified",
  name: "unclassified",
  category: "custom",
};

export function filterExercises(
  exercises: Exercise[],
  search: string,
  tagIds: string[],
): Exercise[] {
  const term = search.trim().toLocaleLowerCase("en-US");
  return exercises.filter(
    (e) =>
      e.name.toLocaleLowerCase("en-US").includes(term) &&
      tagIds.every((id) => e.tags.some((t) => t.tag_id === id)),
  );
}
