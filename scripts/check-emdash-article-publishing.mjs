// Exercise fresh CLI scaffolds and the native EmDash API on a local Worker.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const root = await realpath(await mkdtemp(path.join(tmpdir(), "timds-article-publishing-")));
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1", WRANGLER_SEND_METRICS: "false" };
const command = (cwd, file, ...args) => execFileSync(file, args, { cwd, env, timeout: 180_000, stdio: "pipe" });
const timds = (cwd, ...args) => command(cwd, process.execPath, cli, ...args);
const load = async (file) => JSON.parse(await readFile(file, "utf8"));
const save = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const PORTABLE_FIELDS = ["title", "summary", "body", "cover"];
const HTML_FIELDS = [...PORTABLE_FIELDS, "body_html", "short_answer", "state", "video_id", "related_guide", "article_blocks", "article_piece_id", "article_revision"];
const PUBLIC_ORIGIN = "https://example.org";

async function scaffold(name, kind, profile) {
	const workspace = path.join(root, name);
	await mkdir(workspace);
	command(workspace, "git", "init", "-q", "-b", "main");
	timds(workspace, "init", "--standalone", "--starter", kind, "--system-id", `example/${name}`, "--name", "Example Studio", "--provider", "local");
	const scaffoldArgs = ["consumer", "scaffold", "emdash", "--workspace", "--skip-install"];
	if (profile === "html") {
		assert.throws(() => timds(workspace, ...scaffoldArgs, "--content-profile", "unsupported"), /content-profile must be portable-text or html/);
		scaffoldArgs.push("--content-profile", profile);
	}
	timds(workspace, ...scaffoldArgs);
	const site = path.join(workspace, "site");
	const record = await load(path.join(site, ".timds/emdash.json"));
	const model = await load(path.join(site, "section-schema.json"));
	assert.equal(record.contentProfile, profile);
	assert.deepEqual(model.fields.map(({ slug }) => slug), profile === "html" ? HTML_FIELDS : PORTABLE_FIELDS);
	const seed = await load(path.join(site, "seed/seed.json"));
	assert.deepEqual(seed.collections[0].fields, model.fields);
	timds(workspace, "consumer", "check", "--root", "site", "--no-fix");
	return site;
}

async function freePort() {
	const server = createServer();
	await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
	const { port } = server.address();
	await new Promise((resolve) => server.close(resolve));
	return port;
}

let child;
let output = "";
async function stop() {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	child.kill("SIGTERM");
	const deadline = setTimeout(() => child.kill("SIGKILL"), 5_000);
	try { await exited; } finally { clearTimeout(deadline); }
}

async function serve(site) {
	const port = await freePort();
	const origin = `http://127.0.0.1:${port}`;
	output = "";
	child = spawn(process.execPath, [path.join(site, "node_modules/astro/bin/astro.mjs"), "dev", "--host", "127.0.0.1", "--port", String(port), "--ignore-lock"], {
		cwd: site, env: { ...env, TIMDS_DESIGNED_GONE: "1" }, stdio: ["ignore", "pipe", "pipe"],
	});
	for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output = (output + chunk).slice(-16_000); });
	const request = (address, init = {}) => fetch(new URL(address, origin), { redirect: "manual", signal: AbortSignal.timeout(10_000), ...init });
	const deadline = Date.now() + 60_000;
	while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
		let setup;
		try { setup = await request("/_emdash/api/setup/dev-bypass"); } catch { /* Astro is starting. */ }
		if (setup?.ok) {
			const cookie = setup.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
			await setup.body?.cancel();
			const api = async (address, { method = "GET", data, status = 200 } = {}) => {
				const headers = { Cookie: cookie, Origin: origin, "X-EmDash-Request": "1" };
				if (data !== undefined && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
				const body = data === undefined || data instanceof FormData ? data : JSON.stringify(data);
				const response = await request(`/_emdash/api${address}`, { method, headers, body });
				const text = await response.text();
				assert.equal(response.status, status, `${method} ${address}: ${text}`);
				return text ? JSON.parse(text).data : undefined;
			};
			return { api, request, cookie };
		}
		await setup?.body?.cancel();
		await delay(300);
	}
	throw new Error("EmDash did not start and seed its local database.");
}

