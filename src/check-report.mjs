import path from "node:path";
import { checkWorkspace, runWithOutputSink, resolveCheckTarget } from "./core.mjs";
import { readDerivedLayer, summarizeBrandKit } from "./derived.mjs";

function brandGaps(derived) {
  const kit = derived.brand;
  if (!kit) {
    return { derived: false, stale: false, missingRoles: [], logos: 0, primaryLogo: null, missingGuidance: [], gaps: ["Brand kit not derived: the check did not produce brand.json."] };
  }
  const summary = summarizeBrandKit(kit);
  const missingGuidance = ["voice", "compliance"].filter((group) => !kit.guidance?.[group]);
  const gaps = [];
  for (const role of summary.roles.missing) gaps.push(`Brand role ${role} is unfilled; it needs a timds.json brand.roles mapping to an existing token.`);
  if (!summary.logos) gaps.push('No logos: annotate the logo images on the page that presents them with data-timds-role="logo" ("logo primary" on the default).');
  else if (!summary.primaryLogo) gaps.push('No primary logo: mark the default logo variant with data-timds-role="logo primary".');
  if (missingGuidance.includes("voice")) gaps.push("No voice guidance: write the brand/voice page.");
  return {
    derived: true,
    stale: derived.stale,
    missingRoles: summary.roles.missing,
    logos: summary.logos,
    primaryLogo: summary.primaryLogo,
    imagery: summary.imagery,
    missingGuidance,
    gaps,
  };
}

// One check at a time per Design System: builds write the same dist/.
const checkQueues = new Map();
function serialized(key, task) {
  const previous = checkQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  const settled = next.catch(() => {});
  checkQueues.set(key, settled);
  settled.then(() => { if (checkQueues.get(key) === settled) checkQueues.delete(key); });
  return next;
}

// Both interfaces use repository-relative paths, including the design-system/
// prefix of an embedded workspace. A workspace command can supply a message
// without a location. Only exact relative paths and one-based lines are links.
function reportFinding(finding, severity, scopePath) {
  const { message, path: file, line } = finding;
  const located = typeof file === "string" && !/[\\\x00-\x1f:]/u.test(file)
    && file.split("/").every(part => part && part !== "." && part !== "..")
    && Number.isSafeInteger(line) && line > 0;
  return located ? { severity, message, path: path.posix.join(scopePath, file), line } : { severity, message };
}

function checkReport(findings, log, checked, derived) {
  const errors = findings.filter(item => item.severity === "error").map(item => item.message);
  const warnings = findings.filter(item => item.severity === "warning").map(item => item.message);
  return {
    status: errors.length ? "failed" : warnings.length ? "warnings" : "passed",
    findings, errors, warnings,
    artifact: checked ? { fileCount: checked.artifact.fileCount, totalBytes: checked.artifact.totalBytes, entryPath: checked.artifact.entryPath } : null,
    machine: checked?.machine?.enabled ? { counts: checked.machine.counts } : null,
    video: checked?.video ? { productionCount: checked.video.productionCount } : null,
    brand: derived ? brandGaps(derived) : null,
    log,
  };
}

export function failedCheckReport(error, scope = "", findings = [], log = []) {
  for (const warning of error?.warnings ?? []) findings.push(reportFinding(warning, "warning", scope));
  const errors = error?.findings?.length ? error.findings : [{ message: error instanceof Error ? error.message : String(error) }];
  for (const finding of errors) findings.push(reportFinding(finding, "error", scope));
  return checkReport(findings, log);
}

/** Return the same check report to CLI, MCP and programmatic consumers. */
export async function runStructuredCheck(workspace, options = {}) {
  let target = workspace;
  if (typeof workspace === "string") {
    try { target = await resolveCheckTarget(workspace); }
    catch (error) { return failedCheckReport(error); }
  }
  return serialized(target.designSystemRoot, async () => {
    const log = [];
    const sink = (line) => {
      log.push(line);
      if (log.length > 200) log.shift();
    };
    const scope = path.relative(target.repoRoot, target.designSystemRoot).split(path.sep).join("/");
    const findings = [];
    let checked;
    try {
      checked = await runWithOutputSink(sink, () => checkWorkspace(target.repoRoot, {
        ...options,
        onWarning: warning => findings.push(reportFinding(warning, "warning", scope)),
      }));
    } catch (caught) {
      return failedCheckReport(caught, scope, findings, log);
    }
    const derived = await readDerivedLayer(checked.designSystemRoot, checked.manifest, { parentRecord: checked.parentRecord })
      .catch(() => ({ brand: null, stale: false }));
    return checkReport(findings, log, checked, derived);
  });
}
