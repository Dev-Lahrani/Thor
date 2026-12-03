export function toQuery(d: unknown): { package: Record<string, string>; version?: string } | null;
export function summarise(v: unknown, depNames: Set<string> | null): import('../../../src/utils/deps').DepVuln;
export function onRequestPost(ctx: { request: Request }): Promise<Response>;
export function pickDetails(idLists: string[][], max: number): string[];
export function depName(d: { name?: string; purl?: string }): string | null;
