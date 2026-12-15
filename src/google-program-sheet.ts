import {
  colors,
  formats,
  slots,
  type Block,
  type Cell,
  type Layout,
  type SheetPlan,
  type Week,
} from "./google-program-layout.ts";

type Value =
  | { stringValue: string }
  | { numberValue: number }
  | { boolValue: boolean }
  | { formulaValue: string };
type GridCell = { userEnteredValue?: Value; note?: string };
type GridRow = { values?: GridCell[] };
type Range = {
  sheetId: number;
  startColumnIndex?: number;
  startRowIndex?: number;
  endColumnIndex?: number;
  endRowIndex?: number;
};
type Protection = {
  protectedRangeId: number;
  description?: string;
  warningOnly?: boolean;
  range: Range;
};
export type RemoteSheet = {
  properties: {
    sheetId: number;
    title: string;
    gridProperties: { rowCount: number; columnCount: number };
  };
  protectedRanges?: Protection[];
  merges?: Range[];
  data?: { rowData?: GridRow[] }[];
};
export type RemoteBook = { sheets: RemoteSheet[] };
type Header = {
  version: 1;
  program: string;
  client: string;
  format: Layout;
  week: string;
  weekCount: number;
  signature: string;
};
type Result = { block: Block; values: Map<string, Value> };
export type Previous = {
  format: Layout;
  weeks: Map<string, number>;
  results: Map<string, Result>;
};
const managed = "Open Coaching · Prescrizione";
const lockPrefix = "Open Coaching · Aggiornamento ";
const bad =
  "Struttura del foglio modificata o non riconosciuta. Controlla il documento in Drive prima di riprovare.";
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error(bad);
}
const rect = (
  sheetId: number,
  y: number,
  x: number,
  h: number,
  w: number,
): Range => ({
  sheetId,
  startRowIndex: y,
  startColumnIndex: x,
  endRowIndex: y + h,
  endColumnIndex: x + w,
});
const valueOf = (v?: Value) =>
  v && "stringValue" in v ? v.stringValue : undefined;
const rowsOf = (s: RemoteSheet) => s.data?.[0]?.rowData ?? [];
const lockId = 1400000000;
const temporary = (p: Protection) =>
  p.protectedRangeId >= lockId &&
  p.description?.startsWith(lockPrefix) &&
  /^\d+\/[\w-]+$/.test(p.description.slice(lockPrefix.length));
const locks = (s: RemoteSheet) => (s.protectedRanges ?? []).filter(temporary);
const permanent = (s: RemoteSheet) =>
  (s.protectedRanges ?? []).filter((p) => !temporary(p));
export function blankBook(book: RemoteBook) {
  return (
    book.sheets.length === 1 &&
    !permanent(book.sheets[0]).length &&
    !book.sheets[0].merges?.length &&
    !rowsOf(book.sheets[0]).some((row) =>
      row.values?.some((c) => c.userEnteredValue || c.note),
    )
  );
}

