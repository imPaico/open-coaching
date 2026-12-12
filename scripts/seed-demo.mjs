const args = process.argv.slice(2);
try {
  let url = "http://localhost:4181";
  const options = {};
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i],
      value = args[i + 1];
    if (!["--url", "--date"].includes(flag) || !value || seen.has(flag))
      throw new Error(
        "Uso: npm run seed:demo -- [--url http://localhost:4181] [--date YYYY-MM-DD]",
      );
    seen.add(flag);
    if (flag === "--url") url = value;
    else options.date = value;
  }
  const target = new URL(url);
  if (
    target.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.pathname !== "/"
  )
    throw new Error(
      "--url deve indicare l’origine HTTP locale del server di sviluppo.",
    );
  if (
    options.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(options.date) ||
      !Number.isFinite(Date.parse(`${options.date}T00:00:00Z`)) ||
      new Date(`${options.date}T00:00:00Z`).toISOString().slice(0, 10) !==
        options.date)
  )
    throw new Error("Usa una data valida YYYY-MM-DD.");
  console.log(`Inserimento demo nell’archivio aperto su ${target.origin}…`);
  const response = await fetch(new URL("/__dev/seed-demo", target), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options),
    signal: AbortSignal.timeout(35000),
    redirect: "error",
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "Questo server non supporta il comando: usa npm run dev e ricarica l’app.",
    );
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error ?? "Inserimento non riuscito.");
  if (!["created", "exists"].includes(result.status) || !result.counts)
    throw new Error("Risposta non valida: esito non confermato.");
  console.log(
    result.status === "created"
      ? "Cliente Luca Demo salvato nel database."
      : "Cliente demo già presente: dati e modifiche conservati.",
  );
  const c = result.counts;
  console.log(
    `${c.programs} programmi · ${c.weeks} settimane · ${c.sessions} sessioni · ${c.rows} esercizi · ${c.measurements} rilevazioni RM · ${c.bodyMeasurements} schede misure`,
  );
} catch (error) {
  console.error(
    ["TimeoutError", "AbortError"].includes(error.name)
      ? "Tempo scaduto: esito non confermato. Ripeti il comando; il cliente demo non verrà duplicato."
      : error.cause?.code === "ECONNREFUSED" || error.message === "fetch failed"
        ? "Server non raggiungibile. Avvia npm run dev -- --port 4181, apri l’app e riprova."
        : error.message,
  );
  process.exitCode = 1;
}
