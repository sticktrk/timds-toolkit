import type { ManifestLike } from "./designs.mjs";
import type { SystemStamp } from "./derived.mjs";

export const CONCEPT_KINDS: readonly ["website", "logo", "card", "social", "photo", "merch", "pattern", "other"];
export const CONCEPT_STATUSES: readonly ["proposed", "approved", "archived"];
export const MAX_CONCEPTS: 200;
export const CONCEPT_USAGE: string;
export type ConceptKind = typeof CONCEPT_KINDS[number];
export type ConceptStatus = typeof CONCEPT_STATUSES[number];
export type ConceptPiece = {
  kind: ConceptKind; alt?: string; caption?: string;
  ground?: string; side?: string; label?: string; height?: number;
} & ({file: string; media?: never} | {media: string; file?: never});
export type ConceptFont = { family: string; weight: number };
export type Concept = {
  schemaVersion: 1; title: string; summary: string; status: ConceptStatus; created?: string; decided?: string;
  origin?: { by: "generator" | "agent" | "designer"; from?: string; note?: string };
  colors?: { roles?: Record<string, string>; palette?: Array<{ name: string; hex: string }> };
  fonts?: { display: ConceptFont; body: ConceptFont; label?: ConceptFont };
  voice?: string[]; pieces: ConceptPiece[];
};
export type CatalogConcept = Concept & { id: string };
export type DerivedConceptPiece = ConceptPiece & { url: string; bytes: number; sha256: string; html?: string };
export type DerivedConcept = Omit<CatalogConcept, "pieces"> & { url: string; markdownUrl: string; documentUrl?: string; digest?: string; leadPiece?: DerivedConceptPiece; pieces: DerivedConceptPiece[] };
export type ConceptIndexEntry = Pick<DerivedConcept, "id" | "title" | "summary" | "status" | "created" | "decided" | "url" | "markdownUrl"> & {
  documentUrl: string; digest: string; leadPiece: DerivedConceptPiece;
};
export type ConceptsDocument = {
  system: SystemStamp; base: string | null; url: string;
  usage: string; count: number; approved: string | null;
} & ({ schemaVersion: 1; concepts: DerivedConcept[] } | { schemaVersion: 2; concepts: ConceptIndexEntry[] });
type ConceptFinding = { message: string; path: string; line: number };
export type ConceptSection = { document: ConceptsDocument | null; warnings: string[]; warningFindings?: ConceptFinding[] };

export function normalizeConcept(raw: unknown, options: {id: string; warnings?: string[]}): CatalogConcept;
export function normalizeConcept(raw: unknown, options?: {warnings?: string[]}): Concept;
type ConceptMediaRecord = { bytes: number; sha256: string; publicUrl?: string; contentType: string };
export function readConceptMedia(root: string): Promise<Map<string, ConceptMediaRecord>>;
export function readConcept(directory: string, options?: { id?: string; media?: Map<string, ConceptMediaRecord>; renderMedia?: boolean }): Promise<{concept: CatalogConcept; digest: string; bytes: number; warnings: string[]; warningFindings: ConceptFinding[]; files: Map<string, Buffer>}>;
export function readConceptCatalog(root: string): Promise<{ exists: boolean; concepts: (CatalogConcept & { digest: string })[]; sizes: Map<string, number>; warnings: string[]; warningFindings: ConceptFinding[]; files: Map<string, Map<string, Buffer>> }>;
export function conceptCard(concept: CatalogConcept, basePrefix?: string): string;
export function buildConcepts(root: string, options?: { manifest?: ManifestLike | null }): Promise<ConceptSection>;
export function readConceptsDocument(root: string, manifest?: ManifestLike | null): Promise<ConceptSection>;
