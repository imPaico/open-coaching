import { defaultCalculator, programFingerprint } from "../src/intensity.ts";
import { newRow } from "../src/programs.ts";
import { clientLifts, upgradeClientHistory } from "../src/client-history.ts";
import { upgradeClientRm } from "../src/client-rm.ts";
import type { Program } from "../src/model.ts";

export function intensityFixture() {
  const config = defaultCalculator();
  const rule = (id: string, pattern: string, load: string) => ({
    id,
    name: id,
    pattern,
    load,
    low: "",
    high: "",
    cap: "",
    example: "",
  });
  config.rules.unshift(
    rule("percent-e1rm", "(?<percent>\\d+)%\\s+e1rm", "e1rm * percent / 100"),
    rule("rpe-e1rm", "@(?<rpe>\\d+)\\s+e1rm", "e1rm * pct(reps,rpe)"),
    rule("custom-top", "backoff", "top_weight * 0.8"),
  );
  const exercise = clientLifts[0].id;
  const date = "2026-01-01T00:00:00.000Z";
  const clients = ["anna", "bea"].map((id) =>
    upgradeClientRm(
      upgradeClientHistory({
        id,
        name: id,
        email: "",
        archived: false,
        maxima: [
          { exercise_id: exercise, kg: 100, date: "2026-01-01", step: 2.5 },
        ],
      }),
      config,
    ),
  );
  const rows = [
    "77% e1rm",
    "@8 1erm",
    "backoff",
    "@8",
    "80kg",
    "memo e1rm",
  ].map((intensity, i) => ({
    ...newRow(),
    id: `row-${i}`,
    exercise_id: exercise,
    exercise_name: "Squat",
    sets: 1,
    reps: 5,
    intensity,
    notes: `nota-${i}`,
    calculation: {
      exercise_id: exercise,
      top_set: { row_id: "row-4", set: 1 },
    },
  }));
  const program: Program = {
    id: "program",
    name: "Legacy",
    client_id: "anna",
    folder_id: null,
    updated_at: date,
    calculation: {
      config,
      maxima: [{ ...clients[0].maxima[0], kg: 175 }],
      client_name: "anna",
      captured_at: date,
    },
    weeks: [
      {
        id: "week",
        name: "Settimana 1",
        sessions: [{ id: "session", name: "Sessione 1", rows }],
      },
    ],
  };
  const other: Program = {
    ...structuredClone(program),
    id: "other",
    client_id: "bea",
    name: "Conservato",
    calculation: {
      ...program.calculation!,
      config: defaultCalculator(),
      client_name: "bea",
    },
    weeks: [
      {
        id: "week-other",
        name: "Settimana 1",
        sessions: [
          {
            id: "session-other",
            name: "Sessione 1",
            rows: [
              {
                ...newRow(),
                id: "row-other",
                intensity: "75%",
                sets: 3,
                reps: 8,
              },
            ],
          },
        ],
      },
    ],
  };
  const exported = {
    id: "export",
    programId: program.id,
    accountId: "account",
    email: "coach@example.com",
    folderId: "folder",
    createdAt: date,
    fileId: "file",
    stage: "complete",
    mode: "link",
    recipient: "",
    program: null,
    sets: {},
    manifest: {
      fingerprint: programFingerprint(program),
      client_id: "anna",
      rows: rows.map((row) => ({ id: row.id, exercise_id: exercise, sets: 1 })),
    },
    results: {
      read_at: date,
      rows: { "row-0": [{ weight: 100, reps: 5, rpe: 8 }] },
    },
  };
  return { programs: [program, other], calculator: config, clients, exported };
}
