import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {TIERS,BOUNDS,makeCapsules,stepCapsules,catchCandidate,nudgeCapsule} from './claw-model.js';
import {connectPaidClaw} from './claw-paid-ui.js';
import {createClawAudio} from './claw-audio.js';
import {connectClawCatches} from './claw-catches.js';
import {createClawPanels} from './claw-panels.js';

const $=s=>document.querySelector(s),host=$('#claw-scene'),drop=$('#claw-drop'),open=$('#claw-open');
const reset=$('#claw-reset'),status=$('#claw-status'),help=$('#claw-help'),reveal=$('#claw-reveal');
const skip=$('#claw-skip-animation');
const prizeView=$('#claw-prize-view'),motion=matchMedia('(prefers-reduced-motion: reduce)');
const keys=new Set(),fingers=[],dummy=new THREE.Object3D();
const paints=['#9baebf','#10ac83','#1263e4','#923ae1','#dd3048','#d982c9','#dea516'];
const claw={x:0,y:2.95,z:1.15,grip:1};
const restingPhases=new Set(['ready','won','revealed','unavailable','purchasing']);
let renderer,scene,camera,environment,chamber,arm,carriage,bridge,cable,target;
let capsulesMesh,seamsMesh,prizeScene,prizeCamera,prizeBall,prizeUpper,prizeLower,prizeRim,prizeGlow;
let prizeTopMaterial,prizeBottomMaterial,prizeRingMaterial;
let bodies=[],selected=null,grabbed=null,targetBody=null,ready=false,phase='loading',view='machine';
let frameCount=0,tickId=0,inTick=false,last=0,accumulator=0,settle=0,phaseTime=0,phaseFrom=null,heldDropY=0;
let paused=document.hidden,suspended=false,intersecting=true,spreadX=1,pressedDirection=null;
let panelPaused=false,panels=null;
let steeringVelocity=0,swayX=0,swayZ=0,previousClawX=0,previousClawZ=1.15;
let displayedTier=0,wonTier=null,rarityHistory=[],opened=0,hasOpened=false;
let paid=null,paidCard=null,playGeneration=0;
let catches=null;
let pendingTap=null,nudgeCount=0,lastNudgeAt=-Infinity;
const capsuleRay=new THREE.Raycaster(),capsulePointer=new THREE.Vector2();
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const tier=name=>TIERS.find(t=>t.name===name)||TIERS[0];
const duration=seconds=>motion.matches?seconds*.13:seconds;
const sound=createClawAudio({
 storage:{getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},
 hidden:()=>paused||!intersecting,
 onChange:state=>{
  const button=$('#claw-mute');if(!button)return;
  const label=!state.available?'Sound unavailable':state.muted?'Unmute sound':state.needsGesture?'Enable sound':'Mute sound';
  button.disabled=!state.available;button.setAttribute('aria-pressed',String(state.muted));button.setAttribute('aria-label',label);button.title=label;
 }
});
panels=createClawPanels({
 cabinet:$('.claw-cabinet'),dialogs:[$('#claw-help'),$('#claw-odds'),reveal,$('#claw-sale-dialog')],
 onChange:top=>{releaseInput();panelPaused=Boolean(top&&['claw-help','claw-odds'].includes(top.id));suspend();updateControls()}
});

