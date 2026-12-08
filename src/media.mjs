// The media catalog: large public media staged locally, published to TimDS
// object storage, and recorded by stable public URL.
//
// A Design System keeps full-resolution originals out of Git. `assets add`
// (`stageMediaFile`) copies a file, named from the repository root, into the
// ignored media-local/ workspace under a logical key, measures timed media
// with ffprobe, and records it with the catalog checksum in
// .timds/local-media.json; `assets publish` (`publishStagedMedia`, which
// `submit` also runs) uploads the staged files through the portal to public
// storage and writes only the stable public record into the catalog,
// refusing stale replacements and asset-ID reuse across keys; `assets pull`
// restores an original from its public URL and `assets backfill-metadata`
// repairs older records without re-uploading. `readMediaCatalog` reads the
// authored media/<group>.json maps when the contract groups exist (and the
// writes regenerate the media.json view through contract-groups.mjs), else
// media.json itself with the media/concepts.json brand concept group beside
// it; either way it reports which records are concept media.
//
// `resolveMediaSource` and `localMediaResponse` serve staged files to a
// framework viewer during authoring; the starter viewer only uses a catalog
// entry's optional src/assets/ copy. Credentials come from auth.mjs, and
// nothing here is design-system specific. Uploads go to the host an open
// hosted session names before any origin `timds.json` records, and never to
// the retired portal origin older scaffolds stamped into `media.portalUrl`.

import { hasContractGroups, readGroupedMedia, writeGroupedMedia } from "./contract-groups.mjs";
import { findingError, readJsonSource } from "./json-source.mjs";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants as fsConstants, createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { resolveAccessToken, savedPortalUrl } from "./auth.mjs";
import { workspaceProvider } from "./hosted.mjs";

const MAX_MEDIA_ASSETS = 5_000;
const MAX_MEDIA_BYTES = 5 * 1024 ** 4;
const DEFAULT_MULTIPART_PART_BYTES = 16 * 1024 ** 2;
const LOCAL_MEDIA_ROUTE = "/__timds/media/";
const execFileAsync = promisify(execFile);

const mediaContentTypes = {
  ".ai": "application/postscript",
  ".avif": "image/avif",
  ".eps": "application/postscript",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".m4a": "audio/mp4",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".psd": "image/vnd.adobe.photoshop",
  ".svg": "image/svg+xml",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

function objectValue(value, label) {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error(`${label} must be a JSON object`);
  return value;
}

function boundedString(value, label, maxLength, { required = false } = {}) {
  const result = String(value || "").trim();
  if (required && !result) throw new Error(`${label} is required`);
  if (result.length > maxLength) throw new Error(`${label} exceeds ${maxLength} characters`);
  return result;
}

function mediaKey(value, label = "media key") {
  const key = boundedString(value, label, 80, { required: true }).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(key)) {
    throw new Error(`${label} must use lowercase letters, numbers, dots, underscores, or hyphens`);
  }
  return key;
}

