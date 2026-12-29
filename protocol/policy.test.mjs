import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOPES, canonicalJSON, createIdentity, publicIdentity, issueGrant,
  verifyGrant, revokeGrant, verifyRevocation, evaluateGrant, simulateAction, verifyReceipt
} from './policy.mjs';

const owner=await createIdentity(), pub=publicIdentity(owner), other=await createIdentity();
const a={agent:'agent-demo',scope:'read-context',resource:'vault:note-1'};
const fresh=()=>issueGrant(owner,{...a,ttlMinutes:5});
const grant=await fresh();
const mutate=s=>s[0]==='A'?'B'+s.slice(1):'A'+s.slice(1);

test('identity generated and public projection contains no private key',()=>{
  assert.match(owner.id,/^p256:[A-Za-z0-9_-]{43}$/);
  assert.notEqual(owner.id,other.id);
  assert.deepEqual(Object.keys(pub).sort(),['id','publicJwk']);
  assert.deepEqual(Object.keys(pub.publicJwk).sort(),['crv','kty','x','y']);
  assert.equal(pub.publicJwk.crv,'P-256');
  assert.equal(owner.privateJwk.d.length,43);
});
test('canonical JSON stable across insertion order, rejects unsupported data',()=>{
  assert.equal(canonicalJSON({z:1,a:{d:2,b:[true,null,'x']}}),canonicalJSON({a:{b:[true,null,'x'],d:2},z:1}));
  assert.throws(()=>canonicalJSON({x:undefined}));
  assert.throws(()=>canonicalJSON({n:1.2}));
  assert.throws(()=>canonicalJSON(new Date()));
});
test('grant has authentic signature and exact shape',async()=>{
  assert.equal(grant.kind,'k8o5.grant.v1');
  assert.equal(grant.signature.length,86);
  assert.equal(grant.expiresAt-grant.issuedAt,300000);
  assert.equal(await verifyGrant(grant,pub),true);
  assert.equal(await verifyGrant(grant,publicIdentity(other)),false);
  assert.notEqual(grant.id,(await fresh()).id);
  assert.equal(await verifyGrant(JSON.parse(JSON.stringify(grant)),JSON.parse(JSON.stringify(pub))),true);
});
test('tampering with grant, owner, signature, TTL or schema fails',async()=>{
  for (const patch of [
    {resource:'vault:note-2'},{agent:'impostor'},{scope:'spend'},
    {expiresAt:grant.expiresAt+60000},{issuedAt:grant.issuedAt-60000},
    {owner:other.id},{signature:mutate(grant.signature)},{kind:'k8o5.receipt.v1'},
    {extra:true},{signature:'short'}
  ])assert.equal(await verifyGrant({...grant,...patch},pub),false,JSON.stringify(patch));
});
test('public verifier rejects forged identity binding and secret-bearing public JWK',async()=>{
  assert.equal(await verifyGrant(grant,{id:owner.id,publicJwk:other.publicJwk}),false);
  assert.equal(await verifyGrant(grant,{id:owner.id,publicJwk:owner.privateJwk}),false);
  await assert.rejects(issueGrant(pub,{...a,ttlMinutes:5}));
  await assert.rejects(issueGrant({...owner,privateJwk:other.privateJwk},{...a,ttlMinutes:1}));
});
test('invalid scopes, wildcard resources, injection controls and TTL rejected',async()=>{
  for(const patch of [{scope:'admin'},{agent:'*'},{resource:'vault:*'},{resource:'x\nfoo'},
    {ttlMinutes:0},{ttlMinutes:1441},{ttlMinutes:1.1},{ttlMinutes:'5'},{extra:true},{agent:''}]){
    await assert.rejects(issueGrant(owner,{...a,ttlMinutes:5,...patch}),undefined,JSON.stringify(patch));
  }
  assert.deepEqual(SCOPES,['read-context','export-context','fetch-source','send-message','spend','service.request']);
});
test('denial default, exact agent scope resource match and unsupported action',async()=>{
  const now=grant.issuedAt+100;
  const evaluate=(g,action)=>evaluateGrant(g,pub,action,[],now);
  assert.deepEqual(await evaluate(grant,a),{allowed:true,reason:'granted',grantId:grant.id});
  for(const [g,act,reason] of [
    [null,a,'no-grant'],[grant,{...a,agent:'other'},'agent-mismatch'],
    [grant,{...a,resource:a.resource+'/child'},'resource-mismatch'],
    [grant,{...a,scope:'spend'},'scope-mismatch'],[grant,{...a,scope:'root'},'unsupported-scope'],
    [grant,{...a,resource:'*'},'invalid-action'],[{...grant,signature:mutate(grant.signature)},a,'invalid-grant']
  ]){
    const r=await evaluate(g,act);assert.equal(r.allowed,false);assert.equal(r.reason,reason);
  }
});
test('expiry and not-yet-valid boundaries are denied',async()=>{
  assert.equal((await evaluateGrant(grant,pub,a,[],grant.issuedAt-1)).reason,'grant-not-yet-valid');
  assert.equal((await evaluateGrant(grant,pub,a,[],grant.issuedAt)).allowed,true);
  assert.equal((await evaluateGrant(grant,pub,a,[],grant.expiresAt-1)).allowed,true);
  assert.equal((await evaluateGrant(grant,pub,a,[],grant.expiresAt)).reason,'expired');
});
test('signed revocation persists and cannot be forged across owners',async()=>{
  const revoke=await revokeGrant(owner,grant);
  assert.equal(revoke.kind,'k8o5.revocation.v1');assert.equal(revoke.grantId,grant.id);
  assert.equal(await verifyRevocation(revoke,pub),true);
  assert.equal(await verifyRevocation(revoke,publicIdentity(other)),false);
  assert.equal(await verifyRevocation({...revoke,grantId:(await fresh()).id},pub),false);
  assert.equal(await verifyRevocation({...revoke,revokedAt:revoke.revokedAt+1},pub),false);
  await assert.rejects(revokeGrant(other,grant));
  const result=await evaluateGrant(grant,pub,a,JSON.parse(JSON.stringify([revoke])),grant.issuedAt+100);
  assert.deepEqual(result,{allowed:false,reason:'revoked',grantId:grant.id});
  assert.equal((await evaluateGrant(grant,pub,a,[{...revoke,signature:mutate(revoke.signature)}],grant.issuedAt+100)).reason,'invalid-revocation-state');
  assert.equal((await evaluateGrant(grant,pub,a,null,grant.issuedAt+100)).reason,'invalid-revocation-state');
  const second=await fresh();
  assert.equal((await evaluateGrant(second,pub,a,[revoke],second.issuedAt+100)).allowed,true);
});
test('simulation signs allowed/denied receipts; never executes external network',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw Error('Network access forbidden in policy tests')};
  try {
    const allowed=await simulateAction(owner,a,[grant],[]);
    assert.equal(allowed.allowed,true);assert.equal(allowed.simulated,true);assert.equal(allowed.grantId,grant.id);
    assert.equal(await verifyReceipt(allowed,pub),true);
    const denied=await simulateAction(owner,{...a,scope:'spend'},[grant],[]);
    assert.equal(denied.allowed,false);assert.equal(denied.reason,'scope-mismatch');
    assert.equal(await verifyReceipt(denied,pub),true);
    const empty=await simulateAction(owner,a,[],[]);
    assert.equal(empty.allowed,false);assert.equal(empty.reason,'no-grant');assert.equal(empty.grantId,null);
    assert.equal(await verifyReceipt(empty,pub),true);
    const unknown=await simulateAction(owner,{...a,scope:'admin'},[],[]);
    assert.equal(unknown.reason,'unsupported-scope');assert.equal(await verifyReceipt(unknown,pub),true);
    const spend=await issueGrant(owner,{...a,scope:'spend',ttlMinutes:1});
    const hypothetical=await simulateAction(owner,{...a,scope:'spend'},[spend],[]);
    assert.equal(hypothetical.allowed,true);assert.equal(hypothetical.simulated,true);
  } finally {globalThis.fetch=originalFetch;}
});
test('receipt tamper or type confusion fails signature check',async()=>{
  const receipt=await simulateAction(owner,a,[grant],[]);
  for(const patch of [
    {simulated:false},{allowed:false},{reason:'no-grant'},{agent:'x'},{scope:'spend'},
    {resource:'vault:note-2'},{at:receipt.at+1},{grantId:null},{owner:other.id},
    {signature:mutate(receipt.signature)},{kind:'k8o5.grant.v1'},{extra:true}
  ])assert.equal(await verifyReceipt({...receipt,...patch},pub),false,JSON.stringify(patch));
  assert.equal(await verifyReceipt(grant,pub),false);
  assert.equal(await verifyGrant(receipt,pub),false);
  assert.equal(await verifyReceipt(receipt,publicIdentity(other)),false);
});
test('matching fresh grant can authorize after another grant was revoked; local state matters',async()=>{
  const second=await fresh(),r=await revokeGrant(owner,grant);
  const revoked=await simulateAction(owner,a,[grant],[r]);
  assert.equal(revoked.allowed,false);assert.equal(revoked.reason,'revoked');
  assert.equal(await verifyReceipt(revoked,pub),true);
  const allowed=await simulateAction(owner,a,[grant,second],[r]);
  assert.equal(allowed.allowed,true);assert.equal(allowed.grantId,second.id);
});

test('service request is an exact inert intent resource scope',async()=>{
  const intent={agent:'agent-demo',scope:'service.request',resource:'intent:'+('a'.repeat(64))};
  const permission=await issueGrant(owner,{...intent,ttlMinutes:5});
  const receipt=await simulateAction(owner,intent,[permission],[]);
  assert.equal(receipt.allowed,true);assert.equal(receipt.simulated,true);
  assert.equal(await verifyReceipt(receipt,pub),true);
  const mismatch=await simulateAction(owner,{...intent,resource:'intent:'+('b'.repeat(64))},[permission],[]);
  assert.equal(mismatch.allowed,false);assert.equal(mismatch.reason,'resource-mismatch');
});
