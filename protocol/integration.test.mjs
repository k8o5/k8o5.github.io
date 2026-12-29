import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVault,addRecord,validateVault,sealVault,openVault} from './core.mjs';
import {importContext,exportContext,buildHandoffPrompt} from './adapters.mjs';
import {createIdentity,publicIdentity,issueGrant,simulateAction,verifyReceipt,revokeGrant} from './policy.mjs';
import {localProvider,rankProviders,providerRegistry,runLocalReference} from './network.mjs';
const secret='Synthetic only 🧪 PRIVATE_RECORD_42';
const passphrase='correct-horse-42-synthetic-passphrase';
test('portable encrypted vault, selected context, local permission and revocation end-to-end',async()=>{
 let vault=createVault('Synthetic migration demo');
 const imported=importContext('Migration goal: keep a project independent of its model provider.','migration.md');
 assert.ok(imported.length>0);
 for(const r of imported)vault=addRecord(vault,r);
 vault=addRecord(vault,{kind:'note',title:'Private note',body:secret});
 const selected=vault.records.filter(x=>x.title!=='Private note');
 assert.equal(selected.length,imported.length);
 for(const value of [exportContext(selected,'markdown'),exportContext(selected,'json'),buildHandoffPrompt(selected)]){
   assert.ok(value.includes('Migration goal'));assert.ok(!value.includes(secret));
 }
 vault.identity=await createIdentity();const pub=publicIdentity(vault.identity);assert.ok(!JSON.stringify(pub).includes('privateJwk'));
 const agent=localProvider.id; const resource=vault.id; const action={agent,scope:'read-context',resource};
 const before=await simulateAction(vault.identity,action,vault.grants,vault.revocations);assert.equal(before.allowed,false);assert.ok(await verifyReceipt(before,pub));
 const grant=await issueGrant(vault.identity,{...action,ttlMinutes:5});vault.grants.push(grant);
 const receipt=await simulateAction(vault.identity,action,vault.grants,vault.revocations);assert.equal(receipt.allowed,true);assert.ok(await verifyReceipt(receipt,pub));vault.receipts.push(before,receipt);
 assert.equal(rankProviders(providerRegistry,{capability:'context.search',privacy:'local'}).length,1);
 const search=runLocalReference({capability:'context.search',records:selected,query:'migration'});assert.equal(search.networkCalls,0);assert.ok(search.records.length>0);assert.ok(!JSON.stringify(search).includes(secret));
 vault.revocations.push(await revokeGrant(vault.identity,grant));
 const denied=await simulateAction(vault.identity,action,vault.grants,vault.revocations);assert.equal(denied.allowed,false);assert.equal(denied.reason,'revoked');assert.ok(await verifyReceipt(denied,pub));vault.receipts.push(denied);
 vault=validateVault(vault); const envelope=await sealVault(vault,passphrase);const dumped=JSON.stringify(envelope);
 assert.ok(!dumped.includes('Migration goal'));assert.ok(!dumped.includes(secret));assert.ok(!dumped.includes('privateJwk'));assert.ok(!dumped.includes(passphrase));
 await assert.rejects(openVault(envelope,'incorrect long test passphrase'));
 const restored=await openVault(JSON.parse(dumped),passphrase);assert.deepEqual(restored,vault);
 const restoredDecision=await simulateAction(restored.identity,action,restored.grants,restored.revocations);assert.equal(restoredDecision.allowed,false);assert.equal(restoredDecision.reason,'revoked');
});
