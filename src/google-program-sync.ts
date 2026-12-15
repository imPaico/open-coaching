import { programApi, sheetUrl } from "./google-workspace";
import type { DriveItem } from "./google-program-drive";
import type { SheetPlan } from "./google-program-layout";
import {
  blankBook,
  ensureCompatible,
  lockRequests,
  lockTime,
  readResults,
  releaseLocks,
  writeRequests,
  type RemoteBook,
} from "./google-program-sheet";

const path = (file: DriveItem) => "/" + encodeURIComponent(file.id);
const read = (account: string, file: DriveItem) =>
  programApi<RemoteBook>(
    account,
    "sheets",
    path(file) +
      "?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),protectedRanges(protectedRangeId,range,description,warningOnly),merges,data(rowData(values(userEnteredValue,note))))",
  );
const batch = (account: string, file: DriveItem, requests: object[]) =>
  programApi(account, "sheets", path(file) + ":batchUpdate", "POST", {
    requests,
  });
function inspect(book: RemoteBook, file: DriveItem) {
  const { ocProgram, ocClient, ocState } = file.appProperties;
  if (!ocProgram || !ocClient)
    throw new Error("Collegamento al programma mancante.");
  return ocState === "pending" && blankBook(book)
    ? undefined
    : readResults(book, ocProgram, ocClient);
}
export async function inspectSheet(account: string, file: DriveItem) {
  const book = await read(account, file);
  const locked = lockTime(book);
  return { previous: locked ? undefined : await inspect(book, file), locked };
}
export async function recoverSheet(account: string, file: DriveItem) {
  const book = await read(account, file);
  // A concurrent edit can make the grid incompatible. Still allow the
  // owner to remove only our temporary protections without rewriting it.
  const time = lockTime(book);
  if (!time) return;
  if (Date.now() - time < 120000)
    throw new Error(
      "Un aggiornamento potrebbe essere in corso. Riprova dopo due minuti.",
    );
  await batch(account, file, releaseLocks(book));
}

export async function syncSheet(
  account: string,
  file: DriveItem,
  plan: SheetPlan,
) {
  if (
    file.appProperties.ocProgram !== plan.program ||
    file.appProperties.ocClient !== plan.client
  )
    throw new Error("Il documento non corrisponde al programma.");
  const original = await read(account, file);
  if (lockTime(original))
    throw new Error(
      "Aggiornamento in corso o interrotto. Riapri la finestra per ripristinare la modifica delle celle.",
    );
  const before = await inspect(original, file);
  if (before) ensureCompatible(plan, before);
  const owner = Date.now() + "/" + crypto.randomUUID();
  try {
    await batch(account, file, lockRequests(original, owner));
    const locked = await read(account, file);
    const previous = await inspect(locked, file);
    const requests = await writeRequests(
      locked,
      plan,
      sheetUrl(file.id),
      owner,
      previous,
    );
    // Removing the temporary protections and writing the weeks must succeed together.
    await batch(account, file, requests);
  } catch (error) {
    try {
      const unlock = releaseLocks(await read(account, file), owner);
      if (unlock.length) await batch(account, file, unlock);
    } catch {
      throw new Error(
        "Aggiornamento non verificato. Riconnettiti e riapri la finestra per controllare il foglio e ripristinare le celle.",
      );
    }
    throw error;
  }
  if (file.appProperties.ocState === "pending") {
    await programApi(account, "drive", path(file), "PATCH", {
      appProperties: { ocState: "ready" },
    });
  }
}
