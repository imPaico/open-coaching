import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
test("CLI rejects malformed options and non-local targets before sending", () => {
  for (const args of [
    ["--date", "2026-02-30"],
    ["--date"],
    ["--url", "https://example.com"],
    ["--url", "http://localhost:4181/other"],
    ["--sql", "DELETE"],
    ["--date", "2026-10-30", "--date", "2026-10-31"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["scripts/seed-demo.mjs", ...args],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.length);
  }
});
test("production assets exclude generator and development transport", () => {
  const files = readdirSync("dist/client/assets").filter(
    (f) => f.endsWith(".js") && !f.startsWith("._"),
  );
  assert.ok(files.length);
  for (const file of files) {
    const source = readFileSync(`dist/client/assets/${file}`, "utf8");
    for (const marker of [
      "luca.demo@example.invalid",
      "demo:ready",
      "demo:seed",
      "demo:result",
      "/__dev/seed-demo",
    ])
      assert.ok(!source.includes(marker), `${marker} must not ship in ${file}`);
  }
});

// Exercise disconnect races without a live server or a personal browser archive.
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { demoPlugin } from "../scripts/demo-plugin.mjs";
for (const disconnect of [false, true])
  test(`transport releases pending request after ${disconnect ? "terminal disconnect" : "socket send failure"}`, async () => {
    const ws = new EventEmitter();
    ws.clients = new Set();
    let middleware;
    const server = {
      ws,
      middlewares: {
        use: (_, handler) => {
          middleware = handler;
        },
      },
    };
    demoPlugin().configureServer(server);
    const response = () => ({
      status: 0,
      writableEnded: false,
      destroyed: false,
      writeHead(status) {
        assert.ok(!this.destroyed);
        this.status = status;
      },
      end(body) {
        this.body = JSON.parse(body);
        this.writableEnded = true;
      },
    });
    let res = response();
    let fail = true;
    const client = {
      send(event, data) {
        if (event !== "demo:seed") return;
        if (fail) {
          fail = false;
          if (!disconnect) throw new Error("Socket closed");
          res.destroyed = true;
        }
        ws.emit(
          "demo:result",
          { id: data.id, result: { status: "created", counts: {} } },
          client,
        );
      },
    };
    ws.clients.add(client);
    ws.emit("demo:ready", { origin: "http://localhost:4181" }, client);
    const send = () => {
      const req = Readable.from([Buffer.from("{}")]);
      Object.assign(req, {
        method: "POST",
        socket: { remoteAddress: "127.0.0.1" },
        headers: { host: "localhost:4181", "content-type": "application/json" },
      });
      return middleware(req, res);
    };
    await send();
    if (!disconnect) assert.equal(res.status, 409);
    res = response();
    await send();
    assert.equal(res.status, 200);
  });

test("Collaudo CI in bozza", () => assert.fail("Errore intenzionale della PR di collaudo"));
