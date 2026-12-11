import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeAccountEnvironment} from '../scripts/sync-account-environment.mjs';
import {verifyAccountEndpoints} from '../scripts/verify-account-endpoints.mjs';

test('sync preserves deployed mode while leaving unrelated secrets and settings untouched',()=>{
 const before='SITE_MODE=test\nSTRIPE_TOPUP_AUTOMATIC_TAX=false\nPRIVATE_LOCAL_VALUE=unchanged\n';
 const next=mergeAccountEnvironment(before,{SITE_MODE:'live',LIVE_PUBLIC_ACCESS:'true',EMAIL_FROM:'rippr <hello@rippr.gg>',STRIPE_LIVE_SECRET_KEY:'never-copy'});
 assert.match(next,/SITE_MODE="live"/);assert.match(next,/LIVE_PUBLIC_ACCESS="true"/);
 assert(next.includes('STRIPE_TOPUP_AUTOMATIC_TAX=false'));assert(next.includes('PRIVATE_LOCAL_VALUE=unchanged'));
 assert(!next.includes('never-copy'));assert.match(next,/EMAIL_FROM="rippr <hello@rippr.gg>"/);
 assert.throws(()=>mergeAccountEnvironment(before,{}));
 assert.equal(mergeAccountEnvironment(next,{SITE_MODE:'live',LIVE_PUBLIC_ACCESS:'true'}),next);
});
const response=(status,body,cors=true)=>({status,headers:{get:()=>cors?'https://www.rippr.gg':null},json:async()=>body});
test('health check requires runtime, both auth guards and browser CORS without credentials or mutations',async()=>{
 const calls=[];
 const request=async(url,options)=>{calls.push({url,options});return url.endsWith('ripprRuntime')?response(200,{result:{mode:'live'}}):response(401,{error:{status:'UNAUTHENTICATED'}})};
 assert.equal(await verifyAccountEndpoints(request),'live');assert.equal(calls.length,3);
 for(const call of calls){assert(!call.options.headers.Authorization);const data=JSON.parse(call.options.body).data;assert(!data.operationId);if(data.action)assert.equal(data.runtimeMode,'live')}
 await assert.rejects(verifyAccountEndpoints(async()=>response(500,{})));
 await assert.rejects(verifyAccountEndpoints(async()=>response(200,{result:{mode:'live'}},false)),/CORS/);
 await assert.rejects(verifyAccountEndpoints(async(url)=>url.endsWith('ripprRuntime')?response(200,{result:{mode:'live'}}):response(200,{result:{}})),/authentication/);
});
