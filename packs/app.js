import {MINT,MAX_PACKS,MAX_SOURCES,MAX_IMPORT_BYTES,normalizePack,importPack,exportPack,searchURL,checkAddress,makeProofMessage,checkProof,getMembership,balanceText,toBase64} from './model.js?v=1.1.0';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!==undefined)a.textContent=text;return a};
const SOURCE=(label,url,param='q')=>({label,url,param});
const CURATED=[
 {name:'AI / Research',description:'Papers, code, technical discussions and primary documents.',sources:[SOURCE('arXiv','https://arxiv.org/search/?searchtype=all','query'),SOURCE('Google Scholar','https://scholar.google.com/scholar'),SOURCE('GitHub','https://github.com/search'),SOURCE('Hacker News','https://hn.algolia.com/')]},
 {name:'World / Context',description:'Compare reporting, reference material and public documents.',sources:[SOURCE('DuckDuckGo','https://duckduckgo.com/'),SOURCE('Google News','https://news.google.com/search'),SOURCE('Wikipedia','https://en.wikipedia.org/w/index.php','search'),SOURCE('Google Books','https://books.google.com/books')]},
 {name:'Dev / Debug',description:'Trace errors from documentation through code and community answers.',sources:[SOURCE('MDN','https://developer.mozilla.org/en-US/search'),SOURCE('GitHub','https://github.com/search?type=code'),SOURCE('Stack Overflow','https://stackoverflow.com/search'),SOURCE('npm','https://www.npmjs.com/search')]},
 {name:'Solana / Explorer',description:'Find ecosystem documentation, projects and token references.',sources:[SOURCE('Solana Docs via Google','https://www.google.com/search?as_sitesearch=solana.com'),SOURCE('GitHub','https://github.com/search'),SOURCE('Solana Ecosystem via Google','https://www.google.com/search?as_sitesearch=solana.com/ecosystem'),SOURCE('DexScreener','https://dexscreener.com/search')]}
].map(normalizePack);
const STORE='k8o5.searchpacks.v1';
let storageOK=true, own=[];
try{
 const raw=localStorage.getItem(STORE);
 if(raw!==null){const list=JSON.parse(raw);if(!Array.isArray(list))throw Error('Invalid saved list');own=list.slice(0,MAX_PACKS).flatMap(x=>{try{return [normalizePack(x)]}catch{return []}})}
}catch{storageOK=false}
let selected={type:'curated',index:0}, query='', editIndex=null;
const active=()=>selected.type==='curated'?CURATED[selected.index]:own[selected.index];
function alertText(text){$('alert').textContent=text}
function save(){
 try{localStorage.setItem(STORE,JSON.stringify(own));storageOK=true;return true}catch{storageOK=false;alertText('Storage unavailable. Export JSON to keep your changes.');return false}
}
function select(type,index){selected={type,index};draw()}
function draw(){
 const list=$('catalog');list.replaceChildren();
 for(const [type,group,title] of [['curated',CURATED,'CURATED / STARTERS'],['own',own,'MY PACKS / LOCAL']]){
  list.append(el('div','catalog-heading',title));
  if(!group.length){list.append(el('p','fineprint','No saved packs yet. Create or import one.'));continue}
  group.forEach((pack,index)=>{
   const btn=el('button','pack-row');btn.type='button';btn.setAttribute('aria-pressed',String(selected.type===type&&selected.index===index));
   btn.append(el('strong','',pack.name),el('small','',pack.sources.length+' sources · '+(type==='curated'?'starter':'local')));
   btn.onclick=()=>select(type,index);list.append(btn)
  })
 }
 const pack=active();$('active-title').textContent=pack.name;$('active-desc').textContent=pack.description;$('pack-meta').textContent=(selected.type==='curated'?'STARTER':'LOCAL')+' · '+pack.sources.length;
 $('edit').textContent=selected.type==='curated'?'COPY & EDIT':'EDIT';$('remove').hidden=selected.type!=='own';
 drawSources();
}
function drawSources(){
 const list=$('source-list');list.replaceChildren();
 for(const src of active().sources){
  const row=el('div','source-line'),label=el('div','source-info');
  label.append(el('strong','',src.label),el('small','',new URL(src.url).hostname));row.append(label);
  if(query){const a=el('a','button source-link','OPEN ↗');a.href=searchURL(src,query);a.target='_blank';a.rel='noopener noreferrer';row.append(a)}else row.append(el('span','inactive','ENTER QUERY'));
  list.append(row)
 }
}
$('search-form').onsubmit=e=>{
 e.preventDefault();const next=$('query').value.trim();
 try{if(!next)throw Error('Enter a search query.');searchURL(active().sources[0],next);query=next;drawSources();alertText(active().sources.length+' links ready · '+active().name)}
 catch(err){alertText(err.message)}
};
function addRow(src={label:'',url:'',param:'q'}){
 const list=$('source-editor');if(list.children.length>=MAX_SOURCES)return;
 const box=el('div','source-fields');
 box.append(el('div','source-order','SOURCE '+(list.children.length+1)));
 for(const [key,title,kind,max,full] of [['label','Name','text',40,false],['param','Query parameter','text',40,false],['url','Public HTTPS URL','url',320,true]]){
  const label=el('label',full?'full':'',title),i=el('input');i.type=kind;i.dataset.key=key;i.value=src[key]||'';i.required=true;i.maxLength=max;label.append(i);box.append(label)
 }
 const remove=el('button','secondary danger','Remove source');remove.type='button';remove.onclick=()=>{if(list.children.length>1){box.remove();renumber()}else $('editor-error').textContent='At least one source is required.'};box.append(remove);list.append(box);renumber()
}
function renumber(){
 [...$('source-editor').children].forEach((row,i)=>row.querySelector('.source-order').textContent='SOURCE '+(i+1));
 $('add-source').disabled=$('source-editor').children.length>=MAX_SOURCES;
}
function openEditor(copy){
 if(editIndex===null&&own.length>=MAX_PACKS){alertText('Local limit reached: export and remove a pack first.');return}
 $('editor-title').textContent=editIndex===null?'BUILD PACK':'EDIT PACK';
 $('pack-name').value=copy?.name||'';$('pack-desc').value=copy?.description||'';$('source-editor').replaceChildren();$('editor-error').textContent='';
 for(const s of copy?.sources||[{label:'',url:'',param:'q'}])addRow(s);
 $('editor').showModal();$('pack-name').focus()
}
$('new').onclick=()=>{editIndex=null;openEditor(null)};
$('edit').onclick=()=>{editIndex=selected.type==='own'?selected.index:null;openEditor(active())};
$('editor-close').onclick=()=>$('editor').close();
$('add-source').onclick=()=>addRow();
$('editor-form').onsubmit=e=>{
 e.preventDefault();try{
  const sources=[...$('source-editor').children].map(row=>Object.fromEntries([...row.querySelectorAll('input[data-key]')].map(i=>[i.dataset.key,i.value])));
  const pack=normalizePack({name:$('pack-name').value,description:$('pack-desc').value,sources});
  if(editIndex!==null){own[editIndex]=pack;selected={type:'own',index:editIndex}}else{if(own.length>=MAX_PACKS)throw Error('Local pack limit reached.');own.push(pack);selected={type:'own',index:own.length-1}}
  const saved=save();$('editor').close();draw();if(saved)alertText('Pack saved in this browser.');
 }catch(err){$('editor-error').textContent=err.message}
};
$('remove').onclick=()=>{
 if(selected.type!=='own')return;
 if(!confirm('Delete this local pack? Export it first if you need a backup.'))return;
 own.splice(selected.index,1);selected={type:'curated',index:0};save();draw()
};
$('export').onclick=()=>{
 const json=exportPack(active()),url=URL.createObjectURL(new Blob([json],{type:'application/json'})),a=el('a');
 a.href=url;a.download='k8o5-'+active().name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.json';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
 alertText('Exported the selected pack as JSON.')
};
$('import-button').onclick=()=>$('import-file').click();
$('import-file').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  if(own.length>=MAX_PACKS)throw Error('Local pack limit reached.');
  if(file.size>MAX_IMPORT_BYTES)throw Error('File exceeds 64 KiB.');
  const pack=importPack(await file.text());own.push(pack);selected={type:'own',index:own.length-1};const saved=save();draw();if(saved)alertText('Imported pack saved locally.')
 }catch(err){alertText('Import failed: '+err.message)}
};

