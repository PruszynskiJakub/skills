// Shared helpers: load data from .json or from the data block of a rendered .html, escape, write.
import fs from 'node:fs';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const jsonForHtml = (o) => JSON.stringify(o, null, 2).replace(/</g, '\\u003c');

export function load(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (!file.endsWith('.html')) return JSON.parse(text);
  const m = text.match(/<script type="application\/json" id="process-data">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`${file}: no <script id="process-data"> block`);
  return JSON.parse(m[1]);
}
