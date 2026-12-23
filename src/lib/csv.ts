export type CsvCell = string | number | null | undefined;

/** One CSV field. Text that a spreadsheet would run as a formula is prefixed with an apostrophe. */
const field = (v: CsvCell) => {
  if (typeof v === 'number') return String(v);
  const s = v ?? '';
  return `"${(/^\s*[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Rows as CSV text. The leading BOM makes Excel read names as UTF-8. */
export const toCsv = (rows: CsvCell[][]) => `\uFEFF${rows.map((r) => r.map(field).join(',')).join('\r\n')}\r\n`;

/** "CS-301 Section A · 5CEA" → "CS-301-Section-A-5CEA". */
const safeName = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** Browser only: save rows as "<name>.csv". */
export function downloadCsv(name: string, rows: CsvCell[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `${safeName(name)}.csv` }).click();
  URL.revokeObjectURL(url);
}
