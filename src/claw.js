import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {TIERS,BOUNDS,makeCapsules,stepCapsules,catchCandidate} from './claw-model.js';

const $=s=>document.querySelector(s),host=$('#claw-scene');
const drop=$('#claw-drop'),open=$('#claw-open'),reset=$('#claw-reset'),status=$('#claw-status'),joystick=$('#claw-joystick'),stick=$('#claw-stick');
const help=$('#claw-help'),reveal=$('#claw-reveal'),motion=matchMedia('(prefers-reduced-motion: reduce)');
let renderer,scene,camera,environment,ready=false,phase='loading',bodies=[],selected=null,grabbed=null,grabs=0,frameCount=0;
let tickId=0,inTick=false,last=0,accumulator=0,settle=2,phaseTime=0,phaseFrom=null,heldDropY=0,paused=document.hidden,suspended=false,intersecting=true;
let keys=new Set(),stickVector={x:0,z:0},aim=null,dragId=null,stickId=null,pressedDirection=null,muted=true,audio=null;
// Drag at capsule-center height so the shallow camera doesn't aim behind the visible ball.
const claw={x:0,y:2.95,z:1.15,grip:1},meshes=new Map(),fingers=[],range=new THREE.Plane(new THREE.Vector3(0,1,0),-.4);
let arm,carriage,bridge,cable,target,chamber,spreadX=1;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const tier=name=>TIERS.find(t=>t.name===name)||TIERS[0];
const textures=new Map();