function stablePublicUrl(value, label = "media asset publicUrl") {
  const url = boundedString(value, label, 2_000, { required: true });
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${label} must be an HTTPS URL`);
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
    throw new Error(`${label} must be a stable HTTPS URL`);
  }
  if ([...parsed.searchParams.keys()].some((key) => /^x-amz-/i.test(key))) {
    throw new Error(`${label} cannot contain an expiring storage signature`);
  }
  return parsed.toString();
}

function mediaKind(contentType) {
  const type = String(contentType || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (["application/pdf", "application/postscript"].includes(type)) return "document";
  return "other";
}

function validatedBytes(value, label) {
  const bytes = Number(value);
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_MEDIA_BYTES) throw new Error(`${label} is invalid`);
  return bytes;
}

function validatedSha(value, label) {
  const sha256 = boundedString(value, label, 64, { required: true }).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`${label} is invalid`);
  return sha256;
}

function optionalPositiveNumber(value, label, { integer = false } = {}) {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || (integer && !Number.isSafeInteger(number))) {
    throw new Error(`${label} is invalid`);
  }
  return number;
}

function validateAt(location, keys, validate) {
  try {
    return validate();
  } catch (error) {
    const source = location?.(...keys);
    if (!source || error.findings) throw error;
    throw findingError([{ message: error.message, ...source }]);
  }
}

function mediaFields(asset, label, location) {
  return (key, validate, ...args) => validateAt(location, [key], () => validate(asset[key], `${label}.${key}`, ...args));
}

function normalizedMediaMetadata(asset, label, field = mediaFields(asset, label)) {
  const durationSeconds = field("durationSeconds", optionalPositiveNumber);
  const width = field("width", optionalPositiveNumber, { integer: true });
  const height = field("height", optionalPositiveNumber, { integer: true });
  const frameRate = field("frameRate", optionalPositiveNumber);
  const codec = field("codec", boundedString, 100);
  return {
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(frameRate === undefined ? {} : { frameRate }),
    ...(codec ? { codec } : {}),
  };
}

function normalizedTags(value, label, location) {
  const tags = Array.isArray(value)
    ? value.slice(0, 50).map((tag, index) => validateAt(location, [index], () => boundedString(tag, label, 80, { required: true })))
    : [];
  return [...new Set(tags)];
}

function normalizedCatalogAsset(value, index, schemaVersion, location) {
  const label = `media.json assets[${index}]`;
  const asset = validateAt(location, [], () => objectValue(value, label));
  const field = mediaFields(asset, label, location);
  const id = field("id", (value, label) => {
    const id = boundedString(value, label, 100, { required: true });
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{7,99}$/.test(id)) throw new Error(`${label} is invalid`);
    return id;
  });
  const contentType = field("contentType", boundedString, 200, { required: true });
  const legacy = schemaVersion === 1;
  const publicUrl = field("publicUrl", (value, label) => {
    if (value === undefined && asset.path !== undefined) return undefined;
    if (legacy && String(asset.visibility || "private") !== "public") {
      const url = boundedString(value, label, 2_000);
      if (url) stablePublicUrl(url, label);
      return url;
    }
    return stablePublicUrl(value, label);
  });
  // Source-backed assets may omit publicUrl until publication. The viewer
  // verifies the exact local bytes; remote consumers still require a URL.
  const localPath = asset.path;
  if (localPath !== undefined && (typeof localPath !== "string" || !/^src\/assets\/[a-zA-Z0-9._/-]+$/.test(localPath) || localPath.split("/").some(part => !part || part === "." || part === ".."))) {
    throw mediaError(location, ["path"], `${label}.path must name an exact file under src/assets/`);
  }
  if (asset.label !== undefined && !["confirmed", "observed", "assumed", "unresolved"].includes(asset.label)) throw mediaError(location, ["label"], `${label}.label must be confirmed, observed, assumed, or unresolved`);
  return {
    bytes: field("bytes", validatedBytes),
    contentType,
    filename: field("filename", boundedString, 300, { required: true }),
    id,
    key: field("key", (value, label) => mediaKey(value || (legacy ? id.toLowerCase() : ""), label)),
    kind: field("kind", (value, label) => boundedString(value || mediaKind(contentType), label, 40, { required: true })),
    ...(publicUrl === undefined ? {} : { publicUrl }),
    sha256: field("sha256", validatedSha),
    tags: field("tags", normalizedTags, (i) => location?.("tags", i)),
    title: field("title", boundedString, 300, { required: true }),
    ...(localPath === undefined ? {} : { path: localPath }),
    ...(asset.label === undefined ? {} : { label: asset.label }),
    ...normalizedMediaMetadata(asset, label, field),
  };
}

function mediaError(location, keys, message) {
  const source = location?.(...keys);
  return source ? findingError([{ message, ...source }]) : new Error(message);
}

export function validateMediaCatalog(input, location) {
  const catalog = validateAt(location, [], () => objectValue(input, "media.json"));
  const schemaVersion = Number(catalog.schemaVersion ?? 2);
  if (![1, 2].includes(schemaVersion)) {
    throw mediaError(location, ["schemaVersion"], `media.json schemaVersion ${String(catalog.schemaVersion || "")} is unsupported`);
  }
  const rawAssets = Array.isArray(catalog.assets) ? catalog.assets : [];
  if (rawAssets.length > MAX_MEDIA_ASSETS) throw mediaError(location, ["assets", MAX_MEDIA_ASSETS], `media.json contains more than ${MAX_MEDIA_ASSETS} assets`);
  const assets = rawAssets.map((asset, index) => normalizedCatalogAsset(asset, index, schemaVersion, (...keys) => location?.("assets", index, ...keys)));
  const ids = new Set();
  const keys = new Set();
  for (const [index, asset] of assets.entries()) {
    if (ids.has(asset.id)) throw mediaError(location, ["assets", index, "id"], `media.json contains duplicate asset id ${asset.id}`);
    if (keys.has(asset.key)) throw mediaError(location, ["assets", index, "key"], `media.json contains duplicate asset key ${asset.key}`);
    ids.add(asset.id);
    keys.add(asset.key);
  }
  return { assets, schemaVersion };
}

// A single-file system's concept group: the key map media/concepts.json beside
// media.json (null when there is none), validated as version 2 records and
// refused when a key or asset id repeats one in media.json.
async function readSingleFileConceptMedia(designSystemRoot, catalog) {
  const optional = file => fs.lstat(path.join(designSystemRoot, file)).catch(error => { if (error.code === "ENOENT") return null; throw error; });
  if (!(await optional("media"))?.isDirectory()) return null;
  const stat = await optional("media/concepts.json");
  if (!stat) return null;
  if (!stat.isFile()) throw new Error("media/concepts.json must be a regular file");
  const source = await readJsonSource(designSystemRoot, "media/concepts.json");
  const entries = Object.entries(validateAt(source.location, [], () => objectValue(source.value, "media/concepts.json")));
  for (const [key, asset] of entries) {
    if (asset?.key !== key) throw mediaError(source.location, [key, "key"], `media/concepts.json: mismatched media key ${key}`);
  }
  const locate = (field, index, ...fields) => entries[index] ? source.location(entries[index][0], ...fields) : source.location();
  let assets;
  try {
    ({ assets } = validateMediaCatalog({ schemaVersion: 2, assets: entries.map(([, asset]) => asset) }, locate));
  } catch (error) {
    // Name the file and key the author wrote, not the aggregate's array slot.
    error.message = error.message.replace(/^media\.json(?: assets\[(\d+)\])?/, (_, index) => `media/concepts.json${index ? " " + entries[index][0] : ""}`);
    if (error.findings?.[0]) error.findings[0].message = error.message;
    throw error;
  }
  for (const [index, asset] of assets.entries()) {
    const other = catalog.assets.find(entry => entry.key === asset.key || entry.id === asset.id);
    if (other) throw mediaError(source.location, [entries[index][0]], `media/concepts.json repeats ${other.key === asset.key ? `media key ${asset.key}` : `asset id ${asset.id} of ${other.key}`} from media.json; keep each record in one file`);
  }
  return assets;
}

/**
 * The validated catalog. `conceptMedia` maps each brand concept media key to
 * its record and `conceptSources` lists the files that hold them (see
 * isConceptMediaGroup); a bundle, extract and the concept reader take both
 * from here. Editing reads (`grouped: false`) of a grouped system see the
 * media.json view only, which does not say which records are concept media.
 */
export async function readMediaCatalog(designSystemRoot, { required = false, grouped = true } = {}) {
  const catalogPath = path.join(designSystemRoot, "media.json");
  const concepts = { keys: new Set(), sources: [] };
  const groups = await hasContractGroups(designSystemRoot);
  let catalog;
  try {
    if (grouped && groups) {
      const sources = new Map();
      const media = await readGroupedMedia(designSystemRoot, sources, concepts);
      const locate = (key, index, ...fields) => sources.get(key === "assets" ? index : key)?.(...fields);
      catalog = validateMediaCatalog(media, locate);
    } else {
      const source = await readJsonSource(designSystemRoot, "media.json");
      catalog = validateMediaCatalog(source.value, source.location);
    }
  } catch (caught) {
    if (required || caught?.code !== "ENOENT") throw caught;
    catalog = { assets: [], schemaVersion: 2 };
  }
  if (!groups) {
    const assets = await readSingleFileConceptMedia(designSystemRoot, catalog);
    if (assets) {
      concepts.sources.push("media/concepts.json");
      for (const asset of assets) concepts.keys.add(asset.key);
      catalog.assets.push(...assets);
    }
  }
  const conceptMedia = Object.fromEntries(catalog.assets.filter(asset => concepts.keys.has(asset.key)).map(asset => [asset.key, asset]));
  return { catalog, catalogPath, conceptMedia, conceptSources: concepts.sources };
}

function normalizedLocalAsset(value, index) {
  const label = `.timds/local-media.json assets[${index}]`;
  const asset = objectValue(value, label);
  const localPath = boundedString(asset.path, `${label}.path`, 600, { required: true }).replaceAll("\\", "/");
  if (!localPath.startsWith("media-local/") || localPath.split("/").some((part) => ["", ".", ".."].includes(part))) {
    throw new Error(`${label}.path must stay inside media-local/`);
  }
  const contentType = boundedString(asset.contentType, `${label}.contentType`, 200, { required: true });
  return {
    bytes: validatedBytes(asset.bytes, `${label}.bytes`),
    contentType,
    filename: boundedString(asset.filename, `${label}.filename`, 300, { required: true }),
    key: mediaKey(asset.key, `${label}.key`),
    kind: boundedString(asset.kind || mediaKind(contentType), `${label}.kind`, 40, { required: true }),
    path: localPath,
    sha256: validatedSha(asset.sha256, `${label}.sha256`),
    tags: normalizedTags(asset.tags, `${label}.tags`),
    title: boundedString(asset.title, `${label}.title`, 300, { required: true }),
    // Missing means legacy staging; null explicitly means the key was unpublished.
    ...(Object.hasOwn(asset, "baseSha256") ? {
      baseSha256: asset.baseSha256 === null ? null : validatedSha(asset.baseSha256, `${label}.baseSha256`),
    } : {}),
    ...normalizedMediaMetadata(asset, label),
  };
}

export function validateLocalMediaManifest(input) {
  const manifest = objectValue(input, ".timds/local-media.json");
  if (Number(manifest.schemaVersion ?? 1) !== 1) throw new Error(".timds/local-media.json schemaVersion is unsupported");
  const rawAssets = Array.isArray(manifest.assets) ? manifest.assets : [];
  if (rawAssets.length > MAX_MEDIA_ASSETS) throw new Error(`Local media contains more than ${MAX_MEDIA_ASSETS} assets`);
  const assets = rawAssets.map(normalizedLocalAsset);
  const keys = new Set();
  for (const asset of assets) {
    if (keys.has(asset.key)) throw new Error(`Local media contains duplicate asset key ${asset.key}`);
    keys.add(asset.key);
  }
  return { assets, schemaVersion: 1 };
}

export async function readLocalMediaManifest(designSystemRoot) {
  const manifestPath = path.join(designSystemRoot, ".timds", "local-media.json");
  try {
    return { manifest: validateLocalMediaManifest(JSON.parse(await fs.readFile(manifestPath, "utf8"))), manifestPath };
  } catch (caught) {
    if (caught?.code === "ENOENT") return { manifest: { assets: [], schemaVersion: 1 }, manifestPath };
    if (caught instanceof SyntaxError) throw new Error(`.timds/local-media.json is invalid JSON: ${caught.message}`);
    throw caught;
  }
}

export async function fileSha256(filePath) {
  const handle = await fs.open(filePath, "r");
  const hash = createHash("sha256");
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

function contentTypeForFile(filePath, explicit) {
  const supplied = String(explicit || "").trim().toLowerCase();
  return supplied || mediaContentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function keyFromFile(filePath) {
  const stem = path.basename(filePath, path.extname(filePath)).toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  return mediaKey(stem || "asset");
}

function parsedFrameRate(value) {
  const [numerator, denominator = "1"] = String(value || "").split("/").map(Number);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0) return undefined;
  return Number((numerator / denominator).toFixed(3));
}

/** Probe deterministic metadata before a timed media file leaves the workstation. */
export async function probeMediaMetadata(source, contentType, options = {}) {
  const kind = mediaKind(contentType);
  if (!["audio", "video"].includes(kind)) return {};
  if (typeof options.probeMedia === "function") {
    return normalizedMediaMetadata(await options.probeMedia(source, contentType), "probed media");
  }
  const executable = options.ffprobePath || process.env.FFPROBE_PATH || "ffprobe";
  let stdout;
  try {
    ({ stdout } = await execFileAsync(executable, [
      "-v", "error",
      "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate",
      "-of", "json",
      source,
    ], { maxBuffer: 4 * 1024 * 1024 }));
  } catch (caught) {
    if (caught?.code === "ENOENT") {
      throw new Error(`ffprobe is required to inspect ${kind} media before staging; install ffmpeg or set FFPROBE_PATH`);
    }
    const detail = String(caught?.stderr || caught?.message || caught).replace(/\s+/g, " ").trim().slice(0, 500);
    throw new Error(`Could not inspect timed media ${source}${detail ? `: ${detail}` : ""}`);
  }
  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch {
    throw new Error(`ffprobe returned invalid metadata for ${source}`);
  }
  const video = payload.streams?.find((stream) => stream.codec_type === "video");
  const audio = payload.streams?.find((stream) => stream.codec_type === "audio");
  const durationSeconds = Number(Number(payload.format?.duration).toFixed(3));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error(`ffprobe did not return a positive duration for ${source}`);
  }
  const frameRate = parsedFrameRate(video?.avg_frame_rate);
  return normalizedMediaMetadata({
    durationSeconds,
    ...(video?.width ? { width: video.width } : {}),
    ...(video?.height ? { height: video.height } : {}),
    ...(frameRate ? { frameRate } : {}),
    ...(video?.codec_name || audio?.codec_name ? { codec: video?.codec_name || audio?.codec_name } : {}),
  }, "probed media");
}

function insidePath(filePath, root) {
  const relative = path.relative(root, filePath);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

async function writeLocalManifest(manifestPath, manifest) {
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  await fs.writeFile(manifestPath, `${JSON.stringify({ schemaVersion: 1, assets: manifest.assets }, null, 2)}\n`, "utf8");
}

export async function stageMediaFile(workspace, filePathInput, options = {}) {
  const sourcePath = path.resolve(workspace.repoRoot, filePathInput);
  const info = await fs.stat(sourcePath);
  if (!info.isFile() || info.size < 1 || info.size > MAX_MEDIA_BYTES) throw new Error("Media input must be a non-empty file smaller than 5 TiB");
  const key = mediaKey(options.key || keyFromFile(sourcePath));
  const { catalog } = await readMediaCatalog(workspace.designSystemRoot);
  const baseSha256 = catalog.assets.find((asset) => asset.key === key)?.sha256 ?? null;
  const mediaRoot = path.join(workspace.designSystemRoot, "media-local");
  await fs.mkdir(mediaRoot, { recursive: true });
  const sourceRealPath = await fs.realpath(sourcePath);
  const mediaRealPath = await fs.realpath(mediaRoot);
  let destination = sourceRealPath;
  if (!insidePath(sourceRealPath, mediaRealPath)) {
    destination = path.join(mediaRoot, `${key}${path.extname(sourcePath).toLowerCase()}`);
    try {
      const existing = await fs.stat(destination);
      if (existing.isFile() && await fileSha256(destination) === await fileSha256(sourceRealPath)) {
        // The exact file was already copied into the ignored local workspace.
      } else {
        throw new Error(`media-local/${path.basename(destination)} already exists; choose another --key or remove it explicitly`);
      }
    } catch (caught) {
      if (caught?.code !== "ENOENT") throw caught;
      await fs.copyFile(sourceRealPath, destination, fsConstants.COPYFILE_EXCL);
    }
  }
  const destinationRealPath = await fs.realpath(destination);
  if (!insidePath(destinationRealPath, mediaRealPath)) throw new Error("Staged media must stay inside media-local/");
  const destinationInfo = await fs.stat(destinationRealPath);
  const contentType = contentTypeForFile(destinationRealPath, options.contentType);
  const mediaMetadata = await probeMediaMetadata(destinationRealPath, contentType, options);
  const local = normalizedLocalAsset({
    baseSha256,
    bytes: destinationInfo.size,
    contentType,
    filename: path.basename(destinationRealPath),
    key,
    kind: mediaKind(contentType),
    path: path.relative(workspace.designSystemRoot, destinationRealPath).split(path.sep).join("/"),
    sha256: await fileSha256(destinationRealPath),
    tags: String(options.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean),
    title: String(options.title || path.basename(sourcePath, path.extname(sourcePath))).trim(),
    ...mediaMetadata,
  }, 0);
  const { manifest, manifestPath } = await readLocalMediaManifest(workspace.designSystemRoot);
  const assets = manifest.assets.filter((asset) => asset.key !== key);
  assets.push(local);
  assets.sort((left, right) => left.key.localeCompare(right.key));
  await writeLocalManifest(manifestPath, { assets });
  return { asset: local, copied: destinationRealPath !== sourceRealPath, manifestPath };
}

function requestHeaders(token, contentType = "application/json") {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    ...(contentType ? { "Content-Type": contentType } : {}),
  };
}

async function portalJson(fetchImpl, url, token, { body, method = "GET" } = {}) {
  const response = await fetchImpl(url, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: requestHeaders(token),
    method,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || payload.message || `${method} ${url} returned ${response.status}`));
  return payload;
}

// Every scaffold before this release wrote this origin into timds.json
// media.portalUrl. Its Design System routes are retired (they answer 410), so
// a recorded copy of it is treated as unset rather than as a choice.
const RETIRED_PORTAL_ORIGIN = "https://timds.com";

/**
 * The host media uploads go to: --portal-url, else the open hosted session's
 * host, else TIMDS_PORTAL_URL, else a non-retired timds.json media.portalUrl,
 * else the saved login. Shared by `extract --publish`.
 */
export async function resolveMediaPortalUrl(workspace, options = {}) {
  if (options.portalUrl) return String(options.portalUrl);
  const provider = await workspaceProvider(workspace.designSystemRoot);
  if (provider?.kind === "hosted") return provider.url;
  if (process.env.TIMDS_PORTAL_URL) return process.env.TIMDS_PORTAL_URL;
  const recorded = String(workspace.manifest.media?.portalUrl || "").trim();
  if (recorded && new URL(recorded).origin !== RETIRED_PORTAL_ORIGIN) return recorded;
  const saved = await savedPortalUrl(options);
  if (saved) return saved;
  throw new Error("Select a TimDS host: run `timds auth login --portal-url https://YOUR-HOST`, or pass --portal-url URL");
}

