import type {
  Classification,
  ClassificationGroup,
  ProgramTag,
  ProgramRow,
  Exercise,
  Program,
} from "./model.ts";
export class ClassificationValidationError extends Error {}

export const classificationGroups = {
  compound: "Multiarticolari",
  accessory: "Complementari",
} as const;
export const initialClassificationGroups: ClassificationGroup[] =
  Object.entries(classificationGroups).map(([id, name]) => ({
    id,
    name,
    active: true,
  }));
export const initialProgramTags: ProgramTag[] = [
  "primary",
  "secondary",
  "tertiary",
].map((name, i) => ({
  id: `program-tag:${name}`,
  name,
  number: i + 1,
  active: true,
}));
export function classificationColor(id: string): string {
  return (
    (
      {
        "classification:squat": "#1D4ED8",
        "classification:panca": "#15803D",
        "classification:stacco": "#B45309",
      } as Record<string, string>
    )[id] ?? "#475569"
  );
}
export function validClassificationColor(color: unknown): color is string {
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return false;
  const luminance = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return (
    1.05 /
      (0.2126 * luminance[0] +
        0.7152 * luminance[1] +
        0.0722 * luminance[2] +
        0.05) >=
    4.5
  );
}
export function validateDefinition(c: ClassificationGroup): void {
  if (
    !c ||
    typeof c.id !== "string" ||
    !c.id.trim() ||
    c.id.length > 100 ||
    typeof c.name !== "string" ||
    !c.name.trim() ||
    c.name.length > 100 ||
    typeof c.active !== "boolean"
  )
    throw new ClassificationValidationError(
      "Nome o identificativo non valido.",
    );
}
export function validateProgramTag(tag: ProgramTag): void {
  validateDefinition(tag);
  if (!Number.isSafeInteger(tag.number) || tag.number < 1)
    throw new ClassificationValidationError(
      "Il numero del tag deve essere un intero positivo.",
    );
}
export function validateRowAppearance(row: ProgramRow): void {
  if (
    row.classification_color != null &&
    !validClassificationColor(row.classification_color)
  )
    throw new ClassificationValidationError(
      "Colore della classificazione non valido: usa un colore con contrasto di almeno 4,5:1 sul bianco.",
    );
  if (
    row.classification_group_name != null &&
    (typeof row.classification_group_name !== "string" ||
      !row.classification_group_name.trim() ||
      row.classification_group_name.length > 100)
  )
    throw new ClassificationValidationError(
      "Gruppo della classificazione non valido.",
    );
  if (row.role_tag != null) {
    if (!row.classification_id)
      throw new ClassificationValidationError(
        "Seleziona una classificazione prima di assegnare un tag.",
      );
    validateProgramTag({ ...row.role_tag, active: true });
  }
  if (
    !row.classification_id &&
    (row.classification_color != null || row.classification_group_name != null)
  )
    throw new ClassificationValidationError("Classificazione mancante.");
}
const muscles: Record<string, string> = {
  chest: "Petto",
  lats: "Dorso",
  "middle back": "Dorso",
  "lower back": "Dorso",
  traps: "Dorso",
  shoulders: "Spalle",
  biceps: "Bicipiti",
  triceps: "Tricipiti",
  forearms: "Avambracci",
  quadriceps: "Quadricipiti",
  hamstrings: "Femorali",
  glutes: "Glutei",
  calves: "Polpacci",
  abdominals: "Addome",
  adductors: "Adduttori",
  abductors: "Abduttori",
  neck: "Collo",
};
export const initialClassifications: Classification[] = [
  ...["Squat", "Panca", "Stacco"].map((name) => ({
    id: `classification:${name.toLowerCase()}`,
    name,
    group: "compound" as const,
    active: true,
  })),
  ...[...new Set(Object.values(muscles))].map((name) => ({
    id: `classification:${name.toLowerCase()}`,
    name,
    group: "accessory" as const,
    active: true,
  })),
];
// Explicit bench variants; horizontal pushing alone does not establish a bench press.
const bench = new Set([
  "Barbell_Bench_Press_-_Medium_Grip",
  "Barbell_Guillotine_Bench_Press",
  "Barbell_Incline_Bench_Press_-_Medium_Grip",
  "Bench_Press_-_Powerlifting",
  "Bench_Press_-_With_Bands",
  "Bench_Press_with_Chains",
  "Board_Press",
  "Close-Grip_Barbell_Bench_Press",
  "Close-Grip_Dumbbell_Press",
  "Decline_Barbell_Bench_Press",
  "Decline_Dumbbell_Bench_Press",
  "Decline_Smith_Press",
  "Dumbbell_Bench_Press",
  "Dumbbell_Bench_Press_with_Neutral_Grip",
  "Dumbbell_Floor_Press",
  "Floor_Press",
  "Floor_Press_with_Chains",
  "Hammer_Grip_Incline_DB_Bench_Press",
  "Incline_Dumbbell_Press",
  "Machine_Bench_Press",
  "One_Arm_Dumbbell_Bench_Press",
  "Reverse_Band_Bench_Press",
  "Smith_Machine_Bench_Press",
  "Smith_Machine_Close-Grip_Bench_Press",
  "Smith_Machine_Decline_Press",
  "Smith_Machine_Incline_Bench_Press",
  "Wide-Grip_Barbell_Bench_Press",
  "Wide-Grip_Decline_Barbell_Bench_Press",
]);
export function initialClassification(exercise: Exercise): string | null {
  const movements = new Set(exercise.tags.map((t) => t.tag_id));
  const compound = [
    ...(movements.has("movement:squat") ? ["squat"] : []),
    ...(movements.has("movement:hip hinge") ? ["stacco"] : []),
    ...(exercise.source_id && bench.has(exercise.source_id) ? ["panca"] : []),
  ];
  if (compound.length)
    return compound.length === 1 ? `classification:${compound[0]}` : null;
  const primary = exercise.tags.filter((t) => t.role === "primary");
  const mapped = primary.map((t) => muscles[t.tag_id.replace(/^muscle:/, "")]);
  if (mapped.some((name) => !name)) return null;
  const names = new Set(mapped);
  return names.size === 1
    ? `classification:${[...names][0].toLowerCase()}`
    : null;
}
export function validateClassification(c: Classification): void {
  if (
    !c ||
    typeof c.id !== "string" ||
    !c.id.trim() ||
    c.id.length > 100 ||
    typeof c.name !== "string" ||
    !c.name.trim() ||
    c.name.length > 100 ||
    typeof c.group !== "string" ||
    !c.group.trim() ||
    c.group.length > 100 ||
    typeof c.active !== "boolean"
  )
    throw new ClassificationValidationError("Classificazione non valida.");
  if (c.color !== undefined && !validClassificationColor(c.color))
    throw new ClassificationValidationError(
      "Scegli un colore più scuro: è richiesto un contrasto di almeno 4,5:1 sul bianco.",
    );
}
export function upgradeLegacyProgram(program: Program): Program {
  return {
    ...program,
    weeks: program.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => ({
        ...s,
        rows: s.rows.map((row) => {
          const legacy = row as unknown as { scheme: string; rpe: string };
          if (
            typeof legacy.scheme !== "string" ||
            typeof legacy.rpe !== "string" ||
            legacy.scheme.length > 5000 ||
            legacy.rpe.length > 100
          )
            throw new ClassificationValidationError(
              "Prescrizione precedente non valida.",
            );
          const { scheme, rpe, ...rest } = row as typeof row & typeof legacy;
          return {
            ...rest,
            classification_id: null,
            classification_name: "",
            classification_group: null,
            sets: null,
            reps: null,
            intensity: [scheme, rpe ? `RPE: ${rpe}` : ""]
              .filter(Boolean)
              .join("\n"),
          };
        }),
      })),
    })),
  };
}
