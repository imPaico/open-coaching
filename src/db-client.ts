import type { Requests, Request, Response } from "./model";
const worker = new Worker(new URL("./db.worker.ts", import.meta.url), {
  type: "module",
});
let sequence = 0;
const pending = new Map<
  number,
  { resolve: (data: unknown) => void; reject: (error: Error) => void }
>();
let failed: Error | undefined;
worker.onmessage = ({ data }: MessageEvent<Response>) => {
  const item = pending.get(data.id);
  if (!item) return;
  pending.delete(data.id);
  if (data.error)
    item.reject(
      Object.assign(new Error(data.error.message), { code: data.error.code }),
    );
  else item.resolve(data.data);
};
worker.onerror = () => {
  failed = new Error(
    "Il database non è disponibile. Ricarica la pagina; se il problema continua, usa un browser desktop aggiornato.",
  );
  for (const item of pending.values()) item.reject(failed);
  pending.clear();
};
export function request<K extends keyof Requests>(
  action: K,
  input: Requests[K]["input"],
): Promise<Requests[K]["output"]> {
  if (failed) return Promise.reject(failed);
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, {
      resolve: (data) => resolve(data as Requests[K]["output"]),
      reject,
    });
    worker.postMessage({ id, action, input } as Request);
  });
}
