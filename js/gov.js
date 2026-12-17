// Shared import for the government restriction workbook, browser and build.
const text = v => String(v ?? '').replace(/[\u200b-\u200f\ufeff]/g,'').trim();
const header = v => text(v).replace(/\s+/g,' ').replace(/[؟?]/g,'').replace(/[إأآ]/g,'ا');
export function parseGov(aoa, source='GOV.xlsx') {
  const required=['الرمز المنسق','وصف الرمز المنسق','الحالة','رمز جهة القيد','جهة القيد','هل مقيد استيراد','هل مقيد تصدير'].map(header);
  const h=aoa.findIndex(r=>Array.isArray(r)&&required.every(k=>r.map(header).includes(k)));
  if(h<0)throw new Error('أعمدة ملف الجهات الحكومية لا تطابق ملف GOV.xlsx الأصلي.');
  const indices=required.map(k=>aoa[h].map(header).indexOf(k));
  const rows=[];
  for(let i=h+1;i<aoa.length;i++){
    const r=aoa[i]||[]; if(!r.some(v=>text(v)))continue;
    const [raw,description,status,authorityCode,authority,imp,exp]=indices.map(n=>text(r[n]));
    const digits=raw.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
    if(!/^\d{11,12}$/.test(digits)||!authority)throw new Error('بيانات غير مكتملة أو رمز غير صالح في السطر '+(i+1));
    rows.push({code:digits.padStart(12,'0'),description,status,authorityCode,authority,imp,exp});
  }
  if(!rows.length)throw new Error('لا توجد سجلات جهات حكومية في الملف.');
  return {meta:{source,count:rows.length,codes:new Set(rows.map(r=>r.code)).size},rows};
}
