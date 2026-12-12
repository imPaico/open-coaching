import { test } from "node:test";
import assert from "node:assert/strict";
import {
  subscriptionEnd,
  parseEuro,
  validateSubscriptions,
  selectedSubscription,
  subscriptionStatus,
  type SubscriptionPlan,
  type ClientSubscription,
} from "../src/subscriptions.ts";
import {
  clientTableRows,
  initialClientTableView,
} from "../src/client-table-view.ts";
const plan: SubscriptionPlan = {
  id: "p",
  name: "Mensile",
  durationDays: 30,
  priceCents: 12000,
  archived: false,
};
const period: ClientSubscription = {
  id: "a",
  clientId: "c",
  planId: "p",
  planName: "Mensile",
  durationDays: 30,
  startDate: "2026-11-01",
  endDate: "2026-11-30",
  priceCents: 11000,
  paid: false,
};
test("durata inclusiva, fine mese, bisestile e cambio ora", () => {
  assert.equal(subscriptionEnd("2026-11-01", 30), "2026-11-30");
  assert.equal(subscriptionEnd("2024-02-28", 2), "2024-02-29");
  assert.equal(subscriptionEnd("2026-03-28", 3), "2026-03-30");
  assert.equal(subscriptionEnd("2026-10-24", 3), "2026-10-26");
  assert.equal(subscriptionEnd("2026-12-31", 1), "2026-12-31");
  for (const d of ["2026-02-30", "0000-01-01", "2026-1-1"])
    assert.throws(() => subscriptionEnd(d, 30));
  assert.throws(() => subscriptionEnd("9999-12-31", 2));
});
test("euro esatti e validazione", () => {
  assert.equal(parseEuro("19,99"), 1999);
  assert.equal(parseEuro("0.01"), 1);
  for (const v of ["-1", "1.001", "1e3", "", "NaN"])
    assert.throws(() => parseEuro(v));
});
test("rinnovo, proroga e prezzo indipendente dal catalogo", () => {
  const extended = { ...period, endDate: "2026-12-02", paid: true };
  validateSubscriptions(
    [{ ...plan, priceCents: 15000, archived: true }],
    [extended],
    ["c"],
  );
  assert.equal(extended.priceCents, 11000);
  const next = {
    ...period,
    id: "b",
    startDate: "2026-12-03",
    endDate: "2027-01-01",
  };
  validateSubscriptions([plan], [extended, next], ["c"]);
  assert.throws(
    () =>
      validateSubscriptions(
        [plan],
        [extended, { ...next, startDate: "2026-12-02" }],
        ["c"],
      ),
    /sovrapposto/,
  );
  validateSubscriptions(
    [plan],
    [extended, { ...period, id: "d", clientId: "other" }],
    ["c", "other"],
  );
  assert.throws(() => validateSubscriptions([plan], [period], ["other"]));
  assert.throws(() =>
    validateSubscriptions([plan], [{ ...period, priceCents: 1.5 }], ["c"]),
  );
  assert.throws(() =>
    validateSubscriptions(
      [plan],
      [{ ...period, endDate: "2026-10-31" }],
      ["c"],
    ),
  );
});
test("priorità corrente, futuro, ultimo scaduto e soglia sette giorni", () => {
  const next = {
    ...period,
    id: "b",
    startDate: "2026-12-01",
    endDate: "2026-12-30",
  };
  assert.equal(
    selectedSubscription([next, period], "c", "2026-11-20")?.id,
    "a",
  );
  assert.equal(
    selectedSubscription([next, period], "c", "2026-10-30")?.id,
    "a",
  );
  assert.equal(
    selectedSubscription([next, period], "c", "2027-01-01")?.id,
    "b",
  );
  assert.equal(subscriptionStatus(period, "2026-11-22").tone, "active");
  assert.equal(subscriptionStatus(period, "2026-11-23").tone, "soon");
  assert.equal(subscriptionStatus(period, "2026-11-30").text, "Scade oggi");
  assert.equal(
    subscriptionStatus(period, "2026-12-01").text,
    "Scaduto da 1 giorno",
  );
});
test("ordinamento con assenti sempre in fondo", () => {
  const clients = ["c", "other", "none"].map((id) => ({
    id,
    name: id,
    email: "",
    archived: false,
    maxima: [],
    history: [],
  }));
  const other = {
    ...period,
    id: "b",
    clientId: "other",
    endDate: "2026-12-01",
  };
  for (const direction of ["asc", "desc"] as const) {
    const rows = clientTableRows(
      clients,
      [],
      { ...initialClientTableView, sort: "subscription", direction },
      [period, other],
      "2026-11-20",
    );
    assert.equal(rows.at(-1)?.client.id, "none");
    assert.equal(rows[0].client.id, direction === "asc" ? "c" : "other");
  }
});
