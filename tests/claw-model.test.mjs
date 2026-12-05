import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCapsules,stepCapsules,catchCandidate,nudgeCapsule,TIERS,BOUNDS} from '../src/claw-model.js';

test('a moderate practice pile stays finite and bounded while settling',()=>{
 const bodies=makeCapsules(()=>.45);
 assert(bodies.length>=30&&bodies.length<=45,'The capsule pile leaves room to roll rather than filling the cabinet');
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


test('nudging moves an existing capsule without changing its rarity or awarding it',()=>{
 const bodies=makeCapsules(()=>.4);
 for(let i=0;i<150;i++)stepCapsules(bodies,1/60);
 const body=bodies.find(item=>!item.held&&!item.delivered),before={x:body.x,y:body.y,z:body.z};
 const identities=bodies.map(item=>[item.id,item.rarity]);
 assert.equal(nudgeCapsule(bodies,body.id,.15,.06),true);
 for(let i=0;i<8;i++)stepCapsules(bodies,1/60);
 assert(Math.hypot(body.x-before.x,body.y-before.y,body.z-before.z)>.02,'The nudge acts on real capsule position');
 assert.equal(body.held,false);assert.equal(body.delivered,false);
 assert.deepEqual(bodies.map(item=>[item.id,item.rarity]),identities,'Bumping capsules never rerolls their contents');
 for(let i=0;i<40;i++)nudgeCapsule(bodies,body.id,-.2,.1);
 for(const item of bodies)assert(Number.isFinite(item.vx+item.vy+item.vz)&&Math.hypot(item.vx,item.vy,item.vz)<8,'Rapid taps have bounded finite energy');
 for(let i=0;i<600;i++)stepCapsules(bodies,1/60);
 for(const item of bodies){
  assert(Number.isFinite(item.x+item.y+item.z));assert(item.y>=item.radius-.001);
  assert(Math.abs(item.x)<=BOUNDS.x+.01&&Math.abs(item.z)<=BOUNDS.z+.01);
  assert(Math.hypot(item.x-2.45,item.z-1.2)>=.808,'Bumped unopened capsules stay out of the chute');
 }
});

test('nudging ignores missing, held and delivered capsules',()=>{
 const bodies=makeCapsules(()=>.4),body=bodies[0];
 const velocities=()=>bodies.map(item=>[item.vx,item.vy,item.vz]);
 const initial=velocities();assert.equal(nudgeCapsule(bodies,'missing',0,0),false);assert.deepEqual(velocities(),initial);
 body.held=true;assert.equal(nudgeCapsule(bodies,body.id,.1,.1),false);assert.deepEqual(velocities(),initial);
 body.held=false;body.delivered=true;assert.equal(nudgeCapsule(bodies,body.id,.1,.1),false);assert.deepEqual(velocities(),initial);
});

test('a nudged capsule can bump its neighbor instead of passing through it',()=>{
 const ball=(id,x)=>({id,x,y:.36,z:0,radius:.36,vx:0,vy:0,vz:0,rarity:'Common',held:false,delivered:false,hidden:false});
 const bodies=[ball('first',-.75),ball('neighbor',0)];
 assert.equal(nudgeCapsule(bodies,'first',-.2,0),true);
 for(let i=0;i<30;i++)stepCapsules(bodies,1/60);
 assert(bodies[1].x>.04,'Contact transfers movement to a neighboring capsule');
 assert(Math.hypot(bodies[1].x-bodies[0].x,bodies[1].y-bodies[0].y,bodies[1].z-bodies[0].z)>=.70,'The spheres remain physically separated');
});
