import { programApi } from "./google-workspace";
import type { Client } from "./intensity";
import type { Program } from "./model";

const folder = "application/vnd.google-apps.folder";
const sheet = "application/vnd.google-apps.spreadsheet";
const fields = "id,name,parents,shared,mimeType,appProperties";
export type DriveItem = {
  id: string;
  name: string;
  shared?: boolean;
  parents?: string[];
  mimeType: string;
  appProperties: {
    ocClient?: string;
    ocProgram?: string;
    ocRoot?: string;
    ocState?: string;
  };
};
export type Destination = {
  root?: DriveItem;
  folder?: DriveItem;
  file?: DriveItem;
};
export type Directory = {
  root?: DriveItem;
  folder?: DriveItem;
  programs: Map<string, DriveItem>;
};
function unique(items: DriveItem[]) {
  if (items.length > 1)
    throw new Error(
      "Più cartelle Open Coaching corrispondono alla destinazione. Controlla Drive.",
    );
  return items[0] as DriveItem | undefined;
}
export async function directory(
  account: string,
  clientId: string,
): Promise<Directory> {
  const files: DriveItem[] = [];
  const id = clientId.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
  const params = new URLSearchParams({
    q:
      "trashed = false and 'me' in owners and ((appProperties has { key='ocRoot' and value='1' } and 'root' in parents) or appProperties has { key='ocClient' and value='" +
      id +
      "' })",
    spaces: "drive",
    fields: "nextPageToken,incompleteSearch,files(" + fields + ")",
    pageSize: "1000",
  });
  for (;;) {
    const page = await programApi<{
      files: DriveItem[];
      nextPageToken?: string;
      incompleteSearch?: boolean;
    }>(account, "drive", "?" + params);
    if (page.incompleteSearch || !page.files)
      throw new Error("Ricerca Drive incompleta. Riprova.");
    files.push(...page.files);
    if (!page.nextPageToken) break;
    params.set("pageToken", page.nextPageToken);
  }
  const root = unique(
    files.filter(
      (f) => f.mimeType === folder && f.appProperties.ocRoot === "1",
    ),
  );
  const child = unique(
    files.filter(
      (f) => f.mimeType === folder && f.appProperties.ocClient === clientId,
    ),
  );
  if (child && (!root || !child.parents?.includes(root.id)))
    throw new Error(
      "La cartella del cliente è stata spostata. Riportala nella cartella Open Coaching in Drive.",
    );
  const programs = new Map<string, DriveItem>();
  for (const file of files) {
    const p = file.appProperties.ocProgram;
    if (
      file.mimeType !== sheet ||
      !p ||
      file.appProperties.ocClient !== clientId
    )
      continue;
    if (programs.has(p))
      throw new Error(
        "Più fogli corrispondono allo stesso programma. Controlla le copie in Drive.",
      );
    programs.set(p, file);
  }
  return { root, folder: child, programs };
}
export function destination(dir: Directory, program: string): Destination {
  const file = dir.programs.get(program);
  if (file && (!dir.folder || !file.parents?.includes(dir.folder.id)))
    throw new Error(
      "Il foglio è stato spostato. Riportalo nella cartella del cliente prima di aggiornare.",
    );
  return { root: dir.root, folder: dir.folder, file };
}
export function shared(d: Destination) {
  return !!(d.root?.shared || d.folder?.shared);
}
export async function ensureFile(
  account: string,
  client: Client,
  program: Program,
  expected: Destination,
) {
  const current = destination(await directory(account, client.id), program.id);
  if (
    current.root?.id !== expected.root?.id ||
    current.folder?.id !== expected.folder?.id ||
    current.file?.id !== expected.file?.id ||
    shared(current) !== shared(expected)
  )
    throw new Error(
      "La destinazione su Drive è cambiata. Riapri la finestra e controlla il percorso.",
    );
  if (current.file) return current.file;
  const create = (
    name: string,
    mimeType: string,
    parent: string,
    appProperties: DriveItem["appProperties"],
  ) =>
    programApi<DriveItem>(account, "drive", "?fields=" + fields, "POST", {
      name,
      mimeType,
      parents: [parent],
      appProperties,
    });
  const root =
    current.root ??
    (await create("Open Coaching", folder, "root", { ocRoot: "1" }));
  const child =
    current.folder ??
    (await create(client.name, folder, root.id, { ocClient: client.id }));
  if (!!(root.shared || child.shared) !== shared(expected))
    throw new Error(
      "I permessi della cartella sono cambiati. Controlla Drive e riprova.",
    );
  return create(program.name, sheet, child.id, {
    ocClient: client.id,
    ocProgram: program.id,
    ocState: "pending",
  });
}

type Permission = {
  type: string;
  emailAddress?: string;
  role: string;
  id: string;
  deleted?: boolean;
};
export async function inviteEditor(
  account: string,
  file: DriveItem,
  client: Client,
) {
  const email = client.email.trim();
  if (!email || file.appProperties.ocClient !== client.id)
    throw new Error("Verifica l’email nell’anagrafica cliente.");
  const path = "/" + encodeURIComponent(file.id) + "/permissions";
  const params = new URLSearchParams({
    fields: "nextPageToken,permissions(id,emailAddress,role,type,deleted)",
    pageSize: "100",
  });
  for (;;) {
    const page = await programApi<{
      permissions: Permission[];
      nextPageToken?: string;
    }>(account, "drive", path + "?" + params);
    const existing = page.permissions.find(
      (p) =>
        p.type === "user" &&
        !p.deleted &&
        p.emailAddress?.toLowerCase() === email.toLowerCase(),
    );
    if (existing) {
      if (["writer", "owner"].includes(existing.role))
        return "Il cliente ha già accesso in modifica.";
      // A file-level permission can be upgraded without creating a second grant.
      await programApi(
        account,
        "drive",
        path + "/" + encodeURIComponent(existing.id),
        "PATCH",
        { role: "writer" },
      );
      return "Accesso aggiornato a Editor.";
    }
    if (!page.nextPageToken) break;
    params.set("pageToken", page.nextPageToken);
  }
  await programApi(
    account,
    "drive",
    path + "?sendNotificationEmail=true",
    "POST",
    { type: "user", role: "writer", emailAddress: email },
  );
  return "Invito inviato a " + email + ".";
}
