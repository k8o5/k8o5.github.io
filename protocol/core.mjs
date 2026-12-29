/* K8O5 Protocol v1: local vault schema + portable authenticated encryption.
 * All content is data, never markup. Render record strings via textContent.
 * No storage, network access, wallet access, or key persistence occurs here.
 */
export const VAULT_SCHEMA = 'k8o5.protocol.v1';
export const ENVELOPE_SCHEMA = 'k8o5.protocol.envelope.v1';
export const KDF_ITERATIONS = 600000;
export const MAX_VAULT_BYTES = 2 * 1024 * 1024;
export const MAX_ENVELOPE_BYTES = 3 * 1024 * 1024;
export const MAX_RECORDS = 500;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const RECORD_KINDS = new Set(['memory', 'project', 'conversation', 'instruction', 'note']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VAULT_KEYS = ['schema','id','title','createdAt','updatedAt','records','grants','receipts','identity','providers','revocations'];
const RECORD_KEYS = ['id','kind','title','body','source','createdAt','tags'];

function cryptoAPI() {
  const c = globalThis.crypto;
  if (!c?.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('Secure Web Crypto is unavailable. Use an updated browser over HTTPS.');
  }
  return c;
}

export function makeId() {
  const c = cryptoAPI();
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = c.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}

function fail(message) { throw new Error(message); }
function plainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function scalarString(value, name) {
  // JSON data may contain real Unicode, including newlines/tab. Reject control
  // characters and unpaired surrogates which cannot round-trip in UTF-8.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) fail(name+' contains invalid control characters.');
  for(let i=0;i<value.length;i++){
    const c=value.charCodeAt(i);
    if(c>=0xd800&&c<=0xdbff){
      const next=value.charCodeAt(++i);
      if(!(next>=0xdc00&&next<=0xdfff))fail(name+' contains invalid Unicode.');
    } else if(c>=0xdc00&&c<=0xdfff)fail(name+' contains invalid Unicode.');
  }
}
function string(value, maxLength, name, allowEmpty=false) {
  if(typeof value !== 'string' || value.length > maxLength || (!allowEmpty && !value.trim())) fail(name+' is missing or too long.');
  scalarString(value, name);
  return value;
}
function jsonClone(value, maxBytes=MAX_VAULT_BYTES) {
  // Refuse executable/non-JSON values, accessors, sparse arrays, unsafe keys,
  // cyclic graphs, excessive depth and very large/unbounded input early.
  let nodes=0,bytes=0; const active=new Set();
  const spend=n=>{bytes+=n;if(bytes>maxBytes)fail('JSON data exceeds the size limit.');};
  function clone(x, depth) {
    if(depth>14 || ++nodes>40000) fail('JSON data exceeds the structure limit.');
    if(x===null || typeof x==='boolean'){spend(5);return x}
    if(typeof x==='string'){
      if(x.length>maxBytes)fail('A JSON string exceeds the size limit.');
      scalarString(x,'JSON value');spend(encoder.encode(x).length+2);return x;
    }
    if(typeof x==='number'){if(!Number.isFinite(x))fail('JSON numbers must be finite.');spend(24);return x}
    if(typeof x!=='object' || active.has(x))fail('Input must be finite, acyclic JSON data.');
    active.add(x);
    try {
      if(Array.isArray(x)){
        if(x.length>2000 || Reflect.ownKeys(x).length!==x.length+1)fail('Array is oversized, sparse or has unexpected properties.');
        const a=[];spend(2);
        for(let i=0;i<x.length;i++){
          const d=Object.getOwnPropertyDescriptor(x,String(i));
          if(!d||!d.enumerable||!Object.hasOwn(d,'value'))fail('Unsupported array entry.');
          a.push(clone(d.value, depth+1));spend(1);
        }
        return a;
      }
      if(!plainObject(x)) fail('JSON objects must be plain data.');
      const keys=Reflect.ownKeys(x);
      if(keys.length>256)fail('JSON object has too many fields.');
      const out={};spend(2);
      for(const key of keys){
        if(typeof key!=='string'||!key||key.length>160||UNSAFE_KEYS.has(key))fail('Unsafe or invalid JSON key.');
        scalarString(key,'JSON key');
        const d=Object.getOwnPropertyDescriptor(x,key);
        if(!d?.enumerable||!Object.hasOwn(d,'value'))fail('Unsupported property; only JSON data fields are allowed.');
        spend(encoder.encode(key).length+4);
        out[key]=clone(d.value,depth+1);
      }
      return out;
    }finally{active.delete(x)}
  }
  const cloned=clone(value,0);
  if(encoder.encode(JSON.stringify(cloned)).length>maxBytes)fail('JSON data exceeds the size limit.');
  return cloned;
}
function exactKeys(obj, keys, label, optional=[]) {
  if(!plainObject(obj))fail(label+' must be an object.');
  const actual=Object.keys(obj), allowed=new Set([...keys,...optional]);
  if(actual.some(key=>!allowed.has(key)) || keys.some(key=>!Object.hasOwn(obj,key)))fail(label+' has missing or unexpected fields.');
}
function date(value,name){
  string(value,24,name);
  const ts=Date.parse(value);
  if(!Number.isFinite(ts)||new Date(ts).toISOString()!==value)fail(name+' must be a canonical UTC ISO 8601 timestamp.');
  return value;
}
function id(value,name){
  string(value,96,name);
  if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/u.test(value) || UNSAFE_KEYS.has(value))fail(name+' is invalid.');
  return value;
}
function objectArray(list,name,max){
  if(!Array.isArray(list)||list.length>max||list.some(entry=>!plainObject(entry)))fail(name+' must be a bounded list of JSON objects.');
  return list;
}
function validateRecord(record){
  exactKeys(record,RECORD_KEYS,'Record');
  const kind=record.kind;
  if(!RECORD_KINDS.has(kind))fail('Invalid record kind.');
  if(!Array.isArray(record.tags)||record.tags.length>16)fail('A record may contain at most 16 tags.');
  const tags=record.tags.map(tag=>string(tag,64,'Tag'));
  if(new Set(tags).size!==tags.length)fail('Duplicate record tags.');
  return {
    id:id(record.id,'Record ID'),kind,title:string(record.title,160,'Record title'),
    body:string(record.body,65536,'Record body',true),
    source:string(record.source,2048,'Record source',true),
    createdAt:date(record.createdAt,'Record creation date'),tags
  };
}

