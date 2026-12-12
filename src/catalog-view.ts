import type { Exercise, Tag, ExerciseTag } from "./model.ts";

export const catalogColumns = [
  { key: "name", label: "Nome", category: null, role: null },
  {
    key: "primary",
    label: "Muscoli principali",
    category: "muscle",
    role: "primary",
  },
  {
    key: "secondary",
    label: "Muscoli secondari",
    category: "muscle",
    role: "secondary",
  },
  { key: "movement", label: "Movimento", category: "movement", role: null },
  {
    key: "equipment",
    label: "Attrezzatura",
    category: "equipment",
    role: null,
  },
  { key: "category", label: "Categoria", category: "category", role: null },
  { key: "custom", label: "Tag personali", category: "custom", role: null },
] as const satisfies readonly {
  key: string;
  label: string;
  category: Tag["category"] | null;
  role: ExerciseTag["role"];
}[];
export type CatalogColumn = (typeof catalogColumns)[number];
export type CatalogView = {
  search: string;
  tagIds: string[];
  sort: CatalogColumn["key"];
  direction: "asc" | "desc";
  columns: CatalogColumn["key"][];
  page: number;
  pageSize: number;
};
export const initialCatalogView: CatalogView = {
  search: "",
  tagIds: [],
  sort: "name",
  direction: "asc",
  columns: catalogColumns.map((c) => c.key),
  page: 0,
  pageSize: 50,
};
const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function columnTags(
  exercise: Exercise,
  column: CatalogColumn,
  tags: ReadonlyMap<string, Tag>,
): Tag[] {
  return exercise.tags
    .flatMap((link) => {
      const tag = tags.get(link.tag_id);
      return tag?.category === column.category &&
        (column.role === null || link.role === column.role)
        ? [tag]
        : [];
    })
    .sort((a, b) => collator.compare(a.name, b.name));
}
export function sortCatalog(
  exercises: Exercise[],
  tags: ReadonlyMap<string, Tag>,
  field: CatalogColumn["key"],
  direction: CatalogView["direction"],
): Exercise[] {
  const column = catalogColumns.find((c) => c.key === field)!;
  const values = new Map(
    exercises.map((e) => [
      e.id,
      field === "name"
        ? e.name
        : columnTags(e, column, tags)
            .map((t) => t.name)
            .join(", "),
    ]),
  );
  return [...exercises].sort((a, b) => {
    const left = values.get(a.id)!,
      right = values.get(b.id)!;
    if (!left && right) return 1;
    if (left && !right) return -1;
    const comparison = collator.compare(left, right);
    return comparison
      ? comparison * (direction === "asc" ? 1 : -1)
      : a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0;
  });
}
