import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retryableReady} from '../src/retryable-ready.js';
import {accountErrors} from '../functions/account-errors.js';
import {HttpsError} from '../functions/node_modules/firebase-functions/lib/esm/v2/providers/https.mjs';

test('failed initialization can recover on next attempt and success is cached',async()=>{
 let calls=0;
 const ready=retryableReady(async()=>{if(++calls===1)throw Error('offline');return 'live'});
 await assert.rejects(async()=>await ready,/offline/);
 assert.equal(await ready,'live');assert.equal(await ready,'live');assert.equal(calls,2);
});
test('concurrent readiness shares one initialization',async()=>{
 let calls=0,complete;
 const ready=retryableReady(()=>{calls++;return new Promise(resolve=>complete=resolve)});
 const a=Promise.resolve(ready),b=Promise.resolve(ready);
 await new Promise(resolve=>setImmediate(resolve));complete('live');
 assert.deepEqual(await Promise.all([a,b]),['live','live']);assert.equal(calls,1);
});
test('server failures have safe searchable references and preserve domain rejections',async()=>{
 const logs=[];let result;
 await assert.rejects(accountErrors(async()=>{throw Object.assign(Error('private customer payload'),{code:9})},(...args)=>logs.push(args)),error=>{result=error;return error.code==='internal'&&/^acct-[a-f0-9-]{36}$/.test(error.details.reference)});
 assert.equal(logs[0][1].reference,result.details.reference);assert.equal(logs[0][1].code,9);
 assert(!JSON.stringify(logs).includes('private customer'));
 const expected=new HttpsError('failed-precondition','Check your account.');
 await assert.rejects(accountErrors(async()=>{throw expected}),error=>error===expected);
 assert.equal(await accountErrors(async()=>42),42);
});

test('a failed readiness check preserves an existing opening retry receipt',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {runInNewContext}=await import('node:vm');
 const ids=[],storage=new Map();
 const window={RipprFirebase:{observe(){},async accountAction(action,data,id){ids.push(id);throw {code:'account/runtime-unavailable'}}},addEventListener(){}};
 runInNewContext(await readFile(new URL('../account-state.js',import.meta.url),'utf8'),{
  window,document:{dispatchEvent(){}},CustomEvent:class{},setInterval(){},crypto:{randomUUID:()=> 'existing-opening-receipt'},
  sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}
 });
 window.RIPPR_ACCOUNT.user={uid:'collector'};window.RIPPR_ACCOUNT.mode='live';
 for(let i=0;i<2;i++)await assert.rejects(window.RipprAccount.act('purchase',{packId:'basic'}));
 assert.deepEqual(ids,['existing-opening-receipt','existing-opening-receipt']);assert.equal(storage.size,1);
 assert.match(window.RipprAccount.errorMessage({code:'account/runtime-unavailable'}),/no new account request/);
});
