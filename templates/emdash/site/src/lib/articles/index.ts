/**
 * Shared pieces of the article routes: the entry shape the seed defines, the
 * URLs writers and readers rely on, media URLs, dates and cache headers.
 *
 * The collection, taxonomy and field names below are the contract external
 * writers target (see docs/content-api.md). Renaming any of them breaks them.
 */
import type { ContentBylineCredit, PortableTextBlock, TaxonomyTerm } from "emdash";

import { runtimeSiteUrl } from "./site-environment";
import { sections as declaredSections } from "./sections-data";
declare global {
	namespace App {
		interface Locals {
			/** The current entry route verified its signed preview for this request. */
			timdsFieldPreview?: boolean;
		}
	}
}

export interface Section { collection: string; prefix: string; label: string; singularLabel: string; feed: boolean; urlPattern: string; }
export const sections: Section[] = declaredSections;
/** Compatibility alias: new callers pass their section's collection. */
export const ARTICLES = sections[0].collection;
export const TOPIC = "topic";

/** An image field value, as EmDash stores it. */
export interface ArticleImage {
	id: string;
	src?: string;
	alt?: string;
	width?: number;
	height?: number;
	provider?: string;
	meta?: Record<string, unknown>;
}

/** System fields EmDash adds to every entry, plus the fields the seed defines. */
export interface ArticleData {
	id: string;
	slug: string | null;
	status: string;
	title: string;
	summary?: string | null;
	body?: PortableTextBlock[] | null;
	cover?: ArticleImage | null;
	body_html?: string | null;
	short_answer?: string | null;
	state?: string | null;
	video_id?: string | null;
	article_piece_id?: string;
	article_revision?: string;
	article_blocks?: unknown;
	related_guide?: { url: string; title: string } | null;
	createdAt: Date;
	updatedAt: Date;
	publishedAt: Date | null;
	bylines?: ContentBylineCredit[];
	terms?: Record<string, TaxonomyTerm[]>;
}

/** What EmDash sets on `Astro.locals` for public routes. */
interface EmDashLocals {
	user?: unknown;
	emdash?: { getPublicMediaUrl?: (storageKey: string) => string };
}

/**
 * The helpers below take `Astro.locals` as a plain object and read EmDash's
 * keys through this, so they type-check whatever the site's own `App.Locals`
 * declares (the Cloudflare adapter's runtime, for one, shares no key with them).
 */
type SiteLocals = object;
const emdashLocals = (locals: SiteLocals): EmDashLocals => locals;

// Typed as string so the comparison below stays valid whatever the scaffold
// writes here: an origin, the example origin, or nothing.
const CONFIGURED_SITE_URL: string = "__SITE_URL__";
const UNKNOWN_SITE_URL: string = "https://example.com";
const INTERNAL_MEDIA_PREFIX = "/_emdash/api/media/file/";
const SAFE_STORAGE_KEY = /^[A-Za-z0-9._-]+$/;
const TRAILING_SLASHES = /\/+$/;

// Astro's `base` without its trailing slash: "" at the root, "/site" under a prefix.
const BASE = import.meta.env.BASE_URL.replace(TRAILING_SLASHES, "");

/** A path of this site (`/articles/`) as a link, under Astro's `base`. */
export function sitePath(path: string): string {
	return `${BASE}${path}`;
}

export function articlePath(slug: string, section: Section = sections[0]): string {
	return sitePath(`${section.prefix}${encodeURIComponent(slug)}/`);
}

export function sectionForPath(pathname: string): Section | undefined {
	const route = BASE && pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : pathname;
	return sections.find((section) => route === section.prefix.slice(0, -1) || route.startsWith(section.prefix));
}

export function topicPath(slug: string): string {
	return sitePath(`/topics/${encodeURIComponent(slug)}/`);
}

function environmentOrigin(): string {
	const value = runtimeSiteUrl();
	if (!value) return "";
	try {
		const url = new URL(value);
		return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.origin : "";
	} catch {
		return "";
	}
}

