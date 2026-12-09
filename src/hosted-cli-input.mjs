import { promises as fs } from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";

export async function readBodyFile(file, flag = "--file") {
  const handle = await fs.open(path.resolve(file), "r").catch(error => { if (error.code === "ENOENT") throw new Error(`${flag} names a missing file: ${file}`); throw error; });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error(`${flag} must be a regular file: ${file}`);
    return await handle.readFile("utf8");
  } finally { await handle.close(); }
}

export async function readBodyStdin(flag = "--stdin") {
  if (process.stdin.isTTY) throw new Error(`Pipe the text into ${flag}.`);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export async function readJsonInput(values, { array = false } = {}) {
  if (Number(values.file !== undefined) + Number(Boolean(values.stdin)) !== 1) {
    throw new Error("Provide JSON with --file PATH or --stdin.");
  }
  const text = values.stdin ? await readBodyStdin() : await readBodyFile(values.file);
  let value;
  try { value = JSON.parse(text); }
  catch { throw new Error("Input must be valid JSON."); }
  if (value === null || typeof value !== "object" || Array.isArray(value) !== array) {
    throw new Error(array ? "Provide a JSON array." : "Provide a JSON object.");
  }
  return value;
}

export async function readSecret(name, piped) {
  if (piped) {
    if (process.stdin.isTTY) throw new Error("Pipe the secret into --stdin or use the hidden prompt.");
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 4098) throw new Error("Secret exceeds the supported length.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  if (!process.stdin.isTTY) throw new Error("Pass --stdin to read a secret from a pipe.");
  const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const prompt = createInterface({ input: process.stdin, output: muted, terminal: true });
  const abort = new AbortController();
  prompt.once("SIGINT", () => abort.abort());
  prompt.once("close", () => abort.abort());
  process.stderr.write(`Enter ${name}: `);
  try { return await prompt.question("", { signal: abort.signal }); }
  catch { throw new Error("Secret input ended."); }
  finally { prompt.close(); muted.destroy(); process.stderr.write("\n"); }
}
