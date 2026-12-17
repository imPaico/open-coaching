import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";
import worker from "../worker/index.js";

test("serves existing static assets without a fallback", async () => {
  const calls = [];
  const response = await worker.fetch(
    new Request("https://example.test/assets/app.js"),
    {
      ASSETS: {
        fetch: async (request) => {
          calls.push(new URL(request.url).pathname);
          return new Response("asset", { status: 200 });
        },
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/assets/app.js"]);
});

test("falls back to index.html for an unknown app route", async () => {
  const calls = [];
  const response = await worker.fetch(
    new Request("https://example.test/flow/step-two?source=share", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async (request) => {
          const url = new URL(request.url);
          calls.push(url.pathname + url.search);
          return new Response(
            url.pathname === "/index.html" ? "app" : "missing",
            {
              status: url.pathname === "/index.html" ? 200 : 404,
            },
          );
        },
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/flow/step-two?source=share", "/index.html"]);
});

test("does not turn missing API or write requests into the app shell", async () => {
  for (const request of [
    new Request("https://example.test/api/missing", {
      headers: { accept: "application/json" },
    }),
    new Request("https://example.test/flow", {
      method: "POST",
      headers: { accept: "text/html" },
    }),
  ]) {
    let calls = 0;
    const response = await worker.fetch(request, {
      ASSETS: {
        fetch: async () => {
          calls += 1;
          return new Response("missing", { status: 404 });
        },
      },
    });

    assert.equal(response.status, 404);
    assert.equal(calls, 1);
  }
});

test("emits the files required by Sites packaging", async () => {
  await access(new URL("../dist/client/index.html", import.meta.url));
  await access(new URL("../dist/server/index.js", import.meta.url));
  await access(new URL("../dist/.openai/hosting.json", import.meta.url));
});

test("Workspace endpoints are confined to the shared optional Google chunk", async () => {
  const root = new URL("../dist/client/", import.meta.url);
  const items = await readdir(root, { recursive: true });
  let integrations = 0;
  for (const name of items.filter(
    (name) => /\.(js|css|html|webmanifest)$/.test(name) && !name.includes("._"),
  )) {
    const source = await readFile(new URL(name, root), "utf8");
    if (/^assets\/google-workspace-[\w-]+\.js$/.test(name)) {
      integrations++;
      assert.match(source, /accounts\.google\.com\/gsi\/client/);
      assert.match(source, /calendar\/v3\/colors/);
      assert.match(source, /calendar\/v3\/calendars/);
      assert.match(source, /sheets\.googleapis\.com\/v4\/spreadsheets/);
      assert.match(source, /www\.googleapis\.com\/drive\/v3/);
      assert.match(source, /docs\.google\.com\/spreadsheets/);
      assert.doesNotMatch(source, /client_secret|refresh_token|VITE_GOOGLE/);
      continue;
    }
    const endpoint = source.match(
      /(?:accounts|apis|docs|drive)\.google\.com|googleapis\.com|VITE_GOOGLE|google\.accounts\.oauth2/i,
    );
    assert.equal(endpoint?.[0], undefined, name);
  }
  assert.equal(integrations, 1);
});

test("offline cache covers lazy screens, local fonts, graphics and both WASM modules", async () => {
  const root = new URL("../dist/client/", import.meta.url);
  const serviceWorker = await readFile(new URL("sw.js", root), "utf8");
  const items = await readdir(root, { recursive: true });
  const assets = items.filter((name) =>
    /^(?:assets\/[^.][^/]*\.(?:js|css|wasm|woff2)|index\.html|plates\.svg|open-coaching\.svg)$/.test(
      name,
    ),
  );
  assert.ok(assets.filter((name) => name.endsWith(".wasm")).length >= 2);
  for (const name of [...assets, "manifest.webmanifest"]) {
    assert.equal(
      serviceWorker.split(`url:${JSON.stringify(name)}`).length - 1,
      1,
      name,
    );
  }
});
