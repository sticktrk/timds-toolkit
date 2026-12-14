import { readFile, rm, writeFile } from "node:fs/promises";
import { output } from "./manifest.mjs";

if (process.argv.includes("--sync")) {
  await writeFile("timds.app.json", output);
} else {
  if (await readFile("timds.app.json", "utf8") !== output) throw new Error("Run npm run manifest and review timds.app.json");
  await rm("dist", { recursive: true, force: true });
  // One readable module. Packages are bundled in; only runtime modules stay imports.
  const { build } = await import("esbuild");
  await build({
    entryPoints: ["src/main.mjs"],
    outfile: "dist/main.mjs",
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    conditions: ["workerd", "worker", "browser"],
    mainFields: ["browser", "module", "main"],
    external: ["cloudflare:*", "node:*"],
    minify: false,
    logLevel: "warning",
  });
}
