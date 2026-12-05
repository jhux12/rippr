import test from 'node:test';
import assert from 'node:assert/strict';
import {createClawAccount} from '../src/claw-account.js';

const clone=value=>JSON.parse(JSON.stringify(value));
const validCatalog=()=>({enabled:true,priceCents:650,savedPriceCents:650,version:7,source:'firebase',items:[
 {id:'catalog-card',name:'Configured card',image:'assets/claw/solar-flare.svg',rarity:'Common',valueCents:100,chanceBps:10000,grail:false}
]});
const validCard=()=>({id:'11111111-1111-4111-8111-111111111111-0',catalogItemId:'catalog-card',name:'Actual server card',image:'assets/claw/wild-bloom.svg',rarity:'Legendary',valueCents:4200,grail:true,packId:'claw',status:'available'});
const account=uid=>({ready:true,accountReady:true,accountError:null,user:{uid},mode:'live',livePurchasesEnabled:true,wallet:{balanceCents:10000,currency:'USD'}});
const memory=()=>{const map=new Map();return{map,getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)}};
function fixture(){
 let current=account('alice'),pack=validCatalog(),sequence=0;
 const storage=memory(),calls=[],client={loadPackContents:async id=>{assert.equal(id,'claw');return clone(pack)},accountAction:async(action,data,operationId)=>{calls.push({action,data:clone(data),operationId});return{cards:[validCard()],balanceCents:9350,totalCents:650}}};
 const options={client,getAccount:()=>current,storage,newId:()=>('11111111-1111-4111-8111-'+String(++sequence).padStart(12,'0')),refresh:async()=>{},onChange:()=>{}};
 const controller=createClawAccount(options);
 return{controller,options,client,storage,calls,get current(){return current},set current(next){current=next},get pack(){return pack},set pack(next){pack=next}};
}
async function initialized(f){await f.controller.sync();await f.controller.load();return f}
async function attempt(fn){try{return await fn()}catch{return undefined}}

test('claw purchase requires its saved enabled price and card pool',async()=>{
 for(const change of [{enabled:false},{priceCents:null,savedPriceCents:null},{items:[]}]){
  const f=fixture();f.pack={...f.pack,...change};await initialized(f);await attempt(()=>f.controller.purchase());
  assert.equal(f.calls.length,0,'An unavailable configuration never reaches the debit service');
  assert.equal(f.controller.getState().card,null);
 }
 const f=await initialized(fixture());assert.equal(f.controller.getState().catalog.priceCents,650);
 await f.controller.purchase();assert.equal(f.calls.length,1);
 assert.deepEqual(f.calls[0].data,{packId:'claw',quantity:1,expectedPriceCents:650,expectedVersion:7,accountUid:'alice'});
 assert(f.calls[0].operationId);assert.equal(f.controller.getState().card.name,'Actual server card');
 assert.equal(f.controller.getState().card.rarity,'Legendary','The server result supplies the prize, not physical capsule rarity');
});

test('unknown purchase survives reload and resumes the same authorized operation after a catalog change',async()=>{
 const f=fixture(),result={cards:[validCard()],balanceCents:9350,totalCents:650};
 let receipt=null;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(!receipt){receipt={operationId,result};throw Object.assign(new Error('Connection lost after commit'),{code:'functions/unavailable'})}
  assert.equal(operationId,receipt.operationId);return clone(receipt.result);
 };
 await initialized(f);await attempt(()=>f.controller.purchase());
 assert(f.controller.getState().uncertain);assert(f.controller.getState().intent);
 assert.equal(f.calls.length,1);
 const key='rippr:claw:opening:v1:live:alice',record=JSON.parse(f.storage.getItem(key));assert(record,'Persist operation identity before sending the purchase');
 assert(!record.card&&!record.cards&&!record.result,'Browser persistence never becomes prize authority');
 f.pack={...f.pack,version:8,priceCents:900,savedPriceCents:900};
 const resumed=createClawAccount(f.options);await resumed.sync();await resumed.load();
 assert.equal(f.calls.length,1,'Page initialization does not silently charge or replay a purchase');
 await resumed.purchase({resume:true});
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].operationId,f.calls[0].operationId);assert.deepEqual(f.calls[1].data,f.calls[0].data,'Retry freezes the price/version approved by the original click');
 assert.equal(resumed.getState().card.name,'Actual server card');
});

