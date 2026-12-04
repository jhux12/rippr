/* Free-practice 3D claw checks. All services are blocked; no account can be read or changed. */
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const demoBundle=fs.existsSync(path.join(root,'claw.js'))?fs.readFileSync(path.join(root,'claw.js')):Buffer.from(require('esbuild').buildSync({entryPoints:[path.join(root,'src/claw.js')],bundle:true,minify:true,format:'iife',target:['es2020'],write:false}).outputFiles[0].contents);
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.wav':'audio/wav'};
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function fixture(browser,width,{webgl=true,reduced=true}={}){
 const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:reduced?'reduce':'no-preference'}),errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());requests.push({url:url.href,method:request.method()});
  assert.equal(url.origin,origin,'The claw demo cannot contact an external service');assert.equal(request.method(),'GET','Practice makes no write request');
  if(url.pathname==='/claw.js')return route.fulfill({body:demoBundle,contentType:'application/javascript'});
  const name=/^\/claw\/?$/.test(url.pathname)?'claw.html':url.pathname.slice(1),file=path.resolve(root,name);
  assert(file.startsWith(root+path.sep),'Local routes cannot escape the site checkout');if(!fs.existsSync(file))return route.abort();
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(({webgl})=>{
  window.clawServiceCalls=0;window.fixtureHidden=false;
  const requestFrame=window.requestAnimationFrame.bind(window),cancelFrame=window.cancelAnimationFrame.bind(window),gameFrames=new Set();
  window.clawRafPeak=0;window.clawRafPending=()=>gameFrames.size;
  window.requestAnimationFrame=function(callback){
   if(!new Error().stack?.includes('/claw.js'))return requestFrame(callback);
   const id=requestFrame(time=>{gameFrames.delete(id);callback(time)});gameFrames.add(id);clawRafPeak=Math.max(clawRafPeak,gameFrames.size);return id;
  };
  window.cancelAnimationFrame=function(id){gameFrames.delete(id);return cancelFrame(id)};
  window.clawGLCounts={};
  for(const kind of ['Buffer','Texture','Program','Shader','Framebuffer','Renderbuffer']){
   const seen=new WeakSet();clawGLCounts[kind]=0;
   for(const Context of [window.WebGLRenderingContext,window.WebGL2RenderingContext]){
    if(!Context)continue;const proto=Context.prototype;
    for(const operation of ['create','delete']){
     const name=operation+kind,descriptor=Object.getOwnPropertyDescriptor(proto,name);if(!descriptor||typeof descriptor.value!=='function')continue;
     const native=descriptor.value;Object.defineProperty(proto,name,{...descriptor,value:function(...args){const value=native.apply(this,args),object=operation==='create'?value:args[0];if(object){if(operation==='create'&&!seen.has(object)){seen.add(object);clawGLCounts[kind]++}else if(operation==='delete'&&seen.has(object)){seen.delete(object);clawGLCounts[kind]--}}return value}});
    }
   }
  }
  window.clawTransitions=[];
  document.addEventListener('DOMContentLoaded',()=>{
   const host=document.querySelector('#claw-scene');if(!host)return;
   new MutationObserver(()=>{const state=window.RipprClaw?.snapshot();if(state){const entry={phase:state.phase,tier:state.displayedTier};const previous=clawTransitions.at(-1);if(!previous||previous.phase!==entry.phase||previous.tier!==entry.tier)clawTransitions.push(entry)}}).observe(host,{attributes:true,attributeFilter:['data-phase']});
  });
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureHidden});
  window.RipprAccount={act:async()=>{clawServiceCalls++;throw Error('The claw is practice only')}};
  window.RipprFirebase=new Proxy({}, {get(){clawServiceCalls++;throw Error('The claw cannot access Firebase')}});
  if(!webgl){const native=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return /webgl/i.test(kind)?null:native.call(this,kind,...args)}}
 },{webgl});
 await page.goto(origin+(width===768?'/claw/':'/claw'),{waitUntil:'domcontentloaded',timeout:60000});await page.evaluate(()=>document.fonts.ready);
 return{page,errors,requests};
}
async function touchTarget(page,selector){
 const box=await page.locator(selector).boundingBox();
 assert(box&&box.width>=43.5&&box.height>=43.5,'44px control: '+selector);
}
async function geometry(page,width,{prize=false}={}){
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal document overflow at '+width);
 const scene=await page.locator('#claw-scene').boundingBox();
 assert(scene&&scene.width>200&&scene.height>180,'The main view remains substantial');
 for(const selector of ['#claw-drop','#claw-mute','#claw-reset','[data-claw-dir="left"]','[data-claw-dir="right"]'])await touchTarget(page,selector);
 if(prize)await touchTarget(page,'#claw-open');
 assert.equal(await page.locator('[data-claw-dir]').count(),2,'The machine has left/right controls only');
 assert.equal(await page.locator('#claw-joystick,[data-claw-dir="up"],[data-claw-dir="down"]').count(),0,'No joystick or depth controls remain');
 assert.equal(await page.locator('.claw-control-deck button').count(),3,'Only left, right and Drop Claw are on the machine');
 const body=await page.locator('body').innerText();
 assert(/practice/i.test(body),'Practice is clearly labeled');
 assert(!/cash win|jackpot|deposit to|pay to/i.test(body),'Demo never promises paid/cash prizes');
}
const snap=page=>page.evaluate(()=>window.RipprClaw.snapshot());
const phase=(page,value)=>page.waitForFunction(expected=>window.RipprClaw?.snapshot().phase===expected,value,{timeout:30000});
async function ready(page){await page.waitForFunction(()=>window.RipprClaw?.snapshot().rendererReady&&window.RipprClaw.snapshot().phase==='ready',null,{timeout:30000})}
async function idle(page){
 await page.evaluate(()=>{window.fixtureLastFrame=-1;window.fixtureIdleSince=performance.now()});
 await page.waitForFunction(()=>{const count=RipprClaw.snapshot().frameCount;if(count!==fixtureLastFrame){fixtureLastFrame=count;fixtureIdleSince=performance.now()}return clawRafPending()===0&&performance.now()-fixtureIdleSince>250},null,{polling:100,timeout:45000});
}
async function keyMove(page,key,predicate){
 await page.locator('#claw-scene').focus();await page.keyboard.down(key);
 try{await page.waitForFunction(predicate,null,{timeout:25000})}catch(error){console.error('Keyboard timeout:',key,await snap(page));throw error}finally{await page.keyboard.up(key)}
 await frame(page);
}
async function drop(page,keyboard=false){
 await page.evaluate(()=>{clawTransitions=[]});
 if(keyboard){await page.locator('#claw-scene').focus();await page.keyboard.press('Space')}else await page.locator('#claw-drop').click();
 await page.waitForFunction(()=>window.RipprClaw.snapshot().phase!=='ready');
 assert(await page.locator('#claw-drop').isDisabled(),'A drop cannot repeat while the capsule is being won');
 assert(await page.locator('#claw-open').isDisabled(),'The capsule cannot open before the rarity ladder finishes');
}
async function reset(page){
 await page.locator('#claw-reset').click();await ready(page);
 const current=await snap(page);assert.equal(current.view,'machine');assert.equal(current.selectedId,null);
 assert(await page.locator('#claw-open').isDisabled(),'Reset clears the pending card');
 assert(!await page.locator('#claw-prize-view').isVisible(),'Reset returns to the full machine');
}
async function checkWin(page,expectedTier){
 await phase(page,'won');const current=await snap(page);
 assert.equal(current.view,'capsule','The delivered capsule takes over the main glass view');
 assert.equal(current.wonTier,expectedTier);assert.equal(current.displayedTier,expectedTier);
 assert.deepEqual(current.rarityHistory,Array.from({length:expectedTier+1},(_,i)=>i),'The capsule returns once at every rarity and stops at its actual tier');
 const transitions=await page.evaluate(()=>clawTransitions.filter(entry=>['capsule-enter','capsule-exit'].includes(entry.phase)));
 const expected=[];for(let index=0;index<=expectedTier;index++){expected.push({phase:'capsule-enter',tier:index});if(index<expectedTier)expected.push({phase:'capsule-exit',tier:index})}
 assert.deepEqual(transitions,expected,'Each upgrade physically exits and drops back in rather than changing color in place');
 assert(current.selectedId);assert(current.capsules.find(body=>body.id===current.selectedId)?.delivered,'The result came from a physical delivered capsule');
 assert(await page.locator('#claw-prize-view').isVisible());assert(await page.locator('#claw-open').isVisible());assert(await page.locator('#claw-open').isEnabled());
 assert(await page.locator('#claw-drop').isDisabled(),'A new grab cannot overwrite the unopened capsule');
 return current;
}
async function revealAndReturn(page,expectedId){
 const openedBefore=parseInt(await page.locator('#claw-count').textContent(),10);
 await page.locator('#claw-open').click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open,null,{timeout:15000});
 assert.equal((await snap(page)).selectedId,expectedId);
 assert.equal(parseInt(await page.locator('#claw-count').textContent(),10),openedBefore+1,'A capsule is counted when opened');
 assert(/practice/i.test(await page.locator('#claw-reveal').textContent()));assert(!/\$\d/.test(await page.locator('#claw-reveal').textContent()));
 await page.waitForFunction(()=>document.querySelector('#claw-reveal-art').naturalWidth>0);
 for(let tab=0;tab<3;tab++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>document.activeElement===document.body||Boolean(document.activeElement.closest('#claw-reveal'))),'The modal keeps focus out of the machine')}
 await page.keyboard.press('Escape');await phase(page,'won');
 await page.waitForFunction(()=>document.activeElement.id==='claw-open',null,{timeout:2000});
 await page.locator('#claw-open').click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
 assert.equal((await snap(page)).selectedId,expectedId,'Reopening does not award another capsule');
 assert.equal(parseInt(await page.locator('#claw-count').textContent(),10),openedBefore+1,'Reopening does not count the same capsule twice');
 await page.locator('#claw-play-again').click();await ready(page);
 assert(await page.locator('#claw-open').isDisabled());assert.equal((await snap(page)).view,'machine');
}
async function steerTo(page,x){
 const before=await snap(page);if(Math.abs(before.claw.x-x)<.07)return;
 const direction=before.claw.x<x?1:-1,key=direction>0?'ArrowRight':'ArrowLeft';
 await page.locator('#claw-scene').focus();await page.keyboard.down(key);
 try{await page.waitForFunction(({x,direction})=>direction>0?RipprClaw.snapshot().claw.x>=x-.05:RipprClaw.snapshot().claw.x<=x+.05,{x,direction},{timeout:25000})}finally{await page.keyboard.up(key)}
 await frame(page);
 assert(Math.abs((await snap(page)).claw.x-x)<.25,'Real keyboard controls reach the intended horizontal lane');
}
function laneFor(snapshot,tier,predict){
 const ranges=[];let range=null;
 for(let x=-2.8;x<=2.8;x+=.025){const body=predict(snapshot.capsules,x,1.15);if(body?.rarity===tier){if(range&&range.id===body.id)range.end=x;else{range={id:body.id,start:x,end:x};ranges.push(range)}}else range=null}
 ranges.sort((a,b)=>(b.end-b.start)-(a.end-a.start));assert(ranges[0],tier+' has a horizontally reachable capsule');return(ranges[0].start+ranges[0].end)/2;
}
function noWrites(page,requests,errors){assert.deepEqual(errors,[]);assert(requests.every(request=>request.method==='GET'));return page.evaluate(()=>clawServiceCalls).then(count=>assert.equal(count,0))}
async function endpointLadders(browser,predict){
  const {page,errors,requests}=await fixture(browser,390);await ready(page);await idle(page);
  for(const [name,index]of[['Common',0],['Legendary',5]]){
   const lane=laneFor(await snap(page),name,predict);await steerTo(page,lane);await drop(page);const won=await checkWin(page,index);await revealAndReturn(page,won.selectedId);await reset(page);await idle(page);
  }
  await noWrites(page,requests,errors);await page.close();console.log('PASS claw Common single drop and Legendary complete gray-to-gold ladder');
 }
