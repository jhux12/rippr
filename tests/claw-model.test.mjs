import test from 'node:test';import assert from 'node:assert/strict';
import {makeCapsules,stepCapsules,catchCandidate,TIERS,BOUNDS} from '../src/claw-model.js';
test('practice capsules stay finite, separated and bounded after settling',()=>{
 const bodies=makeCapsules(()=>.45);assert.equal(bodies.length,25);assert.equal(new Set(bodies.map(b=>b.id)).size,25);
 for(let i=0;i<360;i++)stepCapsules(bodies,1/60);
 for(const b of bodies){assert(Number.isFinite(b.x+b.y+b.z));assert(b.y>=b.radius-.001);assert(Math.abs(b.x)<=BOUNDS.x+.01&&Math.abs(b.z)<=BOUNDS.z+.01);assert(TIERS.some(t=>t.name===b.rarity));assert(!('valueCents'in b))}
});
test('geometry determines catches and held/delivered capsules cannot be won twice',()=>{
 const bodies=makeCapsules(()=>.4);for(let i=0;i<120;i++)stepCapsules(bodies,1/60);
 const target=catchCandidate(bodies,0,1.15);assert(target);assert.equal(target.rarity,'Rare');assert.equal(catchCandidate(bodies,2.88,1.72),null);
 target.held=true;assert.notEqual(catchCandidate(bodies,target.x,target.z)?.id,target.id);target.held=false;target.delivered=true;assert.notEqual(catchCandidate(bodies,target.x,target.z)?.id,target.id);
});