const text = (key, value, attributes = {}) => ({
	_type: "block", style: "normal", _key: key, markDefs: [], children: [{ _type: "span", _key: `${key}-span`, text: value }], ...attributes,
});
const body = [text("body", "Portable body")];
const create = (api, collection, slug, data) => api(`/content/${collection}`, { method: "POST", data: { slug, data: { title: `Example ${collection}`, body, ...data } }, status: 201 });
const publish = (api, address, _rev) => api(`${address}/publish`, { method: "POST", data: { _rev } });

// Parse the HTTP response without running Astro islands or EmDash's inline editor.
// Attribute each text node to its closest field, as a canvas selection would.
function previewFields(markup) {
	const fields = [];
	function visit(node, field) {
		const annotation = node.attrs?.find(({ name }) => name === "data-emdash-ref");
		if (annotation) {
			const parentClass = node.parentNode?.attrs?.find(({ name }) => name === "class")?.value;
			field = { ...JSON.parse(annotation.value), tag: node.tagName, parentClass, text: "" };
			fields.push(field);
		}
		if (field && node.nodeName === "#text") field.text += node.value;
		for (const child of node.childNodes ?? []) visit(child, field);
	}
	visit(parse(markup, { scriptingEnabled: false }));
	return fields;
}

async function fieldPreview({ api, request }, collection, item, headers) {
	const { url } = await api(`/content/${collection}/${item.id}/preview-url`, { method: "POST", data: {} });
	const preview = new URL(url, PUBLIC_ORIGIN);
	const response = await request(preview.pathname + preview.search, { headers });
	assert.equal(response.status, 200);
	assert.match(response.headers.get("cache-control"), /private, no-store/);
	return previewFields(await response.text());
}

