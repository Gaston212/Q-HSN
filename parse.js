// Shared parser: used by the browser (upload) and by Node (build script).
// Input: array-of-arrays rows from the Excel sheet. Output: compact dataset.

const PERSIAN_FIX = { 'ی': 'ي', 'ھ': 'ه', 'ہ': 'ه', 'ک': 'ك', 'ۀ': 'ه' };
const DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9',
                 '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };

/** Clean display text (Arabic letter variants, digits, reversed parentheses). */
export function fixText(s, arabic) {
  if (s == null) return '';
  s = String(s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!arabic) return s;
  s = s.replace(/[یھہکۀ]/g, c => PERSIAN_FIX[c]).replace(/[٠-٩۰-۹]/g, c => DIGITS[c]);
  // The source stores Arabic brackets in visual order: ")text(" -> "(text)"
  const rev = /\)[^()]*\(/.test(s), normal = /\([^()]*\)/.test(s);
  if (rev && !normal) s = s.replace(/[()]/g, c => (c === '(' ? ')' : '('));
  return s;
}

/** Normalisation used for searching (both data and query). */
export function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/[ىیي]/g, 'ي').replace(/[ةھہه]/g, 'ه').replace(/ک/g, 'ك').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩۰-۹]/g, c => DIGITS[c])
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const dashLevel = s => { const m = /^((?:\s*-\s*)+)/.exec(s || ''); return m ? (m[1].match(/-/g) || []).length : 0; };
const stripDash = s => String(s || '').replace(/^((?:\s*-\s*)+)/, '').trim();

/**
 * rows -> { meta, rows } where each row is
 * [type, code, level, ar, en, rate, parent]
 *   type: 'h' heading | 's' sub-heading (no code) | 'c' tariff line (12 digits)
 */
export function parseRows(aoa) {
  let start = -1;
  for (let i = 0; i < Math.min(aoa.length, 10); i++) {
    const r = aoa[i] || [];
    if (/رقم البند/.test(String(r[0] || '')) && /^hs\s*code$/i.test(String(r[1] || '').trim()) && /الصنف/.test(String(r[2] || '')) && /description/i.test(String(r[3] || '')) && /rate/i.test(String(r[4] || ''))) { start = i + 1; break; }
  }
  if (start < 0) throw new Error('أعمدة ملف التعرفة لا تطابق الملف الأصلي.');
  const seen = new Set();
  const out = []; let stack = []; let codes = 0, headings = 0;
  for (let i = start; i < aoa.length; i++) {
    const r = aoa[i]; if (!r) continue;
    const [item, hs, ar0, en0, rate0] = r;
    const ar = fixText(ar0, true), en = fixText(en0, false);
    if (!ar && !en && item == null && hs == null) continue;
    const idx = out.length;
    if (item != null && String(item).trim() !== '' && (hs == null || hs === '')) {
      const m = /(\d{1,2})\.(\d{1,2})/.exec(String(item));
      if (!m) throw new Error('بند غير صالح في السطر '+(i+1));
      const code = m[1].padStart(2, '0') + m[2].padStart(2, '0');
      out.push(['h', code, 0, ar, en, null, -1, /\[/.test(String(item)) ? 1 : 0]);
      stack = [[-1, idx]]; headings++;
    } else if (hs != null && hs !== '') {
      const digits = String(hs).trim().replace(/[٠-٩۰-۹]/g,c=>DIGITS[c]);
      if (!/^\d{11,12}$/.test(digits)) throw new Error('رمز غير صالح في السطر '+(i+1));
      const code = digits.padStart(12, '0');
      if (seen.has(code)) throw new Error('رمز مكرر: '+code);
      seen.add(code);
      if (!ar && !en) throw new Error('وصف مفقود في السطر '+(i+1));
      const lvl = dashLevel(ar0 || en0);
      // dash-less tariff lines belong to the nearest open sub-heading
      if (lvl > 0) while (stack.length > 1 && stack[stack.length - 1][0] >= lvl) stack.pop();
      let rate = rate0;
      if (rate === '' || rate === undefined) rate = null;
      else if (typeof rate === 'string' && /^[\d.]+$/.test(rate.trim())) rate = Number(rate);
      if (typeof rate === 'number' && (!Number.isFinite(rate) || rate < 0)) throw new Error('رسم غير صالح في السطر '+(i+1));
      out.push(['c', code, lvl, stripDash(ar), stripDash(en), rate, stack.length ? stack[stack.length - 1][1] : -1]);
      codes++;
    } else {
      const lvl = dashLevel(ar0 || en0);
      while (stack.length > 1 && stack[stack.length - 1][0] >= lvl) stack.pop();
      out.push(['s', '', lvl, stripDash(ar), stripDash(en), null, stack.length ? stack[stack.length - 1][1] : -1]);
      stack.push([lvl, idx]);
    }
  }
  if (!codes) throw new Error('لم يتم العثور على أي رمز HS في الملف. تأكد أن الأعمدة هي: رقم البند | HS CODE | الصنف | DESCRIPTION | RATE');
  return repairHierarchy({ meta: { codes, headings, rows: out.length, built: new Date().toISOString() }, rows: out });
}

// A tariff line may itself represent the entire four-digit heading. Never inherit another heading.
export function repairHierarchy(data) {
  const rows=data.rows, heads=new Map();
  rows.forEach((r,i)=>{if(r[0]==='h'&&!r[7])heads.set(r[1],i)});
  let repaired=0;
  for(let i=0;i<rows.length;i++){const r=rows[i];if(r[0]!=='c')continue;let p=r[6],h=null,visited=new Set();
    while(Number.isInteger(p)&&p>=0&&p<i&&!visited.has(p)){visited.add(p);if(rows[p][0]==='h'){h=rows[p][1];break;}p=rows[p][6];}
    const prefix=r[1].slice(0,4);if(h!==prefix){const correct=heads.get(prefix);const parent=correct!=null&&correct<i?correct:-1;if(r[6]!==parent){r[6]=parent;repaired++;}}
  }
  data.meta.hierarchyVersion=2;data.meta.repaired=repaired;return data;
}