/**
 * The production origin. Astro's `site` wins, then the origin the scaffold
 * recorded, then EMDASH_SITE_URL at run time, then the request's own origin
 * (local development, previews). A mounted development preview may receive
 * its HTTPS origin from the preview proxy.
 */
export function siteOrigin(url: URL, site?: URL, request?: Request): string {
	if (import.meta.env.DEV && BASE === "/site") {
		const forwarded = request?.headers.get("x-timds-preview-origin");
		if (forwarded) {
			try {
				const preview = new URL(forwarded);
				if (preview.protocol === "https:" && forwarded === preview.origin) return preview.origin;
			} catch { /* An invalid preview header leaves the origin unchanged. */ }
		}
	}
	if (site) return site.origin;
	if (CONFIGURED_SITE_URL && CONFIGURED_SITE_URL !== UNKNOWN_SITE_URL) return CONFIGURED_SITE_URL.replace(TRAILING_SLASHES, "");
	return environmentOrigin() || url.origin;
}

export function absoluteUrl(pathOrUrl: string, origin: string): string {
	return new URL(pathOrUrl, `${origin}/`).href;
}

function storageKeyUrl(key: string, locals: SiteLocals): string {
	const resolve = emdashLocals(locals).emdash?.getPublicMediaUrl;
	return resolve ? resolve(key) : `${INTERNAL_MEDIA_PREFIX}${key}`;
}

/** URL of an image field value (the cover). Mirrors EmDash's own Image component for local and external media. */
export function imageFieldUrl(image: ArticleImage | null | undefined, locals: SiteLocals): string | undefined {
	if (!image) return undefined;
	if (typeof image.src === "string" && image.src !== "") return image.src;
	const storageKey = image.meta?.storageKey;
	if (typeof storageKey === "string" && storageKey !== "") return storageKeyUrl(storageKey, locals);
	return image.id ? `${INTERNAL_MEDIA_PREFIX}${image.id}` : undefined;
}

/** URL of a Portable Text image block's asset. Mirrors EmDash's render-time resolution. */
export function imageBlockUrl(
	asset: { _ref?: string; url?: string; src?: string; meta?: Record<string, unknown> } | undefined,
	locals: SiteLocals,
): string | undefined {
	if (!asset) return undefined;
	const storageKey = asset.meta?.storageKey;
	if (typeof storageKey === "string" && storageKey !== "") return storageKeyUrl(storageKey, locals);
	const url = asset.url || asset.src;
	if (url) {
		const key = url.startsWith(INTERNAL_MEDIA_PREFIX) ? url.slice(INTERNAL_MEDIA_PREFIX.length) : "";
		return key && SAFE_STORAGE_KEY.test(key) ? storageKeyUrl(key, locals) : url;
	}
	return asset._ref ? `${INTERNAL_MEDIA_PREFIX}${asset._ref}` : undefined;
}

export function topicsOf(data: ArticleData): TaxonomyTerm[] {
	return data.terms?.[TOPIC] ?? [];
}

export function bylineNames(data: ArticleData): string[] {
	return (data.bylines ?? []).map((credit) => credit.byline.displayName).filter((name) => name !== "");
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	year: "numeric",
	timeZone: "UTC",
});

/** The `datetime` attribute and the visible text for a date, both in UTC so they agree. */
export function formatDate(date: Date): { datetime: string; text: string } {
	return { datetime: date.toISOString().slice(0, 10), text: DATE_FORMAT.format(date) };
}

/**
 * Browser and downstream-cache policy for an article response. A response
 * rendered for a signed-in user or a preview link is never stored by a
 * shared cache; EmDash keeps both out of Astro's route cache on its own.
 */
export function cacheControl(locals: SiteLocals, url: URL, isPreview = false): string {
	if (isPreview || isSignedIn(locals) || url.searchParams.has("_preview")) return "private, no-store";
	return "public, max-age=60";
}

/** EmDash sets `locals.user` on public routes when the visitor has an admin session. */
export function isSignedIn(locals: SiteLocals): boolean {
	return Boolean(emdashLocals(locals).user);
}