test('simultaneous Drop requests cannot start a second purchase',async()=>{
 const f=fixture();let release;
 f.client.accountAction=(action,data,operationId)=>{f.calls.push({action,data:clone(data),operationId});return new Promise(resolve=>{release=()=>resolve({cards:[validCard()],balanceCents:9350,totalCents:650})})};
 await initialized(f);const first=f.controller.purchase();await Promise.resolve();const second=attempt(()=>f.controller.purchase());await Promise.resolve();
 assert.equal(f.calls.length,1);assert(f.controller.getState().busy);release();await first;await second;
 assert.equal(f.calls.length,1);assert.equal(f.controller.getState().card.id,validCard().id);
});

test('a result from the previous account cannot appear after auth changes',async()=>{
 const f=fixture();let release;
 f.client.accountAction=(action,data,operationId)=>{f.calls.push({action,data:clone(data),operationId});return new Promise(resolve=>{release=()=>resolve({cards:[validCard()],balanceCents:9350,totalCents:650})})};
 await initialized(f);const request=f.controller.purchase();await Promise.resolve();assert(release);
 f.current=account('bob');await f.controller.sync();release();await attempt(()=>request);
 assert.equal(f.controller.getState().uid,'bob');assert.equal(f.controller.getState().card,null,'A stale server response stays in its original account');
 assert.equal(f.calls[0].data.accountUid,'alice');
});

test('a sale retries the same operation and item after an unknown committed outcome',async()=>{
 const f=await initialized(fixture());await f.controller.purchase();
 let sale=null;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  assert.equal(action,'sell');assert.deepEqual(data.itemIds,[validCard().id]);
  if(!sale){sale={operationId,result:{soldCents:4200,count:1,balanceCents:13550}};throw Object.assign(new Error('Connection lost after sell'),{code:'functions/unavailable'})}
  assert.equal(operationId,sale.operationId);return clone(sale.result);
 };
 await attempt(()=>f.controller.sell());assert(f.controller.getState().saleUncertain);
 await f.controller.sell();
 const sales=f.calls.filter(call=>call.action==='sell');assert.equal(sales.length,2);assert.equal(sales[0].operationId,sales[1].operationId);assert.deepEqual(sales[0].data,sales[1].data);
 assert(!f.controller.getState().saleUncertain);
});

test('a reloaded unknown sale can verify its receipt after inventory already shows sold',async()=>{
 const f=fixture(),card=validCard();let purchaseId,saleId,firstSale=true;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(action==='purchase'){purchaseId??=operationId;assert.equal(operationId,purchaseId);return{cards:[card],totalCents:650,balanceCents:9350}}
  assert.equal(action,'sell');saleId??=operationId;assert.equal(operationId,saleId);
  if(firstSale){firstSale=false;throw Object.assign(new Error('Committed sale response lost'),{code:'functions/unavailable'})}
  return{count:1,soldCents:4200,balanceCents:13550};
 };
 await initialized(f);await f.controller.purchase();await attempt(()=>f.controller.sell());
 f.current.items=[{...card,status:'sold'}];
 const resumed=createClawAccount(f.options);await resumed.sync();await resumed.load();await resumed.purchase({resume:true});
 assert(resumed.getState().saleUncertain,'The previous sale identity is retained for verification');
 await resumed.sell();
 assert.equal(resumed.getState().resolution,'sold');assert(!resumed.getState().saleUncertain);
 assert.equal(f.calls.filter(call=>call.action==='sell').length,2);
 assert.equal(resumed.finish(),true,'A verified sale no longer blocks finishing the play');
});

test('storage failure prevents a purchase before a debit can be sent',async()=>{
 const f=fixture();f.options.storage={getItem:()=>null,setItem:()=>{throw Error('Storage disabled')},removeItem:()=>{}};
 const controller=createClawAccount(f.options);await controller.sync();await controller.load();await attempt(()=>controller.purchase());
 assert.equal(f.calls.length,0);assert.equal(controller.getState().card,null);
});

test('a malformed award retains the original uncertain operation instead of inventing a prize',async()=>{
 const f=fixture();let count=0;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  return{cards:[{...validCard(),image:count++===0?'javascript:alert(1)':'assets/claw/wild-bloom.svg'}],totalCents:650,balanceCents:9350};
 };
 await initialized(f);await attempt(()=>f.controller.purchase());assert(f.controller.getState().uncertain);assert.equal(f.controller.getState().card,null);
 await f.controller.purchase({resume:true});
 assert.equal(f.calls[0].operationId,f.calls[1].operationId);assert.equal(f.controller.getState().card.name,'Actual server card');
});

test('a transport failure without an SDK code retains the original purchase identity',async()=>{
 const f=fixture();let responseLost=true;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(responseLost){responseLost=false;throw new Error('The response stream disconnected after commit')}
  return{cards:[validCard()],totalCents:650,balanceCents:9350};
 };
 await initialized(f);await attempt(()=>f.controller.purchase());
 assert(f.controller.getState().uncertain,'An unclassified transport failure is not proof that the debit was rejected');
 const intent=f.controller.getState().intent;assert(intent);
 await f.controller.purchase({resume:true});
 assert.equal(f.calls[1].operationId,intent.operationId);
 assert.deepEqual(f.calls[1].data,f.calls[0].data);
});

