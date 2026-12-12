import {
  subscriptionStatus,
  subscriptionsByClient,
  type ClientSubscription,
} from "./subscriptions.ts";
import { currentRomeDate } from "./program-calendar.ts";
import { clientLifts, type Measurement } from "./client-history.ts";
import type { Client } from "./intensity.ts";
import type { Program } from "./model.ts";

export type ClientSort =
  | "name"
  | "squat"
  | "bench"
  | "deadlift"
  | "rmDate"
  | "programs"
  | "subscription";
export type ClientTableView = {
  search: string;
  status: "active" | "archived" | "all";
  sort: ClientSort;
  direction: "asc" | "desc";
  page: number;
  pageSize: number;
  lift: string;
};
export type ClientTablePosition = {
  top: number;
  left: number;
  clientId: string | null;
};
export const initialClientTableView: ClientTableView = {
  search: "",
  status: "active",
  sort: "name",
  direction: "asc",
  page: 0,
  pageSize: 50,
  lift: clientLifts[0].id,
};
export type ClientLiftSummary = {
  latest?: Measurement;
  previous?: Measurement;
  delta: number | null;
};
export type ClientTableRow = {
  client: Client;
  subscription: ClientSubscription | undefined;
  lifts: ClientLiftSummary[];
  programs: number;
  rmDate: string | null;
  bodyDate: string | null;
};

const liftIndex = new Map<string, number>(
  clientLifts.map((lift, index) => [lift.id, index]),
);
const collator = new Intl.Collator("it", { sensitivity: "base" });

export function buildClientRows(
  clients: readonly Client[],
  programs: readonly Program[],
  subscriptions: readonly ClientSubscription[] = [],
  today = currentRomeDate(),
): ClientTableRow[] {
  const counts = new Map<string, number>();
  for (const program of programs)
    if (program.client_id)
      counts.set(program.client_id, (counts.get(program.client_id) ?? 0) + 1);
  const periods = subscriptionsByClient(subscriptions, today);
  return clients.map((client) => {
    const lifts: ClientLiftSummary[] = clientLifts.map(() => ({
      latest: undefined,
      previous: undefined,
      delta: null,
    }));
    let rmDate: string | null = null;
    // Lo storico può contenere rilevazioni retrodatate. Tutti gli RM
    // contribuiscono alla data, ma solo gli 1RM reali al confronto.
    for (const measurement of client.history ?? []) {
      const index = liftIndex.get(measurement.exercise_id);
      if (index === undefined) continue;
      if (!rmDate || measurement.date > rmDate) rmDate = measurement.date;
      if ((measurement.reps ?? 1) !== 1) continue;
      const lift = lifts[index];
      if (!lift.latest || measurement.date > lift.latest.date) {
        lift.previous = lift.latest;
        lift.latest = measurement;
      } else if (!lift.previous || measurement.date > lift.previous.date) {
        lift.previous = measurement;
      }
    }
    for (const lift of lifts)
      if (lift.latest && lift.previous)
        lift.delta = lift.latest.kg - lift.previous.kg;

    let bodyDate: string | null = null;
    for (const { date } of client.bodyMeasurements ?? [])
      if (!bodyDate || date > bodyDate) bodyDate = date;

    return {
      client,
      subscription: periods.get(client.id),
      lifts,
      programs: counts.get(client.id) ?? 0,
      rmDate,
      bodyDate,
    };
  });
}

// Summary of the archive, independent of filters and pagination.
export function clientOverview(rows: readonly ClientTableRow[], today: string) {
  let active = 0;
  let programs = 0;
  let expiring = 0;
  for (const row of rows) {
    if (row.client.archived) continue;
    active++;
    programs += row.programs;
    if (
      row.subscription &&
      subscriptionStatus(row.subscription, today).tone === "soon"
    )
      expiring++;
  }
  return { active, archived: rows.length - active, programs, expiring };
}

export function filterClientRows(
  rows: readonly ClientTableRow[],
  view: Pick<ClientTableView, "search" | "status" | "sort" | "direction">,
): ClientTableRow[] {
  const search = view.search.trim().toLocaleLowerCase("it");
  const filtered = rows.filter(
    ({ client }) =>
      (view.status === "all" ||
        client.archived === (view.status === "archived")) &&
      (!search ||
        `${client.name} ${client.email}`
          .toLocaleLowerCase("it")
          .includes(search)),
  );
  const compareName = (a: ClientTableRow, b: ClientTableRow) =>
    collator.compare(a.client.name, b.client.name) ||
    a.client.id.localeCompare(b.client.id);
  const value = (row: ClientTableRow): string | number | null => {
    if (view.sort === "subscription") return row.subscription?.endDate ?? null;
    if (view.sort === "name") return row.client.name;
    if (view.sort === "rmDate") return row.rmDate;
    if (view.sort === "programs") return row.programs;
    return (
      row.lifts[{ squat: 0, bench: 1, deadlift: 2 }[view.sort]].latest?.kg ??
      null
    );
  };
  return filtered.sort((a, b) => {
    const av = value(a),
      bv = value(b);
    if (av === null || bv === null)
      return av === bv ? compareName(a, b) : av === null ? 1 : -1;
    const comparison =
      typeof av === "number" && typeof bv === "number"
        ? av - bv
        : collator.compare(String(av), String(bv));
    return (
      comparison * (view.direction === "asc" ? 1 : -1) || compareName(a, b)
    );
  });
}

export function clientTableRows(
  clients: Client[],
  programs: Program[],
  view: ClientTableView,
  subscriptions: ClientSubscription[] = [],
  today = currentRomeDate(),
) {
  return filterClientRows(
    buildClientRows(clients, programs, subscriptions, today),
    view,
  );
}
