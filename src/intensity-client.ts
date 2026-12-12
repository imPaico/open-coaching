import type { Program } from "./model";
import type { Calculation } from "./intensity";
import type {
  IntensityConversionInput,
  IntensityConversion,
} from "./intensity-migration";
export const calculateAsync = (program: Program, signal?: AbortSignal) =>
  runWorker<Record<string, Calculation>>({ program }, signal);
export const convertIntensityAsync = (input: IntensityConversionInput) =>
  runWorker<IntensityConversion>({ conversion: input });
function runWorker<T>(input: unknown, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./intensity.worker.ts", import.meta.url),
      { type: "module" },
    );
    const finish = (error?: Error, value?: T) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value!);
    };
    const abort = () => finish(new Error("Calcolo annullato"));
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "Tempo di calcolo superato: controlla le regex nelle impostazioni.",
          ),
        ),
      2000,
    );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) {
      abort();
      return;
    }
    worker.onmessage = ({ data }) =>
      finish(data.error ? new Error(data.error) : undefined, data.value);
    worker.onerror = () => finish(new Error("Calcolatore non disponibile"));
    worker.postMessage(input);
  });
}
