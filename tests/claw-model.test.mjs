import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCapsules,stepCapsules,catchCandidate,TIERS,BOUNDS} from '../src/claw-model.js';

test('a full practice pile stays finite and bounded while settling',()=>{
 const bodies=makeCapsules(()=>.45);
 assert(bodies.length>=70,'The glass starts with a full pile rather than a sparse row');
 assert.equal(new Set(bodies.map(body=>body.id)).size,bodies.length);
 assert.equal(new Set(bodies.map(body=>body.rarity)).size,6,'Every practice tier exists in the pile');
 for(let i=0;i<360;i++)stepCapsules(bodies,1/60);
 for(const body of bodies){
  assert(Number.isFinite(body.x+body.y+body.z));
  assert(body.y>=body.radius-.001);
  assert(Math.abs(body.x)<=BOUNDS.x+.08&&Math.abs(body.z)<=BOUNDS.z+.08);
  assert(TIERS.some(tier=>tier.name===body.rarity));
  assert(!('valueCents'in body),'Practice capsules contain no financial reward amount');
  assert(Math.hypot(body.x-2.45,body.z-1.2)>=.808,'Unopened capsules leave the physical prize chute clear');
 }
});

test('horizontal targeting chooses real capsules and never repeats held or delivered items',()=>{
 const bodies=makeCapsules(()=>.4);
 for(let i=0;i<120;i++)stepCapsules(bodies,1/60);
 const target=catchCandidate(bodies,0,1.15);
 assert(target);assert.equal(target.rarity,'Rare');assert(bodies.includes(target));
 target.held=true;assert.notEqual(catchCandidate(bodies,0,1.15)?.id,target.id);
 target.held=false;target.delivered=true;assert.notEqual(catchCandidate(bodies,0,1.15)?.id,target.id);
 const isolated=[{...target,x:0,z:1.15,held:false,delivered:false}];
 assert.equal(catchCandidate(isolated,BOUNDS.x,1.15),null,'An empty lane does not invent a capsule');
});