function announce(text){status.textContent=text}
function updateControls(){
 drop.disabled=!ready||phase!=='ready';open.disabled=!ready||phase!=='won';
 joystick.setAttribute('aria-disabled',String(!ready||phase!=='ready'));
 document.querySelectorAll('[data-claw-dir]').forEach(button=>button.disabled=!ready||phase!=='ready');
 host.dataset.phase=phase;host.setAttribute('aria-busy',String(!['ready','won','revealed','miss','unavailable'].includes(phase)));
}
function setPhase(value,text){phase=value;phaseTime=0;phaseFrom={...claw};if(text)announce(text);updateControls();wake()}
function releaseInput(){keys.clear();stickVector={x:0,z:0};aim=null;pressedDirection=null;stick.style.transform='translate(-50%,-50%)';for(const [node,id]of [[host,dragId],[joystick,stickId]])try{if(id!==null&&node.hasPointerCapture(id))node.releasePointerCapture(id)}catch{}dragId=stickId=null;joystick.classList.remove('is-dragging')}
function tone(frequency=440,duration=.12){
 if(muted||paused)return;
 try{audio??=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')void audio.resume();const oscillator=audio.createOscillator(),gain=audio.createGain();oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,audio.currentTime);gain.gain.setValueAtTime(.055,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+duration);oscillator.connect(gain);gain.connect(audio.destination);oscillator.start();oscillator.stop(audio.currentTime+duration);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect()}}catch{}
}
function capsuleVisual(id,name,filled=true){const node=$(id),card=node.querySelector('.capsule-card');node.style.setProperty('--capsule-color',tier(name).color);node.classList.toggle('is-filled',filled);node.classList.toggle('is-empty',!filled);node.dataset.filled=String(filled);if(card){card.textContent=filled?'':'✦';card.style.backgroundImage=filled?`url("${tier(name).image}")`:'';card.style.backgroundSize='cover';card.style.backgroundPosition='center'}}
function clearResult(){
 selected=grabbed=null;capsuleVisual('#claw-chute-capsule','Rare',false);capsuleVisual('#claw-result-capsule','Rare',false);
 $('#claw-result-title').textContent='Your capsule';$('#claw-result-copy').textContent='Make a grab to find your practice card.';
 $('#claw-result').classList.remove('has-capsule');
}
function win(){
 selected=grabbed;grabs++;$('#claw-count')?.replaceChildren(document.createTextNode(`${grabs} capsule${grabs===1?'':'s'} grabbed`));
 capsuleVisual('#claw-chute-capsule',selected.rarity);capsuleVisual('#claw-result-capsule',selected.rarity);
 $('#claw-result').classList.add('has-capsule');$('#claw-result-title').textContent=tier(selected.rarity).name+' capsule';$('#claw-result-copy').textContent='A practice card is waiting inside.';
 setPhase('won','You grabbed a '+selected.rarity.toLowerCase()+' capsule. Open it to reveal your practice card.');tone(660,.18);
}
function dropClaw(){
 if(!ready||phase!=='ready'||paused)return;releaseInput();grabbed=null;
 const beneath=catchCandidate(bodies,claw.x,claw.z);claw.targetY=beneath?beneath.y+.69:.71;
 setPhase('lowering','Claw dropping. Let’s see what you can grab.');tone(220,.1);
}
function tickPhases(dt){
 phaseTime+=dt;const quick=motion.matches,base=quick?.13:1;
 if(phase==='lowering'){
  const t=ease(phaseTime/(.85*base));claw.y=THREE.MathUtils.lerp(phaseFrom.y,claw.targetY,t);
  if(t===1)setPhase('closing','Closing the claw…');
 }else if(phase==='closing'){
  const t=ease(phaseTime/(.36*base));claw.grip=1-t;
  if(t===1){grabbed=catchCandidate(bodies,claw.x,claw.z);if(grabbed){grabbed.held=true;grabbed.vx=grabbed.vy=grabbed.vz=0}setPhase('lifting',grabbed?'Got a capsule. Lifting it carefully…':'An empty grab. Raising the claw…');tone(grabbed?480:180,.1)}
 }else if(phase==='lifting'){
  const t=ease(phaseTime/(.85*base));claw.y=THREE.MathUtils.lerp(phaseFrom.y,2.95,t);
  if(t===1)setPhase(grabbed?'returning':'miss',grabbed?'Taking your capsule to the chute.':'Just missed. Move closer to a capsule and try again.');
 }else if(phase==='returning'){
  const t=ease(phaseTime/(1.05*base));claw.x=THREE.MathUtils.lerp(phaseFrom.x,2.45,t);claw.z=THREE.MathUtils.lerp(phaseFrom.z,1.2,t);
  if(t===1){heldDropY=grabbed.y;grabbed.held=false;grabbed.delivered=true;setPhase('delivering','Capsule dropping into your prize chute…')}
 }else if(phase==='delivering'){
  const t=clamp(phaseTime/(.8*base),0,1);claw.grip=ease(t*2);grabbed.y=THREE.MathUtils.lerp(heldDropY,-.7,t*t);grabbed.x=2.45;grabbed.z=1.2;
  if(t===1){meshes.get(grabbed.id).visible=false;setPhase('homing','Your capsule is ready. Returning the claw…')}
 }else if(phase==='homing'){
  const t=ease(phaseTime/(.6*base));claw.x=THREE.MathUtils.lerp(phaseFrom.x,0,t);claw.z=THREE.MathUtils.lerp(phaseFrom.z,1.15,t);
  if(t===1)win();
 }else if(phase==='miss'){
  claw.grip=ease(phaseTime/(.35*base));if(phaseTime>.9*base)setPhase('ready');
 }
 if(grabbed?.held){grabbed.x=claw.x;grabbed.y=claw.y-.64;grabbed.z=claw.z}
}
function advance(dt){
 const active=phase!=='ready'&&phase!=='won'&&phase!=='revealed';
 if(phase==='ready'){
  let x=stickVector.x,z=stickVector.z;
  if(keys.has('ArrowLeft')||keys.has('a'))x--;if(keys.has('ArrowRight')||keys.has('d'))x++;
  if(keys.has('ArrowUp')||keys.has('w'))z--;if(keys.has('ArrowDown')||keys.has('s'))z++;
  if(pressedDirection==='left')x--;if(pressedDirection==='right')x++;if(pressedDirection==='up')z--;if(pressedDirection==='down')z++;
  const length=Math.hypot(x,z);if(length){aim=null;x/=Math.max(1,length);z/=Math.max(1,length);claw.x=clamp(claw.x+x*2.4*dt,-BOUNDS.x,BOUNDS.x);claw.z=clamp(claw.z+z*2.4*dt,-BOUNDS.z,BOUNDS.z)}
  if(aim){claw.x=THREE.MathUtils.damp(claw.x,aim.x,14,dt);claw.z=THREE.MathUtils.damp(claw.z,aim.z,14,dt);if(Math.hypot(claw.x-aim.x,claw.z-aim.z)<.007)aim=null}
 }
 if(active)tickPhases(dt);
 if(settle>0){accumulator+=dt;while(accumulator>=1/60){stepCapsules(bodies,1/60);accumulator-=1/60}settle-=dt}
 for(const b of bodies){const mesh=meshes.get(b.id);if(mesh){mesh.position.set(b.x*spreadX,b.y,b.z);if(!b.held&&!b.delivered)mesh.rotation.y=b.z*.18}}
 if(arm){arm.position.set(claw.x*spreadX,claw.y,claw.z);for(const finger of fingers)finger.scale.x=1+claw.grip*.55;carriage.position.set(claw.x*spreadX,0,claw.z);bridge.position.x=claw.x*spreadX;const length=Math.max(.06,3.68-claw.y);cable.scale.y=length;cable.position.set(claw.x*spreadX,claw.y+length/2,claw.z);target.position.set(claw.x*spreadX,.018,claw.z)}
}
function moving(){return keys.size||pressedDirection||stickId!==null||aim||Math.hypot(stickVector.x,stickVector.z)>.01}
function wake(){if(ready&&!paused&&intersecting&&!tickId&&!inTick){last=performance.now();tickId=requestAnimationFrame(tick)}}
function tick(now){
 tickId=0;if(!ready||paused||!intersecting)return;
 const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;inTick=true;
 try{advance(dt);renderer.render(scene,camera);frameCount++}finally{inTick=false}
 if(settle>0||moving()||!['ready','won','revealed'].includes(phase))tickId=requestAnimationFrame(tick);
}
function suspend(){paused=document.hidden||suspended;if(paused){releaseInput();cancelAnimationFrame(tickId);tickId=0;void audio?.suspend()}else wake()}
document.addEventListener('visibilitychange',suspend);window.addEventListener('pagehide',()=>{suspended=true;suspend()});window.addEventListener('pageshow',()=>{suspended=false;suspend()});window.addEventListener('blur',releaseInput);

function material(color,metalness=.65,roughness=.28){return new THREE.MeshStandardMaterial({color,metalness,roughness})}
function mesh(geometry,mat,parent=scene,x=0,y=0,z=0){const item=new THREE.Mesh(geometry,mat);item.position.set(x,y,z);parent.add(item);return item}
function box(w,h,d,mat,parent,x=0,y=0,z=0){return mesh(new THREE.BoxGeometry(w,h,d),mat,parent,x,y,z)}
function tube(points,r,mat,parent){return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),18,r,8,false),mat,parent)}
function setupScene(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(devicePixelRatio||1,innerWidth<700?1.35:1.75));renderer.setClearColor('#04111b');renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
 renderer.domElement.setAttribute('aria-hidden','true');host.replaceChildren(renderer.domElement);renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();fallback('The 3D view was interrupted. Reset the demo to try again.')});
 scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-4,4,2.6,-2.6,.1,40);camera.position.set(0,5,14);camera.lookAt(0,1.95,0);
 const generator=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();environment=generator.fromScene(room,.045).texture;scene.environment=environment;scene.environmentIntensity=.65;room.dispose();generator.dispose();
 scene.add(new THREE.HemisphereLight(0xc4efff,0x122139,1.3));
 const key=new THREE.DirectionalLight(0xfff7e6,2.2);key.position.set(-2,7,4);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-4;key.shadow.camera.right=4;key.shadow.camera.top=4;key.shadow.camera.bottom=-4;key.shadow.normalBias=.035;scene.add(key);
 for(const x of [-3,3]){const light=new THREE.PointLight(0x00e6ee,9,9,2);light.position.set(x,3.3,.3);scene.add(light)}
 const chrome=material('#a6b7c6',1,.18),dark=material('#12232f',.8,.34),cyan=new THREE.MeshStandardMaterial({color:0x00e7e9,emissive:0x00dce7,emissiveIntensity:2,roughness:.3});
 // The chamber widens on desktop without distorting the claw or capsules.
 chamber=new THREE.Group();scene.add(chamber);
 // Reflective shallow cabinet with physical side/back panels and a delivery well.
 const floorShape=new THREE.Shape();floorShape.moveTo(-3.3,-2.05);floorShape.lineTo(3.3,-2.05);floorShape.lineTo(3.3,2.05);floorShape.lineTo(-3.3,2.05);floorShape.closePath();const hole=new THREE.Path();hole.absarc(2.45,-1.2,.45,0,Math.PI*2,true);floorShape.holes.push(hole);
 const floor=mesh(new THREE.ShapeGeometry(floorShape),material('#0b202f',.12,.23),chamber);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
 box(6.7,3.9,.07,material('#071826',.4,.42),chamber,0,1.95,-2.06);
 for(const x of [-3.3,3.3]){box(.08,3.9,4.1,dark,chamber,x,1.95,0);box(.04,3.8,.04,cyan,chamber,x*.984,1.9,-1.98)}
 for(const z of [-1.98,1.98]){box(6.6,.1,.09,chrome,chamber,0,3.86,z);box(6.5,.026,.026,cyan,chamber,0,.08,z)}
 // Ceiling track, traveling gantry and trolley.
 for(const z of [-1.55,1.55]){const rail=mesh(new THREE.CylinderGeometry(.07,.07,6.4,16),chrome,chamber,0,3.72,z);rail.rotation.z=Math.PI/2}
 bridge=new THREE.Group();scene.add(bridge);box(.3,.2,3.65,dark,bridge,0,3.69,0);for(const z of [-1.55,1.55])box(.65,.28,.4,chrome,bridge,0,3.72,z);
 carriage=new THREE.Group();scene.add(carriage);box(.53,.3,.62,chrome,carriage,0,3.52,0);box(.3,.025,.15,cyan,carriage,0,3.35,.32);
 cable=mesh(new THREE.CylinderGeometry(.026,.026,1,12),material('#667888',.8,.38));
 arm=new THREE.Group();scene.add(arm);mesh(new THREE.CylinderGeometry(.19,.23,.35,24),chrome,arm,0,.04,0);mesh(new THREE.CylinderGeometry(.236,.236,.07,24),dark,arm,0,-.11,0);mesh(new THREE.TorusGeometry(.18,.022,8,24),cyan,arm,0,.07,.195).rotation.x=0;
 for(let i=0;i<3;i++){const pivot=new THREE.Group();pivot.rotation.y=i*Math.PI*2/3+Math.PI/6;arm.add(pivot);const bend=new THREE.Group();pivot.add(bend);tube([new THREE.Vector3(.16,-.1,0),new THREE.Vector3(.42,-.31,0),new THREE.Vector3(.49,-.57,0),new THREE.Vector3(.32,-.77,0)],.055,chrome,bend);mesh(new THREE.SphereGeometry(.09,12,8),dark,bend,.19,-.15,0);fingers.push(bend)}
 target=mesh(new THREE.TorusGeometry(.4,.018,8,48),cyan);target.rotation.x=-Math.PI/2;
 const chute=mesh(new THREE.TorusGeometry(.45,.045,8,48),chrome,chamber,2.45,.02,1.2);chute.rotation.x=-Math.PI/2;const well=mesh(new THREE.CylinderGeometry(.44,.44,.8,32,1,true),dark,chamber,2.45,-.4,1.2);well.material.side=THREE.DoubleSide;const wellGlow=mesh(new THREE.TorusGeometry(.41,.016,8,40),cyan,chamber,2.45,-.01,1.2);wellGlow.rotation.x=-Math.PI/2;
 loadCapsules();resize();
 new ResizeObserver(resize).observe(host);
 if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{intersecting=entries[0].isIntersecting;if(intersecting)wake();else{releaseInput();cancelAnimationFrame(tickId);tickId=0}},{rootMargin:'150px'}).observe(host);
 ready=true;setPhase('ready','Move the claw over a capsule, then drop. Practice cards only.');
}
function resize(){if(!renderer||!camera)return;const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);const aspect=w/h,height=Math.max(4.75,7.3/aspect);spreadX=Math.max(1,aspect/1.52);if(chamber)chamber.scale.x=spreadX;camera.left=-height*aspect/2;camera.right=height*aspect/2;camera.top=height/2;camera.bottom=-height/2;camera.updateProjectionMatrix();wake()}
function loadCapsules(){
 // Dispose each shared GPU resource once on refill; keep the small texture cache.
 const geometries=new Set(),materials=new Set();
 for(const group of meshes.values()){group.traverse(item=>{if(item.geometry)geometries.add(item.geometry);if(item.material)materials.add(item.material)});scene.remove(group)}
 for(const geometry of geometries)geometry.dispose();for(const mat of materials)mat.dispose();
 meshes.clear();bodies=makeCapsules();
 const topGeometry=new THREE.SphereGeometry(.4,24,18,0,Math.PI*2,0,Math.PI/2),bottomGeometry=new THREE.SphereGeometry(.4,24,18,0,Math.PI*2,Math.PI/2,Math.PI/2),rim=new THREE.TorusGeometry(.397,.015,8,40),cardGeometry=new THREE.PlaneGeometry(.36,.5);
 const glass=new THREE.MeshPhysicalMaterial({color:'#dcefff',metalness:.08,roughness:.055,transparent:true,opacity:.2,clearcoat:1,side:THREE.FrontSide,depthWrite:false});
 const loader=new THREE.TextureLoader();
 for(const b of bodies){
  const t=tier(b.rarity),group=new THREE.Group();scene.add(group);meshes.set(b.id,group);
  const paint=['#9baebf','#10ac83','#1263e4','#923ae1','#dd3048','#dea516'][TIERS.indexOf(t)];
  const lower=mesh(bottomGeometry,new THREE.MeshPhysicalMaterial({color:paint,metalness:.3,roughness:.2,envMapIntensity:.35,clearcoat:1,clearcoatRoughness:.08}),group);lower.castShadow=true;lower.receiveShadow=true;
  mesh(topGeometry,glass,group);const band=mesh(rim,material(paint,.4,.15),group);band.rotation.x=Math.PI/2;
  if(!textures.has(t.image)){const texture=loader.load(t.image,()=>wake(),undefined,()=>wake());texture.colorSpace=THREE.SRGBColorSpace;textures.set(t.image,texture)}
  const card=new THREE.Group();card.position.set(0,.105,.015);card.rotation.x=-.12;card.rotation.z=(b.x%1)*.18;group.add(card);
  mesh(cardGeometry,new THREE.MeshBasicMaterial({map:textures.get(t.image),side:THREE.DoubleSide}),card,0,0,.014);
  box(.38,.52,.018,material('#8ca0b4',.25,.3),card);
  // A narrow specular streak makes each clear dome readable against the dark glass.
  const glint=mesh(new THREE.TorusGeometry(.395,.007,4,20,1.05),new THREE.MeshBasicMaterial({color:'#d7f8ff',transparent:true,opacity:.65}),group);glint.rotation.set(.45,.3,.6);glint.position.z=.03;
 }
 settle=2;accumulator=0;
}
function resetGame(){
 releaseInput();if(reveal.open)reveal.close();if(help.open)help.close();
 if(!ready){location.reload();return}loadCapsules();claw.x=0;claw.y=2.95;claw.z=1.15;claw.grip=1;clearResult();setPhase('ready','Fresh capsules. Move the claw and make a practice grab.');
}
function fallback(message='The 3D view isn’t available in this browser. Try a browser with 3D graphics enabled.'){
 ready=false;cancelAnimationFrame(tickId);tickId=0;releaseInput();phase='unavailable';updateControls();host.replaceChildren();const note=document.createElement('p');note.className='claw-renderer-fallback';note.textContent=message;host.append(note);announce('3D view unavailable. This is a free practice demo; no account changes were made.');
}
function startReveal(){
 if(phase!=='won'||!selected)return;const t=tier(selected.rarity),art=$('#claw-reveal-art');art.src=t.image;art.alt=t.card+' — illustrative practice card';$('#claw-reveal-name').textContent=t.card;$('#claw-reveal-rarity').textContent=t.name+' · Practice card';reveal.style.setProperty('--capsule-color',t.color);setPhase('revealed','You revealed '+t.card+'. This is a practice card only.');reveal.showModal();tone(740,.18);
}
function playAgain(){if(reveal.open)reveal.close();if(!ready)return;clearResult();claw.x=0;claw.z=1.15;claw.y=2.95;claw.grip=1;if(!bodies.some(b=>!b.delivered))loadCapsules();setPhase('ready','Ready for another grab. Move over a different capsule and drop.');drop.focus({preventScroll:true})}
drop.addEventListener('click',dropClaw);open.addEventListener('click',startReveal);reset.addEventListener('click',resetGame);$('#claw-play-again').addEventListener('click',playAgain);
$('#claw-mute').addEventListener('click',()=>{muted=!muted;$('#claw-mute').setAttribute('aria-pressed',String(muted));$('#claw-mute').setAttribute('aria-label',muted?'Unmute sound':'Mute sound');$('#claw-mute').title=muted?'Unmute sound':'Mute sound';$('#claw-mute').classList.toggle('is-muted',muted);if(muted)void audio?.suspend();else tone(420,.1)});
document.querySelectorAll('[data-close-help]').forEach(button=>button.addEventListener('click',()=>help.close()));
document.querySelectorAll('[data-open-help],#claw-help-trigger,#claw-how,#claw-help-open').forEach(button=>button.addEventListener('click',()=>{releaseInput();help.showModal()}));
document.querySelectorAll('[data-close-reveal]').forEach(button=>button.addEventListener('click',()=>reveal.close()));
reveal.addEventListener('close',()=>{if(phase==='revealed'){setPhase('won');open.focus({preventScroll:true})}});
for(const dialog of [help,reveal])dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close()}});
window.addEventListener('keydown',event=>{
 if(!ready||phase!=='ready'||help.open||reveal.open||event.ctrlKey||event.metaKey||event.altKey||!host.closest('main')?.contains(document.activeElement))return;
 const key=event.key.length===1?event.key.toLowerCase():event.key;
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','w','a','s','d'].includes(key)){event.preventDefault();keys.add(key);wake()}
 else if((event.code==='Space'||event.key==='Enter')&&event.target===host){event.preventDefault();dropClaw()}
});window.addEventListener('keyup',event=>{keys.delete(event.key.length===1?event.key.toLowerCase():event.key)});
const ray=new THREE.Raycaster(),point=new THREE.Vector3();
function aimFrom(event){const r=host.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((event.clientX-r.left)/r.width*2-1,-((event.clientY-r.top)/r.height*2-1)),camera);if(ray.ray.intersectPlane(range,point)){aim={x:clamp(point.x/spreadX,-BOUNDS.x,BOUNDS.x),z:clamp(point.z,-BOUNDS.z,BOUNDS.z)};wake()}}
host.addEventListener('pointerdown',event=>{if(!ready||phase!=='ready'||!event.isPrimary||event.button!==0)return;event.preventDefault();dragId=event.pointerId;host.focus({preventScroll:true});host.setPointerCapture(event.pointerId);aimFrom(event)});
host.addEventListener('pointermove',event=>{if(dragId===event.pointerId&&phase==='ready')aimFrom(event)});
function endDrag(event){if(event.pointerId===dragId){dragId=null;try{host.releasePointerCapture(event.pointerId)}catch{}}}
for(const name of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(name,endDrag);
joystick.addEventListener('pointerdown',event=>{if(!ready||phase!=='ready'||!event.isPrimary||event.button!==0)return;event.preventDefault();stickId=event.pointerId;aim=null;joystick.setPointerCapture(event.pointerId);joystick.classList.add('is-dragging');stickMove(event)});
function stickMove(event){if(stickId!==event.pointerId)return;const r=joystick.getBoundingClientRect(),distance=Math.min(r.width,r.height)*.28;let x=(event.clientX-r.left-r.width/2)/distance,z=(event.clientY-r.top-r.height/2)/distance;const length=Math.hypot(x,z);if(length>1){x/=length;z/=length}stickVector={x,z};stick.style.transform=`translate(calc(-50% + ${x*distance}px),calc(-50% + ${z*distance}px))`;wake()}
joystick.addEventListener('pointermove',stickMove);
function endStick(event){if(event.pointerId===stickId){stickId=null;stickVector={x:0,z:0};stick.style.transform='translate(-50%,-50%)';joystick.classList.remove('is-dragging');try{joystick.releasePointerCapture(event.pointerId)}catch{}}}
for(const name of ['pointerup','pointercancel','lostpointercapture'])joystick.addEventListener(name,endStick);
for(const button of document.querySelectorAll('[data-claw-dir]')){
 button.addEventListener('pointerdown',event=>{if(phase!=='ready')return;event.preventDefault();pressedDirection=button.dataset.clawDir;button.setPointerCapture(event.pointerId);wake()});
 for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,()=>{pressedDirection=null});
 button.addEventListener('click',event=>{if(event.detail===0&&phase==='ready'){const axis=['left','right'].includes(button.dataset.clawDir)?'x':'z',sign=['left','up'].includes(button.dataset.clawDir)?-1:1;claw[axis]=clamp(claw[axis]+sign*.22,-BOUNDS[axis],BOUNDS[axis]);wake()}});
}
window.RipprClaw=Object.freeze({snapshot:()=>({phase,claw:{x:claw.x,y:claw.y,z:claw.z},capsules:bodies.map(({id,x,y,z,radius,rarity,held,delivered})=>({id,x,y,z,radius,rarity,held,delivered})),grabbedId:grabbed?.id||null,selectedId:selected?.id||null,rendererReady:ready,paused:paused||!intersecting,frameCount,reducedMotion:motion.matches})});
motion.addEventListener('change',()=>wake());
try{setupScene()}catch{fallback()}
