// Local practice geometry. This module has no account, wallet or persistence access.
export const TIERS=[
 {name:'Common',color:'#adbdcf',card:'Solar Flare',image:'assets/claw/solar-flare.svg'},
 {name:'Uncommon',color:'#63dcad',card:'Ocean Spirit',image:'assets/grail-ocean-spirit.svg'},
 {name:'Rare',color:'#69b9ff',card:'Moonstone',image:'assets/grail-moonstone.svg'},
 {name:'Epic',color:'#cf83ff',card:'Wild Bloom',image:'assets/claw/wild-bloom.svg'},
 {name:'Ultra rare',color:'#ff5c63',card:'Solar Flare',image:'assets/claw/solar-flare.svg'},
 {name:'Special rare',color:'#ecb6df',card:'First Light',image:'assets/grail-first-light.svg'},
 {name:'Legendary',color:'#ffcf70',card:'First Light',image:'assets/grail-first-light.svg'}
];
export const BOUNDS={x:2.88,z:1.72};
export function makeCapsules(random=Math.random){
 const bodies=[],columns=[0,1,3,4,5,0];
 for(let i=columns.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[columns[i],columns[j]]=[columns[j],columns[i]]}
 columns.splice(3,0,2);
 for(let layer=0;layer<2;layer++){
  const cols=7,rows=layer===0?4:1;
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
   const chance=random(),index=layer===1?columns[col]:chance<.4?0:chance<.64?1:chance<.81?2:chance<.91?3:chance<.97?4:5;
   bodies.push({id:'practice-'+bodies.length,x:(col-(cols-1)/2)*.76+(random()-.5)*.035,z:(row-(rows-1)/2)*.84+(random()-.5)*.035,y:.36+layer*.64+(random()-.5)*.008,vx:0,vy:0,vz:0,radius:.36,rarity:TIERS[index].name,held:false,delivered:false,hidden:false});
  }
 }
 return bodies;
}
export function nudgeCapsule(bodies,id,hitOffsetX=0,hitOffsetZ=.3,scale=1){
 const body=bodies.find(candidate=>candidate.id===id);
 if(!body||body.held||body.delivered||body.hidden)return false;
 const x=Number.isFinite(hitOffsetX)?hitOffsetX:0,z=Number.isFinite(hitOffsetZ)?hitOffsetZ:.3;
 const length=Math.hypot(x,z),strength=1.45*Math.max(.35,Math.min(1,Number.isFinite(scale)?scale:1));
 const dx=length>.03?-x/length:0,dz=length>.03?-z/length:-1;
 body.vx=Math.max(-2.2,Math.min(2.2,body.vx+dx*strength));
 body.vz=Math.max(-2.2,Math.min(2.2,body.vz+dz*strength));
 body.vy=Math.max(body.vy,1.05*strength/1.45);
 return true;
}
export function stepCapsules(bodies,dt){
 for(const b of bodies){
  if(b.held||b.delivered)continue;
  b.vy-=5.8*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt;b.vx*=.97;b.vz*=.97;
  if(b.y<b.radius){b.y=b.radius;b.vy=Math.abs(b.vy)<.2?0:-b.vy*.1;b.vx*=.985;b.vz*=.985}
  if(Math.abs(b.x)>BOUNDS.x){b.x=Math.sign(b.x)*BOUNDS.x;b.vx*=-.15}
  if(Math.abs(b.z)>BOUNDS.z){b.z=Math.sign(b.z)*BOUNDS.z;b.vz*=-.15}
 }
 for(let pass=0;pass<3;pass++)for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
  const a=bodies[i],b=bodies[j];if(a.delivered||b.delivered||a.held||b.held)continue;
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,d=Math.hypot(dx,dy,dz),min=a.radius+b.radius;
  if(d>=min||d<.0001)continue;
  const push=(min-d)*.5,ux=dx/d,uy=dy/d,uz=dz/d;
  a.x-=ux*push;b.x+=ux*push;a.y=Math.max(a.radius,a.y-uy*push);b.y=Math.max(b.radius,b.y+uy*push);a.z-=uz*push;b.z+=uz*push;
  const closing=(b.vx-a.vx)*ux+(b.vz-a.vz)*uz;
  if(closing<0){const impulse=-closing*.45;a.vx-=ux*impulse;a.vz-=uz*impulse;b.vx+=ux*impulse;b.vz+=uz*impulse}
  // Resting contacts must cancel downward velocity; otherwise the whole pile
  // accumulates gravity through its supports and is squeezed through the walls.
  if(uy>.22)b.vy=Math.max(0,b.vy);
  if(uy<-.22)a.vy=Math.max(0,a.vy);
 }
 for(const b of bodies){
  b.x=Math.max(-BOUNDS.x,Math.min(BOUNDS.x,b.x));b.z=Math.max(-BOUNDS.z,Math.min(BOUNDS.z,b.z));
  // The outlet is separated from the capsule bin. Keep unopened capsules
  // behind its lip so the delivered capsule has a clear path into the chute.
  if(!b.held&&!b.delivered&&Math.abs(b.x-2.45)<.82){
   const lip=1.2-Math.sqrt(.82*.82-(b.x-2.45)*(b.x-2.45));
   if(b.z>lip)b.z=lip;
  }
 }
}
export function catchCandidate(bodies,x,z=1.15){
 // The cabinet has one steering axis. Its depth carriage automatically approaches
 // the highest reachable capsule in that column; the physical capsule decides the result.
 return bodies.filter(b=>!b.held&&!b.delivered&&Math.abs(b.x-x)<=.43).sort((a,b)=>b.y-a.y||Math.abs(a.x-x)-Math.abs(b.x-x)||Math.abs(a.z-z)-Math.abs(b.z-z))[0]||null;
}
