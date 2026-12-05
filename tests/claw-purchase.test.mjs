import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {accountService} from '../functions/service.js';
import {scopedDatabase} from '../functions/runtime-mode.js';
import {initialLiveWallet,postCredits} from '../functions/wallet-ledger.js';
import {memoryDatabase} from './helpers/memory-database.mjs';

const atMs=Date.UTC(2026,11,5,12);
const card={id:'claw-catalog-card',name:'Configured Claw Card',image:'https://assets.tcgdex.net/en/sv/sv03/223/high.webp',rarity:'Legendary',valueCents:3250,chanceBps:10000,grail:true,grading:{company:'PSA',grade:'10'}};
const catalog=(patch={})=>({items:[{...card}],enabled:true,priceCents:250,version:1,...patch});
const hasCode=code=>error=>error.code===code;
const read=(db,path)=>db.runTransaction(async tx=>(await tx.get(db.doc(path))).data());
async function fixture({mode='test',balance=1000,pack=catalog(),root=memoryDatabase()}={}){
 const uid='claw-'+randomUUID(),db=scopedDatabase(root,mode),run=accountService(db,{mode,now:()=>atMs});
 await root.runTransaction(tx=>{if(pack)tx.set(root.doc('packContents/claw'),pack)});
 const call=(action,data={},operationId=randomUUID())=>run(uid,{action,operationId,...data});
 if(mode==='test'){await call('snapshot');if(balance)await call('topup',{amountCents:balance})}
 else{
  const target=db.doc('testAccounts/'+uid),wallet={...initialLiveWallet(),packsOpened:0,cardsCollected:0,grailsFound:0};
  await db.runTransaction(tx=>{const funded=postCredits(tx,target,wallet,{id:randomUUID(),kind:'fixture-funding',moves:[{bucket:'purchasedCents',cents:balance}],atMs});tx.create(target,{...wallet,...funded})});
 }
 const buy=(data={},operationId=randomUUID(),service=run)=>service(uid,{action:'purchase',packId:'claw',quantity:1,expectedVersion:1,expectedPriceCents:250,...data,operationId});
 return{root,db,uid,run,call,buy,snapshot:()=>call('snapshot'),items:()=>db.collection('testAccounts/'+uid+'/items').get(),feed:()=>db.collection('testRecentPulls').get()};
}

test('one claw play uses the saved server pool and price, then saves inventory before the reveal',async()=>{
 const f=await fixture(),id=randomUUID();
 const result=await f.buy({card:{id:'forged',rarity:'Common',valueCents:999999},rarity:'Common',capsuleId:'practice-0',valueCents:1},id);
 assert.equal(result.totalCents,250);assert.equal(result.balanceCents,750);assert.equal(result.cards.length,1);
 assert.equal(result.cards[0].id,id+'-0');assert.equal(result.cards[0].catalogItemId,card.id);
 assert.equal(result.cards[0].name,card.name);assert.equal(result.cards[0].rarity,'Legendary');assert.equal(result.cards[0].valueCents,3250);assert.equal(result.cards[0].chanceBps,undefined);
 const saved=await f.snapshot();assert.equal(saved.items.length,1);assert.equal(saved.items[0].status,'available');assert.equal(saved.items[0].packId,'claw');assert(saved.items[0].testItem);
 assert.equal(saved.account.balanceCents,750);assert.equal(saved.account.packsOpened,1);assert.equal(saved.account.cardsCollected,1);
 assert.equal(saved.activity.filter(entry=>entry.type==='purchase').length,1);assert.equal(saved.activity.find(entry=>entry.type==='purchase').label,'Played The Claw');
 const recent=await f.feed();assert.equal(recent.size,1);assert.equal(recent.docs[0].data().packId,'claw');assert.equal(recent.docs[0].data().name,card.name);
 assert.equal(recent.docs[0].data().ownerUid,undefined);
});

test('claw accepts exactly one play and rejects stale, missing, disabled and invalid configurations without charging',async()=>{
 const quantity=await fixture();
 for(const n of [0,2,3,5,6,1.5,'1'])await assert.rejects(()=>quantity.buy({quantity:n}),hasCode('invalid-argument'));
 assert.equal((await quantity.snapshot()).account.balanceCents,1000);assert.equal((await quantity.items()).size,0);
 for(const pack of [null,catalog({enabled:false}),catalog({items:[]}),catalog({priceCents:null}),catalog({items:[{...card,chanceBps:9999}]})]){
  const f=await fixture({pack});await assert.rejects(()=>f.buy(),error=>error.code==='failed-precondition'&&error.details?.noOpeningCommitted===true);
  assert.equal((await f.snapshot()).account.balanceCents,1000);assert.equal((await f.items()).size,0);assert.equal((await f.feed()).size,0);
 }
 const f=await fixture();
 for(const patch of [{expectedPriceCents:1},{expectedPriceCents:0},{expectedVersion:2}])await assert.rejects(()=>f.buy(patch),hasCode('failed-precondition'));
 assert.equal((await f.snapshot()).account.balanceCents,1000);assert.equal((await f.items()).size,0);
 const short=await fixture({balance:100});await assert.rejects(()=>short.buy(),hasCode('resource-exhausted'));assert.equal((await short.snapshot()).account.balanceCents,100);
});