$('mint').textContent=MINT;
let providers=[],provider=null,address=null,membership=null,expires=0,sequence=0,expiryTimer=null,busy=false,proofVerified=false,balanceUnavailable=false,retryAfter=0,retryTimer=null;
const observedWallets=new WeakSet();
function providerList(){
 const options=[['Phantom',window.phantom?.solana],['Solflare',window.solflare],['Backpack',window.backpack?.solana||window.backpack],['Injected Solana wallet',window.solana]];
 const seen=new Set();return options.filter(([,p])=>p&&typeof p.connect==='function'&&typeof p.signMessage==='function'&&!seen.has(p)&&seen.add(p));
}
function syncProviders(){
 providers=providerList();const s=$('wallet');s.replaceChildren();
 if(!providers.length){const o=el('option','','No wallet detected');o.value='';s.append(o);s.disabled=true;$('connect').disabled=false;return}
 providers.forEach(([label],i)=>{const o=el('option','',label);o.value=String(i);s.append(o)});s.disabled=busy;
}
function sessionValid(){return !!(proofVerified&&provider&&address&&Date.now()<expires)}
function updateDraftControl(){
 const valid=sessionValid(),manual=balanceUnavailable&&!membership?.holder;
 $('submit-section').hidden=!(valid&&(membership?.holder||manual));
 $('submission-heading').textContent=manual?'Manual membership review':'Submit a pack for review';
 $('submission-mode').textContent=manual?'Wallet ownership verified; token balance unavailable. A signed submission can be reviewed manually, but no holder badge or acceptance is granted.':'Your positive balance was checked locally. A public submission is still reviewed by maintainers.';
 $('prepare').disabled=busy||!valid||!(membership?.holder||manual)||(manual&&!$('include-proof').checked);
 $('prepare').textContent=manual?'PREPARE SIGNED REVIEW DRAFT ↗':'PREPARE DRAFT ↗';
}
function renderMembership(message,badge='GUEST'){
 $('member-badge').textContent=badge;$('wallet-status').textContent=message;
 updateDraftControl();
 $('retry-balance').hidden=!(sessionValid()&&balanceUnavailable);
 $('retry-balance').disabled=busy||Date.now()<retryAfter;
 $('disconnect').hidden=!(address||membership||busy);$('connect').disabled=busy;$('wallet').disabled=busy||!providers.length;
}
function resetSession(message='No wallet connected.'){
 sequence++;clearTimeout(expiryTimer);clearTimeout(retryTimer);membership=null;address=null;provider=null;expires=0;busy=false;proofVerified=false;balanceUnavailable=false;retryAfter=0;
 $('include-proof').checked=false;renderMembership(message);
}
function getAddress(p,response){const key=response?.publicKey||p.publicKey;return checkAddress(key?.toBase58?.()||key?.toString?.()||'')}
function sameAccount(p,a){return provider===p&&address===a&&getAddress(p)===a}
async function sign(p,a,message){
 const before=Date.now();const response=await p.signMessage(new TextEncoder().encode(message),'utf8');
 if(Date.now()-before>300000)throw Error('Proof expired. Try again.');
 const key=response?.publicKey;
 if(key&&(key.toBase58?.()||key.toString?.())!==a)throw Error('Wallet account changed.');
 const sig=response?.signature??response;
 if(!(sig instanceof Uint8Array)&&!ArrayBuffer.isView(sig))throw Error('Wallet returned an unsupported signature format.');
 const bytes=new Uint8Array(sig.buffer,sig.byteOffset,sig.byteLength);
 await checkProof(a,message,bytes);
 return bytes;
}
function observeWallet(p){
 if(typeof p.on!=='function'||observedWallets.has(p))return;
 observedWallets.add(p);
 for(const event of ['accountChanged','disconnect'])p.on(event,()=>{if(provider===p)resetSession('Wallet session ended or account changed. Verify again.')});
}
function showBalance(result,a){
 membership=result;balanceUnavailable=false;busy=false;retryAfter=0;
 const amount=balanceText(result.raw,result.decimals);const canonical=result.scope==='canonical-account';
 renderMembership((result.holder?(canonical?'Wallet signature verified; positive holding observed in canonical Token-2022 account.':'Wallet signature and holding verified locally.'):'Wallet signature verified; no $K8O5 balance found.')+'\n'+a+'\n'+(canonical?'Canonical account balance (not total): ':'Total balance: ')+amount+' $K8O5\nFinalized slot: '+result.slot+(result.frozen?' · Frozen accounts: '+result.frozen:'')+'\nChecked: '+new Date(result.checkedAt).toLocaleTimeString(),result.holder?(canonical?'HOLDER / ATA':'HOLDER / LOCAL'):'NO HOLDING');
}
function showUnavailable(error){
 membership=null;balanceUnavailable=true;busy=false;retryAfter=Date.now()+15000;
 renderMembership('Wallet ownership verified. $K8O5 balance check unavailable; holding is NOT verified. Retry without signing again, or use signed manual review.\n'+(error.message||'RPC unavailable.'),'WALLET / NO BALANCE');
 clearTimeout(retryTimer);retryTimer=setTimeout(()=>{if(sessionValid()&&!busy&&balanceUnavailable)$('retry-balance').disabled=false},15000);
}
async function runBalanceCheck(p,a,nonce){
 busy=true;renderMembership('Signature verified. Checking finalized $K8O5 balance through public RPC…','CHECKING');
 try{
  const result=await getMembership(a);
  if(nonce!==sequence)return;
  if(!sameAccount(p,a)||!sessionValid())throw Error('Wallet verification expired or changed.');
  showBalance(result,a);
 }catch(e){
  if(nonce!==sequence)return;
  try {if(!sameAccount(p,a)||!sessionValid())throw Error('Wallet verification expired or changed.')}
  catch{resetSession('Wallet verification expired or changed. Verify again.');return}
  showUnavailable(e)
 }
}
$('connect').onclick=async()=>{
 if(!providers.length){syncProviders();if(!providers.length){renderMembership('No injected Solana wallet detected. Use a compatible wallet browser or extension, or continue as guest.');return}}
 const selectedProvider=providers[Number($('wallet').value)]?.[1];if(!selectedProvider)return;
 resetSession();const nonce=++sequence;provider=selectedProvider;busy=true;renderMembership('Waiting for wallet connection…','CHECKING');
 try{
  const connection=await provider.connect();
  if(nonce!==sequence)return;
  address=getAddress(provider,connection);const a=address,p=provider;observeWallet(p);
  renderMembership('Approve the one-time ownership message in your wallet. No transaction.','CHECKING');
  expires=Date.now()+300000;
  const message=await makeProofMessage(a,location.origin);
  await sign(p,a,message);
  if(nonce!==sequence)return;
  if(!sameAccount(p,a)||Date.now()>=expires)throw Error('Wallet verification expired or changed.');
  proofVerified=true;expiryTimer=setTimeout(()=>resetSession('Local verification expired. Verify again to submit.'),Math.max(1,expires-Date.now()));
  await runBalanceCheck(p,a,nonce);
 }catch(e){if(nonce===sequence)resetSession('Verification not completed. '+(e.message||'Try again.'))}
};
$('retry-balance').onclick=()=>{
 if(!sessionValid()||busy||Date.now()<retryAfter)return;
 const p=provider,a=address,nonce=sequence;
 try{if(!sameAccount(p,a))throw Error('Wallet account changed.');runBalanceCheck(p,a,nonce)}catch{resetSession('Wallet verification changed. Verify again.')}
};
$('include-proof').onchange=updateDraftControl;
$('disconnect').onclick=()=>resetSession('Local verification cleared. Wallet extension permissions are unchanged.');
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(expires&&Date.now()>=expires)resetSession('Local verification expired. Verify again.');if(!busy&&!provider)syncProviders()}});
window.addEventListener('load',()=>{if(!busy&&!provider)syncProviders()});
$('prepare').onclick=async()=>{
 if(busy||!sessionValid())return;
 const p=provider,a=address,nonce=sequence,pack=normalizePack(active()),json=exportPack(pack),attach=$('include-proof').checked;
 let manual=balanceUnavailable&&!membership?.holder;
 if(!(membership?.holder||manual)||(manual&&!attach)){updateDraftControl();return}
 let body='## Search Pack Submission\n\nPack for maintainer review. No automatic publication.\n\n';
 let fence='\x60\x60\x60';while(json.includes(fence))fence+='\x60';body+=fence+'json\n'+json+'\n'+fence+'\n';
 busy=true;renderMembership('Preparing your review draft…','CHECKING');
 try{
  if(!sameAccount(p,a))throw Error('Wallet account changed.');
  let fresh=null;
  if(!manual){
   try {fresh=await getMembership(a)}
   catch(error){
    if(nonce!==sequence)return;
    if(!sameAccount(p,a)||!sessionValid())throw Error('Wallet verification expired or changed.');
    showUnavailable(error);
    if(!attach)return;
    busy=true;manual=true;renderMembership('Balance unavailable; signed manual review requested.','WALLET / NO BALANCE');
   }
   if(nonce!==sequence)return;
   if(fresh&&!fresh.holder){showBalance(fresh,a);return}
  }
  if(!sessionValid()||!sameAccount(p,a))throw Error('Wallet verification expired or changed.');
  body+='\n## Local balance check\n\n'+(manual?'UNVERIFIED: Public RPC was unavailable. No claim of current token ownership is made. Maintainer must independently verify current holdings.':'Positive holding observed by the local client ('+(fresh.scope==='canonical-account'?'canonical account only':'all matching token accounts')+') at finalized slot '+fresh.slot+'; not independently attested.')+'\n';
  if(attach){
   const proof=await makeProofMessage(a,location.origin,json);
   const sig=await sign(p,a,proof);
   if(nonce!==sequence)return;
   if(!sameAccount(p,a)||!sessionValid())throw Error('Wallet verification expired or changed.');
   body+='\n## Signed provenance (public)\n\n'+proof+'\n\nSignature (base64): '+toBase64(sig)+'\n';
  }else body+='\nNo wallet address or signature attached. This is a local-client submission, not authoritative proof of membership.\n';
  body+='\nReviewer: validate the pack schema and each destination, independently verify any signature against the exact pack hash, check the proof issue/expiry time, and independently verify current token holdings before accepting. A static client cannot enforce submissions.\n';
  const base='https://github.com/k8o5/k8o5.github.io/issues/new',url=new URL(base);url.searchParams.set('title','Search Pack: '+pack.name);url.searchParams.set('body',body);
  $('draft').value=body;
  if(url.href.length>6500){const short=new URL(base);short.searchParams.set('title','Search Pack: '+pack.name);$('open-issue').href=short.href;$('draft-note').textContent='Draft is too large for a reliable URL. Copy the text and paste it into the new issue manually.'}
  else{$('open-issue').href=url.href;$('draft-note').textContent=attach?'The draft includes the wallet address and signature. Opening GitHub sends these in the draft URL.':'No wallet address or signature included.'}
  $('submission').showModal();
  if(fresh){membership=fresh;balanceUnavailable=false}
  renderMembership(manual?'Wallet ownership verified; balance unverified. Signed manual-review draft prepared; not posted.':'Local holder verified at finalized slot '+fresh.slot+'.\nDraft prepared; not posted.',manual?'WALLET / NO BALANCE':fresh.scope==='canonical-account'?'HOLDER / ATA':'HOLDER / LOCAL');
 }catch(e){if(nonce===sequence){if(sessionValid()){renderMembership('Draft not prepared: '+e.message,balanceUnavailable?'WALLET / NO BALANCE':membership?.holder?(membership.scope==='canonical-account'?'HOLDER / ATA':'HOLDER / LOCAL'):'NO HOLDING')}else resetSession('Draft not prepared. '+e.message)}}
 finally{if(nonce===sequence){busy=false;renderMembership($('wallet-status').textContent,balanceUnavailable?'WALLET / NO BALANCE':membership?.holder?(membership.scope==='canonical-account'?'HOLDER / ATA':'HOLDER / LOCAL'):proofVerified?'NO HOLDING':'GUEST')}}
};
$('submission-close').onclick=()=>{$('submission').close();$('draft').value='';$('open-issue').removeAttribute('href')};
$('submission').addEventListener('close',()=>{$('draft').value='';$('open-issue').removeAttribute('href')});
$('copy-draft').onclick=async()=>{try{await navigator.clipboard.writeText($('draft').value);$('draft-note').textContent='Copied. Review before posting.'}catch{$('draft').focus();$('draft').select();$('draft-note').textContent='Select and copy the draft manually.'}};
$('theme').onclick=()=>{
 const light=document.documentElement.classList.toggle('light');
 try{localStorage.setItem('k8o5.packs.theme',light?'light':'dark')}catch{}
};
try{if(localStorage.getItem('k8o5.packs.theme')==='light')document.documentElement.classList.add('light')}catch{}
draw();syncProviders();if(!storageOK)alertText('Local storage unavailable. Export JSON to keep your packs.');
