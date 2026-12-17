// Usage: node scripts/build-data.mjs [data/source.xlsx]  ->  data/data.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { parseRows } from '../js/parse.js';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const src = process.argv[2] || 'data/source.xlsx';
const wb = XLSX.read(fs.readFileSync(src), { type: 'buffer' });
const ws = wb.Sheets[wb.SheetNames[0]];
const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
const d = parseRows(aoa);
d.meta.source = src.split('/').pop();
fs.writeFileSync('data/data.json', JSON.stringify(d));
console.log('OK', d.meta, (fs.statSync('data/data.json').size / 1e6).toFixed(2) + ' MB');
