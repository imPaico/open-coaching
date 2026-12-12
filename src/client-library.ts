import type { Folder, Snapshot } from "./model.ts";
import { validateFolders } from "./programs.ts";

/** Used only after validating a legacy archive, before committing its conversion. */
export function upgradeClientLibrary(data: Snapshot): Snapshot {
  validateFolders(data.folders);
  const originals = new Map(data.folders.map((f) => [f.id, f]));
  const copies = new Map<string, Folder>();
  const folders: Folder[] = [];
  const programs = data.programs
    .filter((p) => p.client_id)
    .map((program) => {
      const path: Folder[] = [];
      let id = program.folder_id;
      while (id) {
        const folder = originals.get(id);
        if (!folder) throw new Error("Cartella non disponibile.");
        path.unshift(folder);
        id = folder.parent_id;
      }
      let parent: string | null = null;
      for (const folder of path) {
        const key = JSON.stringify([program.client_id, folder.id]);
        let copy = copies.get(key);
        if (!copy) {
          copy = {
            ...folder,
            id: crypto.randomUUID(),
            client_id: program.client_id!,
            parent_id: parent,
          };
          copies.set(key, copy);
          folders.push(copy);
        }
        parent = copy.id;
      }
      return { ...program, folder_id: parent };
    });
  return { ...data, folders, programs };
}

export function validateClientLibrary(data: Snapshot) {
  const clients = new Set(data.clients?.map((c) => c.id));
  const folders = new Map(data.folders.map((f) => [f.id, f]));
  for (const folder of data.folders) {
    if (
      !folder.client_id ||
      !clients.has(folder.client_id) ||
      (folder.parent_id &&
        folders.get(folder.parent_id)?.client_id !== folder.client_id)
    )
      throw new Error(
        "La cartella deve appartenere allo stesso cliente della cartella padre.",
      );
  }
  for (const program of data.programs) {
    if (
      !program.client_id ||
      !clients.has(program.client_id) ||
      (program.folder_id &&
        folders.get(program.folder_id)?.client_id !== program.client_id)
    )
      throw new Error(
        "Il programma deve appartenere a un cliente e alle sue cartelle.",
      );
  }
}
