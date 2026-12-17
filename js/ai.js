// AI explainer – runs entirely in the browser; keys never leave the user's device.
export const PROVIDERS = {
  gemini:     { name: 'Google Gemini 2.5 Flash + بحث Google (موصى به – مجاني)', type: 'gemini', model: 'gemini-2.5-flash', key: true,
                keyUrl: 'https://aistudio.google.com/apikey', note: 'يستخدم بحث Google الحقيقي ويعطي روابط مصادر فعلية لأمثلة المنتجات.' },
  openrouter: { name: 'GLM 4.5 Air عبر OpenRouter (مجاني)', type: 'openai', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'z-ai/glm-4.5-air:free', key: true,
                keyUrl: 'https://openrouter.ai/keys', note: 'نموذج GLM مجاني. لا يملك بحثاً مباشراً، فالأمثلة من معرفته (دون روابط).' },
  groq:       { name: 'Groq – Llama 3.3 70B (مجاني وسريع جداً)', type: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', key: true,
                keyUrl: 'https://console.groq.com/keys', note: 'سريع جداً. لا يملك بحثاً مباشراً، فالأمثلة من معرفته (دون روابط).' },
  zai:        { name: 'Z.ai – GLM Flash (مفتاح مجاني)', type: 'openai', url: 'https://api.z.ai/api/paas/v4/chat/completions', model: 'glm-4.5-flash', key: true,
                keyUrl: 'https://z.ai/manage-apikey/apikey-list', note: 'قد يمنع المتصفح الطلب إن لم يدعم الخادم CORS؛ عندها استخدم OpenRouter.' },
  pollinations:{ name: 'Pollinations (بدون مفتاح – تجريبي)', type: 'openai', url: 'https://text.pollinations.ai/openai', model: 'openai', key: false,
                note: 'لا يحتاج مفتاحاً لكنه قد يكون محدوداً أو غير متاح. للحصول على جودة أعلى استخدم Gemini.' },
  custom:     { name: 'مخصص (متوافق مع OpenAI)', type: 'openai', url: '', model: '', key: true, note: 'أدخل عنوان API والنموذج.' }
};

const LS = 'hs-ai-settings-v1';
export const loadAI = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
export const saveAI = s => localStorage.setItem(LS, JSON.stringify(s));
export function currentCfg() {
  const s = loadAI(); const id = s.provider && PROVIDERS[s.provider] ? s.provider : 'pollinations'; const p = PROVIDERS[id];
  const per = (s.cfg && s.cfg[id]) || {};
  return { id, ...p, apiKey: per.key || '', model: per.model || p.model, url: per.url || p.url };
}

export function buildPrompt(info) {
  return `أنت خبير تصنيف جمركي (نظام الجمارك المنسق HS) ومتخصص في تعرفة دولة قطر ودول مجلس التعاون الخليجي.
اشرح البند الجمركي التالي بالعربية الفصحى المبسطة، بدقة وبدون اختلاق:

- الرمز (12 رقم): ${info.code}  (الصيغة: ${info.fmt})
- الفصل ${info.chapter}: ${info.chapterAr} / ${info.chapterEn}
- البند الرئيسي ${info.heading}: ${info.headingAr} / ${info.headingEn}
- المسار الهرمي: ${info.path || '—'}
- وصف الصنف بالعربية: ${info.ar}
- وصف الصنف بالإنجليزية: ${info.en}
- نسبة الرسم الجمركي في الجدول: ${info.rate}

اكتب الإجابة بالتنسيق التالي (عناوين بصيغة ## ):
## ما هو هذا الصنف؟
شرح واضح ومختصر لما يشمله الرمز وما يستثنيه إن كان مهماً.
## الاستخدامات
أهم الاستخدامات والقطاعات.
## أمثلة حقيقية لمنتجات تندرج تحت هذا الرمز
3 إلى 5 أمثلة لمنتجات أو موديلات أو علامات تجارية معروفة وموجودة فعلاً، مع سبب انطباقها على الرمز. ${info.search ? 'استخدم نتائج البحث على الإنترنت وضع رابط المصدر لكل مثال.' : 'لا تضع أي روابط ولا تخترع أرقام موديلات؛ اذكر فقط ما أنت متأكد منه وقل "أمثلة عامة" إن لم تكن متأكداً.'}
## ملاحظات جمركية
أخطاء التصنيف الشائعة، البنود القريبة التي قد تُلتبس به، ومتطلبات أو موافقات محتملة (مثل وزارة الصحة أو هيئة تنظيم الاتصالات) إن كانت معروفة، مع التنبيه بوجوب التأكد من الجهة الرسمية.
تجنب الحشو، ولا تخترع معلومات أو روابط.`;
}

async function callOpenAI(cfg, prompt, signal) {
  if (!cfg.url) throw new Error('لم يتم تحديد عنوان API في الإعدادات.');
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
  const r = await fetch(cfg.url, { method: 'POST', headers, signal,
    body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: prompt }], temperature: 0.3, max_tokens: 1800 }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  const text = j.choices?.[0]?.message?.content;
  if (!text) throw new Error('رد فارغ من النموذج.');
  return { text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(), sources: [] };
}

async function callGemini(cfg, prompt, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  const r = await fetch(url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.3 } }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json(); const c = j.candidates?.[0];
  const text = (c?.content?.parts || []).map(p => p.text || '').join('').trim();
  if (!text) throw new Error('رد فارغ من النموذج.');
  const seen = new Set(); const sources = [];
  for (const g of c?.groundingMetadata?.groundingChunks || []) {
    const w = g.web; if (w?.uri && !seen.has(w.uri)) { seen.add(w.uri); sources.push({ title: w.title || w.uri, url: w.uri }); }
  }
  return { text, sources };
}

export async function explain(info, signal) {
  const cfg = currentCfg();
  if (cfg.key && !cfg.apiKey) throw new Error('NOKEY');
  const ck = `hs-ai:${cfg.id}:${cfg.model}:${info.code}`;
  try { const c = JSON.parse(localStorage.getItem(ck)); if (c) return { ...c, cached: true, cfg }; } catch {}
  const prompt = buildPrompt({ ...info, search: cfg.type === 'gemini' });
  const res = cfg.type === 'gemini' ? await callGemini(cfg, prompt, signal) : await callOpenAI(cfg, prompt, signal);
  try { localStorage.setItem(ck, JSON.stringify(res)); } catch {}
  return { ...res, cfg };
}

/** Minimal safe Markdown -> HTML */
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function inline(s) {
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}
export function md(text) {
  const out = []; let list = false;
  const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of text.split('\n')) {
    let m;
    if ((m = /^#{1,4}\s+(.*)$/.exec(line))) { close(); out.push(`<h4>${inline(m[1])}</h4>`); }
    else if ((m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line))) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close(); return out.join('');
}
