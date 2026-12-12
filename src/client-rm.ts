import {
  defaultCalculator,
  validateClient,
  validateMaxima,
  type Calculator,
  type Client,
} from "./intensity.ts";
import {
  clientLifts,
  isClientLift,
  type Measurement,
} from "./client-history.ts";

export type RmCalculation = {
  referenceId: string;
  step: number;
  coefficients: Record<string, number>;
};
export type RmRow = {
  reps: number;
  kg: number | null;
  kind: "measured" | "estimated";
  measurementId?: string;
};
export type RmChange = {
  clientId: string;
  exerciseId: string;
  upserts: { measurement: Measurement; editing: boolean }[];
  deleteIds: string[];
  referenceId?: string;
  step: number;
};
export type RmPreview = {
  token: string;
  exerciseId: string;
  before: RmRow[];
  after: RmRow[];
  reference: Measurement | null;
  needsConfirmation: boolean;
  deleting: boolean;
};
export const newestMeasurement = (history: Measurement[]) =>
  [...history].sort(
    (a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0),
  )[0];
const round = (value: number, step: number) =>
  Number((Math.round(value / step) * step).toFixed(8));
function coefficient(config: RmCalculation, reps: number) {
  const value = config.coefficients[String(reps)];
  if (!Number.isFinite(value) || value <= 0 || value > 1)
    throw new Error(
      `Coefficiente RPE 10 mancante o non valido per ${reps} ripetizioni.`,
    );
  return value;
}
export function rmRows(client: Client, exerciseId: string): RmRow[] {
  const history = (client.history ?? []).filter(
    (m) => m.exercise_id === exerciseId,
  );
  const config = client.rmCalculations?.[exerciseId];
  const reference = config && history.find((m) => m.id === config.referenceId);
  if (!reference || !config)
    return Array.from({ length: 8 }, (_, i) => ({
      reps: i + 1,
      kg: null,
      kind: "estimated",
    }));
  const base =
    reference.reps === 1
      ? reference.kg
      : round(reference.kg / coefficient(config, reference.reps!), config.step);
  if (!Number.isFinite(base) || base <= 0)
    throw new Error(
      "Il riferimento 1RM calcolato non è valido. Verifica peso, coefficienti e passo.",
    );
  return Array.from({ length: 8 }, (_, i) => {
    const reps = i + 1;
    const actual =
      reps === 1
        ? reference.reps === 1
          ? reference
          : undefined
        : newestMeasurement(history.filter((m) => m.reps === reps));
    const kg = actual
      ? actual.kg
      : reps === 1
        ? base
        : round(base * coefficient(config, reps), config.step);
    if (!Number.isFinite(kg) || kg <= 0)
      throw new Error(
        `Carico ${reps}RM non valido. Verifica il passo di carico.`,
      );
    return {
      reps,
      kg,
      kind: actual ? "measured" : "estimated",
      ...(actual ? { measurementId: actual.id } : {}),
    };
  });
}
function calculatedMaxima(client: Client) {
  const maxima = client.maxima.filter((m) => !isClientLift(m.exercise_id));
  for (const lift of clientLifts) {
    const config = client.rmCalculations?.[lift.id];
    const reference =
      config && client.history?.find((m) => m.id === config.referenceId);
    if (reference && config)
      maxima.push({
        exercise_id: lift.id,
        kg:
          reference.reps === 1
            ? reference.kg
            : round(
                reference.kg / coefficient(config, reference.reps!),
                config.step,
              ),
        date: reference.date,
        step: config.step,
      });
  }
  return maxima;
}
function setCalculation(
  client: Client,
  exerciseId: string,
  calculator: Calculator,
  step?: number,
) {
  const reference = newestMeasurement(
    (client.history ?? []).filter((m) => m.exercise_id === exerciseId),
  );
  client.rmCalculations ??= {};
  if (!reference) delete client.rmCalculations[exerciseId];
  else
    client.rmCalculations[exerciseId] = {
      referenceId: reference.id,
      step: step ?? reference.step,
      coefficients: Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => i + 1)
          .filter((n) => calculator.chart[`${n}|10`] !== undefined)
          .map((n) => [String(n), calculator.chart[`${n}|10`]]),
      ),
    };
  client.maxima = calculatedMaxima(client);
}
export function upgradeClientRm(
  client: Client,
  calculator = defaultCalculator(),
): Client {
  const next: Client = structuredClone(client);
  next.history = (next.history ?? []).map((m, i) => ({
    ...m,
    reps: 1,
    order: i + 1,
  }));
  next.rmCalculations = {};
  // Migration must preserve existing 1RM values even if a custom RPE chart is incomplete.
  // Missing coefficients are rejected on the next explicit recalculation, never invented.
  for (const lift of clientLifts) {
    const reference = newestMeasurement(
      next.history.filter((m) => m.exercise_id === lift.id),
    );
    if (reference)
      next.rmCalculations[lift.id] = {
        referenceId: reference.id,
        step: reference.step,
        coefficients: Object.fromEntries(
          Array.from({ length: 8 }, (_, i) => i + 1)
            .filter((n) => calculator.chart[`${n}|10`] !== undefined)
            .map((n) => [String(n), calculator.chart[`${n}|10`]]),
        ),
      };
  }
  validateClientRm(next, true);
  return next;
}
export function validateClientRm(
  client: Client,
  allowMissingCoefficients = true,
) {
  validateClient(client);
  if (
    !Array.isArray(client.history) ||
    !client.rmCalculations ||
    typeof client.rmCalculations !== "object" ||
    Array.isArray(client.rmCalculations)
  )
    throw new Error("Dati RM non validi.");
  const ids = new Set<string>(),
    keys = new Set<string>(),
    orders = new Set<number>();
  for (const m of client.history) {
    if (
      !m ||
      typeof m.id !== "string" ||
      !m.id ||
      m.id.length > 100 ||
      ids.has(m.id) ||
      !isClientLift(m.exercise_id) ||
      !Number.isInteger(m.reps) ||
      m.reps! < 1 ||
      m.reps! > 8 ||
      !Number.isSafeInteger(m.order) ||
      m.order! < 1 ||
      orders.has(m.order!)
    )
      throw new Error("Rilevazione RM non valida.");
    validateMaxima([m]);
    const key = `${m.exercise_id}|${m.reps}|${m.date}`;
    if (keys.has(key))
      throw new Error(
        "Esiste già una rilevazione per questa alzata, ripetizioni e data. Modifica quella esistente.",
      );
    keys.add(key);
    ids.add(m.id);
    orders.add(m.order!);
  }
  if (Object.keys(client.rmCalculations).some((id) => !isClientLift(id)))
    throw new Error("Configurazione RM non valida.");
  const expected = client.maxima.filter((m) => !isClientLift(m.exercise_id));
  for (const lift of clientLifts) {
    const reference = newestMeasurement(
      client.history.filter((m) => m.exercise_id === lift.id),
    );
    const config = client.rmCalculations[lift.id];
    if (!reference) {
      if (config || client.maxima.some((m) => m.exercise_id === lift.id))
        throw new Error("Riferimento RM non valido.");
      continue;
    }
    if (
      !config ||
      config.referenceId !== reference.id ||
      !config.coefficients ||
      typeof config.coefficients !== "object" ||
      Array.isArray(config.coefficients)
    )
      throw new Error("Riferimento RM non valido.");
    validateMaxima([
      {
        exercise_id: lift.id,
        kg: reference.kg,
        date: reference.date,
        step: config.step,
      },
    ]);
    for (const [key, value] of Object.entries(config.coefficients))
      if (
        !/^[1-8]$/.test(key) ||
        !Number.isFinite(value) ||
        value <= 0 ||
        value > 1
      )
        throw new Error("Coefficienti RM non validi.");
    const base =
      reference.reps === 1
        ? reference.kg
        : round(
            reference.kg / coefficient(config, reference.reps!),
            config.step,
          );
    expected.push({
      exercise_id: lift.id,
      kg: base,
      date: reference.date,
      step: config.step,
    });
    if (!allowMissingCoefficients) rmRows(client, lift.id);
  }
  if (
    expected.length !== client.maxima.length ||
    expected.some((m) => {
      const actual = client.maxima.find((a) => a.exercise_id === m.exercise_id);
      return (
        !actual ||
        actual.kg !== m.kg ||
        actual.step !== m.step ||
        actual.date !== m.date
      );
    })
  )
    throw new Error(
      "I massimali di calcolo non corrispondono ai riferimenti confermati.",
    );
}
export function prepareRmChange(
  client: Client,
  calculator: Calculator,
  input: RmChange,
) {
  validateClientRm(client);
  if (
    input.clientId !== client.id ||
    !isClientLift(input.exerciseId) ||
    !Array.isArray(input.upserts) ||
    !Array.isArray(input.deleteIds) ||
    input.upserts.length > 8 ||
    input.deleteIds.length > 1
  )
    throw new Error("Modifica RM non valida.");
  validateMaxima([
    {
      exercise_id: input.exerciseId,
      kg: 1,
      date: "2026-01-01",
      step: input.step,
    },
  ]);
  const next = structuredClone(client),
    history = next.history!;
  const touched = new Set<string>();
  for (const id of input.deleteIds) {
    const at = history.findIndex(
      (m) => m.id === id && m.exercise_id === input.exerciseId,
    );
    if (at < 0 || touched.has(id))
      throw new Error("Rilevazione non disponibile per questo cliente.");
    touched.add(id);
    history.splice(at, 1);
  }
  if (
    input.upserts.length > 1 &&
    !input.upserts.some((u) => u.measurement.id === input.referenceId)
  )
    throw new Error("Scegli la rilevazione manuale di riferimento.");
  let order = client.history!.reduce((max, m) => Math.max(max, m.order!), 0);
  const sorted = [...input.upserts].sort(
    (a, b) =>
      Number(a.measurement.id === input.referenceId) -
      Number(b.measurement.id === input.referenceId),
  );
  for (const entry of sorted) {
    const m = entry.measurement;
    if (
      !m ||
      m.exercise_id !== input.exerciseId ||
      touched.has(m.id) ||
      typeof entry.editing !== "boolean"
    )
      throw new Error("Modifica RM non valida.");
    const at = history.findIndex((old) => old.id === m.id);
    if (
      at >= 0 !== entry.editing ||
      (at >= 0 && history[at].exercise_id !== input.exerciseId)
    )
      throw new Error("Rilevazione non disponibile o già presente.");
    touched.add(m.id);
    if (
      at >= 0 &&
      (["reps", "kg", "date", "step"] as const).every(
        (key) => history[at][key] === m[key],
      )
    )
      continue;
    const updated = { ...m, order: ++order };
    if (at < 0) history.push(updated);
    else history[at] = updated;
  }
  const reference = newestMeasurement(
    history.filter((m) => m.exercise_id === input.exerciseId),
  );
  const prior = client.rmCalculations?.[input.exerciseId];
  const step =
    !input.upserts.length && !input.deleteIds.length
      ? input.step
      : reference &&
          (reference.id !== prior?.referenceId ||
            input.upserts.some((u) => u.measurement.id === reference.id))
        ? reference.step
        : (prior?.step ?? input.step);
  setCalculation(next, input.exerciseId, calculator, step);
  validateClientRm(next);
  // Only the edited lift is recalculated; unrelated saved configurations remain intact.
  const after = rmRows(next, input.exerciseId);
  let before: RmRow[];
  try {
    before = rmRows(client, input.exerciseId);
  } catch {
    before = Array.from({ length: 8 }, (_, i) => ({
      reps: i + 1,
      kg:
        i === 0
          ? (client.maxima.find((m) => m.exercise_id === input.exerciseId)
              ?.kg ?? null)
          : null,
      kind:
        i === 0 &&
        client.history?.find(
          (m) =>
            m.id === client.rmCalculations?.[input.exerciseId]?.referenceId,
        )?.reps === 1
          ? "measured"
          : "estimated",
    }));
  }
  const changed = (a: RmRow, b: RmRow) => a.kg !== b.kg || a.kind !== b.kind;
  const needsConfirmation =
    before.some(
      (row, i) =>
        changed(row, after[i]) &&
        (i === 0 || row.kind === "estimated" || after[i].kind === "estimated"),
    ) ||
    client.rmCalculations?.[input.exerciseId]?.referenceId !==
      next.rmCalculations?.[input.exerciseId]?.referenceId;
  return {
    next,
    before,
    after,
    reference:
      newestMeasurement(
        next.history!.filter((m) => m.exercise_id === input.exerciseId),
      ) ?? null,
    needsConfirmation,
  };
}