async function offscreenActivation(browser){
 const {page,errors,requests}=await fixture(browser,390);await ready(page);await idle(page);
 await page.setViewportSize({width:390,height:280});
 await page.evaluate(()=>{const space=document.createElement('div');space.style.height='900px';space.setAttribute('aria-hidden','true');document.body.append(space);scrollTo(0,document.documentElement.scrollHeight)});
 await page.waitForFunction(()=>RipprClaw.snapshot().paused);
 await page.locator('#claw-drop').evaluate(button=>button.focus({preventScroll:true}));await page.keyboard.press('Enter');
 await checkWin(page,2);
 assert(await page.locator('#claw-scene').evaluate(host=>{const rect=host.getBoundingClientRect();return rect.bottom>0&&rect.top<innerHeight}),'Offscreen keyboard Drop brings the main view back and completes');
 await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await page.waitForFunction(()=>RipprClaw.snapshot().paused);
 await page.locator('#claw-open').evaluate(button=>button.focus({preventScroll:true}));await page.keyboard.press('Enter');
 await page.waitForFunction(()=>document.querySelector('#claw-reveal').open,null,{timeout:15000});
 await noWrites(page,requests,errors);await page.close();console.log('PASS claw offscreen keyboard Drop and Tap restore the main view without stalled animations');
}
(async()=>{
 const {catchCandidate:predict}=await import(path.join(root,'src/claw-model.js'));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 if(process.env.CLAW_OFFSCREEN_ONLY){await offscreenActivation(browser);return}
 if(process.env.CLAW_LADDER_ONLY){await endpointLadders(browser,predict);return}
 for(const width of (process.env.CLAW_WIDTHS||'320,390,768,1440').split(',').map(Number)){
  const {page,errors,requests}=await fixture(browser,width);await ready(page);await idle(page);await geometry(page,width);
  assert.equal(await page.locator('#claw-scene canvas').count(),1,'One renderer owns the machine and capsule views');
  const initial=await snap(page);assert(initial.capsules.length>=70,'The glass starts full of capsules');assert.equal(initial.neutral,true,'All machine capsules are gray and conceal their tiers');
  assert.equal(new Set(initial.capsules.map(body=>body.rarity)).size,6,'All six practice tiers exist in the pile');
  assert.equal(initial.view,'machine');assert(!await page.locator('#claw-prize-view').isVisible());
  if([390,1440].includes(width))await page.screenshot({path:`/tmp/rippr-claw-v2-gray-${width}.png`,fullPage:true});
  assert(!requests.some(request=>/grail-|solar-flare|wild-bloom/.test(request.url)),'Card artwork is not downloaded or displayed before opening');
  await page.evaluate(()=>{const copy=RipprClaw.snapshot();copy.claw.x=999;copy.capsules[0].x=999});assert(Math.abs((await snap(page)).claw.x)<10,'Diagnostics cannot mutate the game');
  await keyMove(page,'ArrowRight',()=>RipprClaw.snapshot().claw.x>.35);assert.equal((await snap(page)).claw.z,initial.claw.z,'Horizontal steering never moves in depth');
  const held=await snap(page);await page.keyboard.down('ArrowUp');await page.waitForTimeout(150);await page.keyboard.up('ArrowUp');await page.keyboard.down('w');await page.waitForTimeout(100);await page.keyboard.up('w');assert.deepEqual((await snap(page)).claw,held.claw,'Depth keys do not move the claw');
  const scene=await page.locator('#claw-scene').boundingBox();await page.mouse.move(scene.x+scene.width*.25,scene.y+scene.height*.5);await page.mouse.down();await page.mouse.move(scene.x+scene.width*.8,scene.y+scene.height*.6,{steps:5});await page.mouse.up();await frame(page);assert.deepEqual((await snap(page)).claw,held.claw,'Dragging the glass does not introduce extra machine controls');
  await page.locator('[data-claw-dir="left"]').focus();await page.keyboard.press('Enter');await frame(page);assert((await snap(page)).claw.x<held.claw.x,'Direction buttons operate through the keyboard');await reset(page);await idle(page);
  const machineBounds=await page.locator('#claw-scene').boundingBox();await drop(page,width===390);const won=await checkWin(page,2);await geometry(page,width,{prize:true});
  const prizeBounds=await page.locator('#claw-scene').boundingBox();assert(Math.abs(prizeBounds.width-machineBounds.width)<1&&Math.abs(prizeBounds.height-machineBounds.height)<1,'The main glass view keeps its size during the capsule takeover');
  if([390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`/tmp/rippr-claw-v2-won-${width}.png`,fullPage:true})}
  await idle(page);assert.equal(await page.evaluate(()=>clawRafPending()),0,'The final rarity waits for a tap without continuing to animate');
  await revealAndReturn(page,won.selectedId);await reset(page);
  await drop(page);await reset(page);await page.waitForTimeout(400);assert.equal((await snap(page)).phase,'ready','Reset during a grab cannot finish an old reward');
  const help=page.getByRole('button',{name:/how to play/i});await help.click();assert(await page.locator('#claw-help').evaluate(dialog=>dialog.open));await page.keyboard.press('Escape');
  const mute=page.locator('#claw-mute'),before=await mute.getAttribute('aria-pressed');await mute.click();assert.notEqual(await mute.getAttribute('aria-pressed'),before);
  await noWrites(page,requests,errors);await idle(page);assert.equal(await page.evaluate(()=>clawRafPeak),1,'Only one game animation loop is ever scheduled');
  await page.close();console.log(`PASS claw v2 ${width}px: full gray pile, left/right/drop only, capsule takeover, correct rarity ladder, tap/reopen, reset and isolation`);
 }
 await endpointLadders(browser,predict);
 {
  const {page,errors,requests}=await fixture(browser,390,{reduced:false});await ready(page);await drop(page);
  await page.waitForFunction(()=>RipprClaw.snapshot().view==='capsule',null,{timeout:30000});
  await page.evaluate(()=>{fixtureHidden=true;document.dispatchEvent(new Event('visibilitychange'))});await frame(page);const paused=await snap(page);assert(paused.paused);
  await page.waitForTimeout(180);assert.deepEqual(await snap(page),paused,'Hiding the tab freezes capsule rarity animation and rendering');
  await page.evaluate(()=>{fixtureHidden=false;document.dispatchEvent(new Event('visibilitychange'))});await checkWin(page,2);
  await reset(page);await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));await frame(page);assert((await snap(page)).paused);await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await ready(page);
  await drop(page);await page.waitForFunction(()=>RipprClaw.snapshot().view==='capsule',null,{timeout:30000});await reset(page);await page.waitForTimeout(500);assert.equal((await snap(page)).view,'machine','Reset during a rarity step restores the machine');assert.equal((await snap(page)).selectedId,null);
  await noWrites(page,requests,errors);await page.close();console.log('PASS claw full-motion rarity suspension, page return and reset during capsule takeover');
 }
 {
  const {page,errors}=await fixture(browser,390);await ready(page);await idle(page);
  const initial=await page.evaluate(()=>({...clawGLCounts})),before=await snap(page);assert(initial.Buffer>0&&initial.Texture>0);await page.waitForTimeout(180);assert.equal((await snap(page)).frameCount,before.frameCount,'An idle full machine stops rendering');
  for(let n=0;n<6;n++){await reset(page);await idle(page)}
  const final=await page.evaluate(()=>({...clawGLCounts}));for(const kind of Object.keys(initial))assert(final[kind]<=initial[kind]+2,`Refills release GPU ${kind} resources (${initial[kind]} -> ${final[kind]})`);
  assert.deepEqual(errors,[]);assert(await page.evaluate(()=>clawRafPeak<=1));await page.close();console.log('PASS claw six-refill GPU stability and idle rendering');
 }
 {
  const {page,errors,requests}=await fixture(browser,390,{webgl:false});await page.waitForFunction(()=>{const state=window.RipprClaw?.snapshot();return state&&state.phase!=='loading'});
  assert.equal((await snap(page)).rendererReady,false);assert(await page.locator('#claw-drop').isDisabled());assert(await page.locator('#claw-open').isDisabled());
  assert(/3d|webgl|browser|graphics/i.test(await page.locator('#claw-status').textContent()));await noWrites(page,requests,errors);await page.close();console.log('PASS claw unavailable-WebGL recovery');
 }
 await offscreenActivation(browser);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
