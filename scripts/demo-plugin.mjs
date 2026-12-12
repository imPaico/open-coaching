import { randomUUID } from "node:crypto";

const loopback = (address) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address);
const localHost = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
export function demoPlugin() {
  return {
    name: "local-demo-seed",
    apply: "serve",
    configureServer(server) {
      const clients = new Map();
      let pending;
      const reply = (res, status, body) => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(body));
      };
      server.ws.on("demo:ready", (data, client) => {
        if (typeof data?.origin !== "string") return;
        try {
          const url = new URL(data.origin);
          if (url.protocol === "http:" && localHost(url.hostname)) {
            clients.set(client, url.origin);
            client.send("demo:registered");
          }
        } catch {
          /* Ignore malformed registration. */
        }
      });
      server.ws.on("demo:gone", (_, client) => clients.delete(client));
      server.ws.on("demo:result", (data, client) => {
        if (!pending || pending.client !== client || data?.id !== pending.id)
          return;
        const current = pending;
        pending = undefined;
        clearTimeout(current.timer);
        if (data.error) reply(current.res, 409, { error: String(data.error) });
        else if (["created", "exists"].includes(data.result?.status))
          reply(current.res, 200, data.result);
        else
          reply(current.res, 502, {
            error: "Risposta dell’app non valida: esito non confermato.",
          });
      });
      server.middlewares.use("/__dev/seed-demo", async (req, res) => {
        let target;
        try {
          target = new URL(`http://${req.headers.host}`);
        } catch {
          reply(res, 400, { error: "Indirizzo non valido." });
          return;
        }
        // This write endpoint is for a local terminal, never a browser or a remote caller.
        if (
          req.method !== "POST" ||
          !loopback(req.socket.remoteAddress) ||
          !localHost(target.hostname) ||
          req.headers.origin ||
          req.headers["sec-fetch-site"] ||
          req.headers["content-type"] !== "application/json"
        ) {
          reply(res, 403, {
            error: "Comando disponibile soltanto dal terminale locale.",
          });
          return;
        }
        try {
          let body = "";
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 1024) throw new Error("Richiesta troppo grande.");
          }
          const options = JSON.parse(body);
          if (
            !options ||
            typeof options !== "object" ||
            Array.isArray(options) ||
            Object.keys(options).some((k) => k !== "date") ||
            (options.date !== undefined &&
              (typeof options.date !== "string" ||
                !/^\d{4}-\d{2}-\d{2}$/.test(options.date)))
          )
            throw new Error("Opzioni demo non valide.");
          if (pending)
            throw new Error(
              "Un inserimento demo è già in corso. Attendi il risultato.",
            );
          for (const client of clients.keys())
            if (!server.ws.clients.has(client)) clients.delete(client);
          const matches = [...clients].filter(
            ([, origin]) => origin === target.origin,
          );
          if (!matches.length)
            throw new Error(
              `Apri o ricarica l’app su ${target.origin} nello stesso browser del tuo archivio, poi riprova.`,
            );
          if (matches.length > 1)
            throw new Error(
              "Più browser hanno un archivio aperto a questo indirizzo. Lascia aperto soltanto quello da popolare e riprova.",
            );
          const client = matches[0][0];
          const id = randomUUID();
          const timer = setTimeout(() => {
            pending = undefined;
            reply(res, 504, {
              error:
                "Tempo scaduto: esito non confermato. Riapri l’app e ripeti il comando; il cliente demo non verrà duplicato.",
            });
          }, 30000);
          pending = { client, id, timer, res };
          client.send("demo:seed", { id, options });
        } catch (error) {
          if (pending?.res === res) {
            clearTimeout(pending.timer);
            pending = undefined;
          }
          reply(res, 409, { error: error.message });
        }
      });
      server.httpServer?.once("close", () => {
        if (pending) {
          clearTimeout(pending.timer);
          reply(pending.res, 503, {
            error:
              "Server chiuso: esito non confermato. Ripeti il comando dopo il riavvio.",
          });
        }
        clients.clear();
      });
    },
  };
}
