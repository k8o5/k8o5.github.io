export const MINT = '3FkfFXtMDVkKJ6SAouMSK4qYFmErYxSnAUx6vP52pump';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const ASSOCIATED_TOKEN = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const CANONICAL_RPC = 'https://public-solana-mainnet.rpcnode.dev';
export const WEB3_SRC = 'https://unpkg.com/@solana/web3.js@1.87.6/lib/index.iife.min.js';
export const WEB3_SRI = 'sha384-frt8Dafwfh70NeaBS1T4CRjuekut3aQwBwRGErSdQ+htbmU6sT8P2lc07CA03Kix';
export const ENDPOINTS = ['https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com'];
export const MAX_PACKS = 24;
export const MAX_SOURCES = 8;
export const MAX_IMPORT_BYTES = 65536;
const ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function field(value,max,label) {
  if(typeof value !== 'string' || value.length > max || !value.trim() || /[\u0000-\u001f\u007f]/.test(value)) throw Error(label+' must be 1–'+max+' characters.');
  return value.trim();
}
export function normalizeSource(src) {
  if(!src || typeof src !== 'object' || Array.isArray(src)) throw Error('Invalid source.');
  const label=field(src.label,40,'Source name');
  const raw=field(src.url,320,'Source URL');
  let u; try {u=new URL(raw)} catch {throw Error('Use an absolute HTTPS URL.')}
  if(u.protocol!=='https:' || u.username || u.password || u.port || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname) || /(^|\.)(localhost|local|internal|test|invalid|onion)$/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) throw Error('Use a public HTTPS website, without credentials or custom ports.');
  if(u.href.length>320) throw Error('Source URL is too long.');
  const param=field(src.param,40,'Search parameter');
  if(!/^[a-z0-9._~-]+$/i.test(param)) throw Error('Invalid search parameter name.');
  return {label,url:u.href,param};
}
export function normalizePack(pack) {
  if(!pack || typeof pack !== 'object' || Array.isArray(pack)) throw Error('Invalid pack.');
  if(!Array.isArray(pack.sources) || pack.sources.length < 1 || pack.sources.length>MAX_SOURCES) throw Error('A pack needs 1–'+MAX_SOURCES+' sources.');
  return {name:field(pack.name,64,'Pack name'),description:field(pack.description||'My personal search collection',160,'Description'),sources:pack.sources.map(normalizeSource)};
}
export function importPack(text) {
  if(typeof text!=='string' || new TextEncoder().encode(text).length>MAX_IMPORT_BYTES) throw Error('Import exceeds 64 KiB.');
  let parsed; try {parsed=JSON.parse(text)} catch {throw Error('Invalid JSON.')}
  if(parsed.version!==1) throw Error('Unsupported or missing pack version.');
  return normalizePack(parsed.pack);
}
export function exportPack(pack) {return JSON.stringify({version:1,pack:normalizePack(pack)},null,2)}
export function searchURL(src,query) {
  const validated=normalizeSource(src);
  const u=new URL(validated.url);
  u.searchParams.set(validated.param,field(query,300,'Search query'));
  return u.href;
}
export function decodeBase58(str) {
  if(typeof str!=='string'||str.length<1||str.length>90) throw Error('Invalid base58 key.');
  let x=0n; for(const c of str){const n=ALPHABET.indexOf(c); if(n<0) throw Error('Invalid base58 key.');x=x*58n+BigInt(n)}
  const out=[]; while(x>0n){out.unshift(Number(x&255n));x>>=8n}
  for(const c of str){if(c!=='1')break;out.unshift(0)}
  return Uint8Array.from(out);
}
export function checkAddress(address) {
  if(decodeBase58(address).length!==32)throw Error('Invalid Solana wallet address.');
  return address;
}
export function toHex(bytes) {return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')}
export function toBase64(bytes) {return btoa(String.fromCharCode(...bytes))}
export async function makeProofMessage(address,origin,packJSON=null) {
  checkAddress(address);
  const now=new Date();
  const nonce=toHex(crypto.getRandomValues(new Uint8Array(24)));
  const lines=['K8O5 Search Packs - wallet ownership proof, v2','Origin: '+origin,'Network: Solana mainnet-beta','Wallet: '+address,'Mint: '+MINT,'Purpose: '+(packJSON===null?'Verify local membership only':'Attest to the exact search pack (SHA-256 below)'),'Nonce: '+nonce,'Issued: '+now.toISOString(),'Expires: '+new Date(now.getTime()+300000).toISOString(),'This signs a text message only. No transaction, transfer, approval, or fee.'];
  if(packJSON!==null)lines.push('Pack SHA-256: '+toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(packJSON)))));
  return lines.join('\n');
}
export function normalizeSignature(response,expectedMessage=null){
 const value=response?.signature??response;
 function bytes(input,max){
  if(ArrayBuffer.isView(input)){
   if(input.BYTES_PER_ELEMENT!==1||input.byteLength>max)throw Error('Wallet returned invalid byte data.');
   return Uint8Array.from(new Uint8Array(input.buffer,input.byteOffset,input.byteLength));
  }
  if(Object.prototype.toString.call(input)==='[object ArrayBuffer]'){
   if(input.byteLength>max)throw Error('Wallet returned invalid byte data.');
   return Uint8Array.from(new Uint8Array(input));
  }
  const arr=Array.isArray(input)?input:(input?.type==='Buffer'&&Array.isArray(input.data)?input.data:null);
  if(!arr||arr.length>max||arr.some(x=>!Number.isInteger(x)||x<0||x>255))throw Error('Wallet returned unsupported byte data.');
  return Uint8Array.from(arr);
 }
 const signature=bytes(value,64);if(signature.length!==64)throw Error('Wallet returned invalid signature length.');
 if(response?.signedMessage!==undefined&&expectedMessage!==null){
  const returned=bytes(response.signedMessage,expectedMessage.length);
  if(returned.length!==expectedMessage.length||returned.some((x,i)=>x!==expectedMessage[i]))throw Error('Wallet returned a different signed message.');
 }
 return signature;
}
export async function checkProof(address,message,signature) {
  const keyBytes=decodeBase58(checkAddress(address));
  if(!(signature instanceof Uint8Array)||signature.length!==64)throw Error('Wallet returned an invalid signature.');
  let key; try {key=await crypto.subtle.importKey('raw',keyBytes,{name:'Ed25519'},false,['verify'])}
  catch {throw Error('This browser does not support secure Ed25519 verification. Use an updated wallet browser.')}
  if(!await crypto.subtle.verify('Ed25519',key,signature,new TextEncoder().encode(message)))throw Error('Wallet signature did not verify.');
  return true;
}
export function parseMembership(mintInfo,accounts,address) {
  checkAddress(address);
  const mint=mintInfo?.value;
  const decimals=mint?.data?.parsed?.info?.decimals;
  if(mint?.owner!==TOKEN_2022 || mint?.executable!==false || mint?.data?.parsed?.type!=='mint' || !Number.isInteger(decimals)||decimals<0||decimals>255)throw Error('RPC did not return the expected Token-2022 mint.');
  if(!Array.isArray(accounts?.value)||!Number.isSafeInteger(accounts?.context?.slot))throw Error('Invalid RPC account response.');
  let amount=0n, frozen=0, matched=0;
  const keys=new Set();
  for(const record of accounts.value){
    const a=record?.account,i=a?.data?.parsed?.info;
    if(a?.owner!==TOKEN_2022 || a?.executable!==false || a?.data?.parsed?.type!=='account' || !i || i.owner!==address || i.mint!==MINT || i.tokenAmount?.decimals!==decimals || typeof i.tokenAmount?.amount!=='string'||!/^\d{1,20}$/.test(i.tokenAmount.amount)||BigInt(i.tokenAmount.amount)>18446744073709551615n||!['initialized','frozen'].includes(i.state) || typeof record.pubkey!=='string' || keys.has(record.pubkey))throw Error('RPC returned an unexpected or unparsed token account.');
    keys.add(record.pubkey);
    matched++;
    amount+=BigInt(i.tokenAmount.amount);
    if(i.state==='frozen')frozen++;
  }
  return {holder:amount>0n,raw:amount.toString(),decimals,matched,frozen,slot:accounts.context.slot};
}
export function balanceText(raw,decimals) {
  const s=raw.padStart(decimals+1,'0');
  if(!decimals)return s;
  return s.slice(0,-decimals)+((s.slice(-decimals).replace(/0+$/,'').length)?'.'+s.slice(-decimals).replace(/0+$/,''):'');
}
async function rpc(endpoint,method,params) {
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),8000);
  try{
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:ctl.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw Error('HTTP '+r.status);
    const d=await r.json();if(d.error||!d.result)throw Error(d.error?.message||'Missing result');
    return d.result;
  }finally{clearTimeout(timer)}
}
let web3Promise;
function loadWeb3PublicKey(){
 if(globalThis.solanaWeb3?.PublicKey)return Promise.resolve(globalThis.solanaWeb3.PublicKey);
 if(web3Promise)return web3Promise;
 if(typeof document==='undefined')return Promise.reject(Error('Solana address derivation library unavailable.'));
 web3Promise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=WEB3_SRC;script.integrity=WEB3_SRI;script.crossOrigin='anonymous';script.async=true;script.referrerPolicy='no-referrer';
  let ended=false;const finish=error=>{if(ended)return;ended=true;clearTimeout(timer);if(error){script.remove();reject(error)}else resolve(globalThis.solanaWeb3.PublicKey)};
  script.onload=()=>finish(globalThis.solanaWeb3?.PublicKey?null:Error('Solana address derivation unavailable.'));
  script.onerror=()=>finish(Error('Solana address derivation library failed to load.'));
  const timer=setTimeout(()=>finish(Error('Solana address derivation library timed out.')),8000);
  document.head.append(script);
 }).catch(error=>{web3Promise=null;throw error});
 return web3Promise;
}
export function deriveCanonicalAccount(address,PublicKey){
 checkAddress(address);
 const [ata]=PublicKey.findProgramAddressSync([new PublicKey(address).toBytes(),new PublicKey(TOKEN_2022).toBytes(),new PublicKey(MINT).toBytes()],new PublicKey(ASSOCIATED_TOKEN));
 return checkAddress(ata.toBase58());
}
export function parseCanonicalBalance(mintInfo,accountInfo,address,ata){
 checkAddress(ata);
 if(!accountInfo||!Object.hasOwn(accountInfo,'value')||!Number.isSafeInteger(accountInfo.context?.slot))throw Error('Invalid canonical token account response.');
 const result=parseMembership(mintInfo,{context:accountInfo.context,value:accountInfo.value===null?[]:[{pubkey:ata,account:accountInfo.value}]},address);
 return {...result,scope:'canonical-account',account:ata,present:accountInfo.value!==null};
}
export function parseCanonicalMembership(mintInfo,accountInfo,address,ata){
 const result=parseCanonicalBalance(mintInfo,accountInfo,address,ata);
 if(!result.holder)throw Error('Canonical token account empty or missing; other token accounts may still hold $K8O5.');
 return result;
}
// Separate public, read-only canonical-account lookup. No wallet session or proof is created.
export async function inspectCanonicalBalance(address,PublicKey=null){
 checkAddress(address);
 const Key=PublicKey||await loadWeb3PublicKey();
 const ata=deriveCanonicalAccount(address,Key);
 const opt={encoding:'jsonParsed',commitment:'finalized'};
 const [mint,account]=await Promise.all([rpc(CANONICAL_RPC,'getAccountInfo',[MINT,opt]),rpc(CANONICAL_RPC,'getAccountInfo',[ata,opt])]);
 return {...parseCanonicalBalance(mint,account,address,ata),endpoint:CANONICAL_RPC,checkedAt:Date.now()};
}
export async function getMembership(address,PublicKey=null) {
 checkAddress(address);
 const errors=[];
 try{
  const result=await inspectCanonicalBalance(address,PublicKey);
  if(!result.holder)throw Error('Canonical token account empty or missing; other token accounts may still hold $K8O5.');
  return result;
 }catch(error){errors.push(new URL(CANONICAL_RPC).hostname+': '+(error.message||'Unavailable'))}
 for(const endpoint of ENDPOINTS){
  try{
   const opt={encoding:'jsonParsed',commitment:'finalized'};
   const [mint,accounts]=await Promise.all([rpc(endpoint,'getAccountInfo',[MINT,opt]),rpc(endpoint,'getTokenAccountsByOwner',[address,{mint:MINT},opt])]);
   return {...parseMembership(mint,accounts,address),scope:'all-token-accounts',endpoint,checkedAt:Date.now()};
  }catch(e){errors.push(new URL(endpoint).hostname+': '+(e.message||'Unavailable'))}
 }
 throw Error('Balance check unavailable. '+errors.join(' / '));
}