function announce(text){status.textContent=text}
function updateControls(){
 const purchase=paid?.state();
 const steering=ready&&phase==='ready'&&view==='machine'&&!purchase?.intent&&!purchase?.busy&&!panels?.isOpen();
 drop.disabled=!steering||!paid?.canPlay();
 reset.disabled=Boolean(purchase?.busy||purchase?.selling||phase==='purchasing');
 document.querySelectorAll('[data-claw-dir]').forEach(button=>button.disabled=!steering);
 open.hidden=phase!=='won';open.disabled=!ready||phase!=='won';
 if(skip){skip.hidden=!paidCard||restingPhases.has(phase)||phase==='loading';skip.disabled=!ready||!paidCard||Boolean(purchase?.busy||purchase?.selling)}
 prizeView.hidden=view!=='capsule'||reveal.open;host.dataset.phase=phase;host.dataset.view=view;
 prizeView.dataset.final=String(['won','opening','revealed'].includes(phase));
 $('#claw-prize-eyebrow').textContent=prizeView.dataset.final==='true'?'FINAL RARITY':'CAPSULE RARITY';
 host.closest('.claw-window').dataset.view=view;
 host.setAttribute('aria-busy',String(phase==='purchasing'||!restingPhases.has(phase)));
 host.setAttribute('aria-label',view==='machine'?'Claw machine. Use Left, Right and Drop Claw. Tap capsules to mix them, or focus the machine and press M.':'Your capsule. Wait for its rarity, then tap to open.');
}
function setPhase(value,text){
 phase=value;phaseTime=0;phaseFrom={...claw};
 const cue={lowering:'lower',closing:'grip',lifting:'lift',returning:'carry',delivering:'chute',opening:'open'}[value];
 if(cue&&!paused)sound.play(cue,displayedTier);
 if(text)announce(text);updateControls();wake();
}
function releaseInput(){pendingTap=null;steeringVelocity=0;host.classList.remove('is-capsule-hover');keys.clear();pressedDirection=null;document.querySelectorAll('[data-claw-dir]').forEach(button=>{button.classList.remove('is-active');try{if(button._clawPointer!==undefined&&button.hasPointerCapture(button._clawPointer))button.releasePointerCapture(button._clawPointer)}catch{}delete button._clawPointer})}
function capsuleCaption(title,copy){
 $('#claw-prize-title').textContent=title;$('#claw-prize-copy').textContent=copy;
}
function resetPrizePose(){
 if(!prizeBall)return;prizeBall.position.set(0,4.8,0);prizeBall.rotation.set(0,0,0);
 prizeUpper.position.y=prizeLower.position.y=prizeRim.position.y=0;
 prizeUpper.rotation.z=prizeLower.rotation.z=0;prizeGlow.material.opacity=.14;
}
function clearResult(){
 sound.stop();swayX=swayZ=0;previousClawX=claw.x;previousClawZ=claw.z;
 selected=grabbed=targetBody=null;wonTier=null;displayedTier=0;rarityHistory=[];hasOpened=false;
 view='machine';host.style.opacity='1';resetPrizePose();
 document.querySelectorAll('.claw-rarity-key li').forEach(node=>node.classList.remove('is-current'));
 const chute=$('#claw-chute');if(chute)chute.dataset.filled='false';
}
function homeClaw(){
 claw.x=0;claw.y=2.95;claw.z=1.15;claw.grip=1;
 steeringVelocity=swayX=swayZ=0;previousClawX=claw.x;previousClawZ=claw.z;
}
function colorPrize(index){
 const t=TIERS[index];prizeTopMaterial.color.set(paints[index]);prizeBottomMaterial.color.set(paints[index]);
 prizeRingMaterial.color.set(index===0?'#586d7d':t.color);
 prizeGlow.material.color.set(t.color);prizeGlow.material.opacity=.18+index*.025;prizeGlow.scale.setScalar(.9+index*.045);
 prizeView.style.setProperty('--capsule-color',t.color);
 host.closest('.claw-window').style.setProperty('--capsule-color',t.color);
 $('#claw-stage-rarity').textContent=t.name;
 const progress=$('#claw-rarity-progress');
 progress.setAttribute('aria-label','Capsule rarity: '+t.name+', level '+(index+1)+' of '+TIERS.length);
 progress.querySelectorAll('li').forEach((node,i)=>{node.classList.toggle('is-reached',i<=index);node.classList.toggle('is-current',i===index);if(i===index)node.setAttribute('aria-current','step');else node.removeAttribute('aria-current')});
 document.querySelectorAll('.claw-rarity-key li').forEach((node,i)=>node.classList.toggle('is-current',i===index));
}
function enterCapsule(){
 resetPrizePose();colorPrize(displayedTier);rarityHistory.push(displayedTier);
 capsuleCaption(displayedTier<wonTier?'Rarity rising…':'One last landing…',displayedTier<wonTier?'Wait for it…':'Your capsule is almost ready.');
 setPhase('capsule-enter',TIERS[displayedTier].name+' capsule dropping in.');
 if(displayedTier>0)sound.play('upgrade',displayedTier);
}
function showPrize(){
 if(!paidCard)return;
 selected=grabbed;wonTier=Math.max(0,TIERS.findIndex(t=>t.name===paidCard.rarity));
 displayedTier=0;rarityHistory=[];hasOpened=false;view='capsule';host.style.opacity='1';
 const chute=$('#claw-chute');if(chute)chute.dataset.filled='true';enterCapsule();
}
function finishCapsule(){
 capsuleCaption('Ready to open','Tap the capsule to reveal your card.');
 setPhase('won','Your '+TIERS[displayedTier].name.toLowerCase()+' capsule is ready. Tap to open. Your card is already saved to My items.');
 open.focus({preventScroll:true});sound.play('ready',displayedTier);
}
async function dropClaw(resume=false){
 if(!ready||phase!=='ready'||view!=='machine'||paused||!paid||!resume&&!paid.canPlay())return;
 ensureStageVisible();releaseInput();settle=0;
 void sound.unlock();
 bodies.forEach(body=>{if(!body.held&&!body.delivered)body.vx=body.vy=body.vz=0});
 const generation=++playGeneration;
 setPhase('purchasing',resume?'Checking the same opening…':'Completing your opening…');
 try{
  const result=await paid.purchase(resume);
  if(generation!==playGeneration||!result?.card)return;
  paidCard=result.card;grabbed=null;
  targetBody=catchCandidate(bodies,claw.x,claw.z)||bodies.filter(body=>!body.held&&!body.delivered).sort((a,b)=>Math.abs(a.x-claw.x)-Math.abs(b.x-claw.x))[0];
  if(!targetBody){loadCapsules();targetBody=catchCandidate(bodies,0,1.15)}
  // Every paid play already owns its server-awarded card. The nearest gray
  // capsule presents it; an empty lane can never consume credit without a card.
  claw.targetY=Math.min(2.9,targetBody.y+.69);
  setPhase('lowering','Your card is saved. Claw dropping into the capsules.');
 }catch(error){
  if(generation!==playGeneration)return;
  setPhase('ready',window.RipprAccount?.errorMessage(error)||error.message||'Opening unavailable.');
 }
}
function ensureStageVisible(){
 const rect=host.getBoundingClientRect();
 if(!intersecting||rect.bottom<0||rect.top>innerHeight){host.scrollIntoView({block:'center',behavior:'auto'});intersecting=true}
}
function canNudge(){return ready&&phase==='ready'&&view==='machine'&&!paused&&!paid?.state()?.intent&&!panels?.isOpen()}
function hitCapsule(clientX,clientY){
 if(!canNudge())return null;
 const rect=host.getBoundingClientRect();
 if(clientX<rect.left||clientX>rect.right||clientY<rect.top||clientY>rect.bottom)return null;
 capsulePointer.set((clientX-rect.left)/rect.width*2-1,-(clientY-rect.top)/rect.height*2+1);
 capsuleRay.setFromCamera(capsulePointer,camera);
 // Instanced bounds do not refresh automatically when the balls roll.
 capsulesMesh.computeBoundingSphere();
 const hit=capsuleRay.intersectObject(capsulesMesh,false).find(entry=>{const body=bodies[entry.instanceId];return body&&!body.hidden&&!body.held&&!body.delivered}),body=hit?bodies[hit.instanceId]:null;
 if(!body||body.hidden||body.held||body.delivered)return null;
 return{id:body.id,offsetX:hit.point.x/spreadX-body.x,offsetZ:hit.point.z-body.z};
}
function nudgeBall(hit){
 if(!hit||!canNudge()||performance.now()-lastNudgeAt<75)return;
 ensureStageVisible();host.classList.remove('is-capsule-hover');
 if(!nudgeCapsule(bodies,hit.id,hit.offsetX,hit.offsetZ,motion.matches?.65:1))return;
 lastNudgeAt=performance.now();nudgeCount++;settle=Math.max(settle,motion.matches?1.5:2.2);
 announce('Capsules nudged. Move left or right, then drop the claw.');void sound.unlock().then(ready=>{if(ready&&canNudge())sound.play('nudge')});wake();
}
function tickPhases(dt){
 phaseTime+=dt;
 if(phase==='lowering'){
  const t=ease(phaseTime/duration(.85));
  const targetY=targetBody&&!targetBody.delivered?Math.min(2.9,targetBody.y+.69):claw.targetY;
  claw.x=THREE.MathUtils.lerp(phaseFrom.x,targetBody?.x??phaseFrom.x,t);
  claw.y=THREE.MathUtils.lerp(phaseFrom.y,targetY,t);
  claw.z=THREE.MathUtils.lerp(phaseFrom.z,targetBody?.z??1.15,t);
  if(t===1)setPhase('closing','Closing the claw…');
 }else if(phase==='closing'){
  const t=ease(phaseTime/duration(.36));claw.grip=1-t;
  if(t===1){
   const candidate=targetBody;
   grabbed=candidate&&!candidate.delivered&&Math.abs(candidate.x-claw.x)<=.46&&Math.abs(candidate.z-claw.z)<=.48&&Math.abs(candidate.y-(claw.y-.69))<=.24?candidate:null;
   if(!grabbed&&paidCard&&candidate){grabbed=candidate;claw.x=candidate.x;claw.z=candidate.z;claw.y=candidate.y+.69}
   if(grabbed){grabbed.held=true;grabbed.vx=grabbed.vy=grabbed.vz=0;settle=Math.max(settle,.8)}
   setPhase('lifting',grabbed?'Got a capsule. Lifting it carefully…':'An empty grab. Raising the claw…');
  }
 }else if(phase==='lifting'){
  const t=ease(phaseTime/duration(.85));claw.y=THREE.MathUtils.lerp(phaseFrom.y,2.95,t);
  if(t===1)setPhase(grabbed?'returning':'miss',grabbed?'Taking your capsule to the chute.':'Just missed. Move left or right and try again.');
 }else if(phase==='returning'){
  const t=ease(phaseTime/duration(.95));claw.x=THREE.MathUtils.lerp(phaseFrom.x,2.45,t);claw.z=THREE.MathUtils.lerp(phaseFrom.z,1.2,t);
  if(t===1){heldDropY=grabbed.y;grabbed.held=false;grabbed.delivered=true;setPhase('delivering','Your capsule is dropping into the chute…')}
 }else if(phase==='delivering'){
  const t=clamp(phaseTime/duration(.65),0,1);claw.grip=ease(t*2);
  grabbed.y=THREE.MathUtils.lerp(heldDropY,-.7,t*t);grabbed.x=2.45;grabbed.z=1.2;
  if(t===1){grabbed.hidden=true;setPhase('transition','Let’s see what’s inside your capsule.')}
 }else if(phase==='transition'){
  const t=ease(phaseTime/duration(.28));host.style.opacity=String(1-t);
  if(t===1)showPrize();
 }else if(phase==='capsule-enter'){
  const t=clamp(phaseTime/duration(displayedTier===wonTier?.58:.4),0,1);
  prizeBall.position.y=t<.78?4.8*(1-ease(t/.78)):-Math.sin((t-.78)/.22*Math.PI)*.12;
  prizeBall.rotation.z=(1-t)*.12;
  if(t===1){prizeBall.position.y=0;prizeBall.rotation.z=0;sound.play('land',displayedTier);setPhase('capsule-hold')}
 }else if(phase==='capsule-hold'){
  if(phaseTime>=duration(displayedTier<wonTier?.2:.36)){
   if(displayedTier<wonTier){capsuleCaption(TIERS[displayedTier].name+' capsule','There’s more to this one…');setPhase('capsule-exit','The capsule drops out of view…')}
   else finishCapsule();
  }
 }else if(phase==='capsule-exit'){
  const t=clamp(phaseTime/duration(.24),0,1);prizeBall.position.y=-5.2*t*t;prizeBall.rotation.z=-t*.12;
  if(t===1){displayedTier++;enterCapsule()}
 }else if(phase==='opening'){
  const t=ease(phaseTime/duration(.42));
  prizeUpper.position.y=t*.9;prizeUpper.rotation.z=t*.12;
  prizeLower.position.y=-t*.55;prizeLower.rotation.z=-t*.1;
  prizeRim.position.y=-t*.55;prizeGlow.material.opacity=.18+displayedTier*.025+t*.15;
  if(t===1)showRevealDialog();
 }else if(phase==='miss'){
  claw.grip=ease(phaseTime/duration(.3));
  if(phaseTime>duration(.7)){claw.z=1.15;setPhase('ready')}
 }
}
function updateInstances(){
 if(!capsulesMesh)return;
 for(let i=0;i<bodies.length;i++){
  const b=bodies[i];dummy.position.set(b.x*spreadX,b.y,b.z);dummy.rotation.set(0,0,0);dummy.scale.setScalar(b.hidden?0:1);dummy.updateMatrix();
  capsulesMesh.setMatrixAt(i,dummy.matrix);
  dummy.rotation.x=Math.PI/2;dummy.updateMatrix();seamsMesh.setMatrixAt(i,dummy.matrix);
 }
 capsulesMesh.count=seamsMesh.count=bodies.length;
 capsulesMesh.instanceMatrix.needsUpdate=seamsMesh.instanceMatrix.needsUpdate=true;
}
function advance(dt){
 if(phase==='ready'&&view==='machine'){
  let x=0;if(keys.has('ArrowLeft')||keys.has('a')||pressedDirection==='left')x--;
  if(keys.has('ArrowRight')||keys.has('d')||pressedDirection==='right')x++;
  steeringVelocity=THREE.MathUtils.damp(steeringVelocity,x*2.4,18,dt);
  if(!x&&Math.abs(steeringVelocity)<.005)steeringVelocity=0;
  claw.x=clamp(claw.x+steeringVelocity*dt,-BOUNDS.x,BOUNDS.x);
 }else if(!restingPhases.has(phase))tickPhases(dt);
 if(settle>0&&view==='machine'){
  accumulator+=dt;while(accumulator>=1/60){stepCapsules(bodies,1/60);accumulator-=1/60}settle-=dt;
  if(settle<=0)bodies.forEach(body=>{if(!body.held&&!body.delivered)body.vx=body.vy=body.vz=0});
 }
 // The carriage is not drawn during a capsule reveal. Let it sleep immediately,
 // including when Skip leaves the machine mid-sway.
 if(view==='capsule'){steeringVelocity=swayX=swayZ=0;previousClawX=claw.x;previousClawZ=claw.z;return}
 const dx=(claw.x-previousClawX)/Math.max(.001,dt),dz=(claw.z-previousClawZ)/Math.max(.001,dt);
 previousClawX=claw.x;previousClawZ=claw.z;
 swayX=motion.matches?0:THREE.MathUtils.damp(swayX,clamp(-dx*.04,-.085,.085),11,dt);
 swayZ=motion.matches?0:THREE.MathUtils.damp(swayZ,clamp(dz*.035,-.07,.07),11,dt);
 if(grabbed?.held){grabbed.x=claw.x+Math.sin(swayX)*.64/spreadX;grabbed.y=claw.y-.64;grabbed.z=claw.z-Math.sin(swayZ)*.64}
 updateInstances();
 if(arm){
  arm.position.set(claw.x*spreadX,claw.y,claw.z);arm.rotation.set(swayZ,0,swayX);
  fingers.forEach(finger=>finger.rotation.z=THREE.MathUtils.lerp(-.1,.38,claw.grip));
  carriage.position.set(claw.x*spreadX,0,claw.z);bridge.position.x=claw.x*spreadX;
  const length=Math.max(.06,3.68-claw.y);cable.scale.y=length;cable.position.set(claw.x*spreadX,claw.y+length/2,claw.z);target.position.set(claw.x*spreadX,.018,claw.z);
 }
}
function moving(){return keys.size>0||pressedDirection!==null||Math.abs(steeringVelocity)>.005||Math.abs(swayX)>.0005||Math.abs(swayZ)>.0005}
function wake(){if(ready&&!paused&&intersecting&&!tickId&&!inTick){last=performance.now();tickId=requestAnimationFrame(tick)}}
function tick(now){
 tickId=0;if(!ready||paused||!intersecting)return;
 const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;inTick=true;
 try{advance(dt);renderer.render(view==='capsule'?prizeScene:scene,view==='capsule'?prizeCamera:camera);frameCount++}finally{inTick=false}
 if((settle>0&&view==='machine')||moving()||!restingPhases.has(phase))tickId=requestAnimationFrame(tick);
}
function resumeView(){wake();if(sound.snapshot().state!=='idle')void sound.unlock()}
function suspend(){paused=document.hidden||suspended||panelPaused;if(paused){releaseInput();cancelAnimationFrame(tickId);tickId=0;sound.suspend()}else resumeView()}
document.addEventListener('visibilitychange',suspend);
window.addEventListener('pagehide',()=>{suspended=true;suspend()});
window.addEventListener('pageshow',()=>{suspended=false;suspend()});
window.addEventListener('blur',releaseInput);

