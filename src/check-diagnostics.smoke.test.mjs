import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadWorkspace } from "./core.mjs";
import { runStructuredCheck } from "@dtconcepts/timds/mcp";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));

async function fixture(t, embedded = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-diagnostics-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = spawnSync("git", ["init", "-q", root]);
  assert.equal(git.status, 0);
  const init = spawnSync(process.execPath, [cli, "init", "--root", root, ...(embedded ? [] : ["--standalone"]), "--system-id", "example/system"], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  return loadWorkspace(root);
}

async function reports(workspace, status) {
  const cliCheck = spawnSync(process.execPath, [cli, "check", "--json", "--root", workspace.repoRoot], { encoding: "utf8" });
  const report = JSON.parse(cliCheck.stdout);
  assert.equal(cliCheck.status, status === "failed" ? 1 : 0, cliCheck.stderr);
  assert.equal(report.status, status, JSON.stringify(report.findings));
  const structured = await runStructuredCheck(workspace);
  assert.deepEqual(report.findings, structured.findings);
  return report.findings;
}

test("grouped token findings open each authored value, including nested groups in embedded systems", async t => {
  const workspace = await fixture(t, true);
  const file = "tokens/semantic/color.json";
  await fs.mkdir(path.join(workspace.designSystemRoot, "tokens/semantic"));
  await fs.writeFile(path.join(workspace.designSystemRoot, file), [
    "{", '  "first": { "note": "var(--missing)",', '    "value": "var(--missing)" },',
    '  "second": { "value":', '    "var(--missing)" }', "}",
  ].join("\r\n"));
  const findings = await reports(workspace, "failed");
  assert.deepEqual(findings, [3, 5].map(line => ({
    severity: "error", message: "Unknown token reference --missing", path: "design-system/" + file, line,
  })));
});

test("single-file token diagnostics select the authored field, preserving CSS-supplied variables", async t => {
  const workspace = await fixture(t);
  const root = workspace.designSystemRoot;
  await fs.rm(path.join(root, ".timds/contract-layout.json"));
  const file = path.join(root, "tokens.json");
  const stock = await fs.readFile(file, "utf8");
  const value = ref => stock.replace("{", '{\n  "alias": { "ink": {\n    "value":\n      "' + ref + '" } },');
  await fs.writeFile(file, value("{color.missing}"));
  assert.deepEqual((await reports(workspace, "failed")).filter(f => f.severity === "error"), [
    { severity: "error", message: "Unknown token reference color.missing", path: "tokens.json", line: 4 },
  ]);
  await fs.writeFile(file, value("var(--missing)"));
  const warnings = await reports(workspace, "warnings");
  assert.ok(warnings.some(f => f.severity === "warning" && f.path === "tokens.json" && f.line === 4 && f.message.includes("--missing")));
  await fs.appendFile(path.join(root, "src/styles/system.css"), "\n:root { --from-css: 1rem; }\n");
  for (const valid of ["var(--from-css)", "var(--external, 1rem)"]) {
    await fs.writeFile(file, value(valid));
    assert.ok(!(await reports(workspace, "warnings")).some(f => f.path === "tokens.json"));
  }

});

test("child viewer diagnostics open the authored HTML, while a workspace command failure has no invented location", async t => {
  const workspace = await fixture(t);
  const source = "src/pages/index.html";
  const file = path.join(workspace.designSystemRoot, source);
  const stock = await fs.readFile(file, "utf8");
  const lines = stock.trimEnd().split("\n");
  await fs.writeFile(file, [...lines, "{{invalid}}", ""].join("\n"));
  const errors = (await reports(workspace, "failed")).filter(f => f.severity === "error");
  assert.equal(errors[0].path, source);
  assert.equal(errors[0].line, lines.length + 1);
  await fs.writeFile(file, stock);
  const manifest = JSON.parse(await fs.readFile(workspace.manifestPath, "utf8"));
  manifest.workspace.build = [process.execPath, "-e", "process.exit(7)"];
  await fs.writeFile(workspace.manifestPath, JSON.stringify(manifest));
  const workspaceErrors = (await reports(workspace, "failed")).filter(f => f.severity === "error");
  assert.equal(workspaceErrors.length, 1);
  assert.match(workspaceErrors[0].message, /exit code 7/);
  assert.deepEqual(Object.keys(workspaceErrors[0]).sort(), ["message", "severity"]);
});

test("design diagnostics link to the shared layout, the page fragment and the source CSS import", async t => {
  const workspace = await fixture(t);
  const base = "src/designs/example";
  const layout = base + "/layout.html";
  const page = base + "/pages/index.html";
  const sheet = "src/styles/example.css";
  const files = {
    [base + "/design.json"]: '{"title":"Example"}',
    [layout]: [
      "<html><head><title>{{title}}</title>",
      '<link rel="stylesheet" href="/styles/example.css"></head>',
      '<body class="missing-layout-class">',
      "{{content}}",
      "</body></html>",
    ].join("\n"),
    [page]: [
      "", "", "<h1>{{name}}</h1>",
      '<a href="/">Home</a>',
      '<p class="example', '  missing-page-class">Overview</p>',
    ].join("\n"),
    [base + "/pages/about.html"]: "<h1>About</h1>",
    [sheet]: '/* Shared by both pages */\n@import url("absent.css");\n.example { display: block; }\n',
  };
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(workspace.designSystemRoot, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  const errors = (await reports(workspace, "failed")).filter(f => f.severity === "error");
  assert.deepEqual(errors.map(({ path, line }) => `${path}:${line}`).sort(), [
    layout + ":3", page + ":6", sheet + ":2",
  ].sort());
});

test("offshoot warnings open the authored placeholder and invalid stock paths open their declaration", async t => {
  const workspace = await fixture(t);
  const group = "tokens/example.json";
  await fs.writeFile(path.join(workspace.designSystemRoot, group), '{\n  "padding": {\n    "value": "initial"\n  }\n}\n');
  const warning = (await reports(workspace, "warnings")).find(f => f.message.includes("example.padding is unresolved"));
  assert.deepEqual([warning?.path, warning?.line], [group, 3]);

  const record = ".timds/stock.json";
  await fs.writeFile(path.join(workspace.designSystemRoot, record), '{\n  "schemaVersion": 1,\n  "paths": [\n    "src/pages/missing.html"\n  ]\n}\n');
  const error = (await reports(workspace, "failed")).find(f => f.message.includes("names a missing file"));
  assert.deepEqual([error?.path, error?.line], [record, 4]);
});

test("malformed token JSON reports its authored syntax line before the build starts", async t => {
  const workspace = await fixture(t);
  const file = "tokens/invalid.json";
  await fs.writeFile(path.join(workspace.designSystemRoot, file), '{\n  "ink": {\n    "value": }\n}');
  const errors = (await reports(workspace, "failed")).filter(f => f.severity === "error");
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /invalid JSON/);
  assert.equal(errors[0].path, file);
  assert.equal(errors[0].line, 3);
});