export function createVault(title='My Vault'){
  const now=new Date().toISOString();
  return validateVault({
    schema:VAULT_SCHEMA,id:makeId(),title,createdAt:now,updatedAt:now,
    records:[],grants:[],receipts:[],identity:null,providers:[],revocations:[]
  });
}

export function validateVault(input){
  const doc=jsonClone(input);
  exactKeys(doc,VAULT_KEYS.filter(k=>k!=='revocations'),'Vault',['revocations']);
  if(doc.schema!==VAULT_SCHEMA)fail('Unsupported vault schema.');
  const createdAt=date(doc.createdAt,'Vault creation date'),updatedAt=date(doc.updatedAt,'Vault update date');
  if(updatedAt<createdAt)fail('Vault update date precedes creation.');
  if(!Array.isArray(doc.records)||doc.records.length>MAX_RECORDS)fail('Vault record limit exceeded.');
  const records=doc.records.map(validateRecord);
  if(new Set(records.map(r=>r.id)).size!==records.length)fail('Duplicate record IDs.');
  if(doc.identity!==null&&!plainObject(doc.identity))fail('Vault identity must be null or a JSON object.');
  const normalized={
    schema:VAULT_SCHEMA,id:id(doc.id,'Vault ID'),title:string(doc.title,160,'Vault title'),createdAt,updatedAt,
    records,grants:objectArray(doc.grants,'Grants',256),receipts:objectArray(doc.receipts,'Receipts',1024),
    identity:doc.identity,providers:objectArray(doc.providers,'Providers',128),
    revocations:objectArray(Object.hasOwn(doc,'revocations')?doc.revocations:[],'Revocations',256)
  };
  if(encoder.encode(JSON.stringify(normalized)).length>MAX_VAULT_BYTES)fail('Vault exceeds 2 MiB limit.');
  return normalized;
}

export function addRecord(doc,input){
  const next=validateVault(doc),r=jsonClone(input);
  exactKeys(r,['kind','title','body'],'New record',['id','source','createdAt','tags']);
  if(next.records.length>=MAX_RECORDS)fail('Vault record limit reached.');
  const record=validateRecord({
    id:Object.hasOwn(r,'id')?r.id:makeId(),kind:r.kind,title:r.title,body:r.body,
    source:Object.hasOwn(r,'source')?r.source:'',
    createdAt:Object.hasOwn(r,'createdAt')?r.createdAt:new Date().toISOString(),
    tags:Object.hasOwn(r,'tags')?r.tags:[]
  });
  if(next.records.some(existing=>existing.id===record.id))fail('Duplicate record ID.');
  next.records.push(record);
  next.updatedAt=new Date(Math.max(Date.now(),Date.parse(next.updatedAt))).toISOString();
  return validateVault(next);
}

