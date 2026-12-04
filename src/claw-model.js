// Isolated practice physics; never imports an account, wallet, catalog API or persistence.
export const TIERS=[
 {name:'Common',color:'#adbdcf',card:'Solar Flare',image:'assets/claw/solar-flare.svg'},
 {name:'Uncommon',color:'#63dcad',card:'Ocean Spirit',image:'assets/grail-ocean-spirit.svg'},
 {name:'Rare',color:'#69b9ff',card:'Moonstone',image:'assets/grail-moonstone.svg'},
 {name:'Epic',color:'#cf83ff',card:'Wild Bloom',image:'assets/claw/wild-bloom.svg'},
 {name:'Ultra rare',color:'#ff5c63',card:'Solar Flare',image:'assets/claw/solar-flare.svg'},
 {name:'Legendary',color:'#ffcf70',card:'First Light',image:'assets/grail-first-light.svg'}
];
export const BOUNDS={x:2.88,z:1.72};
export function makeCapsules(random=Math.random){
 const palette=[0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,2,2,2,2,3,3,3,4,4,5];
 for(let i=palette.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[palette[i],palette[j]]=[palette[j],palette[i]]}
 const rare=palette.indexOf(2);[palette[22],palette[rare]]=[palette[rare],palette[22]];
 const bodies=[];
 for(let row=0;row<4;row++)for(let col=0;col<7;col++){
  if((row===0&&(col===0||col===6))||(row===3&&col===6))continue;
  const n=bodies.length,tier=TIERS[palette[n]],front=row===3&&col===3;
  bodies.push({id:'practice-'+n,x:(col-3)*.86+(front?0:(random()-.5)*.18+(row%2?.08:-.06)),z:-1.45+row*.95+(front?0:(random()-.5)*.16),y:.44+random()*.17,vx:0,vy:0,vz:0,radius:.4,rarity:tier.name,held:false,delivered:false});
 }
 return bodies;
}
export function stepCapsules(bodies,dt){
 for(const b of bodies){
  if(b.held||b.delivered)continue;
  b.vy-=5.8*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt;
  b.vx*=.97;b.vz*=.97;
  if(b.y<b.radius){b.y=b.radius;b.vy=Math.abs(b.vy)<.2?0:-b.vy*.14;b.vx*=.85;b.vz*=.85}
  if(Math.abs(b.x)>BOUNDS.x){b.x=Math.sign(b.x)*BOUNDS.x;b.vx*=-.22}
  if(Math.abs(b.z)>BOUNDS.z){b.z=Math.sign(b.z)*BOUNDS.z;b.vz*=-.22}
 }
 for(let pass=0;pass<2;pass++)for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
  const a=bodies[i],b=bodies[j];if(a.delivered||b.delivered||a.held||b.held)continue;
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,d=Math.hypot(dx,dy,dz),min=a.radius+b.radius;
  if(d>=min||d<.0001)continue;
  const correction=(min-d)*.5,ux=dx/d,uy=dy/d,uz=dz/d;
  a.x-=ux*correction;b.x+=ux*correction;a.y=Math.max(a.radius,a.y-uy*correction);b.y=Math.max(b.radius,b.y+uy*correction);a.z-=uz*correction;b.z+=uz*correction;
  a.vx-=ux*.015;b.vx+=ux*.015;a.vz-=uz*.015;b.vz+=uz*.015;
 }
}
export function catchCandidate(bodies,x,z){
 // The actual capsule under the fingers determines the catch. No hidden prize roll.
 return bodies.filter(b=>!b.held&&!b.delivered&&Math.hypot(b.x-x,b.z-z)<=.43).sort((a,b)=>b.y-a.y||Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0]||null;
}
