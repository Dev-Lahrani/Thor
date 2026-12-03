export function packagesOf(v: unknown): { ecosystem: string; name: string; fixed: string[] }[];
export function onRequestGet(ctx: { request: Request }): Promise<Response>;