test('an identical retry after a lost response or reload returns the original card and never charges again',async()=>{
 const f=await fixture(),operationId=randomUUID();
 let committed;
 await assert.rejects(async()=>{committed=await f.buy({},operationId);throw Error('Response lost after commit')},/Response lost/);
 await f.root.runTransaction(tx=>tx.set(f.root.doc('packContents/claw'),catalog({enabled:false,priceCents:900,version:2})));
 const reloaded=accountService(f.db,{now:()=>atMs});
 assert.deepEqual(await f.buy({},operationId,reloaded),committed,'A new page/service instance recovers the persisted operation');
 assert.deepEqual(await f.buy({},operationId),committed);
 assert.equal((await f.snapshot()).account.balanceCents,750);assert.equal((await f.items()).size,1);assert.equal((await f.feed()).size,1);
 await assert.rejects(()=>f.buy({expectedPriceCents:900,expectedVersion:2},operationId),hasCode('already-exists'));
 await assert.rejects(()=>f.buy({expectedPriceCents:900,expectedVersion:2}),hasCode('failed-precondition'));
});

test('concurrent repeats and competing claw plays cannot duplicate an award or overspend either ledger',async()=>{
 for(const mode of ['test','live']){
  const f=await fixture({mode,balance:500}),operationId=randomUUID();
  const results=await Promise.all([f.buy({},operationId),f.buy({},operationId)]);
  assert.deepEqual(results[0],results[1]);assert.equal((await f.items()).size,1);assert.equal((await f.snapshot()).account.balanceCents,250);assert.equal((await f.feed()).size,1);
  const short=await fixture({mode,balance:250}),attempts=await Promise.allSettled([short.buy(),short.buy()]);
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(attempts.filter(result=>result.status==='rejected'&&result.reason.code==='resource-exhausted').length,1);
  assert.equal((await short.snapshot()).account.balanceCents,0);assert.equal((await short.items()).size,1);assert.equal((await short.feed()).size,1);
 }
});

test('a failed commit leaves no claw debit, card, activity or public pull and the same request can safely retry',async()=>{
 const base=memoryDatabase();let rejectCommit=false;
 const root={...base,runTransaction:callback=>base.runTransaction(async tx=>{const value=await callback(tx);if(rejectCommit)throw Error('Claw commit failed');return value})};
 const f=await fixture({root}),id=randomUUID();rejectCommit=true;
 await assert.rejects(()=>f.buy({},id),/Claw commit failed/);rejectCommit=false;
 const saved=await f.snapshot();assert.equal(saved.account.balanceCents,1000);assert.equal(saved.activity.filter(entry=>entry.type==='purchase').length,0);
 assert.equal((await f.items()).size,0);assert.equal((await f.feed()).size,0);
 await f.buy({},id);assert.equal((await f.snapshot()).account.balanceCents,750);assert.equal((await f.items()).size,1);assert.equal((await f.feed()).size,1);
});

test('live claw credit, Spark earnings, inventory, sellback and recent pulls stay in the live namespace',async()=>{
 const root=memoryDatabase(),f=await fixture({root,mode:'live'}),operationId=randomUUID(),won=await f.buy({},operationId);
 assert.equal(won.cards[0].testItem,false);
 let saved=await f.snapshot();assert.equal(saved.account.currency,'USD');assert.equal(saved.account.creditBuckets.purchasedCents,750);assert.equal(saved.account.sparkUnits,250);
 assert.equal((await root.collection('testRecentPulls').get()).size,0);assert.equal((await root.collection('liveRecentPulls').get()).size,1);
 assert.equal((await root.collection('testAccounts/'+f.uid+'/items').get()).size,0);assert.equal((await root.collection('liveAccounts/'+f.uid+'/items').get()).size,1);
 const sold=await f.call('sell',{itemIds:[won.cards[0].id],valueCents:999999});
 assert.equal(sold.soldCents,3250);saved=await f.snapshot();assert.equal(saved.account.balanceCents,4000);assert.equal(saved.account.creditBuckets.sellbackCents,3250);assert.equal(saved.items[0].status,'sold');
 await assert.rejects(()=>f.call('sell',{itemIds:[won.cards[0].id]}),hasCode('failed-precondition'));
});

test('claw purchases retain central account hold, account identity and lifecycle protections',async()=>{
 const f=await fixture();
 await assert.rejects(()=>f.buy({accountUid:'another-account'}),hasCode('unauthenticated'));
 await f.db.runTransaction(tx=>tx.update(f.db.doc('testAccounts/'+f.uid),{paymentHold:true}));
 await assert.rejects(()=>f.buy(),hasCode('failed-precondition'));
 await f.db.runTransaction(tx=>tx.update(f.db.doc('testAccounts/'+f.uid),{paymentHold:false,closureStatus:'processing'}));
 await assert.rejects(()=>f.buy(),hasCode('failed-precondition'));
 assert.equal((await f.items()).size,0);assert.equal((await f.feed()).size,0);
});

test('an owned claw reward opens once as a single card even after new sales are disabled',async()=>{
 const f=await fixture({pack:catalog({enabled:false})}),inventoryPackId=randomUUID(),operationId=randomUUID();
 const owned=f.db.doc('testAccounts/'+f.uid+'/packs/'+inventoryPackId);
 await f.db.runTransaction(tx=>tx.create(owned,{packId:'claw',status:'available',source:'spark-spin',testItem:true}));
 const data={packId:'claw',quantity:1,expectedVersion:1,inventoryPackId};
 await assert.rejects(()=>f.call('openInventoryPack',{...data,quantity:2}),hasCode('invalid-argument'));
 assert.equal((await read(f.db,owned.path)).status,'available');
 const result=await f.call('openInventoryPack',data,operationId);
 assert.equal(result.totalCents,0);assert.equal(result.cards.length,1);assert.equal(result.cards[0].packId,'claw');
 assert.deepEqual(await f.call('openInventoryPack',data,operationId),result);
 assert.equal((await f.snapshot()).account.balanceCents,1000);assert.equal((await f.items()).size,1);
 assert.equal((await read(f.db,owned.path)).status,'opened');assert.equal((await f.feed()).size,1);
 await assert.rejects(()=>f.call('openInventoryPack',data),hasCode('failed-precondition'));
});
