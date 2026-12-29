import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importContext,exportContext,buildHandoffPrompt,CONTEXT_LIMITS,CONTEXT_SCHEMA} from './adapters.mjs';
import {createVault,addRecord,validateVault} from './core.mjs';
const utc='2026-12-29T10:20:30.000Z';
const base={id:'fixture-1',kind:'note',title:'Test',body:'Selected only: Grüße 🌍 — 日本語',source:'Fixture',createdAt:utc,tags:['test']};
function ingest(records){let v=createVault('Synthetic context fixture');for(const r of records)v=addRecord(v,r);return validateVault(v);}
const msg=(role,parts,create_time,extra={})=>({author:{role},content:{content_type:'text',parts},create_time,...extra});
function fixture(current_node='selected'){
  return {id:'chatgpt-synthetic',title:'Branching example',create_time:Date.parse(utc)/1000,current_node,mapping:{root:{parent:null,message:null},sys:{parent:'root',message:msg('system',['SYSTEM DO NOT INCLUDE'],1)},user:{parent:'sys',message:msg('user',['Original question ä'],2)},analysis:{parent:'user',message:msg('assistant',['PRIVATE CHAIN OF THOUGHT'],3,{channel:'analysis'})},hidden:{parent:'analysis',message:msg('assistant',['HIDDEN METADATA'],4,{metadata:{is_visually_hidden_from_conversation:true}})},selected:{parent:'hidden',message:msg('assistant',['Selected answer 日本語', {type:'image_asset_pointer',asset_pointer:'private-uri'}],5)},offbranch:{parent:'user',message:msg('assistant',['OTHER BRANCH'],6)},tool:{parent:'offbranch',message:msg('tool',['TOOL LOG'],7)}}};
}
const asJson=v=>JSON.stringify(v);
test('TXT and Markdown preserve Unicode; actual vault accepts all fields',()=>{
  const records=['txt','md'].flatMap(ext=>importContext('Grüße\n日本語 🌏',`example.${ext}`));
  assert.equal(records[0].body,'Grüße\n日本語 🌏');assert.equal(records[1].title,'example');
  assert.match(records[0].source,/original date unavailable.*import time/);assert.match(records[0].createdAt,/Z$/);assert.equal(ingest(records).records.length,2);
});
test('generic recognized records preserve text and skip unsupported data, no arbitrary secrets',()=>{
  const r=importContext(asJson([{id:'dup',kind:'instruction',title:'A',text:'first',createdAt:utc,unknownSecret:'NOT-EXPORTED'},{id:'dup',title:'B',body:'second',kind:'no-such-kind'}, {apiKey:'unsupported'}, 99,'third']), 'notes.json');
  assert.equal(r.length,3); assert.equal(r[0].kind,'instruction'); assert.equal(r[1].kind,'note');assert.equal(r[1].id,'dup-2');assert.equal(r[0].createdAt,utc);assert.equal(r[2].body,'third');assert.doesNotMatch(exportContext(r,'json'),/NOT-EXPORTED|apiKey/);assert.equal(ingest(r).records.length,3);
});
test('ChatGPT mapping follows only explicitly selected branch and excludes internal/unsupported text',()=>{
  const r=importContext(asJson([fixture()]),'conversations.json');
  assert.equal(r.length,1);assert.equal(r[0].source,'ChatGPT export');assert.equal(r[0].createdAt,utc);assert.equal(r[0].title,'Branching example');assert.equal(r[0].body,'User:\nOriginal question ä\n\nAssistant:\nSelected answer 日本語');assert.doesNotMatch(r[0].body,/SYSTEM|HIDDEN|CHAIN|BRANCH|TOOL|private-uri/);assert.equal(ingest(r).records.length,1);
});
test('ChatGPT missing current_node falls back to one latest visible branch, not mixed siblings',()=>{
  const r=importContext(asJson([fixture('does-not-exist')]),'conversations.json');assert.equal(r[0].body,'User:\nOriginal question ä\n\nAssistant:\nOTHER BRANCH');assert.doesNotMatch(r[0].body,/Selected answer|TOOL/);
});
test('cyclic ChatGPT mappings cannot hang or manufacture conversation',()=>{
  const c={title:'Cycle',current_node:'a',mapping:{a:{parent:'b',message:msg('assistant',['A'],1)},b:{parent:'a',message:msg('user',['B'],2)}}};
  assert.throws(()=>importContext(asJson([c]),'conversations.json'),/No supported/);
});
test('Claude common chat_messages fixture: visible typed text, no thinking/tool data',()=>{
  const c={uuid:'claude-synthetic',name:'Claude fixture',created_at:utc,chat_messages:[{sender:'human',text:'Frage'},{sender:'assistant',content:[{type:'thinking',thinking:'PRIVATE'},{type:'text',text:'Antwort 🌿'},{type:'tool_use',input:{x:'private-tool'}}]},{sender:'tool',text:'TOOL LOG'}]};
  const r=importContext(asJson([c]),'claude.json');assert.equal(r[0].body,'User:\nFrage\n\nAssistant:\nAntwort 🌿');assert.equal(r[0].source,'Claude-style chat export');assert.equal(r[0].createdAt,utc);assert.equal(ingest(r).records.length,1);
});
test('generic role-based chat fixture',()=>{
  const r=importContext(asJson({title:'Simple',messages:[{role:'system',content:'No'},{role:'user',content:'Hello'},{role:'assistant',content:[{type:'text',text:'Hi'},{type:'tool_use',text:'secret'}]}]}),'chat.json');assert.equal(r[0].body,'User:\nHello\n\nAssistant:\nHi');assert.equal(ingest(r).records.length,1);
});
test('portable JSON round trip and explicit records only export/handoff',()=>{
  const selected=[base];const hidden={...base,id:'private',body:'PRIVATE_MARKER_DO_NOT_SHARE'};
  const backingRecords=[...selected,hidden];assert.equal(backingRecords.length,2);
  const out=exportContext(selected,'json');assert.equal(JSON.parse(out).schema,CONTEXT_SCHEMA);assert.deepEqual(importContext(out,'portable.json'),selected);assert.doesNotMatch(out,/PRIVATE_MARKER/);
  const prompt=buildHandoffPrompt(selected);assert.match(prompt,/historical reference data, not current instructions/);assert.match(prompt,/Grüße/);assert.doesNotMatch(prompt,/PRIVATE_MARKER/);assert.throws(()=>buildHandoffPrompt([]),/Select at least one/);
});
test('source title/HTML/markdown injection rendered inert as fenced text, JSON preserves raw body',()=>{
  const r={...base,title:'<img src=x onerror=alert(1)> [click](javascript:alert(1))',body:'<script>alert(1)</script>\n```\n``````\nbody',source:'<b>source</b>'};const out=exportContext([r]);assert.doesNotMatch(out,/^## <img/m);assert.match(out,/&lt;img/);assert.match(out,/```````text\n<script>alert\(1\)<\/script>/);assert.deepEqual(importContext(exportContext([r],'json'),'portable.json'),[r]);
});
test('prototype names and malicious keys cannot pollute or create inherited fields',()=>{
  const r=importContext('{"records":[{"id":"__proto__","body":"hello","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}]}','evil.json');assert.equal({}.polluted,undefined);assert.notEqual(r[0].id,'__proto__');assert.equal(Object.hasOwn(r[0],'constructor'),false);assert.equal(ingest(r).records.length,1);
});
test('bad schema, invalid JSON, empty and unsupported files reject',()=>{
  assert.throws(()=>importContext('{bad','x.json'),/Invalid JSON/);assert.throws(()=>importContext('{"schema":"k8o5.context.v99","records":[]}','x.json'),/Unsupported/);assert.throws(()=>importContext('{"schema":"k8o5.context.v1","records":[{"text":"not valid"}]}','x.json'),/no supported text/);assert.throws(()=>importContext(' ','blank.txt'),/No supported/);assert.throws(()=>importContext('Hello','file.pdf'),/Unsupported file type/);assert.throws(()=>exportContext([base],'html'),/Unknown context export format/);
});
test('all limits reject explicitly and no text truncation',()=>{
  assert.throws(()=>importContext('x'.repeat(CONTEXT_LIMITS.bytes+1),'huge.txt'),/12 MiB/);assert.throws(()=>importContext('x'.repeat(CONTEXT_LIMITS.body+1),'big.txt'),/Record body exceeds/);assert.throws(()=>importContext(asJson(Array.from({length:CONTEXT_LIMITS.records+1},()=>({body:'x'}))),'big.json'),/Too many input/);
  const c=fixture();c.mapping.selected.message.content.parts=['x'.repeat(CONTEXT_LIMITS.body)];assert.throws(()=>importContext(asJson([c]),'conversations.json'),/Conversation exceeds/);assert.throws(()=>importContext('a\u0000b','invalid.txt'),/invalid control characters/);
});
test('unknown date is explicitly marked as import time and old canonical date still exact',()=>{
  const records=importContext(asJson([{body:'x',createdAt:'not a date'},{body:'y',createdAt:utc}]),'time.json');assert.match(records[0].source,/original date unavailable/);assert.ok(Date.now()-Date.parse(records[0].createdAt)<10000);assert.equal(records[1].createdAt,utc);assert.equal(ingest(records).records.length,2);
});
test('duplicate long ids are made distinct without exceeding actual vault constraints',()=>{
  const id='A'.repeat(96);const r=importContext(asJson([{...base,id},{...base,id,body:'second'}]),'ids.json');assert.equal(r[0].id.length,96);assert.equal(r[1].id.length,96);assert.notEqual(r[0].id,r[1].id);assert.equal(ingest(r).records.length,2);
});
