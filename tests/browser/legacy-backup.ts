import { test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

// Only the isolated backup is edited. Old settings and exports are no longer
// exposed by worker commands, even when a v13 file contains them.
async function exportFile(page: Page) {
  const file = test.info().outputPath("legacy-check.sqlite3");
  const encoded = await page.evaluate(async () => {
    const bytes: Uint8Array = await (window as any).ocRequest("export");
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  });
  writeFileSync(file, Buffer.from(encoded, "base64"));
  return file;
}

export async function legacyRecords(page: Page) {
  const file = await exportFile(page);
  return JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        `import sqlite3,sys,json
db = sqlite3.connect(sys.argv[1])
settings = db.execute("SELECT data FROM google_settings").fetchone()
items = db.execute("SELECT data FROM google_exports ORDER BY id")
print(json.dumps({"settings": json.loads(settings[0]) if settings else None,
                  "exports": [json.loads(row[0]) for row in items]}))`,
        file,
      ],
      { encoding: "utf8" },
    ),
  );
}

export async function restoreWithLegacyData(
  page: Page,
  { settings, item }: { settings?: object; item?: object },
) {
  const file = await exportFile(page);
  execFileSync(
    "python3",
    [
      "-c",
      `import sqlite3,sys,json
db = sqlite3.connect(sys.argv[1])
data = json.load(sys.stdin)
if "settings" in data:
    db.execute("INSERT INTO google_settings VALUES(1, ?)", (json.dumps(data["settings"]),))
if "item" in data:
    item = data["item"]
    db.execute("INSERT INTO google_exports VALUES(?, ?, ?)", (item["id"], item["programId"], json.dumps(item)))
db.commit()
db.close()`,
      file,
    ],
    { input: JSON.stringify({ settings, item }) },
  );
  await page.evaluate(async (encoded) => {
    const request = (window as any).ocRequest;
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const { token } = await request("inspectBackup", bytes);
    await request("restore", token);
  }, readFileSync(file).toString("base64"));
}
