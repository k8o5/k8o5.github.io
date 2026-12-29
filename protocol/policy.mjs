/*
 * K8O5 Policy v1: local, simulated grants and receipts only.
 * Vault schema: identity {id,publicJwk,privateJwk}, grants[], revocations[], receipts[].
 * Keep complete identity and all policy records inside authenticated encrypted vault.
 * publicIdentity(identity) strips private key data; disclose it only on explicit export.
 * Signatures verify statements, not real execution or global revocation. A relying
 * party must obtain trusted owner's public identity and current revocation state.
 */
export const SCOPES = Object.freeze(['read-context','export-context','fetch-source','send-message','spend','service.request']);
export const MAX_TTL_MINUTES = 1440;
const GRANT='k8o5.grant.v1', REVOCATION='k8o5.revocation.v1', RECEIPT='k8o5.receipt.v1';
const DOMAIN='K8O5-LOCAL-POLICY-V1\n';
const encoder = new TextEncoder();
const error = message => { throw new Error(message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
function exact(value, fields) {
  if(!object(value)||Object.keys(value).length!==fields.length||fields.some(k=>!Object.hasOwn(value,k))) error('Unexpected record fields.');
}
function label(value,max,what) {
  if(typeof value !== 'string'||!value.trim()||value.trim()!==value||value.length>max||/[\u0000-\u001f\u007f]/.test(value)) error('Invalid '+what+'.');
  return value;
}
function timestamp(value) {
  if(!Number.isSafeInteger(value)||value<0||value>8640000000000000) error('Invalid timestamp.');
  return value;
}
function b64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
}
function bytes64(value,length) {
  if(typeof value!=='string'||value.length!==Math.ceil(length*8/6)||!/^[A-Za-z0-9_-]+$/.test(value)) error('Invalid binary field.');
  let bytes;
  try { bytes=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)); }
  catch { error('Invalid base64url.'); }
  if(bytes.length!==length||b64(bytes)!==value) error('Invalid binary encoding.');
  return bytes;
}
function randomId() { return 'id-'+b64(crypto.getRandomValues(new Uint8Array(24))); }
function validId(id) { return typeof id==='string'&&/^id-[A-Za-z0-9_-]{32}$/.test(id); }
function idField(id) { if(!validId(id))error('Invalid object ID.');return id; }
function ownerField(id) {
  if(typeof id!=='string'||!id.startsWith('p256:'))error('Invalid owner ID.');
  bytes64(id.slice(5),32);return id;
}
// Canonical encoding is sorted JSON keys, exact UTF-8 bytes, no normalization of text.
// Only plain JSON objects, arrays, safe integers, strings, bools and null are permitted.
export function canonicalJSON(value) {
  if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);
  if(Number.isSafeInteger(value))return JSON.stringify(value);
  if(Array.isArray(value)) {
    if(Object.keys(value).length!==value.length)error('Sparse or extended array.');
    return '['+value.map(canonicalJSON).join(',')+']';
  }
  if(object(value))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';
  error('Unsupported canonical value.');
}
function publicKey(jwk) {
  exact(jwk,['kty','crv','x','y']);
  if(jwk.kty!=='EC'||jwk.crv!=='P-256')error('Unsupported owner key.');
  bytes64(jwk.x,32);bytes64(jwk.y,32);
  return {kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y};
}
function stripPublic(jwk) { return publicKey({kty:jwk?.kty,crv:jwk?.crv,x:jwk?.x,y:jwk?.y}); }
export function publicIdentity(identity) {
  if(!object(identity))error('Invalid identity.');
  return {id:ownerField(identity.id),publicJwk:publicKey(identity.publicJwk)};
}
async function ownerId(jwk) {
  return 'p256:'+b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(canonicalJSON(publicKey(jwk))))));
}
async function verifiedPublic(identity) {
  // Accept the exact public identity schema or local full identity, ignore private
  // key only in the latter. Never import d into signature verification.
  if(!object(identity))error('Invalid identity.');
  const fields=Object.hasOwn(identity,'privateJwk')?['id','publicJwk','privateJwk']:['id','publicJwk'];
  exact(identity,fields);
  const pub=publicIdentity(identity);
  if(await ownerId(pub.publicJwk)!==pub.id)error('Owner ID does not match public key.');
  return pub;
}
export async function createIdentity() {
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const pub=stripPublic(await crypto.subtle.exportKey('jwk',keys.publicKey));
  const raw=await crypto.subtle.exportKey('jwk',keys.privateKey);
  bytes64(raw.d,32);
  return {id:await ownerId(pub),publicJwk:pub,privateJwk:{...pub,d:raw.d}};
}
async function signer(identity) {
  exact(identity,['id','publicJwk','privateJwk']);
  const pub=await verifiedPublic(identity), priv=identity.privateJwk;
  exact(priv,['kty','crv','x','y','d']);
  if(canonicalJSON(stripPublic(priv))!==canonicalJSON(pub.publicJwk))error('Private key does not match owner public key.');
  bytes64(priv.d,32);
  const key=await crypto.subtle.importKey('jwk',priv,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  return {pub,key};
}
function signedBytes(record) { return encoder.encode(DOMAIN+record.kind+'\n'+canonicalJSON(record)); }
async function signRecord(identity,record) {
  const {pub,key}=await signer(identity);
  if(record.owner!==pub.id)error('Record owner mismatch.');
  const signature=b64(new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,signedBytes(record))));
  // Catch mismatched private material rather than persisting an invalid receipt.
  if(!await verifyRecord({...record,signature},pub))error('Signing key did not verify.');
  return {...record,signature};
}
async function verifyRecord(record,identity) {
  try {
    const pub=await verifiedPublic(identity);
    if(record.owner!==pub.id)return false;
    const {signature,...payload}=record;
    const key=await crypto.subtle.importKey('jwk',pub.publicJwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes64(signature,64),signedBytes(payload));
  } catch { return false; }
}
function actionFields(action, allowUnknownScope=false) {
  exact(action,['agent','scope','resource']);
  const agent=label(action.agent,128,'agent'),scope=label(action.scope,64,'scope'),resource=label(action.resource,256,'resource');
  if(!allowUnknownScope&&!SCOPES.includes(scope))error('Unsupported scope.');
  // Exact literal matching only, no wildcard/prefix/vector matching.
  if(agent.includes('*')||resource.includes('*'))error('Wildcard binding is not supported.');
  return {agent,scope,resource};
}
function validateGrant(grant) {
  exact(grant,['kind','id','owner','agent','scope','resource','issuedAt','expiresAt','signature']);
  if(grant.kind!==GRANT)error('Wrong grant schema.');
  idField(grant.id);ownerField(grant.owner);
  actionFields({agent:grant.agent,scope:grant.scope,resource:grant.resource});
  const issued=timestamp(grant.issuedAt),expires=timestamp(grant.expiresAt);
  if(expires-issued<60000||expires-issued>MAX_TTL_MINUTES*60000||(expires-issued)%60000!==0)error('Invalid grant lifetime.');
  bytes64(grant.signature,64);
}
export async function verifyGrant(grant,identity) {
  try {validateGrant(grant);return await verifyRecord(grant,identity);} catch {return false;}
}
export async function issueGrant(identity,options) {
  exact(options,['agent','scope','resource','ttlMinutes']);
  const fields=actionFields({agent:options.agent,scope:options.scope,resource:options.resource});
  if(!Number.isInteger(options.ttlMinutes)||options.ttlMinutes<1||options.ttlMinutes>MAX_TTL_MINUTES)error('TTL must be a whole minute between 1 and 1440.');
  const issuedAt=Date.now(),expiresAt=issuedAt+options.ttlMinutes*60000;
  return signRecord(identity,{kind:GRANT,id:randomId(),owner:identity.id,...fields,issuedAt,expiresAt});
}
function validateRevocation(revocation) {
  exact(revocation,['kind','id','owner','grantId','revokedAt','signature']);
  if(revocation.kind!==REVOCATION)error('Wrong revocation schema.');
  idField(revocation.id);ownerField(revocation.owner);idField(revocation.grantId);
  timestamp(revocation.revokedAt);bytes64(revocation.signature,64);
}
export async function verifyRevocation(revocation,identity) {
  try{validateRevocation(revocation);return await verifyRecord(revocation,identity);}catch{return false;}
}
export async function revokeGrant(identity,grant) {
  if(!await verifyGrant(grant,identity))error('Cannot revoke invalid or foreign grant.');
  return signRecord(identity,{kind:REVOCATION,id:randomId(),owner:identity.id,grantId:grant.id,revokedAt:Math.max(Date.now(),grant.issuedAt)});
}
const deny=(reason,grantId=null)=>({allowed:false,reason,grantId});
export async function evaluateGrant(grant,identity,action,revocations=[],now=Date.now()) {
  let a;try{a=actionFields(action,true);timestamp(now);}catch{return deny('invalid-action');}
  if(!SCOPES.includes(a.scope))return deny('unsupported-scope');
  if(!grant)return deny('no-grant');
  if(!await verifyGrant(grant,identity))return deny('invalid-grant');
  const id=grant.id;
  if(grant.agent!==a.agent)return deny('agent-mismatch',id);
  if(grant.scope!==a.scope)return deny('scope-mismatch',id);
  if(grant.resource!==a.resource)return deny('resource-mismatch',id);
  if(now<grant.issuedAt)return deny('grant-not-yet-valid',id);
  if(now>=grant.expiresAt)return deny('expired',id);
  // Invalid revocation state fails closed. An authenticated vault should supply
  // the complete current set; omission/rollback cannot be prevented offline.
  if(!Array.isArray(revocations))return deny('invalid-revocation-state',id);
  for(const r of revocations){
    if(!await verifyRevocation(r,identity))return deny('invalid-revocation-state',id);
    if(r.grantId===id){
      if(r.revokedAt<grant.issuedAt)return deny('invalid-revocation-state',id);
      // Revocations remain effective permanently, including after clock rollback.
      return deny('revoked',id);
    }
  }
  return {allowed:true,reason:'granted',grantId:id};
}
const REASONS=new Set(['granted','no-grant','invalid-action','unsupported-scope','invalid-grant','agent-mismatch','scope-mismatch','resource-mismatch','grant-not-yet-valid','expired','invalid-revocation-state','revoked']);
function validateReceipt(receipt) {
  exact(receipt,['kind','id','owner','agent','scope','resource','at','allowed','reason','grantId','simulated','signature']);
  if(receipt.kind!==RECEIPT||receipt.simulated!==true||typeof receipt.allowed!=='boolean'||!REASONS.has(receipt.reason))error('Invalid simulated receipt.');
  idField(receipt.id);ownerField(receipt.owner);timestamp(receipt.at);
  actionFields({agent:receipt.agent,scope:receipt.scope,resource:receipt.resource},true);
  if(receipt.grantId!==null)idField(receipt.grantId);
  if(receipt.allowed!==(receipt.reason==='granted')||(receipt.allowed&&(receipt.grantId===null||!SCOPES.includes(receipt.scope))))error('Inconsistent decision.');
  bytes64(receipt.signature,64);
}
export async function verifyReceipt(receipt,identity) {
  // Authentic simulated statement only; never attests an actual send/spend/transfer.
  try{validateReceipt(receipt);return await verifyRecord(receipt,identity);}catch{return false;}
}
export async function simulateAction(identity,action,grants=[],revocations=[]) {
  const a=actionFields(action,true),pub=await verifiedPublic(identity),at=Date.now();
  let decision=deny(SCOPES.includes(a.scope)?'no-grant':'unsupported-scope');
  if(!Array.isArray(grants))decision=deny('invalid-grant');
  else if(SCOPES.includes(a.scope)){
    // Check candidate grants; a mismatched grant cannot confer authority.
    let chosen=null;
    for(const grant of grants){
      const result=await evaluateGrant(grant,pub,a,revocations,at);
      if(result.allowed){chosen=result;break;}
      if(!chosen||(['revoked','expired','invalid-revocation-state','grant-not-yet-valid'].includes(result.reason)&&!['revoked','expired','invalid-revocation-state','grant-not-yet-valid'].includes(chosen.reason)))chosen=result;
    }
    if(chosen)decision=chosen;
  }
  return signRecord(identity,{kind:RECEIPT,id:randomId(),owner:identity.id,...a,at,...decision,simulated:true});
}
