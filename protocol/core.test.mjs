import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVault, validateVault, addRecord, sealVault, openVault, parseEnvelope,
  makeId, VAULT_SCHEMA, ENVELOPE_SCHEMA, KDF_ITERATIONS
} from './core.mjs';

const passphrase='correct-horse-🦄-vault-秘密-1';
const wrong='different-correct-looking-passphrase';
const clone=x=>JSON.parse(JSON.stringify(x));
const makeRecord=(record={})=>({...{id:makeId(),kind:'note',title:'Example',body:'text',source:'',createdAt:'2026-12-29T12:00:00.000Z',tags:[]},...record});
const from64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const to64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');

test('random UUID, default schema and clean initial document',()=>{
  const vault=createVault('My memory vault');
  assert.equal(vault.schema,VAULT_SCHEMA);assert.match(vault.id,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  assert.notEqual(makeId(),makeId());assert.deepEqual(vault.records,[]);assert.deepEqual(vault.revocations,[]);assert.equal(vault.identity,null);
  assert.equal(vault.createdAt,vault.updatedAt);assert.deepEqual(validateVault(vault),vault);
});
test('immutable addRecord, Unicode and literal markup are plain text',()=>{
  const doc=createVault('多言語 ✨');
  const next=addRecord(doc,{kind:'conversation',title:'Hallo 世界 🚀',body:'line one\nline two <script>alert("text")</script>',source:'Notes: https://example.test/a?x=1',tags:['Deutsch','日本語']});
  assert.equal(doc.records.length,0);assert.equal(next.records.length,1);assert.equal(next.records[0].body,'line one\nline two <script>alert("text")</script>');
  assert.equal(next.id,doc.id);assert.equal(next.records[0].title,'Hallo 世界 🚀');assert.equal(next.records[0].tags[1],'日本語');
  assert.deepEqual(validateVault(next),next);
});
test('preserves bounded identity, grants, receipts, providers and revocations',()=>{
  const doc=createVault('Portable');
  doc.identity={method:'ed25519',publicKey:'public-test',jwk:{kty:'OKP',crv:'Ed25519',x:'test'}};
  doc.grants=[{id:'grant-1',capabilities:['read'],conditions:{when:true}}];
  doc.receipts=[{id:'r-1',signature:'abc',payload:{amount:42}}];
  doc.providers=[{id:'p-1',origin:'https://example.test',features:['read']}];
  doc.revocations=[{grantId:'grant-1',revokedAt:new Date().toISOString()}];
  const checked=validateVault(doc);assert.deepEqual(checked,doc);
  checked.identity.jwk.x='changed';assert.equal(doc.identity.jwk.x,'test');
  const old=clone(doc);delete old.revocations;assert.deepEqual(validateVault(old).revocations,[]);
});
test('invalid schema, duplicate IDs, timestamps, kind and fields rejected',()=>{
  const vault=createVault('Record checks');
  assert.throws(()=>validateVault({...vault,schema:'not-k8o5'}),/schema/);
  assert.throws(()=>validateVault({...vault,extra:1}),/unexpected/);
  assert.throws(()=>validateVault({...vault,updatedAt:'2020-01-01T00:00:00.000Z'}),/precedes/);
  assert.throws(()=>validateVault({...vault,createdAt:'not a date'}),/timestamp/);
  const a=makeRecord();assert.throws(()=>validateVault({...vault,records:[a,a]}),/Duplicate/);
  assert.throws(()=>addRecord(vault,{kind:'execute',title:'Bad',body:'x'}),/kind/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'  ',body:'x'}),/title/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'Valid',body:'x',tags:['tag','tag']}),/Duplicate/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'Valid',body:'x',extra:'bad'}),/unexpected/);
});
test('prototype pollution, non-JSON, sparse arrays, accessors and invalid Unicode rejected',()=>{
  const vault=createVault('Safety');
  const poison=JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(()=>validateVault({...vault,identity:poison}),/Unsafe/);
  assert.equal({}.polluted,undefined);
  assert.throws(()=>validateVault({...vault,providers:[{constructor:{prototype:{x:1}}}]}),/Unsafe/);
  assert.throws(()=>validateVault({...vault,receipts:[{value:NaN}]}),/finite/);
  assert.throws(()=>validateVault({...vault,receipts:[{value:Infinity}]}),/finite/);
  const cyclic={};cyclic.self=cyclic;assert.throws(()=>validateVault({...vault,identity:cyclic}),/acyclic/);
  const getter={};Object.defineProperty(getter,'value',{enumerable:true,get(){throw new Error('must never execute')}});
  assert.throws(()=>validateVault({...vault,identity:getter}),/Unsupported property/);
  assert.throws(()=>validateVault({...vault,grants:new Array(1)}),/sparse/);
  assert.throws(()=>validateVault({...vault,identity:new Date()}),/plain/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'Invalid',body:'a\u0000b'}),/control/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'Invalid',body:'\ud800'}),/Unicode/);
});
test('limits bound records, body, tags, depth, JSON size and oversized envelope',()=>{
  const vault=createVault('Limits');
  assert.throws(()=>addRecord(vault,{kind:'note',title:'x',body:'x'.repeat(65537)}),/too long/);
  assert.throws(()=>addRecord(vault,{kind:'note',title:'x',body:'x',tags:Array.from({length:17},(_,i)=>'t'+i)}),/16 tags/);
  assert.throws(()=>validateVault({...vault,records:Array.from({length:501},()=>makeRecord())}),/record limit/i);
  assert.throws(()=>validateVault({...vault,records:Array.from({length:35},()=>makeRecord({body:'x'.repeat(65536)}))}),/size limit|2 MiB/);
  let nested={};for(let i=0;i<20;i++)nested={a:nested};assert.throws(()=>validateVault({...vault,identity:nested}),/structure limit/);
  assert.throws(()=>parseEnvelope('x'.repeat(3*1024*1024+1)),/import limit/);
});

