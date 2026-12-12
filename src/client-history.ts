import {
  validateClient,
  validateMaxima,
  type Client,
  type MaxRecord,
} from "./intensity.ts";

export const clientLifts = [
  {
    id: "fedb:Barbell_Full_Squat",
    name: "Squat",
    color: "#137960",
    dash: undefined,
  },
  {
    id: "fedb:Barbell_Bench_Press_-_Medium_Grip",
    name: "Panca",
    color: "#3868ad",
    dash: "7 4",
  },
  {
    id: "fedb:Barbell_Deadlift",
    name: "Stacco",
    color: "#96511D",
    dash: "2 4",
  },
] as const;
export type Measurement = MaxRecord & {
  id: string;
  reps?: number;
  order?: number;
};
export const isClientLift = (id: string) =>
  clientLifts.some((lift) => lift.id === id);
export function liftRecords(history: Measurement[], exerciseId: string) {
  const records = history.filter(
    (m) => m.exercise_id === exerciseId && (m.reps ?? 1) === 1,
  );
  const latest = [...records].sort((a, b) => b.date.localeCompare(a.date))[0];
  const best = [...records].sort(
    (a, b) => b.kg - a.kg || b.date.localeCompare(a.date),
  )[0];
  return { latest, best };
}
export function currentMaxima(
  maxima: MaxRecord[],
  history: Measurement[],
): MaxRecord[] {
  const current = maxima.filter((m) => !isClientLift(m.exercise_id));
  for (const lift of clientLifts) {
    const latest = liftRecords(history, lift.id).latest;
    if (latest) {
      const { id: _, ...max } = latest;
      current.push(max);
    }
  }
  return current;
}
export function upgradeClientHistory(client: Client): Client {
  validateClient(client);
  const history = client.maxima
    .filter((m) => isClientLift(m.exercise_id))
    .map((m) => ({ ...m, id: crypto.randomUUID() }));
  return { ...client, history };
}
export function validateClientHistory(client: Client) {
  validateClient(client);
  if (!Array.isArray(client.history))
    throw new Error("Storico massimali non valido.");
  const ids = new Set<string>(),
    dates = new Set<string>();
  for (const m of client.history) {
    if (
      !m ||
      typeof m.id !== "string" ||
      !m.id ||
      m.id.length > 100 ||
      ids.has(m.id) ||
      !isClientLift(m.exercise_id)
    )
      throw new Error("Rilevazione non valida.");
    validateMaxima([m]);
    const key = `${m.exercise_id}|${m.date}`;
    if (dates.has(key))
      throw new Error(
        "Esiste già una rilevazione per questa alzata e data. Modifica quella esistente.",
      );
    ids.add(m.id);
    dates.add(key);
  }
  const expected = currentMaxima(client.maxima, client.history);
  if (
    expected.length !== client.maxima.length ||
    expected.some((m) => {
      const actual = client.maxima.find((a) => a.exercise_id === m.exercise_id);
      return (
        !actual ||
        actual.kg !== m.kg ||
        actual.date !== m.date ||
        actual.step !== m.step
      );
    })
  )
    throw new Error(
      "I massimali attuali non corrispondono alle ultime rilevazioni.",
    );
}
export function withClientHistory(
  client: Client,
  history: Measurement[],
): Client {
  const next = {
    ...client,
    history,
    maxima: currentMaxima(client.maxima, history),
  };
  validateClientHistory(next);
  return next;
}
