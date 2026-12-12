import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildClientRows,
  clientOverview,
  clientTableRows,
  filterClientRows,
  initialClientTableView,
} from "../src/client-table-view.ts";
import { clientLifts, type Measurement } from "../src/client-history.ts";
import type { Client } from "../src/intensity.ts";
import type { ClientSubscription } from "../src/subscriptions.ts";
import type { Program } from "../src/model.ts";
const client = (id: string, extra: Partial<Client> = {}): Client => ({
  id,
  name: id,
  email: "",
  archived: false,
  maxima: [],
  history: [],
  ...extra,
});
const m = (
  id: string,
  date: string,
  kg: number,
  reps = 1,
  lift = 0,
): Measurement => ({
  id,
  date,
  kg,
  reps,
  exercise_id: clientLifts[lift].id,
  step: 2.5,
});
test("Mercato: ultimi reali, retrodatazioni, delta e record distinto; input non mutati", () => {
  const c = client("Anna", {
    maxima: [
      {
        exercise_id: clientLifts[0].id,
        kg: 200,
        date: "2026-05-01",
        step: 2.5,
      },
    ],
    history: [
      m("a", "2026-03-01", 120),
      m("b", "2026-01-01", 150),
      m("c", "2026-02-01", 125),
      m("d", "2026-05-01", 130, 8),
    ],
  });
  const before = structuredClone(c);
  const row = clientTableRows([c], [], initialClientTableView)[0];
  assert.equal(row.lifts[0].latest?.kg, 120);
  assert.equal(row.lifts[0].previous?.kg, 125);
  assert.equal(row.lifts[0].delta, -5);
  assert.equal(row.rmDate, "2026-05-01");
  assert.equal(row.bodyDate, null);
  assert.deepEqual(c, before);
});
test("Mercato: vuoto, solo 8RM, punto singolo, delta positivo e nullo", () => {
  for (const history of [undefined, [], [m("a", "2026-01-01", 80, 8)]]) {
    const r = clientTableRows(
      [client("A", { history })],
      [],
      initialClientTableView,
    )[0];
    assert.equal(r.lifts[0].latest, undefined);
    assert.equal(r.lifts[0].delta, null);
  }
  const c = client("A", {
    history: [
      m("a", "2026-01-01", 80),
      m("b", "2026-01-01", 40, 1, 1),
      m("c", "2026-02-01", 42.5, 1, 1),
      m("d", "2026-01-01", 100, 1, 2),
      m("e", "2026-02-01", 100, 1, 2),
    ],
  });
  assert.deepEqual(
    clientTableRows([c], [], initialClientTableView)[0].lifts.map(
      (l) => l.delta,
    ),
    [null, 2.5, 0],
  );
});
test("Mercato: isolamento, conteggio nelle cartelle e schede corporee parziali", () => {
  const c = client("A", {
    bodyMeasurements: [
      { id: "b", date: "2026-03-01", values: { neck: 35 } },
      { id: "a", date: "2026-01-01", values: { armRight: 31 } },
    ],
  });
  const programs = [null, "folder"].map(
    (folder_id, i) =>
      ({
        id: String(i),
        name: "P",
        folder_id,
        client_id: "A",
        weeks: [],
        updated_at: "",
      }) as Program,
  );
  programs.push({ ...programs[0], id: "foreign", client_id: "B" });
  const rows = clientTableRows(
    [c, client("B")],
    programs,
    initialClientTableView,
  );
  assert.deepEqual(
    rows.map((r) => r.programs),
    [2, 1],
  );
  assert.equal(rows[0].bodyDate, "2026-03-01");
  assert.equal(rows[1].bodyDate, null);
});
test("Mercato: ricerca nome/email, archiviati, spareggi stabili e null in fondo in entrambe le direzioni", () => {
  const clients = [
    client("z", { name: "Anna", email: "A@Example.com" }),
    client("b", { name: "anna", history: [m("b", "2026-01-01", 120)] }),
    client("a", { name: "Anna", history: [m("a", "2026-01-01", 120)] }),
    client("arch", { archived: true }),
  ];
  const ids = (view = initialClientTableView) =>
    clientTableRows(clients, [], view).map((r) => r.client.id);
  assert.deepEqual(ids(), ["a", "b", "z"]);
  assert.deepEqual(
    ids({ ...initialClientTableView, search: "  EXAMPLE.COM " }),
    ["z"],
  );
  assert.deepEqual(ids({ ...initialClientTableView, status: "archived" }), [
    "arch",
  ]);
  for (const direction of ["asc", "desc"] as const)
    assert.deepEqual(
      ids({ ...initialClientTableView, sort: "squat", direction }),
      ["a", "b", "z"],
    );
});