function portalEndpoint(portalUrl, pathname) {
  const base = new URL(String(portalUrl));
  if (!["http:", "https:"].includes(base.protocol)) throw new Error("TimDS portal URL must use HTTP or HTTPS");
  return new URL(pathname, `${base.origin}/`).toString();
}

async function putSingleFile(fetchImpl, upload, filePath, contentType) {
  const content = await fs.readFile(filePath);
  const response = await fetchImpl(upload.url, {
    body: content,
    headers: { "Content-Type": contentType, ...(upload.headers || {}) },
    method: "PUT",
  });
  if (!response.ok) {
    const detail = String(await response.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 500);
    throw new Error(`Object upload returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }
}

async function putMultipartFile(fetchImpl, upload, filePath, contentType, token) {
  const handle = await fs.open(filePath, "r");
  const parts = [];
  const partSize = Number(upload.partSize || DEFAULT_MULTIPART_PART_BYTES);
  if (!Number.isSafeInteger(partSize) || partSize < 5 * 1024 ** 2) throw new Error("TimDS returned an invalid multipart part size");
  try {
    let partNumber = 1;
    let position = 0;
    while (true) {
      const buffer = Buffer.allocUnsafe(partSize);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (!bytesRead) break;
      const signed = await portalJson(fetchImpl, upload.partsUrl, token, { body: { partNumber }, method: "POST" });
      const response = await fetchImpl(signed.url, {
        body: buffer.subarray(0, bytesRead),
        headers: { "Content-Type": contentType, ...(signed.headers || {}) },
        method: "PUT",
      });
      if (!response.ok) {
        const detail = String(await response.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 500);
        throw new Error(`Object upload part ${partNumber} returned ${response.status}${detail ? `: ${detail}` : ""}`);
      }
      const etag = String(response.headers.get("etag") || "").trim();
      if (!etag) throw new Error(`Object upload part ${partNumber} did not return an ETag`);
      parts.push({ etag, partNumber });
      position += bytesRead;
      partNumber += 1;
      if (partNumber > 10_001) throw new Error("Object upload exceeds the multipart part limit");
    }
  } finally {
    await handle.close();
  }
  return parts;
}

function catalogRecord(asset, local) {
  // media-local/ is staging, not a published src/assets/ preview copy.
  const { path: stagingPath, ...metadata } = local;
  return normalizedCatalogAsset({
    ...metadata,
    id: asset.id,
    publicUrl: asset.publicUrl,
  }, 0, 2);
}

async function writeCatalog(catalogPath, catalog, asset) {
  const collision = catalog.assets.find((entry) => entry.key !== asset.key && entry.id === asset.id);
  if (collision) {
    throw new Error(`Cannot publish media ${asset.key}: asset ${asset.id} already belongs to key ${collision.key}. Use that existing key; media.json was not changed for ${asset.key}`);
  }
  const assets = catalog.assets.filter((entry) => entry.key !== asset.key);
  assets.push(asset);
  assets.sort((left, right) => left.key.localeCompare(right.key));
  const next = validateMediaCatalog({ assets, schemaVersion: 2 });
  await writeGroupedMedia(path.dirname(catalogPath), next);
  return next;
}

async function uploadLocalAsset(workspace, local, options) {
  const filePath = path.join(workspace.designSystemRoot, local.path);
  const currentInfo = await fs.stat(filePath);
  if (!currentInfo.isFile() || currentInfo.size !== local.bytes || await fileSha256(filePath) !== local.sha256) {
    throw new Error(`Local media ${local.key} changed after staging; run assets add again`);
  }
  const portalUrl = await resolveMediaPortalUrl(workspace, options);
  const token = await resolveAccessToken(portalUrl, options);
  if (!token) throw new Error(`Sign in to ${new URL(portalUrl).origin} with \`timds auth login\` or set TIMDS_ACCESS_TOKEN before publishing media`);
  const fetchImpl = options.fetchImpl || fetch;
  const { baseSha256, ...uploadMetadata } = local;
  const created = await portalJson(fetchImpl, portalEndpoint(portalUrl, "/api/operator/design-system-assets/uploads"), token, {
    body: {
      ...uploadMetadata,
      sourceId: options.sourceId || process.env.TIMDS_SOURCE_ID || "",
      systemId: workspace.manifest.systemId,
      visibility: "public",
    },
    method: "POST",
  });
  let asset = created.asset;
  if (created.upload) {
    const upload = {
      ...created.upload,
      cancelUrl: created.upload.cancelUrl
        ? portalEndpoint(portalUrl, created.upload.cancelUrl)
        : created.upload.id
          ? portalEndpoint(portalUrl, `/api/operator/design-system-assets/uploads/${encodeURIComponent(created.upload.id)}`)
          : null,
      completeUrl: portalEndpoint(portalUrl, created.upload.completeUrl),
      partsUrl: created.upload.partsUrl ? portalEndpoint(portalUrl, created.upload.partsUrl) : null,
    };
    try {
      let parts = [];
      if (upload.method === "multipart") parts = await putMultipartFile(fetchImpl, upload, filePath, local.contentType, token);
      else if (upload.method === "single") await putSingleFile(fetchImpl, upload, filePath, local.contentType);
      else throw new Error("TimDS returned an unsupported upload method");
      const completed = await portalJson(fetchImpl, upload.completeUrl, token, { body: { parts }, method: "POST" });
      asset = completed.asset;
    } catch (caught) {
      if (upload.cancelUrl) {
        try {
          await portalJson(fetchImpl, upload.cancelUrl, token, { method: "DELETE" });
        } catch {
          // Preserve the transfer error; the server-side upload lease still expires automatically.
        }
      }
      throw caught;
    }
  }
  if (!asset?.id || !asset?.publicUrl) throw new Error("TimDS did not return a public media asset record");
  return { asset: catalogRecord(asset, local), reused: Boolean(created.reused) };
}

function assertPublishBase(local, catalog) {
  const existing = catalog.assets.find((asset) => asset.key === local.key);
  if (existing?.sha256 === local.sha256 && existing.publicUrl) return;
  const currentSha256 = existing?.sha256 ?? null;
  const legacyNewAsset = !Object.hasOwn(local, "baseSha256") && !existing;
  if (!legacyNewAsset && local.baseSha256 !== currentSha256) {
    throw new Error(`Staged media ${local.key} conflicts with media.json: ${Object.hasOwn(local, "baseSha256") ? "the catalog changed since staging" : "this older staging entry has no catalog baseline"}. Remove the stale entry from .timds/local-media.json to keep the catalog, or review the replacement and run assets add FILE --key ${local.key} again`);
  }
}

async function recordPublishedBase(designSystemRoot, local) {
  if (local.baseSha256 === local.sha256) return;
  // Preserve any unrelated assets staged while an upload was in progress.
  const { manifest, manifestPath } = await readLocalMediaManifest(designSystemRoot);
  const current = manifest.assets.find((asset) => asset.key === local.key);
  if (current?.sha256 !== local.sha256 || current.baseSha256 === local.sha256) return;
  current.baseSha256 = local.sha256;
  await writeLocalManifest(manifestPath, manifest);
}

export async function publishStagedMedia(workspace, options = {}) {
  const { manifest } = await readLocalMediaManifest(workspace.designSystemRoot);
  let { catalog, catalogPath } = await readMediaCatalog(workspace.designSystemRoot);
  // Detect all known staging conflicts before uploading or rewriting any records.
  for (const local of manifest.assets) assertPublishBase(local, catalog);
  const published = [];
  const unchanged = [];
  for (const local of manifest.assets) {
    const existing = catalog.assets.find((asset) => asset.key === local.key);
    if (existing?.sha256 === local.sha256 && existing.publicUrl) {
      await recordPublishedBase(workspace.designSystemRoot, local);
      unchanged.push(existing);
      continue;
    }
    const result = await uploadLocalAsset(workspace, local, options);
    // A checkout or another publisher may have changed the catalog during upload.
    ({ catalog } = await readMediaCatalog(workspace.designSystemRoot));
    assertPublishBase(local, catalog);
    catalog = await writeCatalog(catalogPath, catalog, result.asset);
    await recordPublishedBase(workspace.designSystemRoot, local);
    published.push(result);
  }
  return { catalogPath, published, staged: manifest.assets.length, unchanged };
}

/** Backfill timed metadata for previously published public media without re-uploading blobs. */
export async function backfillMediaMetadata(workspace, options = {}) {
  const { catalog, catalogPath } = await readMediaCatalog(workspace.designSystemRoot, { required: true });
  const assets = [];
  const updated = [];
  const unchanged = [];
  for (const asset of catalog.assets) {
    const timed = ["audio", "video"].includes(asset.kind);
    const complete = Boolean(asset.durationSeconds && (asset.kind !== "video" || (asset.width && asset.height)));
    if (!timed || (complete && !options.force)) {
      assets.push(asset);
      unchanged.push(asset);
      continue;
    }
    const metadata = await probeMediaMetadata(asset.publicUrl, asset.contentType, options);
    const nextAsset = normalizedCatalogAsset({ ...asset, ...metadata }, 0, catalog.schemaVersion);
    assets.push(nextAsset);
    updated.push(nextAsset);
  }
  const nextCatalog = validateMediaCatalog({ assets, schemaVersion: catalog.schemaVersion });
  await writeGroupedMedia(path.dirname(catalogPath), nextCatalog);
  return { catalogPath, updated, unchanged };
}

export async function addMediaFile(workspace, filePathInput, options = {}) {
  const staged = await stageMediaFile(workspace, filePathInput, options);
  if (!options.publish) return staged;
  const result = await publishStagedMedia(workspace, options);
  return { ...staged, publication: result };
}

export async function pullMediaAsset(workspace, assetKey, options = {}) {
  const { catalog } = await readMediaCatalog(workspace.designSystemRoot, { required: true });
  const asset = catalog.assets.find((entry) => entry.key === assetKey || entry.id === assetKey);
  if (!asset) throw new Error(`Media asset ${assetKey} is not present in media.json`);
  if (!asset.publicUrl) throw new Error(`Media asset ${assetKey} does not have a public URL`);
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(asset.publicUrl);
  if (!response.ok || !response.body) throw new Error(`Media download returned ${response.status}`);
  const destination = options.output
    ? path.resolve(workspace.repoRoot, options.output)
    : path.join(workspace.designSystemRoot, "media-local", `${asset.key}${path.extname(asset.filename)}`);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const body = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(destination, body, { flag: options.force ? "w" : "wx" });
  const downloadedSha = await fileSha256(destination);
  if (downloadedSha !== asset.sha256) {
    await fs.unlink(destination).catch(() => {});
    throw new Error(`Downloaded media hash does not match media.json for ${assetKey}`);
  }
  const staged = await stageMediaFile(workspace, destination, { key: asset.key, tags: asset.tags.join(","), title: asset.title });
  return { asset, destination, staged };
}

export async function resolveMediaSource(designSystemRoot, keyInput, options = {}) {
  const key = mediaKey(keyInput);
  if (options.development) {
    const { manifest } = await readLocalMediaManifest(designSystemRoot);
    const local = manifest.assets.find((asset) => asset.key === key);
    if (local) return { ...local, local: true, src: `${LOCAL_MEDIA_ROUTE}${encodeURIComponent(key)}` };
  }
  const { catalog } = await readMediaCatalog(designSystemRoot, { required: true });
  const asset = catalog.assets.find((entry) => entry.key === key);
  if (!asset?.publicUrl) throw new Error(`TimDS media key ${key} is not published; run assets publish before building`);
  return { ...asset, local: false, src: asset.publicUrl };
}

function rangeForHeader(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(value || "").trim());
  if (!match) return null;
  let start = match[1] ? Number(match[1]) : null;
  let end = match[2] ? Number(match[2]) : null;
  if (start === null) {
    const suffix = Math.min(Number(end || 0), size);
    start = size - suffix;
    end = size - 1;
  } else {
    end = end === null ? size - 1 : Math.min(end, size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) return null;
  return { end, start };
}

export async function localMediaResponse(request, designSystemRoot) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(LOCAL_MEDIA_ROUTE)) return null;
  const key = mediaKey(decodeURIComponent(url.pathname.slice(LOCAL_MEDIA_ROUTE.length)));
  const { manifest } = await readLocalMediaManifest(designSystemRoot);
  const asset = manifest.assets.find((entry) => entry.key === key);
  if (!asset) return new Response("Not found", { status: 404 });
  const mediaRoot = await fs.realpath(path.join(designSystemRoot, "media-local"));
  const filePath = await fs.realpath(path.join(designSystemRoot, asset.path));
  if (!insidePath(filePath, mediaRoot)) return new Response("Not found", { status: 404 });
  const info = await fs.stat(filePath);
  const requestedRange = request.headers.get("range");
  const range = requestedRange ? rangeForHeader(requestedRange, info.size) : null;
  if (requestedRange && !range) {
    return new Response(null, { headers: { "Content-Range": `bytes */${info.size}` }, status: 416 });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? info.size - 1;
  const headers = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "Content-Length": String(end - start + 1),
    "Content-Type": asset.contentType,
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}),
  };
  if (request.method === "HEAD") return new Response(null, { headers, status: range ? 206 : 200 });
  const stream = createReadStream(filePath, { end, start });
  return new Response(Readable.toWeb(stream), { headers, status: range ? 206 : 200 });
}

export { LOCAL_MEDIA_ROUTE, mediaKind, portalEndpoint, portalJson, putMultipartFile, putSingleFile };
