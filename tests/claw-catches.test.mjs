import test from 'node:test';
import assert from 'node:assert/strict';
import {clawCatchItems} from '../src/claw-catches.js';

const now=1796460000000;
const card=(n,changes={})=>({id:n.toString(16).padStart(64,'0'),name:'Public Claw card '+n,image:'https://assets.tcgdex.net/en/sv/sv03.5/001/high.webp',packId:'claw',rarity:'Epic',valueCents:1500,pulledAtMs:now-n*60000,testOnly:false,...changes});
const feed=items=>({source:'firebase',mode:'live',items});

test('Claw catches use at most six actual Claw records from the bounded latest feed',()=>{
 const result=clawCatchItems(feed([card(1,{packId:'basic'}),...Array.from({length:20},(_,i)=>card(i+2))]),{mode:'live',nowMs:now});
 assert.equal(result.length,6);assert(result.every(item=>item.packId==='claw'));
 assert.deepEqual(result.map(item=>item.name),[2,3,4,5,6,7].map(n=>'Public Claw card '+n));
 assert.equal(clawCatchItems(feed(Array.from({length:12},(_,i)=>card(i+1,{packId:'basic'})).concat(card(30))),{mode:'live',nowMs:now}).length,0,'Does not turn a limited site snapshot into an unbounded search');
});

test('Claw catches whitelist public data, deduplicate and enforce current time/source/mode',()=>{
 const result=clawCatchItems(feed([
  card(1,{privateUid:'do-not-publish',email:'private@example.com'}),card(1),
  card(2,{testOnly:true}),card(3,{image:'javascript:alert(1)'}),
  card(4,{image:'https://firebasestorage.googleapis.com/v0/b/example/o/profile-images%2Fprivate%2Fphoto.png?alt=media'}),
  card(5,{pulledAtMs:now-8*86400000}),card(6,{pulledAtMs:now+86400000}),card(7,{id:'not-a-trusted-public-id'})
 ]),{mode:'live',nowMs:now});
 assert.equal(result.length,1);assert.equal(result[0].name,'Public Claw card 1');
 assert(!('email'in result[0]));assert(!('privateUid'in result[0]));
 for(const changed of [{source:'default'},{mode:'test'},{items:null}])assert.equal(clawCatchItems({...feed([]),...changed},{mode:'live',nowMs:now}),null);
 assert.equal(clawCatchItems(feed([]),{mode:null,nowMs:now}),null);
 assert.deepEqual(clawCatchItems({source:'firebase',mode:'test',items:[card(1,{testOnly:true})]},{mode:'test',nowMs:now}).map(item=>item.testOnly),[true]);
});
