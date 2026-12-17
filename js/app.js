import { parseRows, norm } from './parse.js';
import { parseGov } from './gov.js?v=20261217b';
import { chapterTitle } from './chapters.js';
import { PROVIDERS, loadAI, saveAI, currentCfg, providerKey, explain, classifyItem, md } from './ai.js?v=20261217b';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICONS = {
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', x:'<path d="M18 6 6 18M6 6l12 12"/>',
  sparkles:'<path d="M9.9 2.5 11.5 7l4.6 1.6-4.6 1.6-1.6 4.6-1.6-4.6L3.7 8.6 8.3 7z"/><path d="m18 14 .8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z"/>',
  sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  table:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', locate:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>', sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>', building:'<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>',
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>', download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  ext:'<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', db:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  brain:'<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/>'
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const injectIcons = (root = document) => root.querySelectorAll('[data-ic]').forEach(el => { if (!el.querySelector(':scope>svg.ic')) el.insertAdjacentHTML('afterbegin', ic(el.dataset.ic)); });
const toast = (m, ms = 2600) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms); };

/* ---------- state ---------- */
let R = [], META = {}, OWN = [], CTX = [], codeIdx = new Map(), headIdx = new Map();
let GOV = {meta:{source:'',count:0,codes:0},rows:[]}, govIndex = new Map(), govError = '', RESTR = [], selected = -1, focusIdx = -1, lastResults = [], shown = 0;
const RH = 58, PAGE = 60;

/* ---------- IndexedDB (user-replaced table) ---------- */
const idb = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open('hs-qatar', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('kv');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('kv', mode); const out = fn(tx.objectStore('kv')); tx.oncomplete = () => res(out.result); tx.onerror = () => rej(tx.error); };
});
const idbGet = k => idb('readonly', s => s.get(k)).catch(() => null);
const idbSet = (k, v) => idb('readwrite', s => s.put(v, k));
const idbDel = k => idb('readwrite', s => s.delete(k));

/* ---------- formatting ---------- */
const fmtCode = c => c;   // 12 digits exactly, no separators
const fmtHead = c => `${c.slice(0, 2)}.${c.slice(2, 4)}`;
function rateInfo(v) {
  if (v == null || v === '') return { t: '—', cls: 'zero', ar: 'غير محدد' };
  if (typeof v === 'string') { const p = /prohib/i.test(v); return p ? { t: 'محظور', cls: 'ban', ar: 'محظور' } : /special/i.test(v) ? { t: 'سلع خاصة', cls: 'sp', ar: 'سلع خاصة' } : { t: v, cls: 'sp', ar: v }; }
  const p = +(v * 100).toFixed(2); return { t: p + '%', cls: p === 0 ? 'zero' : '', ar: p + '%' };
}
const chain = i => { const a = []; let p = R[i][6]; while (p >= 0) { a.push(p); p = R[p][6]; } return a; };   // nearest ancestor first
const headingOf = i => { let p = i; while (p >= 0 && R[p][0] !== 'h') p = R[p][6]; return p; };

