import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { output } from "./manifest.mjs";

if (process.argv.includes("--sync")) {
  await writeFile("timds.app.json", output);
} else {
  if (await readFile("timds.app.json", "utf8") !== output) throw new Error("Run npm run manifest and review timds.app.json");
  await rm("dist", { recursive: true, force: true });
  await cp("src", "dist", { recursive: true });
}