function toBase64url(bytes){
  let binary='';
  for(let i=0;i<bytes.length;i+=0x4000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x4000));
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
}
function fromBase64url(value,max,name,exact=null){
  if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/u.test(value)||value.length%4===1)fail(name+' is not valid base64url.');
  let binary;
  try{binary=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4))}
  catch{fail(name+' is not valid base64url.')}
  const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
  if(bytes.length>max||(exact!==null&&bytes.length!==exact)||toBase64url(bytes)!==value)fail(name+' has invalid byte length or encoding.');
  return bytes;
}
function metadata(env){
  return {
    schema:ENVELOPE_SCHEMA,
    kdf:{name:'PBKDF2',hash:'SHA-256',iterations:KDF_ITERATIONS,salt:env.kdf.salt},
    cipher:{name:'AES-GCM',iv:env.cipher.iv,tagLength:128}
  };
}
function aad(env){return encoder.encode(JSON.stringify(metadata(env)))}

export function parseEnvelope(input){
  let value=input;
  if(typeof value==='string'){
    if(value.length>MAX_ENVELOPE_BYTES||encoder.encode(value).length>MAX_ENVELOPE_BYTES)fail('Encrypted vault exceeds the import limit.');
    try{value=JSON.parse(value)}catch{fail('Encrypted vault must be valid JSON.')}
  }
  const env=jsonClone(value,MAX_ENVELOPE_BYTES);
  exactKeys(env,['schema','kdf','cipher','ciphertext'],'Encrypted vault');
  exactKeys(env.kdf,['name','hash','iterations','salt'],'KDF');
  exactKeys(env.cipher,['name','iv','tagLength'],'Cipher');
  if(env.schema!==ENVELOPE_SCHEMA||env.kdf.name!=='PBKDF2'||env.kdf.hash!=='SHA-256'||
     env.kdf.iterations!==KDF_ITERATIONS||env.cipher.name!=='AES-GCM'||env.cipher.tagLength!==128)fail('Unsupported encryption envelope or parameters.');
  fromBase64url(env.kdf.salt,16,'Salt',16);
  fromBase64url(env.cipher.iv,12,'IV',12);
  if(fromBase64url(env.ciphertext,MAX_VAULT_BYTES+16,'Ciphertext').length<17)fail('Ciphertext is too short.');
  return {...metadata(env),ciphertext:env.ciphertext};
}
function passphraseBytes(passphrase,seal=false){
  if(typeof passphrase!=='string'||!passphrase.trim()||(seal&&passphrase.length<12)||passphrase.length>1024)fail(seal?'Use a passphrase of at least 12 characters.':'Enter the vault passphrase.');
  scalarString(passphrase,'Passphrase');
  const bytes=encoder.encode(passphrase);
  if(bytes.length>1024){bytes.fill(0);fail('Passphrase exceeds the 1024-byte limit.')}
  return bytes;
}
async function deriveKey(passphrase,salt,usage,seal=false){
  const c=cryptoAPI(),passBytes=passphraseBytes(passphrase,seal);
  try{
    const material=await c.subtle.importKey('raw',passBytes,'PBKDF2',false,['deriveKey']);
    return await c.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:KDF_ITERATIONS,salt},material,{name:'AES-GCM',length:256},false,[usage]);
  }finally{passBytes.fill(0)}
}

export async function sealVault(doc,passphrase){
  const c=cryptoAPI(),normalized=validateVault(doc),plain=encoder.encode(JSON.stringify(normalized));
  const salt=c.getRandomValues(new Uint8Array(16)),iv=c.getRandomValues(new Uint8Array(12));
  const meta=metadata({kdf:{salt:toBase64url(salt)},cipher:{iv:toBase64url(iv)}});
  try{
    const key=await deriveKey(passphrase,salt,'encrypt',true);
    const encrypted=await c.subtle.encrypt({name:'AES-GCM',iv,tagLength:128,additionalData:aad(meta)},key,plain);
    return parseEnvelope({...meta,ciphertext:toBase64url(new Uint8Array(encrypted))});
  }finally{plain.fill(0)}
}

export async function openVault(input,passphrase){
  const c=cryptoAPI(),env=parseEnvelope(input),salt=fromBase64url(env.kdf.salt,16,'Salt',16),
    iv=fromBase64url(env.cipher.iv,12,'IV',12),ct=fromBase64url(env.ciphertext,MAX_VAULT_BYTES+16,'Ciphertext');
  const key=await deriveKey(passphrase,salt,'decrypt');
  let decrypted;
  try{decrypted=new Uint8Array(await c.subtle.decrypt({name:'AES-GCM',iv,tagLength:128,additionalData:aad(env)},key,ct))}
  catch{fail('Unable to unlock vault. Wrong passphrase or damaged encrypted data.')}
  try{
    let doc;
    try{doc=JSON.parse(decoder.decode(decrypted))}catch{fail('Decrypted vault is not valid UTF-8 JSON.')}
    return validateVault(doc);
  }finally{decrypted.fill(0)}
}