test('AES-GCM vault roundtrip, metadata authenticated, random salt/IV and no plaintext leakage',async()=>{
  let doc=addRecord(createVault('private unique title 42'),{kind:'memory',title:'Private Title',body:'private unique body 9742 🛡️\n秘密',source:'local',tags:['safe']});
  doc.grants=[{id:'g-1',data:{records:[doc.records[0].id]}}];doc=validateVault(doc);
  const sealed=await sealVault(doc,passphrase);
  assert.equal(sealed.schema,ENVELOPE_SCHEMA);assert.equal(sealed.kdf.iterations,KDF_ITERATIONS);
  assert.equal(from64(sealed.kdf.salt).length,16);assert.equal(from64(sealed.cipher.iv).length,12);
  for(const forbidden of [doc.title,doc.id,doc.records[0].title,doc.records[0].body,passphrase])assert.equal(JSON.stringify(sealed).includes(forbidden),false);
  assert.deepEqual(parseEnvelope(JSON.stringify(sealed,null,2)),sealed);
  assert.deepEqual(await openVault(sealed,passphrase),doc);
  const two=await sealVault(doc,passphrase);
  assert.notEqual(two.kdf.salt,sealed.kdf.salt);assert.notEqual(two.cipher.iv,sealed.cipher.iv);assert.notEqual(two.ciphertext,sealed.ciphertext);
  // Independently decrypt exactly the documented AAD, not through openVault.
  const encoder=new TextEncoder(),subtle=crypto.subtle;
  const material=await subtle.importKey('raw',encoder.encode(passphrase),'PBKDF2',false,['deriveKey']);
  const key=await subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:KDF_ITERATIONS,salt:from64(sealed.kdf.salt)},material,{name:'AES-GCM',length:256},false,['decrypt']);
  const authData=encoder.encode(JSON.stringify({schema:sealed.schema,kdf:{name:'PBKDF2',hash:'SHA-256',iterations:KDF_ITERATIONS,salt:sealed.kdf.salt},cipher:{name:'AES-GCM',iv:sealed.cipher.iv,tagLength:128}}));
  const decoded=await subtle.decrypt({name:'AES-GCM',iv:from64(sealed.cipher.iv),additionalData:authData,tagLength:128},key,from64(sealed.ciphertext));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decoded)),doc);
});
test('bad passphrase, altered ciphertext/salt/IV and unsupported encryption parameters fail closed',async()=>{
  const doc=createVault('Locked'),sealed=await sealVault(doc,passphrase);
  await assert.rejects(sealVault(doc,'too short'),/12 characters/);
  await assert.rejects(sealVault(doc,' '.repeat(20)),/passphrase/);
  await assert.rejects(openVault(sealed,wrong),/Unable to unlock/);
  for(const path of ['ciphertext','salt','iv']){
    const altered=clone(sealed);
    const str=path==='ciphertext'?altered.ciphertext:path==='salt'?altered.kdf.salt:altered.cipher.iv;
    const bytes=from64(str);bytes[0]^=1;const changed=to64(bytes);
    if(path==='ciphertext')altered.ciphertext=changed;else if(path==='salt')altered.kdf.salt=changed;else altered.cipher.iv=changed;
    await assert.rejects(openVault(altered,passphrase),/Unable to unlock/);
  }
  assert.throws(()=>parseEnvelope({...sealed,kdf:{...sealed.kdf,iterations:1}}),/Unsupported/);
  assert.throws(()=>parseEnvelope({...sealed,kdf:{...sealed.kdf,iterations:999999999}}),/Unsupported/);
  assert.throws(()=>parseEnvelope({...sealed,cipher:{...sealed.cipher,tagLength:32}}),/Unsupported/);
  assert.throws(()=>parseEnvelope({...sealed,ciphertext:sealed.ciphertext+'='}),/valid base64url/);
  assert.throws(()=>parseEnvelope({...sealed,kdf:{...sealed.kdf,salt:'AA'}}),/byte length/);
  assert.throws(()=>parseEnvelope({...sealed,secret:'plaintext'}),/unexpected/);
  assert.throws(()=>parseEnvelope('broken JSON'),/valid JSON/);
});