// A hidden, protected last column records each block at its actual start row.
// Fingerprint every fixed cell and merge, never the athlete's values.
async function signature(sheet: RemoteSheet, header: Header, blocks: Block[]) {
  const {
    title,
    gridProperties: { rowCount: h, columnCount: w },
  } = sheet.properties;
  const free = new Set(
    blocks.flatMap((b) => slots(b, header.format).map((c) => c.y + ":" + c.x)),
  );
  const fixed: unknown[] = [];
  rowsOf(sheet).forEach((row, y) =>
    row.values?.forEach((c, x) => {
      check(!c.note);
      const v = c.userEnteredValue;
      if (
        !v ||
        (y === 0 && x === w - 1) ||
        free.has(y + ":" + x) ||
        valueOf(v) === ""
      )
        return;
      fixed.push([y, x, v]);
    }),
  );
  const merges = (sheet.merges ?? [])
    .map((r) => [
      r.startRowIndex ?? 0,
      r.startColumnIndex ?? 0,
      r.endRowIndex,
      r.endColumnIndex,
    ])
    .sort();
  const data = JSON.stringify([
    header.program,
    header.client,
    header.week,
    header.weekCount,
    header.format,
    title,
    h,
    w,
    merges,
    fixed,
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(data),
  );
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function decode<T>(s?: string): T {
  try {
    return JSON.parse(s ?? "");
  } catch {
    throw new Error(bad);
  }
}
export async function readResults(
  book: RemoteBook,
  program: string,
  client: string,
): Promise<Previous> {
  const results = new Map<string, Result>(),
    weeks = new Map<string, number>();
  let format: Layout | undefined;
  for (const sheet of book.sheets) {
    const {
      sheetId,
      gridProperties: { columnCount: w, rowCount: h },
    } = sheet.properties;
    const rows = rowsOf(sheet);
    const protection = permanent(sheet);
    check(
      protection.length === 1 &&
        protection[0].description === managed &&
        !protection[0].warningOnly,
    );
    const marker = (row: GridRow) =>
      valueOf(row.values?.[w - 1]?.userEnteredValue);
    const header = decode<Header>(marker(rows[0] ?? {}));
    check(
      header?.version === 1 &&
        header.program === program &&
        header.client === client &&
        header.weekCount === book.sheets.length &&
        Object.hasOwn(formats, header.format) &&
        (!format || format === header.format) &&
        !weeks.has(header.week),
    );
    format = header.format;
    weeks.set(header.week, sheetId);
    const blocks: Block[] = [];
    for (const [y, row] of rows.entries()) {
      if (!y || !marker(row)) continue;
      const b = decode<Block>(marker(row));
      check(
        b?.start === y &&
          typeof b.id === "string" &&
          !results.has(b.id) &&
          Number.isInteger(b.count) &&
          b.count > 0 &&
          b.count <= 100,
      );
      blocks.push(b);
      const values = new Map<string, Value>();
      for (const slot of slots(b, format)) {
        check(slot.y < h && slot.x < w - 1);
        const v = rows[slot.y]?.values?.[slot.x]?.userEnteredValue;
        if (!v || valueOf(v) === "") continue;
        if ("formulaValue" in v)
          throw new Error(
            b.context +
              " · " +
              b.label +
              " contiene una formula nell’eseguito. Sostituiscila con il valore prima di aggiornare.",
          );
        values.set(slot.set + ":" + slot.field, v);
      }
      results.set(b.id, { block: b, values });
    }
    check(header.signature === (await signature(sheet, header, blocks)));
  }
  check(format);
  return { format, results, weeks };
}

export function ensureCompatible(plan: SheetPlan, previous: Previous) {
  const next = new Map(
    plan.weeks.flatMap((w) => w.blocks.map((b) => [b.id, b] as const)),
  );
  for (const { block: b, values } of previous.results.values()) {
    if (!values.size) continue;
    const target = next.get(b.id);
    const changed = !target || b.exercise !== target.exercise;
    for (const key of values.keys()) {
      const set = Number(key.split(":")[0]);
      if (!changed && set <= target.count) continue;
      const fields = [...values]
        .filter(([k]) => k.startsWith(set + ":"))
        .map(([k, v]) => k.split(":")[1] + " " + String(Object.values(v)[0]))
        .join(", ");
      throw new Error(
        b.context +
          " · " +
          b.label +
          " · " +
          (set ? "Serie " + set : "Feedback") +
          " già compilata (" +
          fields +
          "). " +
          (changed
            ? "L’esercizio è stato sostituito o eliminato."
            : "Il nuovo programma prevede " + target.count + " serie.") +
          " Aggiornamento bloccato per conservare i risultati.",
      );
    }
  }
}

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return {
    red: (n >> 16) / 255,
    green: ((n >> 8) & 255) / 255,
    blue: (n & 255) / 255,
  };
}
function gridCell(c: Cell, sheetId: number, file: string) {
  const dark = c.style === "title" || c.style === "exercise";
  const textFormat = {
    bold:
      dark ||
      c.style === "session" ||
      c.style === "label" ||
      !!c.color ||
      c.link !== undefined,
    foregroundColor: rgb(
      c.color ||
        (dark ? "#FFFFFF" : c.link !== undefined ? "#116345" : "#172B24"),
    ),
    fontSize: dark ? 11 : 10,
    ...(c.link !== undefined && {
      underline: true,
      link: {
        uri: file + "#gid=" + sheetId + "&range=A" + (c.link + 1),
      },
    }),
  };
  return {
    ...(c.value !== "" && {
      userEnteredValue:
        typeof c.value === "number"
          ? { numberValue: c.value }
          : { stringValue: c.value },
    }),
    userEnteredFormat: {
      backgroundColor: rgb(colors[c.style]),
      textFormat,
      verticalAlignment: "MIDDLE",
      wrapStrategy: "WRAP",
      horizontalAlignment:
        c.style === "input" || typeof c.value === "number" ? "CENTER" : "LEFT",
    },
  };
}
function dimensions(
  id: number,
  dimension: "ROWS" | "COLUMNS",
  sizes: number[],
) {
  const requests: object[] = [];
  for (let i = 0; i < sizes.length;) {
    let end = i + 1;
    while (end < sizes.length && sizes[end] === sizes[i]) end++;
    requests.push({
      updateDimensionProperties: {
        range: { sheetId: id, dimension, startIndex: i, endIndex: end },
        properties: { pixelSize: sizes[i] },
        fields: "pixelSize",
      },
    });
    i = end;
  }
  return requests;
}
async function render(
  week: Week,
  plan: SheetPlan,
  id: number,
  file: string,
  previous?: Previous,
) {
  const width = week.widths.length;
  const merges: Range[] = [],
    free: Range[] = [];
  const rows = week.lines.map((line, y) => {
    const values: (GridCell & { userEnteredFormat?: object })[] = [];
    for (const c of line.cells) {
      const x = values.length,
        n = c.span ?? 1;
      if (n > 1) merges.push(rect(id, y, x, 1, n));
      values.push(gridCell(c, id, file));
      for (let j = 1; j < n; j++) values.push({});
    }
    while (values.length <= width) values.push({});
    return { values };
  });
  for (const b of week.blocks) {
    rows[b.start].values[width] = {
      userEnteredValue: { stringValue: JSON.stringify(b) },
    };
    const a = plan.format === "A";
    free.push(
      rect(id, b.start + (a ? 2 : 4), 2, a ? 3 : b.count, a ? b.count : 3),
      rect(id, b.start + (a ? 5 : 4 + b.count), 1, 1, width - 1),
    );
    const prior = previous?.results.get(b.id)?.values;
    for (const slot of slots(b, plan.format)) {
      const v = prior?.get(slot.set + ":" + slot.field);
      if (v) rows[slot.y].values[slot.x].userEnteredValue = v;
    }
  }
  const header: Header = {
    version: 1,
    program: plan.program,
    client: plan.client,
    week: week.id,
    weekCount: plan.weeks.length,
    format: plan.format,
    signature: "",
  };
  const properties = {
    sheetId: id,
    title: week.title,
    gridProperties: {
      rowCount: rows.length,
      columnCount: width + 1,
      hideGridlines: true,
      frozenRowCount: 2,
    },
  };
  header.signature = await signature(
    { properties, merges, data: [{ rowData: rows }] },
    header,
    week.blocks,
  );
  rows[0].values[width] = {
    userEnteredValue: { stringValue: JSON.stringify(header) },
  };
  const requests: object[] = [
    {
      updateCells: {
        start: { sheetId: id, rowIndex: 0, columnIndex: 0 },
        rows,
        fields:
          "userEnteredValue,userEnteredFormat,dataValidation,textFormatRuns",
      },
    },
    ...merges.map((range) => ({
      mergeCells: { range, mergeType: "MERGE_ALL" },
    })),
    ...dimensions(
      id,
      "ROWS",
      week.lines.map((l) => l.height),
    ),
    ...dimensions(id, "COLUMNS", week.widths),
    ...[false, true].map((hiddenByUser) => ({
      updateDimensionProperties: {
        range: {
          sheetId: id,
          dimension: "COLUMNS",
          startIndex: hiddenByUser ? width : 0,
          endIndex: hiddenByUser ? width + 1 : width,
        },
        properties: { hiddenByUser },
        fields: "hiddenByUser",
      },
    })),
    {
      addProtectedRange: {
        protectedRange: {
          range: { sheetId: id },
          description: managed,
          warningOnly: false,
          editors: { users: [] },
          unprotectedRanges: free,
        },
      },
    },
  ];
  return { properties, requests };
}

export const releaseLocks = (book: RemoteBook, owner?: string) =>
  book.sheets.flatMap((s) =>
    locks(s)
      .filter((p) => !owner || p.description === lockPrefix + owner)
      .map((p) => ({
        deleteProtectedRange: { protectedRangeId: p.protectedRangeId },
      })),
  );
export function lockRequests(book: RemoteBook, owner: string) {
  return book.sheets.map(
    ({ properties: { sheetId, gridProperties: g } }, i) => ({
      addProtectedRange: {
        protectedRange: {
          protectedRangeId: lockId + i,
          description: lockPrefix + owner,
          range: rect(sheetId, 0, 0, g.rowCount, g.columnCount),
          warningOnly: false,
          editors: { users: [] },
        },
      },
    }),
  );
}
export function lockTime(book: RemoteBook) {
  const lock = book.sheets.flatMap(locks)[0];
  return lock
    ? Number(lock.description!.slice(lockPrefix.length).split("/")[0]) || 1
    : 0;
}

// Keep original sheet IDs so existing deep links survive a format change.
export async function writeRequests(
  book: RemoteBook,
  plan: SheetPlan,
  file: string,
  owner: string,
  previous?: Previous,
) {
  if (previous) ensureCompatible(plan, previous);
  const unlock = releaseLocks(book, owner);
  check(
    unlock.length === book.sheets.length &&
      releaseLocks(book).length === unlock.length,
  );
  const requests: object[] = [...unlock];
  const ids = new Set(book.sheets.map((s) => s.properties.sheetId));
  const used = new Set<number>();
  // Free all titles before assigning them again (weeks can swap names).
  for (const sheet of book.sheets) {
    const sheetId = sheet.properties.sheetId;
    for (const p of permanent(sheet))
      requests.push({
        deleteProtectedRange: { protectedRangeId: p.protectedRangeId },
      });
    if (sheet.merges?.length)
      requests.push({ unmergeCells: { range: { sheetId } } });
    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId,
          title: "_oc_" + sheetId + "_" + crypto.randomUUID(),
        },
        fields: "title",
      },
    });
  }
  let fresh = 1;
  for (const [index, week] of plan.weeks.entries()) {
    let id =
      previous?.weeks.get(week.id) ??
      (!previous && index === 0
        ? book.sheets[0].properties.sheetId
        : undefined);
    if (id === undefined) {
      while (ids.has(fresh)) fresh++;
      id = fresh++;
    }
    used.add(id);
    const { properties, requests: body } = await render(
      week,
      plan,
      id,
      file,
      previous,
    );
    if (ids.has(id)) {
      requests.push({
        updateSheetProperties: {
          properties,
          fields:
            "title,gridProperties.rowCount,gridProperties.columnCount,gridProperties.hideGridlines,gridProperties.frozenRowCount",
        },
      });
    } else requests.push({ addSheet: { properties } });
    requests.push(...body);
  }
  for (const id of ids)
    if (!used.has(id)) requests.push({ deleteSheet: { sheetId: id } });
  // Inserting at zero in reverse order avoids Sheets' before-move index rules.
  for (const sheetId of [...used].reverse())
    requests.push({
      updateSheetProperties: {
        properties: { sheetId, index: 0 },
        fields: "index",
      },
    });
  return requests;
}
