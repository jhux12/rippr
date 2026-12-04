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
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureHidden});
  window.RipprAccount={act:async()=>{clawServiceCalls++;throw Error('The claw is practice only')}};
  window.RipprFirebase=new Proxy({}, {get(){clawServiceCalls++;throw Error('The claw cannot access Firebase')}});
  if(!webgl){const native=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return /webgl/i.test(kind)?null:native.call(this,kind,...args)}}
 },{webgl});
 await page.goto(origin+(width===768?'/claw/':'/claw'),{waitUntil:'domcontentloaded',timeout:60000});await page.evaluate(()=>document.fonts.ready);
 return{page,errors,requests};
}
async function touchTarget(page,selector){const box=await page.locator(selector).boundingBox();assert(box&&box.width>=43.5&&box.height>=43.5,'44px control: '+selector)}
async function geometry(page,width){
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal document overflow at '+width);
 const scene=await page.locator('#claw-scene').boundingBox();assert(scene&&scene.width>200&&scene.height>180,'3D stage remains substantial');
 for(const selector of ['#claw-drop','#claw-joystick','#claw-open','#claw-mute','#claw-reset'])await touchTarget(page,selector);
 for(const dir of ['up','down','left','right'])await touchTarget(page,`[data-claw-dir="${dir}"]`);
 assert(await page.locator('body').innerText().then(text=>/practice/i.test(text)),'Practice is clearly labeled');
 const body=await page.locator('body').innerText();assert(!/cash win|jackpot|deposit to|pay to/i.test(body),'Demo never promises a paid/cash prize');
}
const snap=page=>page.evaluate(()=>window.RipprClaw.snapshot());
const phase=(page,value)=>page.waitForFunction(expected=>window.RipprClaw?.snapshot().phase===expected,value,{timeout:20000});
async function ready(page){await page.waitForFunction(()=>window.RipprClaw?.snapshot().rendererReady&&window.RipprClaw.snapshot().phase==='ready',null,{timeout:20000})}
async function idle(page){await page.evaluate(()=>{window.fixtureLastFrame=-1;window.fixtureIdleSince=performance.now()});await page.waitForFunction(()=>{const count=RipprClaw.snapshot().frameCount;if(count!==fixtureLastFrame){fixtureLastFrame=count;fixtureIdleSince=performance.now()}return clawRafPending()===0&&performance.now()-fixtureIdleSince>300},null,{polling:100,timeout:30000})}
async function keyMove(page,key,predicate){
 await page.locator('#claw-scene').focus();await page.keyboard.down(key);
 try{await page.waitForFunction(predicate,null,{timeout:20000})}catch(error){console.error('Keyboard timeout:',key,await snap(page));throw error}finally{await page.keyboard.up(key)}
 await frame(page);
}
async function drop(page,keyboard=false){
 if(keyboard){await page.locator('#claw-scene').focus();await page.keyboard.press('Space')}else await page.locator('#claw-drop').click();await page.waitForFunction(()=>window.RipprClaw.snapshot().phase!=='ready');
 assert(await page.locator('#claw-drop').isDisabled(),'A drop cannot be repeated during the grab');
}
async function reset(page){await page.locator('#claw-reset').click();await ready(page);assert(await page.locator('#claw-open').isDisabled(),'A reset clears the pending practice card')}
async function pointerCenter(browser){
 const {page,errors}=await fixture(browser,390);await ready(page);
 const box=await page.locator('#claw-scene').boundingBox(),start=await snap(page);
 await page.mouse.move(box.x+box.width*.45,box.y+box.height*.6);await page.mouse.down();await page.mouse.move(box.x+box.width*.75,box.y+box.height*.55,{steps:8});await page.mouse.up();
 await page.waitForFunction(initial=>Math.abs(RipprClaw.snapshot().claw.x-initial.x)>.2,start.claw);await reset(page);await idle(page);
 const body=(await snap(page)).capsules.filter(b=>b.rarity==='Rare').sort((a,b)=>Math.hypot(a.x,a.z-1.4)-Math.hypot(b.x,b.z-1.4))[0];assert(Math.hypot(body.x,body.z-1.4)<.15);
 // Independent forward projection of the visible sphere center. The game's
 // pointer handler must invert this actual screen point to the same capsule.
 const THREE=require('three'),aspect=box.width/box.height,height=Math.max(4.75,7.3/aspect),spread=Math.max(1,aspect/1.52);
 const camera=new THREE.OrthographicCamera(-height*aspect/2,height*aspect/2,height/2,-height/2,.1,40);camera.position.set(0,5,14);camera.lookAt(0,1.95,0);camera.updateMatrixWorld();
 const pixel=new THREE.Vector3(body.x*spread,body.y,body.z).project(camera);
 await page.mouse.click(box.x+(pixel.x+1)*box.width/2,box.y+(1-pixel.y)*box.height/2);
 await page.waitForFunction(expected=>Math.hypot(RipprClaw.snapshot().claw.x-expected.x,RipprClaw.snapshot().claw.z-expected.z)<.08,{x:body.x,z:body.z},{timeout:10000});
 await drop(page);await phase(page,'won');assert.equal((await snap(page)).selectedId,body.id,'Tapping the visible capsule center catches that real sphere');assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>clawServiceCalls),0);await page.close();console.log('PASS claw390 pointer drag and visible-capsule-center aim');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{if(process.env.CLAW_POINTER_ONLY){await pointerCenter(browser);return}for(const width of [320,390,768,1440]){
  const {page,errors,requests}=await fixture(browser,width);await ready(page);await geometry(page,width);
  assert.equal(await page.locator('#claw-scene canvas').count(),1,'One renderer owns the stage');
  assert(await page.locator('#claw-open').isDisabled());
  const initial=await snap(page);assert(initial.capsules.length>=18,'The machine starts full');
  assert.equal(new Set(initial.capsules.map(ball=>ball.rarity)).size,6,'All six color tiers have physical capsules');
  await page.evaluate(()=>{const snapshot=RipprClaw.snapshot();snapshot.claw.x=999;if(snapshot.capsules[0])snapshot.capsules[0].x=999});
  assert(Math.abs((await snap(page)).claw.x)<10,'Diagnostics cannot mutate the game');

  // A brief real keyboard movement changes the gantry; the original aim can be reset.
  await keyMove(page,'ArrowRight',()=>RipprClaw.snapshot().claw.x>.35);
  assert((await snap(page)).claw.x>initial.claw.x+.25,'Keyboard moves the actual claw');await reset(page);

  const scene=await page.locator('#claw-scene').boundingBox();
  await page.mouse.move(scene.x+scene.width*.48,scene.y+scene.height*.55);await page.mouse.down();await page.mouse.move(scene.x+scene.width*.72,scene.y+scene.height*.5,{steps:12});await page.mouse.up();await frame(page);
  const dragged=await snap(page);assert(Math.abs(dragged.claw.x-initial.claw.x)>.1||Math.abs(dragged.claw.z-initial.claw.z)>.1,'Dragging steers the actual gantry');await reset(page);

  const stick=await page.locator('#claw-joystick').boundingBox();
  await page.mouse.move(stick.x+stick.width/2,stick.y+stick.height/2);await page.mouse.down();await page.mouse.move(stick.x+stick.width*.9,stick.y+stick.height/2,{steps:5});
  try{await page.waitForFunction(()=>RipprClaw.snapshot().claw.x>.2)}finally{await page.mouse.up()}
  assert((await snap(page)).claw.x>.15,'Joystick displacement steers the real claw');await reset(page);

  // The fixed starting arrangement has a real blue sphere beneath the claw.
  // No reward selection or artificial aim/award hook is used by this check.
  await drop(page,width===390);await phase(page,'won');const won=await snap(page);
  assert(won.selectedId,'A delivered physical capsule becomes the pending practice card');
  const chosen=won.capsules.find(ball=>ball.id===won.selectedId);assert(chosen,'Selected ID came from the physical pool');
  assert(chosen.delivered,'The capsule reached the prize chute');assert.equal(chosen.rarity,'Rare','Initial blue capsule determines the card tier');
  assert(await page.locator('#claw-open').isEnabled());
  if([390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`/tmp/rippr-claw-won-${width}.png`,fullPage:true})}
  await page.locator('#claw-open').click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
  assert(/practice/i.test(await page.locator('#claw-reveal').textContent()),'The reveal clearly remains a practice card');
  assert(!/\$\d/.test(await page.locator('#claw-reveal').textContent()),'Practice reveals do not promise financial value');
  assert((await page.locator('#claw-reveal-name').textContent()).trim().length>1);
  await page.waitForFunction(()=>document.querySelector('#claw-reveal-art').naturalWidth>0);
  for(let tab=0;tab<4;tab++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>document.activeElement===document.body||Boolean(document.activeElement.closest('#claw-reveal'))),'The modal prevents keyboard focus on background controls')}
  await page.keyboard.press('Escape');assert.equal(await page.locator('#claw-reveal').evaluate(el=>el.open),false,'Native Escape dismisses reveal');await page.waitForFunction(()=>document.activeElement.id==='claw-open',null,{timeout:2000});
  await page.locator('#claw-open').click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);assert.equal((await snap(page)).selectedId,won.selectedId,'Reopening the dialog does not create another prize');
  await page.locator('#claw-play-again').click();await ready(page);assert(await page.locator('#claw-open').isDisabled(),'Next grab clears the reveal action');
  await reset(page);

  // A deliberately empty corner is a spatial miss, with no invented consolation card.
  await keyMove(page,'ArrowRight',()=>RipprClaw.snapshot().claw.x>=2.8);
  await keyMove(page,'ArrowDown',()=>RipprClaw.snapshot().claw.z>=1.65);
  await drop(page);await page.waitForFunction(()=>['miss','ready'].includes(RipprClaw.snapshot().phase),null,{timeout:20000});
  assert.equal((await snap(page)).selectedId,null,'A missed grab does not manufacture a practice card');assert(await page.locator('#claw-open').isDisabled());
  await reset(page);

  // Reset during an in-flight drop cannot deliver an old capsule later.
  await drop(page);await reset(page);await page.waitForTimeout(800);
  assert.equal((await snap(page)).phase,'ready');assert.equal((await snap(page)).selectedId,null);assert.equal(await page.locator('#claw-scene canvas').count(),1);
  const help=page.getByRole('button',{name:/how to play/i});await help.click();assert.equal(await page.locator('#claw-help').evaluate(el=>el.open),true);await page.keyboard.press('Escape');
  const mute=page.locator('#claw-mute'),before=await mute.getAttribute('aria-pressed');await mute.click();assert.notEqual(await mute.getAttribute('aria-pressed'),before,'Mute is a real toggle');
  assert.equal(await page.evaluate(()=>clawServiceCalls),0);assert(requests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);await geometry(page,width);
  assert(await page.evaluate(()=>clawRafPeak===1),'Phase changes use exactly one animation loop');await idle(page);assert.equal(await page.evaluate(()=>clawRafPending()),0,'Completed grabs settle to zero scheduled animation frames');
  await page.close();console.log(`PASS claw practice ${width}px: physical pool, real keyboard/drag/joystick, spatial hit/miss, reveal, reset, controls and no account/service writes`);
 }
 // Full-motion pause/resume checks use the same real clock and scene.
 {
  const {page,errors}=await fixture(browser,390,{reduced:false});await ready(page);await drop(page);
  await page.evaluate(()=>{fixtureHidden=true;document.dispatchEvent(new Event('visibilitychange'))});await frame(page);const paused=await snap(page);assert(paused.paused);
  await page.waitForTimeout(180);const still=await snap(page);assert.equal(still.phase,paused.phase);assert.equal(still.frameCount,paused.frameCount,'Hidden tabs stop rendering');assert.deepEqual(still.claw,paused.claw,'Hidden tabs freeze the physical grab');
  await page.evaluate(()=>{fixtureHidden=false;document.dispatchEvent(new Event('visibilitychange'))});await phase(page,'won');assert.equal((await snap(page)).paused,false);
  await reset(page);await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));await frame(page);assert((await snap(page)).paused);await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await ready(page);
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>clawServiceCalls),0);await page.close();console.log('PASS claw full-motion visibility and page-return suspension');
 }
 {
  const {page,errors}=await fixture(browser,390);await ready(page);await idle(page);
  const initial=await page.evaluate(()=>({...clawGLCounts})),before=await snap(page);assert(initial.Buffer>0&&initial.Texture>0,'GPU allocation probes observe the actual renderer');await page.waitForTimeout(180);assert.equal((await snap(page)).frameCount,before.frameCount,'A resting machine does not render unnecessary frames');
  for(let n=0;n<6;n++){await reset(page);await idle(page)}
  const final=await page.evaluate(()=>({...clawGLCounts}));
  for(const kind of Object.keys(initial))assert(final[kind]<=initial[kind]+2,`Repeated reset must release GPU ${kind} objects (${initial[kind]} -> ${final[kind]})`);
  assert.deepEqual(errors,[]);assert(await page.evaluate(()=>clawRafPeak<=1));await page.close();console.log('PASS claw resting renderer and stable GPU allocations after six refills');
 }
 {
  const {page,errors,requests}=await fixture(browser,390,{webgl:false});
  await page.waitForFunction(()=>window.RipprClaw?.snapshot()&&window.RipprClaw.snapshot().phase!=='loading');
  assert.equal((await snap(page)).rendererReady,false);assert(await page.locator('#claw-drop').isDisabled());assert(await page.locator('#claw-open').isDisabled());
  assert(/3d|webgl|browser|graphics/i.test(await page.locator('#claw-status').textContent()),'Unsupported graphics gets a readable recovery message');
  assert.equal(await page.evaluate(()=>clawServiceCalls),0);assert(requests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);await page.close();console.log('PASS claw unsupported-WebGL fallback without charges or prizes');
 }
 await pointerCenter(browser);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
