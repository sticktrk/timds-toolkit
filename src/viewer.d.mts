import type { Server } from "node:http";
import type { WebsiteTheme } from "./themes.mjs";

export interface RenderSourceEntry {
  /** Artifact-relative HTML filename containing this occurrence. */
  output: string;
  /** Project-relative source filename and lowercase SHA-256 of its UTF-8 bytes. */
  path: string;
  revision: string;
  /** Zero-based UTF-16 code units, inclusive start and exclusive end. */
  start: number;
  end: number;
  kind: "html" | "json" | "generated";
  writable: boolean;
}

export interface RenderSourceMap {
  version: 1;
  /** Indexed by the data-timds-source attribute in the rendered HTML. */
  entries: Record<string, RenderSourceEntry>;
}

export interface ViewerFinding {
  message: string;
  path?: string;
  line?: number;
}

export interface RenderedSite {
  files: Map<string, string>;
  designs: Array<{ id: string; title: string; summary: string; href: string; pages: number }>;
  themes: WebsiteTheme[];
  fallbacks: string[];
  warnings: string[];
  warningFindings: ViewerFinding[];
  formatCount: number;
  formatGroups: number;
  postingBlocks: number | null;
  pages: number;
  planned: string[];
  tokens: Record<string, Record<string, { value: string; description?: string; label?: string }>>;
  tokenCss: string;
  tokenCount: number;
  tokenGroups: number;
  sourceMap?: RenderSourceMap;
}

export const viewerAppBarEntries: ReadonlyArray<{ label: string; href: string }>;
export function renderSite(designSystemRoot: string, options: { sourceMap: true }): Promise<RenderedSite & { sourceMap: RenderSourceMap }>;
export function renderSite(designSystemRoot: string, options?: { sourceMap?: boolean }): Promise<RenderedSite>;
export function buildWebsiteThemes(designSystemRoot: string): Promise<WebsiteTheme[]>;
export function colorLiterals(designSystemRoot: string): Promise<string[]>;
export function fitWebsiteThemeDownloads(root: string, options?: {
  site?: RenderedSite;
  refreshDerived?: () => void | Promise<void>;
  onWarning?: (finding: ViewerFinding) => void;
}): Promise<void>;
export function buildViewer(designSystemRoot: string): Promise<RenderedSite>;
export function normalizeWorkspaceAfter(value: unknown, invalid?: (message: string, ...keys: (string | number)[]) => Error): { build: string[][] };
export function runAfterBuild(designSystemRoot: string): Promise<number>;
export function build(root: string): Promise<void>;
export function check(root: string): Promise<RenderedSite>;
export function dev(designSystemRoot: string, options?: { port?: number; siteReadyTimeoutMs?: number; sourceMap?: boolean }): Promise<Server>;
