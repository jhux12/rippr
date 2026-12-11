import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {memoryDatabase} from './helpers/memory-database.mjs';
import {scopedDatabase} from '../functions/runtime-mode.js';
import {initialLiveWallet} from '../functions/wallet-ledger.js';
import {OWNER_PHONE,defaultPack} from '../functions/catalog-model.js';
import {accountService} from '../functions/service.js';
import {adminMembers} from '../functions/admin-members.js';
const owner='owner',claims={sub:owner,phone_number:OWNER_PHONE};
function setup(){const root=memoryDatabase([['liveAccounts/collector',{...initialLiveWallet(),displayName:'Collector',handle:'collector',sparkUnits:50,packsOpened:0,cardsCollected:0,grailsFound:0}],['packContents/basic',{...defaultPack('basic'),enabled:true,version:1}]]),db=scopedDatabase(root,'live');return{root,db,run:accountService(db),read:path=>root.runTransaction(tx=>tx.get(root.doc(path)))}}
const request=(patch={})=>({action:'adminGrantMember',accountUid:owner,customerUid:'collector',operationId:randomUUID(),kind:'credit',amountCents:1000,note:'Customer service goodwill grant',...patch});
test('member credit uses promotional ledger, audit and replay without earning purchase rewards',async()=>{
 const f=setup(),input=request(),result=await f.run(owner,input,claims);
 assert.equal(result.balanceCents,1000);assert.deepEqual(await f.run(owner,input,claims),result);
 const wallet=(await f.read('liveAccounts/collector')).data();assert.equal(wallet.creditBuckets.promotionalCents,1000);assert.equal(wallet.creditBuckets.purchasedCents,0);assert.equal(wallet.sparkUnits,50);assert.equal(wallet.firstVerifiedDepositAtMs,undefined);assert.equal(wallet.referralPurchasedSpendCents,undefined);
 assert.equal((await f.read('livePaymentAuditByAccount/collector/entries/'+input.operationId)).data().actor,owner);
 assert.equal((await f.read('testAccounts/collector')).exists,false);
 await assert.rejects(f.run(owner,{...input,amountCents:2000},claims),error=>error.code==='already-exists');
});
test('pack grants add unopened packs once and the normal opening consumes them',async()=>{
 const f=setup(),input=request({kind:'packs',packId:'basic',quantity:2});await f.run(owner,input,claims);await f.run(owner,input,claims);
 let packs=await f.root.collection('liveAccounts/collector/packs').get();assert.equal(packs.size,2);assert.equal(packs.docs[0].data().testItem,false);
 const opened=await f.run('collector',{action:'openInventoryPack',operationId:randomUUID(),packId:'basic',quantity:1,expectedVersion:1,inventoryPackId:input.operationId+'-0'},{});
 assert.equal(opened.cards.length,1);assert.equal((await f.read('liveAccounts/collector')).data().balanceCents,0);
});
test('grants reject forged owners, bad targets, bad amounts, unavailable packs, holds and closure',async()=>{
 const f=setup();for(const token of [{},{sub:'other',phone_number:OWNER_PHONE}])await assert.rejects(f.run(owner,request(),token),e=>e.code==='permission-denied');
 for(const patch of [{amountCents:0},{amountCents:100001},{amountCents:1.1},{customerUid:'../bad'},{quantity:11,kind:'packs',packId:'basic'},{kind:'packs',packId:'claw',quantity:1}])await assert.rejects(f.run(owner,request(patch),claims),e=>e.code==='invalid-argument');
 await assert.rejects(f.run(owner,request({kind:'packs',packId:'mythic',quantity:1}),claims),e=>e.code==='failed-precondition');
 await f.root.runTransaction(tx=>tx.update(f.root.doc('liveAccounts/collector'),{paymentHold:true}));await assert.rejects(f.run(owner,request(),claims),e=>e.code==='failed-precondition');
});
test('member browsing paginates by UID without exposing arbitrary account records to users',async()=>{
 const f=setup();const result=await f.run(owner,{action:'adminMembers'},claims);assert.equal(result.members[0].uid,'collector');
 await assert.rejects(f.run('collector',{action:'adminMembers'},{}),e=>e.code==='permission-denied');
 const member=await adminMembers(f.db,owner,{action:'adminFindMember',kind:'phone',value:'+12025550123'},claims,{lookup:async()=>({uid:'collector'})});assert.equal(member.member.uid,'collector');
});
