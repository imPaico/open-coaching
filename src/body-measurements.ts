import type { Client } from "./intensity.ts";

export const bodyGroups = [
  {
    name: "Braccia",
    fields: [
      { key: "armRight", label: "Braccio destro", side: "Destra" },
      { key: "armLeft", label: "Braccio sinistro", side: "Sinistra" },
    ],
  },
  {
    name: "Quadricipiti",
    fields: [
      { key: "quadRight", label: "Quadricipite destro", side: "Destra" },
      { key: "quadLeft", label: "Quadricipite sinistro", side: "Sinistra" },
    ],
  },
  { name: "Collo", fields: [{ key: "neck", label: "Collo", side: "Collo" }] },
  {
    name: "Bacino",
    fields: [{ key: "hips", label: "Bacino", side: "Bacino" }],
  },
  {
    name: "Torace",
    fields: [{ key: "chest", label: "Torace", side: "Torace" }],
  },
  {
    name: "Polpacci",
    fields: [
      { key: "calfRight", label: "Polpaccio destro", side: "Destra" },
      { key: "calfLeft", label: "Polpaccio sinistro", side: "Sinistra" },
    ],
  },
  {
    name: "Avambracci",
    fields: [
      { key: "forearmRight", label: "Avambraccio destro", side: "Destra" },
      { key: "forearmLeft", label: "Avambraccio sinistro", side: "Sinistra" },
    ],
  },
] as const;
export type BodyMetric = (typeof bodyGroups)[number]["fields"][number]["key"];
export type BodyMeasurement = {
  id: string;
  date: string;
  values: Partial<Record<BodyMetric, number>>;
};
export const bodyFields = bodyGroups.flatMap((group) => [...group.fields]);

export function validateBodyMeasurements(
  entries: unknown,
): asserts entries is BodyMeasurement[] | undefined {
  if (entries === undefined) return;
  if (!Array.isArray(entries))
    throw new Error("Storico misurazioni non valido.");
  const ids = new Set<string>(),
    dates = new Set<string>();
  for (const entry of entries) {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !entry.id.trim() ||
      entry.id.length > 100 ||
      ids.has(entry.id)
    )
      throw new Error("Identificativo rilevazione non valido o duplicato.");
    const date =
      typeof entry.date === "string"
        ? new Date(`${entry.date}T00:00:00Z`)
        : new Date(NaN);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
      entry.date.startsWith("0000") ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== entry.date
    )
      throw new Error("Inserisci una data valida.");
    if (dates.has(entry.date))
      throw new Error(
        "Esiste già una rilevazione per questa data. Modificala dallo storico.",
      );
    if (
      !entry.values ||
      typeof entry.values !== "object" ||
      Array.isArray(entry.values) ||
      !Object.keys(entry.values).length
    )
      throw new Error("Inserisci almeno una circonferenza.");
    for (const [key, value] of Object.entries(entry.values)) {
      if (
        !bodyFields.some((field) => field.key === key) ||
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value <= 0
      )
        throw new Error(
          "Le circonferenze devono essere numeri positivi in centimetri.",
        );
    }
    ids.add(entry.id);
    dates.add(entry.date);
  }
}

export function parseBodyValues(draft: Partial<Record<BodyMetric, string>>) {
  const values: BodyMeasurement["values"] = {};
  for (const field of bodyFields) {
    const text = (draft[field.key] ?? "").trim();
    if (!text) continue;
    if (!/^\d+(?:[.,]\d+)?$/.test(text))
      throw new Error(
        `${field.label}: inserisci un numero positivo in centimetri.`,
      );
    values[field.key] = Number(text.replace(",", "."));
  }
  return values;
}

export function saveBodyMeasurement(
  client: Client,
  measurement: BodyMeasurement,
  editing: boolean,
): Client {
  validateBodyMeasurements([measurement]);
  const history = client.bodyMeasurements ?? [];
  if (
    typeof editing !== "boolean" ||
    history.some((entry) => entry.id === measurement.id) !== editing
  )
    throw new Error(
      "Rilevazione non disponibile. Riapri lo storico e riprova.",
    );
  const next = [
    ...history.filter((entry) => entry.id !== measurement.id),
    measurement,
  ];
  validateBodyMeasurements(next);
  return { ...client, bodyMeasurements: next };
}

export function deleteBodyMeasurement(client: Client, id: string): Client {
  if (!client.bodyMeasurements?.some((entry) => entry.id === id))
    throw new Error("Rilevazione non disponibile per questo cliente.");
  return {
    ...client,
    bodyMeasurements: client.bodyMeasurements.filter(
      (entry) => entry.id !== id,
    ),
  };
}
