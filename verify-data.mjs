import fs from 'node:fs';
import assert from 'node:assert/strict';
const d=JSON.parse(fs.readFileSync('data/data.json')),g=JSON.parse(fs.readFileSync('data/gov.json')),R=d.rows;
const codes=new Set();let headings=0;
for(let i=0;i<R.length;i++){const r=R[i];assert.ok(['h','s','c'].includes(r[0]));assert.ok(Number.isInteger(r[6])&&r[6]<i&&r[6]>=-1);if(r[0]==='h')headings++;if(r[0]!=='c')continue;assert.match(r[1],/^\d{12}$/);assert.ok(!codes.has(r[1]),'Duplicate code '+r[1]);codes.add(r[1]);let p=r[6];while(p>=0&&R[p][0]!=='h')p=R[p][6];assert.ok(p<0||R[p][1]===r[1].slice(0,4),'Invalid heading '+r[1]);}
assert.equal(codes.size,d.meta.codes);assert.equal(R.length,d.meta.rows);assert.equal(headings,d.meta.headings);assert.equal(g.rows.length,g.meta.count);for(const r of g.rows){assert.match(r.code,/^\d{12}$/);assert.ok(r.authority)}
assert.equal(new Set(g.rows.map(r=>r.code)).size,g.meta.codes);console.log('Validated',codes.size,'tariff codes,',g.rows.length,'government records; unmatched government codes:',new Set(g.rows.filter(r=>!codes.has(r.code)).map(r=>r.code)).size);
