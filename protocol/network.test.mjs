import test from "node:test";
import assert from "node:assert/strict";
import {
  providerRegistry, localProvider, validateManifest, importManifest,
  exportManifest, rankProviders, runLocalReference, serviceIntentResource, exportServiceIntent
} from "./network.mjs";
const example=(override={})=>({
  schema:"k8o5.provider.v1",id:"demo.external",name:"Unverified demo",
  capabilities:["context.search"],endpoint:"https://provider.example.com/mcp",
  transport:"mcp",privacy:"external",pricing:"Unknown",version:"0.1.0",demo:true,...override
});
test("manifest round trip preserves deterministic canonical fields",()=>{
  const parsed=importManifest(exportManifest(localProvider));
  assert.deepEqual(parsed,localProvider);
  assert(Object.isFrozen(parsed));
  assert(Object.isFrozen(parsed.capabilities));
  assert.equal(parsed.demo,true);
  assert.equal(parsed.endpoint,null);
});
test("malformed fields, unknown credential fields and reserved ID are rejected",()=>{
  for (const x of [
    null,[],{schema:"other"},example({capabilities:[]}),example({id:"A bad/id"}),
    example({capabilities:["a","a"]}),example({pricing:" "}),example({version:"<script>"}),
    example({apiKey:"secret"}),example({id:localProvider.id}),example({demo:"yes"})
  ]) assert.equal(validateManifest(x).valid,false);
  assert.throws(()=>importManifest("{bad json"));
});
test("external endpoints require HTTPS and explicit external handling",()=>{
  for (const url of [
    "http://provider.example.com/mcp","file:///etc/passwd","javascript:alert(1)",
    "https:provider.example.com","https://name:password@provider.example.com/mcp",
    "https://provider.example.com/mcp?token=secret","https://provider.example.com/mcp#fragment",
    "https://provider.example.com/token/abc","https://provider.example.com/%74oken/abc",
    "https://192.168.1.1/mcp","https://169.254.169.254/","https://[::1]:8080/",
    "https://private.internal/mcp","https://localhost.evil.local/mcp","https://mycomputer:12345/mcp",
    "https://myhost/mcp","https://provider.example.com\\@other.example.com"
  ]) assert.equal(validateManifest(example({endpoint:url})).valid,false,url);
  assert.equal(validateManifest(example()).valid,true);
  assert.equal(validateManifest(example({privacy:"local"})).valid,false);
});
test("local loopback is explicitly labelled and no ambiguous remote/local declarations",()=>{
  assert.equal(validateManifest(example({privacy:"local",endpoint:"http://localhost:3333/mcp"})).valid,true);
  assert.equal(validateManifest(example({privacy:"local",endpoint:"http://127.0.0.1:3333/mcp"})).valid,true);
  assert.equal(validateManifest(example({privacy:"local",endpoint:"http://[::1]:3333/mcp"})).valid,true);
  assert.equal(validateManifest(example({privacy:"external",endpoint:"http://localhost:3333/mcp"})).valid,false);
  assert.equal(validateManifest(example({transport:"local",privacy:"local",endpoint:"http://localhost:3333/mcp"})).valid,false);
  assert.equal(validateManifest(example({transport:"mcp",endpoint:null})).valid,false);
});
test("free-only excludes unknown and ambiguous offers; local-first ordering is deterministic",()=>{
  const paid=example({id:"demo.paid",pricing:"€0.01 per request",cost:"paid"});
  const free=example({id:"demo.free",pricing:"Free",cost:"free"});
  const unknown=example({id:"demo.unknown",pricing:"Free trial, then charges"});
  assert.deepEqual(rankProviders([unknown,paid,free,localProvider],{capability:"context.search"}).map(p=>p.id),[localProvider.id,free.id,paid.id,unknown.id]);
  assert.deepEqual(rankProviders([unknown,paid,free,localProvider],{capability:"context.search",maxCost:"free"}).map(p=>p.id),[localProvider.id,free.id]);
  assert.deepEqual(rankProviders([unknown,paid,free,localProvider],{privacy:"local"}).map(p=>p.id),[localProvider.id]);
  assert.equal(rankProviders([free,free],{}).length,0);
  assert.equal(validateManifest(example({pricing:"Free trial",cost:"free"})).valid,false);
  assert.throws(()=>rankProviders(providerRegistry,{maxCost:"anything"}));
});
test("local reference works without network, no invented records",()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=()=>{throw new Error("unexpected network call");};
  try {
    const records=[{title:"Local LLM"},{title:"Dresden"}];
    const found=runLocalReference({capability:"context.search",records,query:"llm"});
    assert.deepEqual(found.records,[records[0]]);
    assert.equal(found.networkCalls,0);
    assert.equal(runLocalReference({capability:"context.inspect",records}).recordCount,2);
    const copy=runLocalReference({capability:"context.export",records}).records;
    assert.deepEqual(copy,records);
    assert.notEqual(copy,records);
    assert.throws(()=>runLocalReference({capability:"web.search",records}));
  } finally { globalThis.fetch=previous; }
});
test("intent hash binds provider, capability and exact summary; rejects fake/missing receipt",async()=>{
  const args={provider:localProvider,capability:"context.search",summary:"Search selected records for DDR"};
  const a=await serviceIntentResource(args);
  assert.match(a,/^intent:[0-9a-f]{64}$/);
  assert.equal(await serviceIntentResource(args),a);
  assert.notEqual(await serviceIntentResource({...args,summary:args.summary+"!"}),a);
  assert.notEqual(await serviceIntentResource({...args,provider:example()}),a);
  await assert.rejects(exportServiceIntent(args),/receipt/);
  const wrong={kind:"k8o5.receipt.v1",scope:"service.request",resource:a+"wrong",allowed:true,simulated:true};
  await assert.rejects(exportServiceIntent({...args,permissionReceipt:wrong}),/receipt/);
  await assert.rejects(exportServiceIntent({...args,permissionReceipt:{...wrong,resource:a,allowed:false}}),/receipt/);
});
test("signed service intent export is inert and excludes private key; tampering fails",async()=>{
  const {createIdentity,publicIdentity,issueGrant,simulateAction,verifyReceipt}=await import("./policy.mjs");
  const owner=await createIdentity(),publicOwner=publicIdentity(owner);
  const args={provider:example(),capability:"context.search",summary:"Search approved public records"};
  const resource=await serviceIntentResource(args);
  const action={agent:args.provider.id,scope:"service.request",resource};
  const grant=await issueGrant(owner,{...action,ttlMinutes:5});
  const receipt=await simulateAction(owner,action,[grant],[]);
  assert.equal(receipt.allowed,true);
  const previous=globalThis.fetch;
  globalThis.fetch=()=>{throw new Error("unexpected network call");};
  try {
    const raw=await exportServiceIntent({...args,permissionReceipt:receipt,identity:owner});
    const parsed=JSON.parse(raw);
    assert.deepEqual(parsed.identity,publicOwner);
    assert(!raw.includes(owner.privateJwk.d));
    assert.equal(parsed.status,"not-sent");
    assert.equal(parsed.networkCalls,0);
    assert.equal(parsed.payment,"not-requested");
    assert.equal(await verifyReceipt(parsed.permissionReceipt,parsed.identity),true);
    assert.equal(parsed.resource,resource);
    assert.deepEqual(parsed.provider,importManifest(args.provider));
    await assert.rejects(exportServiceIntent({...args,permissionReceipt:receipt,identity:await createIdentity()}),/signature|identity/);
    await assert.rejects(exportServiceIntent({...args,summary:"Changed request",permissionReceipt:receipt,identity:publicOwner}),/exact intent/);
    const forged={...receipt,signature:receipt.signature.slice(0,-1)+"!"};
    await assert.rejects(exportServiceIntent({...args,permissionReceipt:forged,identity:publicOwner}),/signature|identity/);
    const wrongAgentAction={...action,agent:"different-valid-agent"};
    const wrongAgentGrant=await issueGrant(owner,{...wrongAgentAction,ttlMinutes:5});
    const wrongAgentReceipt=await simulateAction(owner,wrongAgentAction,[wrongAgentGrant],[]);
    assert.equal(wrongAgentReceipt.allowed,true);
    assert.equal(await verifyReceipt(wrongAgentReceipt,publicOwner),true);
    await assert.rejects(exportServiceIntent({...args,permissionReceipt:wrongAgentReceipt,identity:publicOwner}),/exact intent/);
    const denied=await simulateAction(owner,action,[],[]);
    assert.equal(denied.allowed,false);
    await assert.rejects(exportServiceIntent({...args,permissionReceipt:denied,identity:publicOwner}),/receipt/);
  } finally {globalThis.fetch=previous;}
});
test("optional token settlement is a strictly inert unverified manifest advertisement",async()=>{
  const {K8O5_SOLANA_MINT}=await import("./network.mjs");
  const ad={chain:"solana",mint:K8O5_SOLANA_MINT,status:"unverified-advertisement"};
  assert.equal(Object.hasOwn(localProvider,"settlement"),false);
  assert.equal(providerRegistry.some(p=>Object.hasOwn(p,"settlement")),false);
  const rec=importManifest(example({settlement:ad}));
  assert.deepEqual(rec.settlement,ad);
  assert(Object.isFrozen(rec.settlement));
  assert.deepEqual(importManifest(exportManifest(rec)),rec);
  for(const s of [{...ad,price:1},{...ad,wallet:"recipient"},{...ad,status:"live"},{...ad,mint:"wrong"},null]) assert.equal(validateManifest(example({settlement:s})).valid,false);
  assert.equal(validateManifest({...localProvider,settlement:ad}).valid,false);
  assert.deepEqual(rankProviders([rec,localProvider],{maxCost:"free"}).map(p=>p.id),[localProvider.id]);
  assert.deepEqual(rankProviders([rec,localProvider],{}).map(p=>p.id),rankProviders([example(),localProvider],{}).map(p=>p.id));
});