function material(color,metalness=.65,roughness=.28){return new THREE.MeshStandardMaterial({color,metalness,roughness})}
function mesh(geometry,mat,parent=scene,x=0,y=0,z=0){const item=new THREE.Mesh(geometry,mat);item.position.set(x,y,z);parent.add(item);return item}
function box(w,h,d,mat,parent,x=0,y=0,z=0){return mesh(new THREE.BoxGeometry(w,h,d),mat,parent,x,y,z)}
function tube(points,r,mat,parent){return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),18,r,8,false),mat,parent)}
function setupPrize(){
 prizeScene=new THREE.Scene();prizeScene.environment=environment;prizeScene.environmentIntensity=.65;
 prizeCamera=new THREE.OrthographicCamera(-4,4,2.4,-2.4,.1,30);prizeCamera.position.set(0,.35,8);prizeCamera.lookAt(0,0,0);
 prizeScene.add(new THREE.HemisphereLight(0xe1f5ff,0x071626,1.1));
 const light=new THREE.DirectionalLight(0xfff7ed,2.7);light.position.set(-3,4,5);prizeScene.add(light);
 const rim=new THREE.PointLight(0x00dbe9,14,12,2);rim.position.set(3,1,-1);prizeScene.add(rim);
 prizeBall=new THREE.Group();prizeScene.add(prizeBall);
 prizeTopMaterial=new THREE.MeshPhysicalMaterial({color:paints[0],metalness:.25,roughness:.2,envMapIntensity:.45,clearcoat:1,clearcoatRoughness:.08});
 prizeBottomMaterial=prizeTopMaterial.clone();
 prizeUpper=mesh(new THREE.SphereGeometry(1.15,48,28,0,Math.PI*2,0,Math.PI/2),prizeTopMaterial,prizeBall);
 prizeLower=mesh(new THREE.SphereGeometry(1.15,48,28,0,Math.PI*2,Math.PI/2,Math.PI/2),prizeBottomMaterial,prizeBall);
 prizeRingMaterial=material('#586d7d',.6,.2);
 prizeRim=mesh(new THREE.TorusGeometry(1.146,.018,8,80),prizeRingMaterial,prizeBall);prizeRim.rotation.x=Math.PI/2;
 const latch=box(.25,.14,.07,prizeRingMaterial,prizeLower,0,.01,1.145);latch.rotation.z=.02;
 // A bounded soft aura and floor light; neither runs an idle animation.
 const pixels=new Uint8Array(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  const offset=(y*64+x)*4,falloff=Math.max(0,1-Math.hypot(x-31.5,y-31.5)/31.5);
  pixels[offset]=pixels[offset+1]=pixels[offset+2]=255;pixels[offset+3]=Math.round(falloff*falloff*255);
 }
 const halo=new THREE.DataTexture(pixels,64,64);halo.magFilter=halo.minFilter=THREE.LinearFilter;halo.needsUpdate=true;
 const glowGeometry=new THREE.PlaneGeometry(4.8,4.8),glowMaterial=new THREE.MeshBasicMaterial({color:TIERS[0].color,map:halo,transparent:true,opacity:.5,depthWrite:false});
 prizeGlow=mesh(glowGeometry,glowMaterial,prizeScene,0,0,-1.4);
 const floorLight=mesh(new THREE.RingGeometry(.7,1.75,64),new THREE.MeshBasicMaterial({color:0x2b6a7c,transparent:true,opacity:.14,side:THREE.DoubleSide}),prizeScene,0,-1.4,0);floorLight.rotation.x=-Math.PI/2;
 resetPrizePose();
}
function setupScene(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,innerWidth<700?1.35:1.75));renderer.setClearColor('#04111b');
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.domElement.setAttribute('aria-hidden','true');host.replaceChildren(renderer.domElement);
 renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();fallback('The 3D view was interrupted. Reload to resume your opening.')});
 scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-4,4,2.6,-2.6,.1,40);camera.position.set(0,5,14);camera.lookAt(0,1.95,0);
 const generator=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();environment=generator.fromScene(room,.045).texture;
 scene.environment=environment;scene.environmentIntensity=.65;room.dispose();generator.dispose();
 scene.add(new THREE.HemisphereLight(0xc4efff,0x122139,1.3));
 const key=new THREE.DirectionalLight(0xfff7e6,2.2);key.position.set(-2,7,4);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-4;key.shadow.camera.right=4;key.shadow.camera.top=4;key.shadow.camera.bottom=-4;key.shadow.normalBias=.035;scene.add(key);
 for(const x of [-3,3]){const light=new THREE.PointLight(0x00e6ee,9,9,2);light.position.set(x,3.3,.3);scene.add(light)}
 const chrome=material('#a6b7c6',1,.18),dark=material('#12232f',.8,.34),cyan=new THREE.MeshStandardMaterial({color:0x00e7e9,emissive:0x00dce7,emissiveIntensity:2,roughness:.3});
 chamber=new THREE.Group();scene.add(chamber);
 const shape=new THREE.Shape();shape.moveTo(-3.3,-2.05);shape.lineTo(3.3,-2.05);shape.lineTo(3.3,2.05);shape.lineTo(-3.3,2.05);shape.closePath();
 const hole=new THREE.Path();hole.absarc(2.45,-1.2,.45,0,Math.PI*2,true);shape.holes.push(hole);
 const floor=mesh(new THREE.ShapeGeometry(shape),material('#0b202f',.12,.23),chamber);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
 box(6.7,3.9,.07,material('#071826',.4,.42),chamber,0,1.95,-2.06);
 for(const x of [-3.3,3.3]){box(.08,3.9,4.1,dark,chamber,x,1.95,0);box(.04,3.8,.04,cyan,chamber,x*.984,1.9,-1.98)}
 for(const z of [-1.98,1.98]){box(6.6,.1,.09,chrome,chamber,0,3.86,z);box(6.5,.026,.026,cyan,chamber,0,.08,z)}
 for(const z of [-1.55,1.55]){const rail=mesh(new THREE.CylinderGeometry(.07,.07,6.4,16),chrome,chamber,0,3.72,z);rail.rotation.z=Math.PI/2}
 bridge=new THREE.Group();scene.add(bridge);box(.3,.2,3.65,dark,bridge,0,3.69,0);
 for(const z of [-1.55,1.55])box(.65,.28,.4,chrome,bridge,0,3.72,z);
 carriage=new THREE.Group();scene.add(carriage);box(.53,.3,.62,chrome,carriage,0,3.52,0);box(.3,.025,.15,cyan,carriage,0,3.35,.32);
 cable=mesh(new THREE.CylinderGeometry(.026,.026,1,12),material('#667888',.8,.38));
 arm=new THREE.Group();scene.add(arm);mesh(new THREE.CylinderGeometry(.19,.23,.35,24),chrome,arm,0,.04,0);mesh(new THREE.CylinderGeometry(.236,.236,.07,24),dark,arm,0,-.11,0);
 for(let i=0;i<3;i++){const pivot=new THREE.Group();pivot.rotation.y=i*Math.PI*2/3+Math.PI/6;arm.add(pivot);const bend=new THREE.Group();pivot.add(bend);tube([new THREE.Vector3(.16,-.1,0),new THREE.Vector3(.42,-.31,0),new THREE.Vector3(.49,-.57,0),new THREE.Vector3(.32,-.77,0)],.055,chrome,bend);mesh(new THREE.SphereGeometry(.09,12,8),dark,bend,.19,-.15,0);fingers.push(bend)}
 target=mesh(new THREE.TorusGeometry(.4,.018,8,48),cyan);target.rotation.x=-Math.PI/2;
 const chute=mesh(new THREE.TorusGeometry(.45,.045,8,48),chrome,chamber,2.45,.02,1.2);chute.rotation.x=-Math.PI/2;
 const well=mesh(new THREE.CylinderGeometry(.44,.44,.8,32,1,true),dark,chamber,2.45,-.4,1.2);well.material.side=THREE.DoubleSide;
 const gray=new THREE.MeshPhysicalMaterial({color:'#8f9eac',metalness:.2,roughness:.27,envMapIntensity:.4,clearcoat:.8,clearcoatRoughness:.12});
 capsulesMesh=new THREE.InstancedMesh(new THREE.SphereGeometry(.36,24,16),gray,100);capsulesMesh.castShadow=true;capsulesMesh.receiveShadow=true;capsulesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);capsulesMesh.frustumCulled=false;scene.add(capsulesMesh);
 seamsMesh=new THREE.InstancedMesh(new THREE.TorusGeometry(.359,.008,6,36),material('#526573',.4,.28),100);seamsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);seamsMesh.frustumCulled=false;scene.add(seamsMesh);
 setupPrize();loadCapsules();resize();new ResizeObserver(resize).observe(host);
 if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{intersecting=entries[0].isIntersecting;if(intersecting)resumeView();else{releaseInput();cancelAnimationFrame(tickId);tickId=0;sound.suspend()}},{rootMargin:'150px'}).observe(host);
 ready=true;setPhase('ready','Move left or right, then drop the claw. One card per opening, using the listed odds.');
}
function resize(){
 if(!renderer||!camera)return;const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
 renderer.setSize(w,h,false);const aspect=w/h,height=Math.max(4.75,7.3/aspect);spreadX=Math.max(1,aspect/1.52);
 chamber.scale.x=spreadX;camera.left=-height*aspect/2;camera.right=height*aspect/2;camera.top=height/2;camera.bottom=-height/2;camera.updateProjectionMatrix();
 prizeCamera.left=-2.4*aspect;prizeCamera.right=2.4*aspect;prizeCamera.top=2.4;prizeCamera.bottom=-2.4;prizeCamera.updateProjectionMatrix();wake();
}
function loadCapsules(){
 bodies=makeCapsules();
 // Settle the shallow pile before first paint instead of spending idle frames.
 for(let i=0;i<150;i++)stepCapsules(bodies,1/60);
 bodies.forEach(body=>{body.vx=body.vy=body.vz=0});settle=0;accumulator=0;updateInstances();
}
function resetGame(){
 if(paid?.state()?.busy||paid?.state()?.selling)return;
 if(paidCard){showPaidResult();return}
 releaseInput();clearResult();nudgeCount=0;lastNudgeAt=-Infinity;homeClaw();
 if(!ready){location.reload();return}
 setPhase('ready',paid?.state()?.intent?'Resume your pending opening using the same request.':'Fresh mystery capsules. Move left or right and drop the claw.');
 panels.closeAll({restoreFocus:false});loadCapsules();wake();
}
function fallback(message='The 3D view isn’t available in this browser. Try a browser with 3D graphics enabled.'){
 ready=false;cancelAnimationFrame(tickId);tickId=0;releaseInput();phase='unavailable';view='machine';updateControls();host.replaceChildren();
 const note=document.createElement('p');note.className='claw-renderer-fallback';note.textContent=message;host.append(note);announce('3D view unavailable. Reload or enable graphics before starting an opening.');
}
function startReveal(){
 if(phase!=='won'||!selected||paused)return;
 ensureStageVisible();
 capsuleCaption('Opening your capsule…','Your card is inside.');
 void sound.unlock();setPhase('opening','Opening your capsule…');
}
function showRevealDialog(){
 if(!paidCard)return;
 paid.presentCard(paidCard);
 if(!hasOpened){hasOpened=true;opened++;$('#claw-count').textContent=opened+' capsule'+(opened===1?'':'s')+' opened';void catches?.refresh()}
 setPhase('revealed','You revealed '+paidCard.name+'. Your card is saved to My items.');panels.open(reveal);
 sound.play('reveal',wonTier);
}
function playAgain(){
 if(!ready||!paid?.finish())return;paidCard=null;playGeneration++;releaseInput();clearResult();homeClaw();
 if(!bodies.some(b=>!b.delivered))loadCapsules();
 setPhase('ready','Ready for another mystery capsule. Move left or right, then drop.');
 panels.closeAll({restoreFocus:false});drop.focus({preventScroll:true});window.scrollTo({top:0,left:0,behavior:motion.matches?'instant':'smooth'});
}
function showPaidResult(){
 sound.stop();
 const presented=grabbed||targetBody;if(presented){presented.held=false;presented.delivered=true;presented.hidden=true}
 releaseInput();selected=grabbed||targetBody||bodies[0];view='capsule';host.style.opacity='1';
 wonTier=displayedTier=Math.max(0,TIERS.findIndex(value=>value.name===paidCard.rarity));
 resetPrizePose();prizeBall.position.y=0;colorPrize(displayedTier);finishCapsule();
}
function skipAnimation(){
 if(!ready||!paidCard||restingPhases.has(phase)||paused)return;
 sound.stop();releaseInput();settle=0;
 const presented=grabbed||targetBody;if(presented){presented.held=false;presented.delivered=true;presented.hidden=true}
 selected=grabbed||targetBody;view='capsule';host.style.opacity='1';
 wonTier=displayedTier=Math.max(0,TIERS.findIndex(value=>value.name===paidCard.rarity));
 resetPrizePose();prizeBall.position.y=0;colorPrize(displayedTier);showRevealDialog();
}
drop.addEventListener('click',()=>void dropClaw());open.addEventListener('click',startReveal);reset.addEventListener('click',resetGame);$('#claw-play-again').addEventListener('click',playAgain);
skip?.addEventListener('click',skipAnimation);
$('#claw-mute').addEventListener('click',()=>{
 const state=sound.snapshot();
 const attempt=!state.muted&&state.needsGesture?sound.unlock():sound.setMuted(!state.muted);
 void attempt.then(ready=>{if(ready)sound.play('click')});
});
window.addEventListener('storage',event=>{if(event.key==='rippr:claw-muted')sound.sync()});
document.querySelectorAll('[data-close-help]').forEach(button=>button.addEventListener('click',()=>panels.close(help)));
$('#claw-help-open').addEventListener('click',()=>panels.open(help));
document.querySelectorAll('[data-close-reveal]').forEach(button=>button.addEventListener('click',()=>panels.close(reveal)));
reveal.addEventListener('close',()=>{
 if(!reveal.open&&phase==='revealed'){
  resetPrizePose();prizeBall.position.y=0;colorPrize(displayedTier);capsuleCaption('Ready to open','Tap the capsule to view your card again.');
  setPhase('won');if(!panels.isOpen())open.focus({preventScroll:true});
 }
});
window.addEventListener('keydown',event=>{
 if(!ready||phase!=='ready'||view!=='machine'||panels.isOpen()||event.ctrlKey||event.metaKey||event.altKey||!host.closest('main').contains(document.activeElement))return;
 const key=event.key.length===1?event.key.toLowerCase():event.key;
 if(['ArrowLeft','ArrowRight','a','d'].includes(key)){event.preventDefault();if(!moving())void sound.unlock().then(ready=>{if(ready&&moving())sound.play('move')});keys.add(key);wake()}
 else if(key==='m'&&event.target===host&&!event.repeat){event.preventDefault();const body=catchCandidate(bodies,claw.x,claw.z);if(body)nudgeBall({id:body.id,offsetX:0,offsetZ:.3})}
 else if((event.code==='Space'||event.key==='Enter')&&event.target===host&&!event.repeat){event.preventDefault();dropClaw()}
});
window.addEventListener('keyup',event=>keys.delete(event.key.length===1?event.key.toLowerCase():event.key));
host.addEventListener('pointerdown',event=>{
 if(!event.isPrimary){pendingTap=null;return}
 if(event.button!==0||!canNudge())return;
 const hit=hitCapsule(event.clientX,event.clientY);
 pendingTap=hit?{...hit,pointer:event.pointerId,x:event.clientX,y:event.clientY,started:performance.now()}:null;
 // Keep native vertical scrolling: never capture or cancel a touch here.
});
host.addEventListener('pointermove',event=>{
 if(pendingTap?.pointer===event.pointerId&&Math.hypot(event.clientX-pendingTap.x,event.clientY-pendingTap.y)>10)pendingTap=null;
 if(event.pointerType==='mouse')host.classList.toggle('is-capsule-hover',Boolean(hitCapsule(event.clientX,event.clientY)));
});
host.addEventListener('pointerleave',()=>{host.classList.remove('is-capsule-hover');pendingTap=null});
host.addEventListener('contextmenu',()=>{pendingTap=null});
window.addEventListener('pointercancel',event=>{if(pendingTap?.pointer===event.pointerId)pendingTap=null});
window.addEventListener('pointerup',event=>{
 const tap=pendingTap;if(!tap||tap.pointer!==event.pointerId)return;pendingTap=null;
 if(performance.now()-tap.started>700||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>10)return;
 const rect=host.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)return;
 nudgeBall(tap);
});
for(const button of document.querySelectorAll('[data-claw-dir]')){
 button.addEventListener('pointerdown',event=>{
  if(phase!=='ready'||view!=='machine'||event.button!==0||!event.isPrimary)return;
  event.preventDefault();pressedDirection=button.dataset.clawDir;button._clawPointer=event.pointerId;button.classList.add('is-active');button.setPointerCapture(event.pointerId);wake();
  void sound.unlock().then(ready=>{if(ready&&pressedDirection)sound.play('move')});
 });
 for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,()=>{pressedDirection=null;button.classList.remove('is-active')});
 button.addEventListener('click',event=>{if(event.detail===0&&phase==='ready'&&view==='machine'){claw.x=clamp(claw.x+(button.dataset.clawDir==='left'?-.22:.22),-BOUNDS.x,BOUNDS.x);wake()}});
}
window.RipprClaw=Object.freeze({snapshot:()=>({
 phase,view,claw:{x:claw.x,y:claw.y,z:claw.z},
 capsules:bodies.map(({id,x,y,z,radius,rarity,held,delivered})=>({id,x,y,z,radius,rarity,held,delivered})),
 grabbedId:grabbed?.id||null,selectedId:selected?.id||null,awardedItemId:paidCard?.id||null,rendererReady:ready,paused:paused||!intersecting,frameCount,
 reducedMotion:motion.matches,neutral:true,displayedTier,wonTier,rarityHistory:[...rarityHistory],nudgeCount,
 muted:sound.snapshot().muted,audio:sound.snapshot()
})});
motion.addEventListener('change',wake);
paid=connectPaidClaw({
 panels,
 onResume:()=>void dropClaw(true),onKeep:playAgain,onAgain:playAgain,
 onUpdate:(state,{identityChanged})=>{
  if(identityChanged){
   playGeneration++;paidCard=null;releaseInput();
   if(ready){clearResult();homeClaw();loadCapsules();setPhase('ready')}
   $('#claw-reveal-name').textContent='Your next discovery';$('#claw-reveal-art').removeAttribute('src');$('#claw-reveal-value').textContent='';
  }
  updateControls();
 }
});
try{setupScene()}catch{fallback()}
catches=connectClawCatches();