test("L’elenco precalcolato si può riutilizzare tra ricerche, ordinamenti e filtri", () => {
  const clients = [
    client("z", { name: "Zoe", email: "Zoe@Example.com" }),
    client("a", { name: "Àgata", history: [m("p", "2026-02-01", 100, 1, 1)] }),
    client("b", { name: "Bruno", archived: true }),
  ];
  const rows = Object.freeze(buildClientRows(clients, []));
  const view = { ...initialClientTableView, status: "all" as const };
  const alphabetic = filterClientRows(rows, view);
  assert.deepEqual(
    alphabetic.map((r) => r.client.id),
    ["a", "b", "z"],
  );
  assert.equal(alphabetic[0], rows[1]);
  const matching = filterClientRows(rows, { ...view, search: "  EXAMPLE" });
  assert.equal(matching.length, 1);
  assert.equal(matching[0], rows[0]);
  const archived = filterClientRows(rows, { ...view, status: "archived" });
  assert.deepEqual(
    archived.map((r) => r.client.id),
    ["b"],
  );
  for (const direction of ["asc", "desc"] as const) {
    const sorted = filterClientRows(rows, {
      ...view,
      sort: "bench",
      direction,
    });
    assert.deepEqual(
      sorted.map((r) => r.client.id),
      ["a", "b", "z"],
    );
  }
  assert.deepEqual(
    rows.map((r) => r.client.id),
    ["z", "a", "b"],
  );
});

test("Ultimi 1RM corretti con storico misto, più alzate e rilevazioni legacy", () => {
  const history = [
    m("a", "2025-03-20", 115),
    m("b", "2025-04-04", 65, 1, 1),
    { ...m("c", "2025-06-02", 130), reps: undefined },
    m("d", "2025-05-01", 125),
    m("e", "2025-02-10", 70, 1, 1),
    m("f", "2026-04-01", 95, 4, 2),
    { ...m("g", "2026-05-01", 200), exercise_id: "altro" },
  ];
  for (const records of [history, history.toReversed()]) {
    const [row] = buildClientRows([client("A", { history: records })], []);
    assert.deepEqual(
      row.lifts.map(({ latest, previous, delta }) => [
        latest?.id,
        previous?.id,
        delta,
      ]),
      [
        ["c", "d", 5],
        ["b", "e", -5],
        [undefined, undefined, null],
      ],
    );
    assert.equal(row.rmDate, "2026-04-01");
  }
});

test("Periodi mescolati e clienti distinti, dalla prenotazione all’ultimo giorno e dopo la scadenza", () => {
  const period = (clientId: string, month: string): ClientSubscription => ({
    id: clientId + month,
    clientId,
    planId: "p",
    planName: "Piano",
    durationDays: 10,
    startDate: `2026-${month}-01`,
    endDate: `2026-${month}-10`,
    paid: false,
    priceCents: 0,
  });
  const periods = [
    period("A", "06"),
    period("B", "08"),
    period("A", "03"),
    period("A", "09"),
    period("B", "01"),
  ];
  const clients = [client("A"), client("B"), client("C")];
  for (const list of [periods, periods.toReversed()]) {
    for (const [today, a, b] of [
      ["2026-01-01", "A03", "B01"],
      ["2026-03-10", "A03", "B08"],
      ["2026-03-11", "A06", "B08"],
      ["2026-06-01", "A06", "B08"],
      ["2026-10-01", "A09", "B08"],
    ]) {
      const rows = buildClientRows(clients, [], list, today);
      assert.deepEqual(
        rows.map((r) => r.subscription?.id),
        [a, b, undefined],
      );
    }
  }
});

test("Il riepilogo esclude gli archiviati, i periodi futuri e le scadenze oltre 7 giorni", () => {
  const people = ["A", "B", "C", "D", "E", "F"].map((id) =>
    client(id, { archived: id === "F" }),
  );
  const period = (
    id: string,
    endDate: string,
    startDate = "2026-11-01",
  ): ClientSubscription => ({
    id,
    clientId: id,
    planId: "p",
    planName: "Test",
    startDate,
    endDate,
    durationDays: 30,
    paid: false,
    priceCents: 10000,
  });
  const today = "2026-12-12";
  const rows = buildClientRows(
    people,
    [
      { client_id: "A" },
      { client_id: "A" },
      { client_id: "C" },
      { client_id: "F" },
    ] as Program[],
    [
      period("A", today),
      period("B", "2026-12-19"),
      period("C", "2026-12-20"),
      period("D", "2026-12-11"),
      period("E", "2026-12-18", "2026-12-15"),
      period("F", today),
    ],
    today,
  );
  assert.deepEqual(clientOverview(rows, today), {
    active: 5,
    archived: 1,
    programs: 3,
    expiring: 2,
  });
  assert.deepEqual(clientOverview([], today), {
    active: 0,
    archived: 0,
    programs: 0,
    expiring: 0,
  });
});
