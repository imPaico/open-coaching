import { calendarDate, currentRomeDate } from "./program-calendar.ts";
export class SubscriptionValidationError extends Error {}

export type SubscriptionPlan = {
  id: string;
  name: string;
  durationDays: number;
  priceCents: number;
  archived: boolean;
};
export type ClientSubscription = {
  id: string;
  clientId: string;
  planId: string;
  planName: string;
  durationDays: number;
  startDate: string;
  endDate: string;
  priceCents: number;
  paid: boolean;
};
const validId = (s: unknown) =>
  typeof s === "string" && s.length > 0 && s.length <= 200;
function terms(name: string, days: number, cents: number) {
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 200 ||
    !Number.isSafeInteger(days) ||
    days < 1 ||
    days > 3652059 ||
    !Number.isSafeInteger(cents) ||
    cents < 0
  )
    throw new SubscriptionValidationError(
      "Nome, durata o prezzo dell’abbonamento non validi.",
    );
}
export function validatePlan(p: SubscriptionPlan) {
  if (!p || !validId(p.id) || typeof p.archived !== "boolean")
    throw new SubscriptionValidationError("Piano non valido.");
  terms(p.name, p.durationDays, p.priceCents);
}
export function validSubscriptionDate(s: string) {
  if (
    typeof s !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    s.startsWith("0000") ||
    !Number.isFinite(Date.parse(s)) ||
    new Date(s).toISOString().slice(0, 10) !== s
  )
    throw new SubscriptionValidationError("Data dell’abbonamento non valida.");
}
export function subscriptionEnd(start: string, days: number) {
  validSubscriptionDate(start);
  if (!Number.isSafeInteger(days) || days < 1 || days > 3652059)
    throw new SubscriptionValidationError("Durata non valida.");
  const end = calendarDate(start, days - 1);
  validSubscriptionDate(end);
  return end;
}
export function parseEuro(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized))
    throw new SubscriptionValidationError(
      "Inserisci un prezzo in euro con massimo due decimali.",
    );
  const [whole, fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents))
    throw new SubscriptionValidationError("Prezzo fuori intervallo.");
  return cents;
}
export function validateSubscriptions(
  plans: SubscriptionPlan[],
  periods: ClientSubscription[],
  clientIds: string[],
) {
  if (!Array.isArray(plans) || !Array.isArray(periods))
    throw new SubscriptionValidationError("Abbonamenti non validi.");
  const ids = new Set<string>();
  for (const p of plans) {
    validatePlan(p);
    if (ids.has(p.id))
      throw new SubscriptionValidationError("Piano duplicato.");
    ids.add(p.id);
  }
  const knownClients = new Set(clientIds);
  const seen = new Set<string>();
  for (const p of periods) {
    if (
      !p ||
      !validId(p.id) ||
      seen.has(p.id) ||
      !knownClients.has(p.clientId) ||
      !ids.has(p.planId) ||
      typeof p.paid !== "boolean"
    )
      throw new SubscriptionValidationError(
        "Abbonamento o riferimenti non validi.",
      );
    seen.add(p.id);
    terms(p.planName, p.durationDays, p.priceCents);
    validSubscriptionDate(p.startDate);
    validSubscriptionDate(p.endDate);
    if (p.endDate < p.startDate)
      throw new SubscriptionValidationError(
        "La scadenza deve essere successiva o uguale alla partenza.",
      );
  }
  const ordered = [...periods].sort(
    (a, b) =>
      a.clientId.localeCompare(b.clientId) ||
      a.startDate.localeCompare(b.startDate),
  );
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i - 1],
      b = ordered[i];
    if (a.clientId === b.clientId && b.startDate <= a.endDate)
      throw new SubscriptionValidationError(
        `Periodo sovrapposto a ${a.planName} (${formatSubscriptionDate(a.startDate)} – ${formatSubscriptionDate(a.endDate)}). Modifica prima le date del periodo in conflitto.`,
      );
  }
}
// Di tutti i periodi non scaduti il primo per data di inizio è quello
// corrente o il prossimo. Se sono tutti scaduti, prevale il più recente.
function preferPeriod(
  current: ClientSubscription | undefined,
  candidate: ClientSubscription,
  today: string,
) {
  if (!current) return candidate;
  const expired = candidate.endDate < today;
  const currentExpired = current.endDate < today;
  if (expired !== currentExpired) return expired ? current : candidate;
  if (expired)
    return candidate.startDate >= current.startDate ? candidate : current;
  return candidate.startDate < current.startDate ? candidate : current;
}
export function subscriptionsByClient(
  periods: readonly ClientSubscription[],
  today = currentRomeDate(),
) {
  const byClient = new Map<string, ClientSubscription>();
  for (const period of periods)
    byClient.set(
      period.clientId,
      preferPeriod(byClient.get(period.clientId), period, today),
    );
  return byClient;
}
export function selectedSubscription(
  periods: readonly ClientSubscription[],
  clientId: string,
  today = currentRomeDate(),
) {
  let selected: ClientSubscription | undefined;
  for (const period of periods)
    if (period.clientId === clientId)
      selected = preferPeriod(selected, period, today);
  return selected;
}
export function subscriptionStatus(
  p: ClientSubscription,
  today = currentRomeDate(),
) {
  const days = Math.round(
    (Date.parse(p.endDate) - Date.parse(today)) / 86400000,
  );
  if (p.startDate > today)
    return {
      text: `Inizia il ${formatSubscriptionDate(p.startDate)}`,
      tone: "future",
    };
  if (days < 0)
    return {
      text: `Scaduto da ${-days} ${days === -1 ? "giorno" : "giorni"}`,
      tone: "expired",
    };
  return {
    text:
      days === 0
        ? "Scade oggi"
        : `Scade tra ${days} ${days === 1 ? "giorno" : "giorni"}`,
    tone: days <= 7 ? "soon" : "active",
  };
}
const displayDate = new Intl.DateTimeFormat("it-IT", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
export const formatSubscriptionDate = (date: string) =>
  displayDate.format(new Date(`${date}T00:00:00Z`));
export const euro = (cents: number) =>
  (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
