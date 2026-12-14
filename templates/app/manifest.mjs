import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { config, operations } from "./src/operations.mjs";

const directory = new URL("./migrations/", import.meta.url);
const migrations = [];
for (const name of (await readdir(directory)).sort()) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}\.sql$/.test(name)) throw new Error("Expected a numbered SQL file");
  const sql = await readFile(new URL(name, directory));
  migrations.push({ name, sha256: createHash("sha256").update(sql).digest("hex") });
}
const manifest = {
  schemaVersion: 1,
  mainModule: "main.mjs",
  ...config,
  migrations,
  operations: operations.map(({ route, run, ...metadata }) => metadata),
};
export const output = JSON.stringify(manifest, null, 2) + "\n";