test('a transport failure without an SDK code retains the original sale identity',async()=>{
 const f=await initialized(fixture());await f.controller.purchase();let responseLost=true;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(responseLost){responseLost=false;throw new Error('The sale response stream disconnected after commit')}
  return{count:1,soldCents:4200,balanceCents:13550};
 };
 await attempt(()=>f.controller.sell());assert(f.controller.getState().saleUncertain);
 const intent=f.controller.getState().intent;assert(intent.saleOperationId);
 await f.controller.sell();
 assert.equal(f.calls.at(-1).operationId,intent.saleOperationId);
});

test('a runtime-mode switch cannot reveal or reuse the previous mode purchase',async()=>{
 const f=fixture();let release;
 f.client.accountAction=(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  return new Promise(resolve=>{release=()=>resolve({cards:[validCard()],totalCents:650,balanceCents:9350})});
 };
 await initialized(f);const purchase=f.controller.purchase();await Promise.resolve();assert(release);
 const liveIntent=f.controller.getState().intent;assert(liveIntent);
 f.current={...account('alice'),mode:'test',wallet:{balanceCents:10000,currency:'TEST_USD'}};f.controller.sync();
 assert.equal(f.controller.getState().mode,'test');assert.equal(f.controller.getState().intent,null,'The test wallet does not inherit a live opening');
 release();await purchase;
 assert.equal(f.controller.getState().card,null,'A late live award is not displayed as a test result');
 f.current=account('alice');f.controller.sync();
 assert.equal(f.controller.getState().intent.operationId,liveIntent.operationId,'Returning to live restores only that mode’s original recovery identity');
 assert.equal(f.calls.length,1,'Mode changes never submit a purchase automatically');
});

test('a recovery blocked before the transaction keeps the original uncertain opening',async()=>{
 const f=fixture();let step=0;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(step++===0)throw Object.assign(new Error('Opening committed but response lost'),{code:'functions/unavailable'});
  if(step===2)throw Object.assign(new Error('Openings are currently paused'),{code:'functions/failed-precondition'});
  return{cards:[validCard()],totalCents:650,balanceCents:9350};
 };
 await initialized(f);await attempt(()=>f.controller.purchase());
 const intent=f.controller.getState().intent;assert(intent);
 await attempt(()=>f.controller.purchase({resume:true}));
 assert(f.controller.getState().uncertain,'A pause or eligibility gate does not prove the original transaction failed');
 assert.equal(f.controller.getState().intent.operationId,intent.operationId);
 assert.equal(f.controller.finish(),false,'The unresolved opening cannot be discarded for another charged play');
 await f.controller.purchase({resume:true});
 assert.equal(f.calls.length,3);assert(f.calls.every(call=>call.operationId===intent.operationId));
 assert.equal(f.controller.getState().card.id,validCard().id);
});

test('a recovery confirmed as never committed can be replaced by fresh price consent',async()=>{
 const f=fixture();let step=0;
 f.client.accountAction=async(action,data,operationId)=>{
  f.calls.push({action,data:clone(data),operationId});
  if(step++===0)throw Object.assign(new Error('Request outcome unknown'),{code:'functions/unavailable'});
  if(step===2)throw Object.assign(new Error('The price changed before this opening committed'),{code:'functions/failed-precondition',details:{noOpeningCommitted:true}});
  return{cards:[validCard()],totalCents:900,balanceCents:9100};
 };
 await initialized(f);await attempt(()=>f.controller.purchase());
 const original=f.controller.getState().intent;assert(original);
 f.pack={...f.pack,version:8,priceCents:900,savedPriceCents:900};await f.controller.load();
 await attempt(()=>f.controller.purchase({resume:true}));
 assert.equal(f.controller.getState().intent,null,'An authoritative no-commit marker releases the old request');
 assert.equal(f.controller.getState().uncertain,false);
 assert.equal(f.calls.length,2,'Recovery does not automatically submit at a new price');
 assert.equal(f.calls[1].operationId,original.operationId);assert.equal(f.calls[1].data.expectedPriceCents,650);
 await f.controller.purchase();
 assert.notEqual(f.calls[2].operationId,original.operationId,'The updated price requires a fresh authorized opening');
 assert.equal(f.calls[2].data.expectedPriceCents,900);assert.equal(f.calls[2].data.expectedVersion,8);
 assert.equal(f.controller.getState().card.id,validCard().id);
});