try {
	const plain = await scaffold("portable", "brand-kit", "portable-text");
	const site = await scaffold("html", "starter", "html");
	const sectionsFile = path.join(site, "sections.json");
	const sections = await load(sectionsFile);
	sections.sections.push({ collection: "pages", prefix: "/guides/", label: "Guides", singularLabel: "Guide", feed: true });
	await save(sectionsFile, sections);
	await save(path.join(site, "divisions.json"), {
		schemaVersion: 1, systems: { main: { workspace: true } }, divisions: [{
			id: "studio", prefix: "/studio/", system: "main", design: "website", pages: "src/divisions/studio/pages",
			layout: "src/layouts/Studio.astro", collections: ["pages"],
		}],
	});
	await mkdir(path.join(site, "src/divisions/studio/pages"), { recursive: true });
	await writeFile(path.join(site, "src/divisions/studio/pages/index.html"), "<h1>Studio</h1>\n");
	await writeFile(path.join(site, "src/layouts/Studio.astro"), '<html lang="en"><head><title>{Astro.props.title}</title><slot name="head" /></head><body><header>Division layout</header><main><slot /></main></body></html>\n');
	const presentation = path.join(site, "src/lib/articles/presentation.ts");
	await writeFile(presentation, (await readFile(presentation, "utf8")).replace("ArticlePresentation = {};", 'ArticlePresentation = { withinBody: 0.25, organization: { name: "Example Studio" } };'));
	await writeFile(path.join(site, "src/components/articles/regions/WithinBody.astro"), `---
import { getEmDashEntry } from "emdash";
import { sections } from "../../../lib/articles/index";
import ArticleCard from "../ArticleCard.astro";
const section = sections.find(({ collection }) => collection === "pages");
const { entry } = await getEmDashEntry("pages", "shared");
---
<aside class="article-note"><a href="/contact/">Site call to action</a>
{section && entry && <ul><ArticleCard {section} {entry} /></ul>}
</aside>
`);
	for (const fixture of [plain, site]) {
		const seedFile = path.join(fixture, "seed/seed.json");
		const seed = await load(seedFile);
		seed.content = { articles: [] };
		await save(seedFile, seed);
		command(fixture, process.execPath, "scripts/sections.mjs");
		command(fixture, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund");
	}

	await writeFile(path.join(site, ".dev.vars"), `EMDASH_SITE_URL=${PUBLIC_ORIGIN}\n`);
	const session = await serve(site);
	const { api, request } = session;
	const schema = await api("/schema");
	assert.deepEqual(schema.collections.find(({ slug }) => slug === "pages").fields.map(({ slug }) => slug), HTML_FIELDS);
	const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2NkYAAAAASUVORK5CYII=", "base64");
	const media = new FormData();
	media.set("file", new Blob([image], { type: "image/png" }), "example.png");
	const upload = await api("/media", { method: "POST", data: media, status: 201 });
	assert.match(upload.item.url, /^\/_emdash\/api\/media\/file\//);
	const publicImage = await request(upload.item.url);
	assert.equal(publicImage.status, 200);
	assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), image);
	const firstNode = "\n <H2 id='evidence'>HTML source &amp; anchor</H2>";
	const rest = `\r\n <p class="article-lede">The original lead. <a href="https://example.com/guides/shared/">External guide</a></p>\n <figure><img src="${upload.item.url}" alt="Body image"><figcaption>Image note</figcaption></figure>\n <iframe title="Example embed" src="https://www.youtube-nocookie.com/embed/abcdefghijk" allowfullscreen></iframe>\n <aside id="clock-to-watch"><p>Deadline note</p></aside>\n`;
	const source = firstNode + rest;
	const block = { id: "serving-size", kind: "calculator", title: "Split the daily amount",
		data: { operation: "divide", numeratorLabel: "Daily grams", denominatorLabel: "Meals per day", unit: "grams per meal" } };
	const created = await create(api, "articles", "shared", { article_blocks: [block], article_piece_id: "11111111-1111-4111-8111-111111111111", article_revision: "a".repeat(64), summary: "Summary beside the answer", cover: { id: upload.item.id, src: upload.item.url, alt: "Cover" }, body_html: source, short_answer: "<b>Plain answer</b>", video_id: "ABCDEFGHIJK", related_guide: { url: "/guides/shared/", title: "Guide title" } });
	const guide = await create(api, "pages", "shared", { summary: "Nested page summary", body_html: '<p class="article-lede">Guide source</p>' });
	const entryPath = `/content/articles/${created.item.id}`;
	assert.equal((await request("/articles/shared/")).status, 404);
	await publish(api, `/content/pages/${guide.item.id}`, guide._rev);
	const fields = await fieldPreview(session, "articles", created.item);
	const own = fields.filter(({ collection, id }) => collection === "articles" && id === created.item.id);
	assert.deepEqual(own.slice(0, 2).map(({ field }) => field), ["title", "cover"]);
	const htmlFields = own.slice(2);
	assert.deepEqual(htmlFields.map(({ tag }) => tag), ["h2", "p", "figure", "iframe", "aside"]);
	assert.ok(htmlFields.every(({ field, parentClass }) => field === "body_html" && parentClass === "prose"));
	assert.equal(own[0].text, "Example articles");
	assert.equal(own[1].tag, "img");
	assert.match(own[2].text, /HTML source & anchor/);
	assert.match(own[3].text, /The original lead/);
	assert.ok(fields.every(({ text }) => !text.includes("Site call to action")), "the inserted region sits outside both body segments");
	const nested = fields.filter(({ collection, id }) => collection === "pages" && id === guide.item.id);
	assert.deepEqual(nested.map(({ field, text }) => [field, text]), [["title", "Example pages"], ["summary", "Nested page summary"]]);
	const pageFields = await fieldPreview(session, "pages", guide.item);
	assert.deepEqual(pageFields.map(({ id, collection, field }) => [id, collection, field]), ["title", "summary", "body_html"].map((field) => [guide.item.id, "pages", field]));
	assert.match(pageFields[2].text, /Guide source/);
	await publish(api, entryPath, created._rev);
	const read = await api(entryPath);
	assert.equal(read.item.data.body_html, source);
	assert.deepEqual(read.item.data.article_blocks, [block]);
	const entry = await request("/articles/shared/");
	assert.equal(entry.status, 200);
	const page = await entry.text();
	assert.deepEqual(previewFields(page), []);
	assert.deepEqual(previewFields(await (await request("/articles/shared/?_preview=invalid")).text()), []);
	const beforeCta = page.indexOf(firstNode);
	const cta = page.indexOf("Site call to action", beforeCta);
	const afterCta = page.indexOf(rest, cta);
	assert.ok(beforeCta >= 0 && cta > beforeCta && afterCta > cta, "the CTA sits between intact source fragments");
	assert.ok(page.includes('data-article-block="serving-size"') && page.includes('data-unit="grams per meal"'));
	assert.ok(!page.includes("Portable body"));
	assert.ok(page.includes("&lt;b&gt;Plain answer&lt;/b&gt;"));
	assert.ok(page.includes('content="Summary beside the answer"') && !page.includes(">Summary beside the answer<"), "the answer card takes the summary's place under the title");
	assert.ok(page.includes('/embed/ABCDEFGHIJK'));
	assert.ok(page.includes('href="/guides/shared/">Guide title'));
	assert.ok(page.includes(`rel="canonical" href="${PUBLIC_ORIGIN}/articles/shared/"`));
	assert.ok(page.includes('"articleSection":"Articles"'));
	assert.ok(page.includes('"publisher":{"@type":"Organization","name":"Example Studio"'));
	assert.ok(page.includes('"@type":"BreadcrumbList"'));
	const guidePage = await request("/guides/shared/");
	assert.equal(guidePage.status, 200);
	const guideHtml = await guidePage.text();
	assert.ok(guideHtml.includes(`rel="canonical" href="${PUBLIC_ORIGIN}/guides/shared/"`));
	assert.ok(guideHtml.includes("Division layout") && guideHtml.includes("Guide source") && !guideHtml.includes("Site call to action"));

	const changed = await api(entryPath, { method: "PUT", data: { _rev: read._rev, data: { video_id: null, related_guide: null } } });
	await api(entryPath, { method: "PUT", data: { _rev: read._rev, data: { body_html: "stale write" } }, status: 409 });
	await publish(api, entryPath, changed._rev);
	const cleared = await api(entryPath);
	assert.equal(cleared.item.data.body_html, source);
	assert.deepEqual(cleared.item.data.body, read.item.data.body);
	const clearedPage = await (await request("/articles/shared/")).text();
	assert.ok(clearedPage.includes(firstNode) && clearedPage.includes(rest) && !clearedPage.includes("Guide title") && !clearedPage.includes("/embed/ABCDEFGHIJK"));

	const relatedGuide = { url: "/guides/shared/", title: "Guide card title" };
	const answerBox = "<section id='answer-box'><h2>Short answer</h2><p>Answer from the original body</p></section>";
	const bodyGuideLink = `<p><a href="${PUBLIC_ORIGIN}/guides/shared?ref=article#details">Guide in the body</a></p>`;
	const duplicates = await create(api, "articles", "body-regions", {
		summary: "Summary under the title", body_html: answerBox + bodyGuideLink, short_answer: "Answer from the field", related_guide: relatedGuide,
	});
	await publish(api, `/content/articles/${duplicates.item.id}`, duplicates._rev);
	const { url: otherPreview } = await api(`${entryPath}/preview-url`, { method: "POST", data: {} });
	for (const path of ["/articles/body-regions/", "/guides/shared/"]) {
		const unrelated = await request(path + new URL(otherPreview, PUBLIC_ORIGIN).search);
		assert.equal(unrelated.status, 200);
		assert.deepEqual(previewFields(await unrelated.text()), [], "the preview link belongs to a different entry");
	}
	const deduplicated = await request("/articles/body-regions/");
	assert.equal(deduplicated.status, 200);
	const deduplicatedPage = await deduplicated.text();
	assert.ok(deduplicatedPage.includes(answerBox) && deduplicatedPage.includes(bodyGuideLink));
	assert.ok(!deduplicatedPage.includes("Answer from the field") && !deduplicatedPage.includes("Guide card title"));
	assert.ok(deduplicatedPage.includes(">Summary under the title<"), "the summary shows when the body holds the answer");

	const rejectedHtml = answerBox + bodyGuideLink + "<iframe srcdoc='<script>0</script>'></iframe>";
	const unsafe = await create(api, "articles", "unsafe", {
		body: [...body, text("continuation", "Portable continuation")],
		body_html: rejectedHtml, short_answer: "Fallback answer", related_guide: relatedGuide,
	});
	await publish(api, `/content/articles/${unsafe.item.id}`, unsafe._rev);
	assert.equal((await api(`/content/articles/${unsafe.item.id}`)).item.data.body_html, rejectedHtml);
	const fallbackFields = await fieldPreview(session, "articles", unsafe.item);
	const fallbackBody = fallbackFields.filter(({ field }) => field.startsWith("body"));
	assert.deepEqual(fallbackBody.map(({ field, tag, parentClass, text }) => [field, tag, parentClass, text.trim()]), [
		["body", "p", "prose", "Portable body"], ["body", "p", "prose", "Portable continuation"],
	]);
	const invalid = await request("/articles/unsafe/");
	assert.equal(invalid.status, 200);
	assert.match(invalid.headers.get("content-type"), /^text\/html/);
	const fallback = await invalid.text();
	assert.match(fallback, /<p>Portable body<\/p>/);
	assert.ok(fallback.includes("Fallback answer") && fallback.includes("Guide card title"));
	assert.ok(!fallback.includes("Answer from the original body") && !fallback.includes("Guide in the body") && !fallback.includes("srcdoc="));

	await api("/redirects", { method: "POST", data: { source: "/articles/shared/", type: 410 }, status: 201 });
	const gone = await request("/articles/shared/");
	assert.equal(gone.status, 410);
	assert.match(gone.headers.get("content-type"), /^text\/html/);
	const gonePage = await gone.text();
	assert.match(gonePage, /^<!doctype html>\s*<html\b/i);
	assert.match(gonePage, /This page has been removed/);
	const goneHead = await request("/articles/shared/", { method: "HEAD" });
	assert.equal(goneHead.status, 410);
	assert.equal(await goneHead.text(), "");
	await stop();

	const portable = await serve(plain);
	const portableSchema = await portable.api("/schema");
	assert.deepEqual(portableSchema.collections.find(({ slug }) => slug === "articles").fields.map(({ slug }) => slug), PORTABLE_FIELDS);
	const original = await create(portable.api, "articles", "plain", { summary: "Portable summary" });
	for (const headers of [undefined, { Cookie: `${portable.cookie}; emdash-edit-mode=true` }]) {
		const fields = await fieldPreview(portable, "articles", original.item, headers);
		assert.deepEqual(fields.map(({ collection, id, field, text }) => [collection, id, field, text.trim()]), [
			["articles", original.item.id, "title", "Example articles"],
			["articles", original.item.id, "summary", "Portable summary"],
			["articles", original.item.id, "body", "Portable body"],
		]);
	}
	await publish(portable.api, `/content/articles/${original.item.id}`, original._rev);
	const portablePage = await portable.request("/articles/plain/");
	assert.equal(portablePage.status, 200);
	assert.match(await portablePage.text(), /<p>Portable body<\/p>/);
	console.log("Fresh article publishing passed for both profiles, including exact HTML, Portable Text fallback, region deduplication, revisions, canonical identity, script-free private field previews and native 410s.");
} catch (error) {
	console.error(output);
	throw error;
} finally {
	await stop();
	await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
