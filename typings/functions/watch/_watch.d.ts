import type { KevEntry } from '../../../src/types';
export interface WatchItem { raw: string; vendor: string; product?: string }
export const MAX_ITEMS: number;
export function normalizeTerm(s: string): string;
export function parseStackParam(value: string): WatchItem[];
export function kevMatchesItem(k: KevEntry, item: WatchItem): boolean;
export function selectKev(vulns: KevEntry[], stack: WatchItem[], now: Date, sinceDays: number): KevEntry[];
export function foldLine(line: string): string;
export function buildIcs(entries: KevEntry[], o: { now: Date; label: string; origin: string }): string;
export function xml(s: unknown): string;
export function buildRss(entries: KevEntry[], o: { now: Date; label: string; origin: string; selfUrl: string }): string;
export function stackLabel(stack: WatchItem[]): string;
