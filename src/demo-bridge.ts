import type { DemoOptions, DemoResult } from "./demo-data";

export function connectDemo(
  seed: (options: DemoOptions) => Promise<DemoResult>,
) {
  const hot = import.meta.hot;
  if (!import.meta.env.DEV || !hot) return () => {};
  const ready = () => hot.send("demo:ready", { origin: location.origin });
  const run = async ({ id, options }: { id: string; options: DemoOptions }) => {
    try {
      hot.send("demo:result", { id, result: await seed(options) });
    } catch (error) {
      hot.send("demo:result", {
        id,
        error:
          error instanceof Error ? error.message : "Inserimento non riuscito.",
      });
    }
  };
  hot.on("demo:seed", run);
  hot.on("vite:ws:connect", ready);
  ready();
  return () => {
    hot.send("demo:gone");
    hot.off("demo:seed", run);
    hot.off("vite:ws:connect", ready);
  };
}
