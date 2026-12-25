// Publish from the checkout for npm provenance. Offer a second copy only if
// its actual bytes match the integrity that npm reported on success.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { RUNNER_TEMP, GITHUB_OUTPUT, GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: runAttempt } = process.env;
const publishedAt = new Date().toISOString();
const gitHead = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const { name, version } = JSON.parse(await readFile("package.json", "utf8"));
if (name !== "@dtconcepts/timds" || !/^\d+\.\d+\.\d+$/.test(version) || !/^[a-f0-9]{40}$/.test(gitHead) ||
    !/^\d+$/.test(runId) || !/^\d+$/.test(runAttempt)) throw new Error("Invalid release identity");

let output;
try { output = JSON.parse(await readFile(join(RUNNER_TEMP, "timds-publish.json"), "utf8")); }
catch { throw new Error("Cannot read the private npm publish response"); }
const published = output[name] ?? output;
if (published.name !== name || published.version !== version) throw new Error("npm published a different package or version");

const directory = join(RUNNER_TEMP, "timds-npm");
await mkdir(directory, { mode: 0o700 });
execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", directory, "--silent"]);
const packed = join(directory, `dtconcepts-timds-${version}.tgz`);
const integrity = "sha512-" + createHash("sha512").update(await readFile(packed)).digest("base64");
if (published.integrity !== integrity) throw new Error("Repacked bytes differ from the npm publication");
await rename(packed, join(directory, "package.tgz"));
const receipt = { name, version, integrity, gitHead, publishedAt, runId, runAttempt };
await writeFile(join(directory, "receipt.json"), JSON.stringify(receipt) + "\n");
await appendFile(GITHUB_OUTPUT, `version=${version}\n`);