/* ---------- data load ---------- */
function setData(d) {
  R = d.rows; META = d.meta; codeIdx = new Map(); headIdx = new Map();
  OWN = new Array(R.length); CTX = new Array(R.length);
  for (let i = 0; i < R.length; i++) {
    const r = R[i]; OWN[i] = norm(r[3] + ' ' + r[4]);
    if (r[0] === 'c') codeIdx.set(r[1], i); else if (r[0] === 'h' && !r[7]) headIdx.set(r[1], i);
  }
  for (let i = 0; i < R.length; i++) {
    const r = R[i]; if (r[0] === 'c') { let s = ''; for (const p of chain(i)) s += ' ' + OWN[p]; CTX[i] = s; }
  }
  $('#tblCount').textContent = `(${META.codes.toLocaleString('en')} رمز)`;
  const d8 = META.built ? new Date(META.built).toLocaleDateString('ar-QA-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  $('#meta').innerHTML = `${esc(META.source || '')}<br>${META.codes.toLocaleString('en')} رمز · ${META.headings.toLocaleString('en')} بند${META.custom ? ' · <b style="color:var(--warn)">جدول مخصص</b>' : ''}`;
  const sel = $('#chapterSel'); sel.innerHTML = '<option value="">انتقال إلى فصل…</option>';
  const seen = new Set();
  R.forEach((r, i) => { if (r[0] === 'h') { const c = r[1].slice(0, 2); if (!seen.has(c)) { seen.add(c); sel.insertAdjacentHTML('beforeend', `<option value="${i}">الفصل ${+c} – ${esc(chapterTitle(c)[0].slice(0, 40))}</option>`); } } });
  renderWin(true);
}
async function loadData() {
  const custom = await idbGet('dataset');
  if (custom) { try { setData(custom); } catch (e) { console.warn(e); } if (R.length) return; }
  const r = await fetch('data/data.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('تعذر تحميل data/data.json');
  setData(await r.json());
}
async function loadRestr() {
  RESTR = [];
  try { const r = await fetch('data/restrictions.json', { cache: 'no-cache' }); if (r.ok) RESTR = await r.json(); } catch {}
  try { const u = JSON.parse(localStorage.getItem('hs-restr-user') || '[]'); RESTR = RESTR.concat(u); } catch {}
}

async function loadGov() {
  govError = '';
  try {
    const local = await idbGet('govDataset');
    if (local) GOV = local;
    else {
      const r = await fetch('data/gov.json?v=20261217b', {cache:'no-cache'});
      if(!r.ok) throw new Error('تعذر تحميل جدول الجهات الحكومية.');
      GOV = await r.json();
    }
    if (!Array.isArray(GOV.rows) || !GOV.meta) throw new Error('صيغة جدول الجهات غير صالحة.');
    govIndex = new Map();
    for (const g of GOV.rows) { if (!govIndex.has(g.code)) govIndex.set(g.code,[]); govIndex.get(g.code).push(g); }
  } catch(e) { govError = e.message; GOV={meta:{source:'',count:0,codes:0},rows:[]}; govIndex=new Map(); }
}
function downloadJSON(data,name){ const a=document.createElement('a');const u=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000); }
function ensureXLSX(){ if(window.XLSX)return Promise.resolve();return new Promise((ok,no)=>{ const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';s.onload=ok;s.onerror=()=>no(new Error('تعذر تحميل مكتبة Excel (تحقق من الاتصال)'));document.head.appendChild(s); }); }
const bilingual=(ar,en)=>`<div class="bilingual"><div class="desc-ar" dir="rtl">${esc(ar)}</div>${en?`<div class="desc-en" dir="ltr" lang="en">${esc(en)}</div>`:''}</div>`;

/* ---------- search ---------- */
const SYN = { 'هواتف':['هاتف','telephone'],'جوال':['هاتف','telephone'],'موبايل':['هاتف','telephone'],'جوالات':['هاتف'],'سيارات':['سيارة','motor cars'],'حواسيب':['حاسب','computer'],'كمبيوتر':['حاسب','computer'],'laptop':['portable automatic data processing'],'mobile':['telephone','cellular'],'phone':['telephone'],'tv':['television'],'ادوية':['دواء'],'أدوية':['دواء'],'اجهزه':['جهاز'] };
function variants(k) {
  const v = new Set([k]);
  if (k.startsWith('ال') && k.length > 4) v.add(k.slice(2));
  for (const x of [...v]) { for (const suf of ['ات', 'ون', 'ين', 'ان']) if (x.length > 4 && x.endsWith(suf)) v.add(x.slice(0, -2));
    if (x.length > 5 && x.endsWith('es')) v.add(x.slice(0, -2)); if (x.length > 4 && x.endsWith('s')) v.add(x.slice(0, -1)); if (x.length > 3 && x.endsWith('ه')) v.add(x.slice(0, -1)); }
  for (const x of [...v]) (SYN[x] || []).forEach(y => v.add(norm(y)));
  return [...v];
}
function runSearch(q) {
  q = q.trim(); const res = [];
  if (!q) return res;
  let digits = norm(q).replace(/[\s.\-]/g, '');
  if (/^\d{11}$/.test(digits)) {   // Excel drops the leading zero of chapters 01-09: show those matches first, then exact-prefix matches
    const z = '0' + digits, a = [], b = [];
    for (let i = 0; i < R.length; i++) { const r = R[i]; if (r[0] !== 'c') continue; if (r[1].startsWith(z)) a.push(i); else if (r[1].startsWith(digits)) b.push(i); }
    return a.concat(b);
  }
  if (/^\d+$/.test(digits)) {
    for (let i = 0; i < R.length; i++) { const r = R[i];
      if (r[0] === 'c' ? r[1].startsWith(digits) : r[0] === 'h' && !r[7] && r[1].startsWith(digits)) res.push(i); }
    if (!res.length && digits.length >= 3) for (let i = 0; i < R.length; i++) { const r = R[i]; if (r[0] === 'c' && r[1].includes(digits)) res.push(i); }
    return res;
  }
  const toks = norm(q).split(' ').filter(Boolean); if (!toks.length) return res;
  const V = toks.map(variants), sc = [];
  for (let i = 0; i < R.length; i++) {
    const t = R[i][0]; if (t === 's' || (t === 'h' && R[i][7])) continue;
    const own = OWN[i], ctx = t === 'c' ? CTX[i] : ''; let s = 0, ok = true;
    for (const vs of V) { let best = 0; for (const k of vs) { if (own.includes(k)) { best = 2; break; } if (best < 1 && ctx.includes(k)) best = 1; } if (!best) { ok = false; break; } s += best; }
    if (ok) sc.push([i, s + (t === 'h' ? .5 : 0)]);
  }
  sc.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return sc.map(x => x[0]);
}
function resCard(i) {
  const r = R[i], isH = r[0] === 'h'; const ri = rateInfo(r[5]);
  const ch = chain(i); const hi = isH ? -1 : headingOf(i);
  const bc = [];
  if (hi >= 0) bc.push(`<b>${fmtHead(R[hi][1])}</b> ${esc(R[hi][3].slice(0, 70))}${R[hi][3].length > 70 ? '…' : ''}`);
  const sub = ch.find(p => R[p][0] === 's'); if (sub != null) bc.push(esc(R[sub][3]));
  return `<button class="res${i === selected ? ' sel' : ''}" data-i="${i}">
    <div class="r1"><span class="code ${isH ? 'h' : ''}">${isH ? fmtHead(r[1]) : fmtCode(r[1])}</span>${isH ? '<span class="chip zero">بند رئيسي</span>' : `<span class="chip ${ri.cls}">${ri.t}</span>`}</div>
    ${bilingual(r[3],r[4])}
    ${bc.length ? `<div class="bc"><span>↳</span><span>${bc.join(' › ')}</span></div>` : ''}</button>`;
}
function showResults(reset) {
  const box = $('#results');
  if (reset) { box.innerHTML = ''; shown = 0; box.scrollTop = 0; }
  const next = lastResults.slice(shown, shown + PAGE);
  box.querySelector('.more')?.remove();
  box.insertAdjacentHTML('beforeend', next.map(resCard).join(''));
  shown += next.length;
  if (shown < lastResults.length) box.insertAdjacentHTML('beforeend', `<button class="btn ghost more">عرض المزيد (${(lastResults.length - shown).toLocaleString('en')})</button>`);
}
let st;
function onInput() {
  const q = $('#q').value; $('#qClear').hidden = !q;
  clearTimeout(st); st = setTimeout(() => {
    const t0 = performance.now(); lastResults = runSearch(q);
    const ms = (performance.now() - t0).toFixed(0);
    $('#hints').hidden = !!q.trim();
    if (!q.trim()) { $('#count').textContent = ''; $('#results').innerHTML = `<div class="empty">${ic('search')}<b>ابدأ الكتابة للبحث</b><span>رمز كامل أو جزء منه (مثل 9026) أو كلمة من الوصف بالعربية أو الإنجليزية.</span></div>`; return; }
    $('#count').innerHTML = lastResults.length ? `${lastResults.length.toLocaleString('en')} نتيجة <bdi dir="ltr" style="opacity:.6">· ${ms} ms</bdi>` : '';
    if (!lastResults.length) { $('#results').innerHTML = `<div class="empty">${ic('info')}<b>لا توجد نتائج</b><span>جرّب كلمات أقل أو رمزاً مختلفاً.</span></div>`; return; }
    showResults(true);
  }, 90);
}

/* ---------- virtual table ---------- */
const body = () => $('#tblBody');
function rowHTML(i) {
  const r = R[i], ri = rateInfo(r[5]), foc = i === focusIdx ? ' focus' : '';
  if (r[0] === 'h') return `<div class="row h${r[7] ? ' deleted' : ''}${foc}" data-i="${i}"><span class="code h">${fmtHead(r[1])}</span><div class="tx"><span class="a" title="${esc(r[3])}">${esc(r[3])}</span><span class="e">${esc(r[4])}</span></div><span></span></div>`;
  const pad = `style="padding-inline-start:${Math.min(r[2], 6) * 14}px"`;
  if (r[0] === 's') return `<div class="row s${foc}" data-i="${i}"><span class="code">${'–'.repeat(Math.max(1, r[2]))}</span><div class="tx" ${pad}><span class="a" title="${esc(r[3])}">${esc(r[3])}</span><span class="e">${esc(r[4])}</span></div><span></span></div>`;
  return `<div class="row c${foc}" data-i="${i}"><span class="code">${fmtCode(r[1])}</span><div class="tx" ${pad}><span class="a" title="${esc(r[3])}">${esc(r[3])}</span><span class="e" title="${esc(r[4])}">${esc(r[4])}</span></div><span class="chip ${ri.cls}">${ri.t}</span></div>`;
}
let lastRange = '';
function renderWin(force) {
  const b = body(); if (!R.length) return;
  $('#spacer').style.height = R.length * RH + 'px';
  const top = b.scrollTop, h = b.clientHeight || 600;
  const a = Math.max(0, Math.floor(top / RH) - 8), z = Math.min(R.length, Math.ceil((top + h) / RH) + 8);
  const key = a + ':' + z + ':' + focusIdx; if (!force && key === lastRange) return; lastRange = key;
  let s = ''; for (let i = a; i < z; i++) s += rowHTML(i);
  const w = $('#win'); w.innerHTML = s; w.style.transform = `translateY(${a * RH}px)`;
}
function focusRow(i, opts = {}) {
  focusIdx = i; const b = body();
  const isMobile = matchMedia('(max-width:900px)').matches;
  if (isMobile && opts.switchPane !== false) setPane('table');
  requestAnimationFrame(() => {
    b.scrollTop = Math.max(0, i * RH - b.clientHeight / 3); lastRange = ''; renderWin(true);
  });
}
function setPane(p) {
  $('.layout').dataset.pane = p; document.querySelectorAll('#mTabs button').forEach(x => x.classList.toggle('on', x.dataset.pane === p));
  if (p === 'table') requestAnimationFrame(() => renderWin(true));
}

/* ---------- details dialog ---------- */
let dIdx = -1, dTab = 'hs', aiAbort;
function openDetail(i, tab = 'hs') {
  dIdx = i; dTab = tab; selected = i;
  document.querySelectorAll('.res').forEach(x => x.classList.toggle('sel', +x.dataset.i === i));
  const r = R[i]; const isH = r[0] === 'h';
  $('#dTitle').innerHTML = isH ? `البند <bdi>${fmtHead(r[1])}</bdi>` : `رمز النظام المنسق – <bdi dir="ltr">${r[1]}</bdi>`;
  $('#dSub').textContent = isH ? '' : 'HS Code ' + r[1].length + ' digits';
  history.replaceState(null, '', '#' + (isH ? 'h=' : 'c=') + r[1]);
  paintTab(); const d = $('#dlg'); if (!d.open) d.showModal();
}
function info(i) {
  const r = R[i], ch = chain(i), hi = r[0] === 'h' ? i : headingOf(i), code = r[1];
  const subs = ch.filter(p => R[p][0] === 's');
  const chap = code.slice(0, 2), [car, cen] = chapterTitle(chap);
  return { r, ch, hi, subs, chap, car, cen, hcode: hi >= 0 ? R[hi][1] : code.slice(0, 4) };
}
function paintTab() {
  document.querySelectorAll('#dTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === dTab));
  const B = $('#dBody'); aiAbort?.abort();
  if (dTab === 'hs') B.innerHTML = tabHS(); else if (dTab === 'gov') { B.innerHTML = tabGov(); $('#govUpdate').onclick=openSettings; } else tabAI(B);
}
function tabHS() {
  const f = info(dIdx), r = f.r;
  if (r[0] === 'h') {
    return `<div class="fields">
      <div class="f"><b>رمز النظام المنسق</b><div class="v"><span class="n">${f.chap}</span> - ${esc(f.car)}<div class="en" dir="ltr" lang="en">${esc(f.cen)}</div></div></div>
      <div class="f"><b>رمز البند الرئيسي</b><div class="v"><span class="n">${f.hcode.slice(2, 4)}</span> - ${esc(r[3])}<div class="en" dir="ltr" lang="en">${esc(r[4])}</div></div></div>
      <div class="f"><b>الحالة</b><div class="v">${r[7] ? 'ملغى' : 'Active'}</div></div></div>`;
  }
  const c = r[1], ri = rateInfo(r[5]); const sub = f.subs[0] != null ? R[f.subs[0]] : null;
  const subTxt = sub ? `${'- '.repeat(Math.max(1, sub[2]))}${esc(sub[3])}` : '';
  const subEn = sub?.[4] ? `<div class="en" dir="ltr" lang="en">${esc(sub[4])}</div>` : '';
  const H = R[f.hi] || ['', '', 0, '', ''];
  const path = [...f.ch].reverse().map(p => R[p][0] === 'h'
    ? `<li><span class="code h">${fmtHead(R[p][1])}</span> ${esc(R[p][3])}<small>${esc(R[p][4])}</small></li>`
    : `<li style="padding-inline-start:${R[p][2] * 12}px">${'- '.repeat(R[p][2])}${esc(R[p][3])}<small>${esc(R[p][4])}</small></li>`).join('');
  return `<div class="fields">
    <div class="f full"><b>رمز النظام المنسق</b><div class="v"><span class="n">${f.chap}</span> - ${esc(f.car)}<div class="en" dir="ltr" lang="en">${esc(f.cen)}</div></div></div>
    <div class="f full"><b>رمز البند الرئيسي</b><div class="v"><span class="n">${f.hcode.slice(2, 4)}</span> - ${esc(H[3])}<div class="en" dir="ltr" lang="en">${esc(H[4])}</div></div></div>
    <div class="f"><b>رمز البند الفرعي الدولي</b><div class="v"><span class="n">${c.slice(4, 6)}</span> ${subTxt ? '- ' + subTxt + subEn : ''}</div></div>
    <div class="f"><b>رمز البند الفرعي المحلي الأول</b><div class="v"><span class="n">${c.slice(6, 8)}</span> ${subTxt ? '- ' + subTxt + subEn : ''}</div></div>
    <div class="f"><b>رمز البند الفرعي الخليجي</b><div class="v"><span class="n">${c.slice(8, 10)}</span> ${subTxt ? '- ' + subTxt + subEn : ''}</div></div>
    <div class="f"><b>رمز البند الفرعي المحلي الثاني</b><div class="v"><span class="n">${c.slice(10, 12)}</span> - ${esc(r[3])}<div class="en" dir="ltr" lang="en">${esc(r[4])}</div></div></div>
    <div class="f full"><b>الوصف</b><div class="v">${esc(r[3])}<div class="en" dir="ltr" lang="en">${esc(r[4])}</div></div></div>
    <div class="f"><b>الحالة</b><div class="v">Active</div></div>
    <div class="f"><b>نسبة الرسم الجمركي</b><div class="v"><span class="chip ${ri.cls}">${ri.t}</span></div></div>
  </div>
  <div class="path"><h4>المسار الهرمي في التعرفة</h4><ol>${path}<li><span class="code">${fmtCode(c)}</span> <b>${esc(r[3])}</b><small>${esc(r[4])}</small></li></ol></div>`;
}
function tabGov() {
  const r = R[dIdx], code = r[1], ri = rateInfo(r[5]); let h = '';
  if (r[0] === 'c' && (ri.cls === 'ban' || ri.cls === 'sp')) h += `<div class="gov-card"><b>حالة الصنف في الجدول:</b> <span class="chip ${ri.cls}">${ri.t}</span><div class="help">هذا التصنيف مأخوذ من عمود (RATE) في جدول التعرفة، ويعني أن الصنف يخضع لتقييد أو رقابة خاصة.</div></div>`;
  const exact = r[0]==='c' ? (govIndex.get(code)||[]) : [];
  const flag = v => `<span class="gov-flag ${v==='نعم'?'restricted':v==='لا'?'clear':'unknown'}">${esc(v||'غير محدد')}</span>`;
  h += `<div class="gov-header"><div><h3>بيانات تفصيلية للجهات الحكومية</h3><p class="help">${esc(GOV.meta.source||'جدول الجهات الحكومية')} · ${GOV.meta.custom?'نسخة محلية':'الجدول الافتراضي'} · مطابقة الرمز الكامل</p></div><button class="btn ghost" id="govUpdate">${ic('upload')} تحديث الجدول</button></div>`;
  if(govError)h+=`<div class="err">${esc(govError)}</div>`;
  else if(exact.length)h+=`<div class="gov-summary"><bdi class="code">${esc(code)}</bdi>${bilingual(r[3],r[4])}<small>${exact.length.toLocaleString('en')} سجل للجهات المرتبطة بهذا الرمز</small></div>`+exact.map((g,i)=>`<article class="gov-record"><div class="gov-record-head"><span class="gov-icon">${ic('building')}</span><div><small>جهة القيد ${i+1}</small><h4>${esc(g.authority)}</h4></div><span class="chip zero">${esc(g.status||'غير محدد')}</span></div><div class="gov-record-grid"><div><small>رمز جهة القيد</small><bdi class="code">${esc(g.authorityCode||'—')}</bdi></div><div><small>مقيد استيراد؟</small>${flag(g.imp)}</div><div><small>مقيد تصدير؟</small>${flag(g.exp)}</div></div><div class="gov-original"><small>وصف الرمز في ملف الجهات</small><p>${esc(g.description||'—')}</p></div></article>`).join('');
  else h += `<div class="note"><b>${r[0]==='h'?'اختر رمزاً جمركياً كاملاً من 12 رقماً.':'لا يوجد سجل مطابق لهذا الرمز في ملف الجهات المحمّل.'}</b><br>عدم وجود سجل لا يعني عدم وجود قيد. تحقق من <a href="https://www.ecustoms.gov.qa/qccswui/#/home/inquiries" target="_blank" rel="noopener">بوابة الجمارك – الاستعلامات</a>.</div>`;
  const m=RESTR.filter(x=>x.prefix && String(x.prefix).replace(/\D/g,'') && code.startsWith(String(x.prefix).replace(/\D/g,'')));
  if(m.length)h+=`<h4 class="gov-legacy-title">بيانات إضافية مستوردة سابقاً (مطابقة بادئة)</h4>`+m.map(x=>`<div class="gov-card"><b>${ic('building')} ${esc(x.authority_ar||x.authority_en)}</b>${x.authority_en?`<div class="en" dir="ltr">${esc(x.authority_en)}</div>`:''}${x.note?`<div>${esc(x.note)}</div>`:''}<small class="help">البادئة ${esc(x.prefix)} · ليست مطابقة رسمية كاملة</small></div>`).join('');
  return h;
}
const ratePlain = r => { const x = rateInfo(r[5]); return x.ar; };
async function tabAI(B) {
  const cfg = currentCfg();
  B.innerHTML = `<div class="ai-bar ai-explain-toolbar"><button class="btn primary" id="aiGo">${ic('sparkles')}<span>اشرح هذا الصنف بالذكاء الاصطناعي</span></button>
    <small>المزوّد: ${esc(PROVIDERS[cfg.id].name)} · <a href="https://www.google.com/search?q=${encodeURIComponent(R[dIdx][4]+' HS '+R[dIdx][1].slice(0,6))}" target="_blank" rel="noopener noreferrer">بحث عن أمثلة</a> · <a href="#" id="aiCfg" style="color:var(--accent2)">تغيير</a></small></div><div id="aiOut" class="ai-result" aria-live="polite"></div>`;
  $('#aiCfg').onclick = e => { e.preventDefault(); openSettings(); };
  $('#aiGo').onclick = async () => {
    const out = $('#aiOut'), btn = $('#aiGo'); btn.disabled = true;
    out.innerHTML = `<div class="ai-bar"><span class="spin"></span> جارٍ التحليل…</div>`;
    const f = info(dIdx), r = f.r, H = R[f.hi] || ['', '', 0, '', ''];
    const payload = { code: r[1], fmt: r[0] === 'h' ? fmtHead(r[1]) : fmtCode(r[1]), chapter: f.chap, chapterAr: f.car, chapterEn: f.cen, heading: fmtHead(f.hcode),
      headingAr: H[3], headingEn: H[4], path: [...f.ch].reverse().map(p => R[p][3]).join(' > '), ar: r[3], en: r[4], rate: ratePlain(r) };
    aiAbort = new AbortController();
    try {
      const res = await explain(payload, aiAbort.signal);
      out.innerHTML = `<div class="ai-result-heading"><div><small>شرح الرمز الجمركي</small><h3>التحليل والأمثلة</h3></div><bdi class="code">${esc(r[1])}</bdi></div><div class="ai-code-card">${bilingual(r[3],r[4])}<div class="help">الرسم في الجدول: ${esc(ratePlain(r))}</div></div><article class="md ai-explanation">${md(res.text)}</article>` +
        (res.sources?.length ? `<div class="srcs"><b>مصادر البحث:</b>${res.sources.slice(0, 8).map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join('')}</div>` : '') +
        `<div class="help">⚠️ شرح توضيحي مولَّد بالذكاء الاصطناعي${res.cached ? ' (من الذاكرة المحلية)' : ''}؛ ${res.cfg.search ? 'البحث المباشر حسب توفر المزوّد؛ تحقق من المصادر.' : 'الأمثلة توضيحية وليست نتائج بحث مباشر.'} تحقق من الجهة الجمركية الرسمية قبل أي تخليص.</div>`;
    } catch (e) {
      if (e.name === 'AbortError') return;
      out.innerHTML = e.message === 'NOKEY'
        ? `<div class="note">يحتاج المزوّد المختار إلى مفتاح API مجاني. افتح <a href="#" id="goSet">الإعدادات</a> وأضف مفتاحك (Gemini موصى به: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>)، أو اختر Groq من الإعدادات.</div>`
        : `<div class="err"><b>تعذر الحصول على الشرح.</b><br>${esc(e.message)}<br><small>إن كان الخطأ CORS أو 429/403 جرّب مزوّداً آخر من الإعدادات.</small></div>`;
      $('#goSet')?.addEventListener('click', ev => { ev.preventDefault(); openSettings(); });
    } finally { btn.disabled = false; }
  };
}

/* ---------- AI item classification (isolated from normal search) ---------- */
function initClassifier() {
  const launch = $('#classLaunch'); launch.disabled=false;
  const dialog=document.createElement('dialog'); dialog.id='dlgClass'; dialog.className='glass modal ai-modal';
  dialog.innerHTML=`<div class="m-head"><div class="m-title">${ic('brain')}<div><b>تصنيف صنف بالذكاء الاصطناعي</b><small>قطع الغيار والمركبات وغيرها · من جدول قطر الحالي</small></div></div><button class="icon-btn" id="classClose" title="إغلاق">${ic('x')}</button></div>
    <div class="m-body"><div class="sec ai-form-card"><div class="ai-provider-line">المزوّد: <b id="classProvider"></b> · <a href="#" id="classSettings">تغيير المزوّد</a></div>
    <div class="form ai-form"><label for="className">اسم الصنف</label><input type="text" id="className" dir="auto" maxlength="200" placeholder="اسم القطعة بالعربية أو الإنجليزية">
    <label for="classPart">رقم القطعة</label><input type="text" id="classPart" dir="auto" maxlength="100" placeholder="OEM / Part Number">
    <label for="classBrand">الشركة / المركبة</label><input type="text" id="classBrand" dir="auto" maxlength="100" placeholder="TATA / JAC / XCMG ...">
    <label for="classDetails">تفاصيل إضافية</label><textarea id="classDetails" rows="3" maxlength="800" dir="auto" placeholder="المادة، الوظيفة، الموديل أو بيانات المركبة"></textarea></div>
    <div class="row-btns ai-upload"><label class="btn ghost" for="classPhoto">${ic('upload')} رفع صورة الصنف</label><input type="file" id="classPhoto" accept="image/jpeg,image/png,image/webp"><button class="btn ghost" id="classRemove" hidden style="display:none">إزالة الصورة</button></div>
    <div class="help" id="classPhotoStatus"></div><img id="classPreview" alt="صورة الصنف" hidden style="max-width:100%;max-height:180px;object-fit:contain;margin-top:8px">
    <div class="help">يمكن إدخال الاسم أو الرقم أو الصورة فقط. إضافة الشركة والمادة والوظيفة تساعد على الدقة. تُرسل البيانات والصورة إلى مزوّد الذكاء الاصطناعي المختار عند التحليل.</div>
    <div class="row-btns"><button class="btn primary" id="classGo">${ic('sparkles')} تحديد رمز HS</button><button class="btn ghost" id="classWeb">${ic('ext')} بحث عن القطعة في الإنترنت</button></div></div><div id="classOut" class="ai-result" aria-live="polite"></div></div>`;
  document.body.appendChild(dialog);
  let image=null, controller=null, uploadId=0;
  const resetImage=()=>{ ++uploadId; image=null; $('#classPhoto').value=''; $('#classPreview').hidden=true; $('#classPreview').removeAttribute('src'); $('#classRemove').hidden=true; $('#classRemove').style.display='none'; $('#classPhotoStatus').textContent=''; };
  $('#classLaunch').onclick=()=>{ $('#classProvider').textContent=currentCfg().name; if (!dialog.open) dialog.showModal(); };
  $('#classClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>controller?.abort());
  dialog.addEventListener('click', e=>{if(e.target===dialog)dialog.close();});
  $('#classSettings').onclick=e=>{e.preventDefault();openSettings();};
  $('#classRemove').onclick=resetImage;
  $('#classPhoto').onchange=async e=>{
    const file=e.target.files[0]; if(!file)return; resetImage(); const id=uploadId;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>4*1024*1024){$('#classPhotoStatus').textContent='اختر صورة JPG أو PNG أو WebP بحجم لا يتجاوز 4 ميغابايت.';return;}
    $('#classGo').disabled=true;
    try { const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
      if(id!==uploadId)return; image={mime:file.type,dataUrl:url}; $('#classPreview').src=url; $('#classPreview').hidden=false; $('#classRemove').hidden=false; $('#classRemove').style.display=''; $('#classPhotoStatus').textContent=file.name;
    }catch{if(id===uploadId)$('#classPhotoStatus').textContent='تعذرت قراءة الصورة.';}finally{if(id===uploadId)$('#classGo').disabled=false;}
  };
  const getInput=()=>({name:$('#className').value.trim(),part:$('#classPart').value.trim(),brand:$('#classBrand').value.trim(),details:$('#classDetails').value.trim(),image});
  $('#classWeb').onclick=()=>{const x=getInput(),q=[x.part?'"'+x.part+'"':'',x.brand,x.name,'OEM catalogue specifications'].filter(Boolean).join(' ');if(!x.name&&!x.part){toast('أدخل اسم القطعة أو رقمها للبحث');return;} window.open('https://www.google.com/search?q='+encodeURIComponent(q),'_blank','noopener,noreferrer');};
  $('#classGo').onclick=async()=>{
    const input=getInput(), out=$('#classOut'), btn=$('#classGo');
    if(!input.name&&!input.part&&!input.image){out.textContent='أدخل اسم الصنف أو رقم القطعة أو ارفع صورة.';return;}
    if(!R.length){out.textContent='جدول التعرفة لم يُحمّل بعد.';return;}
    controller?.abort(); const active=new AbortController(); controller=active; btn.disabled=true;
    out.innerHTML='<div class="ai-bar"><span class="spin"></span> جارٍ تحديد الصنف ومقارنته بجدول قطر…</div>';
    try {
      const rows=R, res=await classifyItem(input,rows,active.signal); if(active.signal.aborted)return;
      if(rows!==R){out.textContent='تغير جدول التعرفة أثناء التحليل؛ أعد المحاولة.';return;}
      const f=res.facts, sections=[['هوية الصنف',f.identity],['الوظيفة والاستخدام الفعلي',f.function],['المادة والتركيب',f.material],['التحقق الفني ورقم القطعة',f.evidence],['حدود التحقق',f.uncertainty],['لماذا هذا التصنيف؟',res.reason],['لماذا لا تُستخدم البنود الأخرى؟',res.exclusion],['المعلومات المطلوبة للتأكيد',res.missing]];
      const cards=res.choices.map(c=>`<article class="ai-code-card ${c.primary?'recommended':''}"><div class="ai-code-head"><div><small>${c.primary?'الرمز الجمركي المرجّح':'بديل مشروط'}</small><bdi dir="ltr" class="ai-big-code">${esc(c.code)}</bdi></div><div class="ai-rate"><small>الرسم في الجدول</small><b>${esc(ratePlain(R[c.i]))}</b></div></div>${bilingual(R[c.i][3],R[c.i][4])}<div class="ai-path">${esc(c.path)}</div><div class="row-btns"><button class="btn primary" data-class-code="${esc(c.code)}">عرض الرمز والأمثلة</button><a class="btn ghost" target="_blank" rel="noopener noreferrer" href="https://www.google.com/search?q=${encodeURIComponent(R[c.i][4]+' HS '+c.code.slice(0,6))}">بحث عن أمثلة ↗</a></div></article>`).join('');
      out.innerHTML=`<div class="ai-result-heading"><div><small>مراجعة التصنيف الجمركي</small><h3>نتيجة التحليل</h3></div><div class="ai-confidence"><small>الثقة التقديرية</small><b>${esc(res.confidence||'منخفض')}</b></div></div>${cards||'<div class="note">لم يتم اختيار رمز موثوق من الجدول. يلزم التحقق من البيانات.</div>'}<div class="ai-section-grid">${sections.filter(x=>x[1]).map(([title,body])=>`<section class="ai-section"><h4>${esc(title)}</h4><p>${esc(body)}</p></section>`).join('')}</div>`+
      (res.sources.length?`<div class="srcs ai-section"><b>مصادر البحث التي أعادها المزوّد:</b>${res.sources.slice(0,10).map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join('')}</div>`:'')+
      `<div class="help ai-disclaimer">${res.cfg.search?'تم طلب البحث المباشر؛ عدم وجود مصادر لا يعني تحقق الهوية.':'لم يُجرَ بحث مباشر؛ الهوية والمادة غير مؤكدتين ما لم تقدم دليلاً فنياً.'} الرموز المعروضة موجودة في جدول قطر المحمّل، لكن التوصية ليست اعتماداً جمركياً ولا تثبت حداثة التشريعات.</div>`;
      out.querySelectorAll('[data-class-code]').forEach(b=>b.onclick=()=>{const i=codeIdx.get(b.dataset.classCode);if(i==null)return;dialog.close();focusRow(i,{switchPane:false});openDetail(i,'ai');});
    } catch(e){if(active.signal.aborted||e.name==='AbortError')return;out.innerHTML=`<div class="err"><b>تعذر التصنيف.</b><br>${esc(e.message==='NOKEY'?'أضف مفتاح المزوّد من الإعدادات.':e.message)}<br><small>عند تجاوز الحصة (429) جرّب مزوداً آخر أو تحقق من حدود حسابك.</small></div>`;}
    finally{if(controller===active)btn.disabled=false;}
  };
}

/* ---------- settings ---------- */
function openSettings() {
  const s = loadAI(), cur = currentCfg();
  const opts = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}"${k === cur.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  $('#sBody').innerHTML = `
  <div class="sec"><h3>${ic('brain')} الذكاء الاصطناعي</h3>
    <div class="form"><label>المزوّد</label><select id="sProv" style="max-width:none">${opts}</select>
      <label>مفتاح API</label><input id="sKey" type="password" placeholder="يُحفظ في متصفحك فقط" autocomplete="off">
      <label>النموذج</label><input id="sModel" type="text">
      <label id="sUrlL">عنوان API</label><input id="sUrl" type="text"></div>
    <div class="help" id="sHelp"></div>
    <div class="row-btns"><button class="btn primary" id="sSaveAI">حفظ</button></div></div>
  <div class="sec"><h3>${ic('db')} تحديث جدول التعرفة</h3>
    <div class="help" style="margin:0 0 10px">الجدول الحالي: <b>${esc(META.source || '')}</b> — ${META.codes?.toLocaleString('en')} رمز${META.custom ? ' (مخصص على هذا الجهاز)' : ' (الافتراضي من GitHub)'}.<br>
      عند صدور جدول جديد من الجمارك ارفع ملف Excel هنا (نفس الأعمدة: رقم البند | HS CODE | الصنف | DESCRIPTION | RATE). سيُحفظ على هذا المتصفح فوراً.</div>
    <div class="row-btns"><label class="btn primary" for="fx">${ic('upload')}<span>رفع ملف Excel جديد</span></label><input id="fx" type="file" accept=".xlsx,.xls">
      <button class="btn ghost" id="sDl">${ic('download')}<span>تنزيل data.json</span></button>
      ${META.custom ? `<button class="btn ghost" id="sReset"><span>استرجاع الجدول الافتراضي</span></button>` : ''}</div>
    <div class="help"><b>للتحديث الدائم لكل المستخدمين:</b> في مستودع GitHub استبدل الملف <code>data/source.xlsx</code> بالملف الجديد (Add file ▸ Upload files ▸ Commit). يعيد GitHub Actions بناء الجدول ونشر الموقع تلقائياً خلال دقيقة.</div></div>
  <div class="sec"><h3>${ic('building')} الجهات الحكومية (تقييد السلع)</h3>
    <div class="help" style="margin:0 0 10px">الجدول الحالي: <b>${esc(GOV.meta.source||'غير محمّل')}</b> — ${GOV.meta.count.toLocaleString('en')} سجل · ${GOV.meta.codes.toLocaleString('en')} رمز${GOV.meta.custom?' (مخصص على هذا الجهاز)':' (الافتراضي من GitHub)'}.<br>ارفع ملف Excel بنفس أعمدة GOV.xlsx السبعة لاستبدال الجدول على هذا الجهاز. يتم الاحتفاظ بكل الجهات لكل رمز، دون دمج أو حذف. ${GOV.rows.length?`<br>سجلات بلا رمز مطابق في جدول التعرفة الحالي: ${GOV.rows.filter(g=>!codeIdx.has(g.code)).length.toLocaleString('en')}.`:''}</div>
    <div class="row-btns"><label class="btn primary" for="fgov">${ic('upload')} رفع ملف Excel جديد</label><input id="fgov" type="file" accept=".xlsx,.xls"><button class="btn ghost" id="govDownload">${ic('download')} تنزيل gov.json</button>${GOV.meta.custom?'<button class="btn ghost" id="govReset">استرجاع الجدول الافتراضي</button>':''}</div>
    <div class="help"><b>للتحديث الدائم لكل المستخدمين:</b> استبدل <code>scripts/gov-source.xlsx</code> في GitHub بنفس الأعمدة، ثم نفّذ Commit. يعيد نظام النشر إنشاء جدول الجهات تلقائياً.</div>
    <details class="gov-legacy-settings"><summary>استيراد CSV إضافي (الطريقة السابقة)</summary><div class="help">الأعمدة: <code>prefix,authority_ar,authority_en,note</code>؛ تُعرض منفصلة عن بيانات Excel.</div><div class="row-btns"><label class="btn ghost" for="fr">${ic('upload')} استيراد CSV</label><input id="fr" type="file" accept=".csv,text/csv"><button class="btn ghost" id="sRClear">حذف المستورد سابقاً</button></div></details></div>`;
  $('#fgov').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{await ensureXLSX();const w=XLSX.read(await f.arrayBuffer(),{type:'array'});const rows=XLSX.utils.sheet_to_json(w.Sheets[w.SheetNames[0]],{header:1,raw:true,defval:null});const d=parseGov(rows,f.name);d.meta.custom=true;await idbSet('govDataset',d);await loadGov();if($('#dlg').open&&dTab==='gov')paintTab();openSettings();toast(`تم تحديث الجهات الحكومية (${d.meta.count.toLocaleString('en')} سجل)`);}catch(err){toast('فشل: '+err.message,6000);}};
  $('#govDownload').onclick=()=>downloadJSON(GOV,'gov.json');
  $('#govReset')?.addEventListener('click',async()=>{try{await idbDel('govDataset');await loadGov();if($('#dlg').open&&dTab==='gov')paintTab();openSettings();toast('تم استرجاع الجدول الافتراضي');}catch(e){toast(e.message,5000);}});
  const fill = () => {
    const id = $('#sProv').value, p = PROVIDERS[id], per = (loadAI().cfg || {})[id] || {};
    $('#sKey').value = providerKey(loadAI(), id); $('#sKey').disabled = !p.key; $('#sModel').value = per.model || p.model || ''; $('#sUrl').value = per.url || p.url || '';
    const custom = id === 'custom'; $('#sUrl').style.display = $('#sUrlL').style.display = custom ? '' : 'none';
    $('#sHelp').innerHTML = esc(p.note || '') + (p.keyUrl ? ` — <a href="${p.keyUrl}" target="_blank" rel="noopener">${p.search ? 'صفحة مفتاح API ↗' : 'احصل على مفتاح مجاني ↗'}</a>` : '');
  };
  $('#sProv').onchange = fill; fill();
  $('#sSaveAI').onclick = () => {
    const id = $('#sProv').value, st = loadAI(); st.provider = id; st.cfg = st.cfg || {};
    st.cfg[id] = { key: $('#sKey').value.trim(), model: $('#sModel').value.trim(), url: $('#sUrl').value.trim() }; saveAI(st); toast('تم حفظ إعدادات الذكاء الاصطناعي ✓');
    if ($('#dlg').open && dTab === 'ai') paintTab();
    const a = $('#classProvider'); if (a) a.textContent = currentCfg().name;
  };
  $('#fx').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; toast('جارٍ قراءة الملف…', 8000);
    try {
      if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(new Error('تعذر تحميل مكتبة Excel (تحقق من الاتصال)')); document.head.appendChild(s); });
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const d = parseRows(aoa); d.meta.source = f.name; d.meta.custom = true;
      await idbSet('dataset', d); setData(d); selected = focusIdx = -1; $('#q').value = ''; onInput(); openSettings();
      toast(`تم تحديث الجدول ✓ (${d.meta.codes.toLocaleString('en')} رمز)`);
    } catch (err) { toast('فشل: ' + err.message, 6000); }
  };
  $('#sDl')?.addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ meta: META, rows: R })], { type: 'application/json' })); a.download = 'data.json'; a.click(); });
  $('#sReset')?.addEventListener('click', async () => { await idbDel('dataset'); location.reload(); });
  $('#fr').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const rows = parseCSV(await f.text()); const head = rows.shift().map(x => x.trim().toLowerCase());
    const ix = k => head.indexOf(k); if (ix('prefix') < 0) return toast('الملف يجب أن يحتوي عمود prefix', 5000);
    const items = rows.filter(r => r[ix('prefix')]).map(r => ({ prefix: r[ix('prefix')].replace(/\D/g, ''), authority_ar: r[ix('authority_ar')] || '', authority_en: r[ix('authority_en')] || '', note: r[ix('note')] || '' }));
    localStorage.setItem('hs-restr-user', JSON.stringify(items)); await loadRestr(); openSettings(); toast(`تم استيراد ${items.length} سطر ✓`);
  };
  $('#sRClear').onclick = async () => { localStorage.removeItem('hs-restr-user'); await loadRestr(); openSettings(); toast('تم الحذف'); };
  injectIcons($('#sBody')); if (!$('#dlgSet').open) $('#dlgSet').showModal();
}
function parseCSV(t) {
  const rows = []; let row = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(c); c = ''; }
    else if (ch === '\n') { row.push(c); rows.push(row); row = []; c = ''; } else if (ch !== '\r') c += ch; }
  if (c || row.length) { row.push(c); rows.push(row); } return rows.filter(r => r.some(x => x.trim()));
}

/* ---------- init ---------- */
function applyHash() {
  const m = /^#(c|h)=(\d+)$/.exec(location.hash); if (!m) return;
  const i = m[1] === 'c' ? codeIdx.get(m[2]) : headIdx.get(m[2]); if (i == null) return;
  focusRow(i, { switchPane: false }); openDetail(i);
}
async function init() {
  injectIcons();
  const th = localStorage.getItem('hs-theme') || 'dark'; document.documentElement.dataset.theme = th;
  const setIc = () => { const b = $('#btnTheme'); b.innerHTML = ic(document.documentElement.dataset.theme === 'dark' ? 'moon' : 'sun'); };
  setIc();
  $('#btnTheme').onclick = () => { const n = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; localStorage.setItem('hs-theme', n); setIc(); };
  $('#btnSettings').onclick = openSettings;
  $('#sClose').onclick = () => $('#dlgSet').close(); $('#dClose').onclick = () => { $('#dlg').close(); };
  $('#dlg').addEventListener('close', () => { aiAbort?.abort(); history.replaceState(null, '', location.pathname + location.search); });
  for (const d of ['#dlg', '#dlgSet']) $(d).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#dTabs').onclick = e => { const b = e.target.closest('button'); if (b) { dTab = b.dataset.t; paintTab(); } };
  $('#dCopy').onclick = async () => { const c = R[dIdx][1]; try { await navigator.clipboard.writeText(c); toast('تم نسخ الرمز ' + c); } catch { toast(c); } };
  $('#dShow').onclick = () => { $('#dlg').close(); focusRow(dIdx); };
  $('#q').addEventListener('input', onInput);
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && lastResults.length) { focusRow(lastResults[0]); openDetail(lastResults[0]); } });
  $('#qClear').onclick = () => { $('#q').value = ''; onInput(); $('#q').focus(); };
  $('#hints').onclick = e => { const b = e.target.closest('button[data-q]'); if (b) { $('#q').value = b.dataset.q; onInput(); } };
  $('#results').onclick = e => {
    if (e.target.closest('.more')) return showResults(false);
    const c = e.target.closest('.res'); if (!c) return; const i = +c.dataset.i; selected = i;
    document.querySelectorAll('.res').forEach(x => x.classList.toggle('sel', x === c));
    focusRow(i, { switchPane: false }); openDetail(i);
  };
  $('#tblBody').addEventListener('scroll', () => requestAnimationFrame(() => renderWin(false)), { passive: true });
  $('#win').onclick = e => { const r = e.target.closest('.row'); if (!r || r.classList.contains('s')) return; const i = +r.dataset.i; focusIdx = i; renderWin(true); openDetail(i); };
  $('#chapterSel').onchange = e => { if (e.target.value) { focusRow(+e.target.value, { switchPane: false }); e.target.value = ''; } };
  $('#btnLocate').onclick = () => { const i = focusIdx >= 0 ? focusIdx : selected; if (i >= 0) focusRow(i); else toast('اختر صنفاً من نتائج البحث أولاً'); };
  document.querySelectorAll('#mTabs button').forEach(b => b.onclick = () => setPane(b.dataset.pane));
  window.addEventListener('resize', () => renderWin(true));
  document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); } });
  $('#results').innerHTML = '<div class="empty"><span class="spin"></span>جارٍ تحميل الجدول…</div>';
  try { await loadData(); await loadRestr(); await loadGov(); } catch (e) { $('#results').innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  initClassifier();
  onInput(); applyHash(); window.addEventListener('hashchange', applyHash);
  if (location.hash === '' ) $('#q').focus({ preventScroll: true });
  window.__hs = { runSearch: q => runSearch(q), get rows() { return R; } };
}
init();
