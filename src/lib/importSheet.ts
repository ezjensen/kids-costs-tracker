import { readSheet } from 'read-excel-file/browser';
import type { Category, Child, Parent } from './types';
import { round2 } from './format';

export type ImportRow = {
  childName: string | null; // null = shared ("Both")
  date: string | null;
  item: string;
  cost: number;
  paid: Record<string, number>; // parent name -> amount paid
  category: string | null;
};

export type ImportResult = { rows: ImportRow[]; parentNames: string[]; childNames: string[]; warnings: string[] };

const SHARED = new Set(['both', 'all', 'shared', 'everyone', '']);

function toIsoDate(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    // Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (us) {
    const y = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${y}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }
  return null;
}

const num = (v: unknown) => {
  if (typeof v === 'number') return v;
  if (v == null) return 0;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const CATEGORY_RULES: [RegExp, string][] = [
  [/eye|vision|dental|dentist|ortho(?!illinois)|braces/i, 'Dental & Vision'],
  [/co-?pay|doctor|physical|medical|clinic|hospital|ortho|pharm|rx|bill/i, 'Medical'],
  [/school|registration|yearbook|tuition|book|lunch|field trip/i, 'School'],
  [/vball|volleyball|camp|soccer|football|basketball|baseball|softball|dance|club|team|fee|tournament|color run|lesson|practice|practive/i, 'Sports & Activities'],
  [/shirt|shoe|cloth|uniform|jacket/i, 'Clothing'],
  [/daycare|childcare|babysit|nanny/i, 'Childcare'],
];

export function guessCategory(item: string): string | null {
  for (const [re, name] of CATEGORY_RULES) if (re.test(item)) return name;
  return null;
}

/** Reads a sheet shaped like the original "Kids Cost Tracker": Child | Date | Item | Cost | Each | <Name> Paid ... */
export async function parseSpreadsheet(file: File): Promise<ImportResult> {
  const data = (await readSheet(file)) as unknown[][];
  const warnings: string[] = [];
  const norm = (v: unknown) => (v == null ? '' : String(v).trim());

  let headerRow = -1;
  for (let r = 0; r < Math.min(data.length, 50); r++) {
    const cells = data[r].map((c) => norm(c).toLowerCase());
    if (cells.includes('item') && cells.includes('cost')) { headerRow = r; break; }
  }
  if (headerRow < 0) throw new Error('Could not find a header row with "Item" and "Cost" columns.');

  const header = data[headerRow].map(norm);
  // Only use the contiguous block of headers (ignores pivot tables to the right)
  const first = header.findIndex((h) => h !== '');
  let last = first;
  while (last + 1 < header.length && header[last + 1] !== '') last++;
  const col = (name: string) => {
    const i = header.findIndex((h, idx) => idx >= first && idx <= last && h.toLowerCase() === name);
    return i;
  };
  const cChild = col('child'), cDate = col('date'), cItem = col('item'), cCost = col('cost'), cCat = col('category');
  const paidCols: { name: string; idx: number }[] = [];
  header.forEach((h, idx) => {
    const m = /^(.+?)\s+paid$/i.exec(h);
    if (m && idx >= first && idx <= last) paidCols.push({ name: m[1].trim(), idx });
  });
  if (paidCols.length === 0) warnings.push('No "<Name> Paid" columns found, so nothing will be marked as paid.');

  const rows: ImportRow[] = [];
  const childNames = new Set<string>();
  for (let r = headerRow + 1; r < data.length; r++) {
    const row = data[r];
    const item = norm(row[cItem]);
    const childRaw = cChild >= 0 ? norm(row[cChild]) : '';
    if (childRaw.toLowerCase() === 'total') break;
    if (!item) continue;
    const cost = round2(num(row[cCost]));
    const paid: Record<string, number> = {};
    for (const pc of paidCols) paid[pc.name] = round2(num(row[pc.idx]));
    const childName = SHARED.has(childRaw.toLowerCase()) ? null : childRaw;
    if (childName) childNames.add(childName);
    const date = cDate >= 0 ? toIsoDate(row[cDate]) : null;
    if (cDate >= 0 && row[cDate] != null && row[cDate] !== '' && !date) warnings.push(`Row ${r + 1}: couldn't read date "${norm(row[cDate])}".`);
    rows.push({ childName, date, item, cost, paid, category: (cCat >= 0 && norm(row[cCat])) || guessCategory(item) });
  }
  return { rows, parentNames: paidCols.map((p) => p.name), childNames: [...childNames], warnings };
}

export function matchByName<T extends { name: string }>(list: T[], name: string): T | undefined {
  const n = name.trim().toLowerCase();
  return list.find((x) => x.name.trim().toLowerCase() === n);
}

export type { Category, Child, Parent };
