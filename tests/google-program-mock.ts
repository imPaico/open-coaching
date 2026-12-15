import type { RemoteBook } from "../src/google-program-sheet.ts";

export function emptyBook(): RemoteBook {
  return {
    sheets: [
      {
        properties: {
          sheetId: 0,
          title: "Sheet1",
          gridProperties: { rowCount: 1000, columnCount: 26 },
        },
      },
    ],
  };
}

// Model the subset of batchUpdate used for a program. Commit only after
// every request has succeeded, including the protection checks.
export function applyBatch(book: RemoteBook, requests: any[]) {
  const { sheets } = structuredClone(book);
  function sheet(id: number) {
    const s = sheets.find((s) => s.properties.sheetId === id);
    if (!s) throw Error("Unknown sheet");
    return s;
  }
  for (const item of requests) {
    if (item.addProtectedRange) {
      const p = structuredClone(item.addProtectedRange.protectedRange);
      const all = sheets.flatMap((s) => s.protectedRanges ?? []);
      p.protectedRangeId ??=
        Math.max(0, ...all.map((r) => r.protectedRangeId)) + 1;
      if (all.some((r) => r.protectedRangeId === p.protectedRangeId))
        throw Error("Lock collision");
      (sheet(p.range.sheetId).protectedRanges ??= []).push(p);
    } else if (item.deleteProtectedRange) {
      const id = item.deleteProtectedRange.protectedRangeId;
      const s = sheets.find((s) =>
        s.protectedRanges?.some((r) => r.protectedRangeId === id),
      );
      if (!s) throw Error("Unknown protection");
      s.protectedRanges = s.protectedRanges!.filter(
        (r) => r.protectedRangeId !== id,
      );
    } else if (item.updateSheetProperties) {
      const p = item.updateSheetProperties.properties,
        s = sheet(p.sheetId);
      if (p.index === 0) sheets.unshift(...sheets.splice(sheets.indexOf(s), 1));
      Object.assign(s.properties, p);
    } else if (item.addSheet)
      sheets.push({ properties: item.addSheet.properties });
    else if (item.deleteSheet)
      sheets.splice(sheets.indexOf(sheet(item.deleteSheet.sheetId)), 1);
    else if (item.unmergeCells)
      sheet(item.unmergeCells.range.sheetId).merges = [];
    else if (item.mergeCells)
      (sheet(item.mergeCells.range.sheetId).merges ??= []).push(
        item.mergeCells.range,
      );
    else if (item.updateCells) {
      const { start, rows } = item.updateCells;
      const s = sheet(start.sheetId);
      if (
        rows.length !== s.properties.gridProperties.rowCount ||
        rows.some(
          (r: any) =>
            r.values.length !== s.properties.gridProperties.columnCount,
        )
      )
        throw Error("Grid dimensions");
      s.data = [{ rowData: structuredClone(rows) }];
    } else if (!item.updateDimensionProperties)
      throw Error("Unexpected request");
  }
  book.sheets = sheets;
}
