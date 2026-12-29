/** Prefixes and mirror URLs are unescaped artifact paths starting with /, or an empty prefix at the root. */
export function withAgentLinks(html: string, basePrefix: string, markdownUrl?: string | null): string;
export function agentPointerHead(basePrefix: string): string[];
export function agentPointerNote(basePrefix: string, className: string): string;
export function robotsText(basePrefix?: string): string;
export function rewriteLlmsForPublish(text: string, publicBase: string): string;
