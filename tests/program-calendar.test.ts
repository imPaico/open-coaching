import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentMonday,
  calendarDate,
  dayLabel,
  validateProgramCalendar,
} from "../src/program-calendar.ts";
import {
  newProgram,
  newSession,
  copyProgram,
  copyWeek,
  moveProgramWeek,
} from "../src/programs.ts";

test("new programs start with seven virtual days and no sessions; copies use the current week", () => {
  const p = newProgram("Test", null, "client");
  assert.equal(p.start_date, currentMonday());
  assert.deepEqual(p.weeks[0].sessions, []);
  p.start_date = "2026-10-19";
  p.weeks[0].sessions.push({ ...newSession("Forza"), day_index: 2 });
  const copy = copyProgram(p);
  assert.equal(copy.start_date, currentMonday());
  assert.equal(copy.weeks[0].sessions[0].day_index, 2);
  assert.notEqual(copy.weeks[0].sessions[0].id, p.weeks[0].sessions[0].id);
  validateProgramCalendar(copy);
});
test("Rome creation dates, DST, leap years and year boundaries are calendar dates", () => {
  assert.equal(currentMonday(new Date("2026-10-18T22:30:00Z")), "2026-10-19");
  assert.equal(currentMonday(new Date("2026-10-25T23:30:00Z")), "2026-10-26");
  assert.equal(currentMonday(new Date("2026-03-29T22:30:00Z")), "2026-03-30");
  assert.equal(dayLabel("2026-10-19", 0, 0), "Lunedì – 19/10/2026");
  assert.equal(dayLabel("2026-10-19", 1, 6), "Domenica – 01/11/2026");
  assert.equal(calendarDate("2024-02-26", 3), "2024-02-29");
  assert.equal(calendarDate("2026-12-28", 6), "2027-01-03");
});
test("calendar validation rejects invalid dates, duplicate/out of range days and incomplete associations", () => {
  const p = newProgram("Test", null);
  p.weeks[0].sessions = [{ ...newSession(), day_index: 0 }];
  for (const date of [
    "2026-02-30",
    "2026-10-20",
    "0000-01-03",
    "2026-1-1",
    "9999-12-27",
    "garbage",
  ]) {
    assert.throws(() => validateProgramCalendar({ ...p, start_date: date }));
  }
  for (const day of [-1, 7, 0.5, null, undefined]) {
    const bad = structuredClone(p);
    bad.weeks[0].sessions[0].day_index = day;
    assert.throws(() => validateProgramCalendar(bad));
  }
  assert.throws(() => validateProgramCalendar({ ...p, start_date: undefined }));
  p.weeks[0].sessions.push({ ...newSession(), day_index: 0 });
  assert.throws(() => validateProgramCalendar(p));
  p.weeks[0].sessions = [newSession()];
  delete p.start_date;
  assert.doesNotThrow(() => validateProgramCalendar(p));
});
test("week dates follow positions while copied and moved content keeps its day", () => {
  const p = newProgram("Test", null);
  p.start_date = "2026-10-19";
  p.weeks[0].sessions = [{ ...newSession("Original"), day_index: 4 }];
  p.weeks.push(copyWeek(p.weeks[0]));
  const id = p.weeks[0].id;
  p.weeks = moveProgramWeek(p.weeks, p.weeks[1].id, id);
  assert.equal(p.weeks[1].id, id);
  assert.equal(
    dayLabel(p.start_date, 1, p.weeks[1].sessions[0].day_index!),
    "Venerdì – 30/10/2026",
  );
  p.weeks.shift();
  assert.equal(
    dayLabel(p.start_date, 0, p.weeks[0].sessions[0].day_index!),
    "Venerdì – 23/10/2026",
  );
});

test("session movement preserves content and identity, swaps occupied days and rejects invalid targets", async () => {
  const { moveProgramSession } = await import("../src/programs.ts");
  const sessions = [0, 1, 3].map((day_index) => ({
    ...newSession(`Sessione ${day_index + 1}`),
    day_index,
  }));
  sessions[1].rows[0].notes = "Keep this prescription";
  const week = { id: "w", name: "Week", sessions };
  const moved = moveProgramSession(week, sessions[1].id, { day: 3 });
  assert.equal(moved.sessions[2].id, sessions[1].id);
  assert.equal(moved.sessions[1].id, sessions[2].id);
  assert.equal(moved.sessions[2].rows, sessions[1].rows);
  assert.equal(week.sessions[1].day_index, 1);
  const empty = moveProgramSession(moved, sessions[1].id, { day: 5 });
  assert.deepEqual(
    empty.sessions.map((s) => s.day_index),
    [0, 1, 5],
  );
  assert.equal(moveProgramSession(week, "missing", { day: 4 }), week);
  for (const day of [-1, 7, 1.5, 1])
    assert.equal(moveProgramSession(week, sessions[1].id, { day }), week);
  assert.equal(
    moveProgramSession(week, sessions[1].id, { beforeId: null }),
    week,
  );
});

test("legacy session movement inserts before a target or at the end without losing other sessions", async () => {
  const { moveProgramSession } = await import("../src/programs.ts");
  const sessions = [1, 2, 3, 4].map((n) => newSession(`Sessione ${n}`));
  const week = { id: "w", name: "Week", sessions };
  const moved = moveProgramSession(week, sessions[1].id, { beforeId: null });
  assert.deepEqual(moved.sessions, [
    sessions[0],
    sessions[2],
    sessions[3],
    sessions[1],
  ]);
  assert.deepEqual(
    moveProgramSession(moved, sessions[1].id, { beforeId: sessions[0].id })
      .sessions,
    [sessions[1], sessions[0], sessions[2], sessions[3]],
  );
  assert.equal(
    moveProgramSession(week, sessions[1].id, { beforeId: sessions[1].id }),
    week,
  );
  assert.equal(
    moveProgramSession(week, sessions[1].id, { beforeId: sessions[2].id }),
    week,
  );
  assert.equal(
    moveProgramSession(week, sessions[1].id, { beforeId: "missing" }),
    week,
  );
  assert.equal(moveProgramSession(week, sessions[1].id, { day: 3 }), week);
});
