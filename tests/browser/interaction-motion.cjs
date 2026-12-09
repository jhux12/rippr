/* Confirmed feedback and decorative state transitions. No external writes. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const skipped=new Set(['firebase-config.js','firebase-client.js','account-state.js','footer.js','footer-config.js','conversion.js','claw.js','opening.js','app.js']);
async function fixture(browser,width){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'no-preference'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());assert.equal(url.origin,origin);assert.equal(request.method(),'GET');
  const name=url.pathname.slice(1);if(skipped.has(name))return route.fulfill({body:'',contentType:'application/javascript'});
  const file=path.resolve(root,name);assert(file.startsWith(root+path.sep));if(!fs.existsSync(file))return route.abort();
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(()=>{
  window.fixtureHidden=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureHidden});
  window.RIPPR_ACCOUNT={ready:true,user:{uid:'alice'},wallet:{displayName:'Alice',balanceCents:10000},items:[],packs:[],shipments:[],activity:[]};
  window.RipprAccount={refresh:async()=>{},errorMessage:error=>error.message};window.likePending=[];window.feedbackEffects=[];
  const museum={uid:'bob',title:'A real fixture collection',displayName:'Collector',coverImage:'assets/grail-first-light.svg',photoURL:'assets/hero/pip-hover.webp',cardCount:3,likeCount:0,likedByMe:false,published:true};
  window.RipprFirebase={ready:Promise.resolve(),museumAction:async(action,data)=>{
   if(action==='browse')return{museums:[{...museum}],nextCursor:null};
   if(action==='setLike')return new Promise((resolve,reject)=>likePending.push({data,resolve,reject}));
   throw Error('Unexpected fixture action');
  }};
  const animate=Element.prototype.animate;
  Element.prototype.animate=function(frames,options){if(this.matches('[data-like],#feedback-probe'))feedbackEffects.push({id:this.id||this.dataset.like,duration:options.duration});return animate.call(this,frames,options)};
 });
 return{page,errors};
}
async function feedbackLifecycle(page){
 await page.evaluate(()=>{const b=document.createElement('button');b.id='feedback-probe';b.textContent='Saved';b.style.cssText='width:140px;height:44px;border:1px solid cyan;box-shadow:0 1px 2px black';document.querySelector('main').prepend(b);b.focus()});
 const baseline=await page.locator('#feedback-probe').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,style:el.getAttribute('style'),label:el.textContent,active:document.activeElement.id}));
 assert(await page.evaluate(()=>RipprFeedback.confirm(document.querySelector('#feedback-probe'))));
 await page.evaluate(()=>{for(let i=0;i<20;i++)RipprFeedback.confirm(document.querySelector('#feedback-probe'))});
 assert.equal(await page.locator('#feedback-probe').evaluate(el=>el.getAnimations().length),1,'Rapid confirmations replace their prior effect');
 assert.deepEqual(await page.locator('#feedback-probe').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,style:el.getAttribute('style'),label:el.textContent,active:document.activeElement.id})),baseline,'Feedback preserves layout, inline styling, label and focus');
 await page.waitForTimeout(420);assert.equal(await page.locator('#feedback-probe').evaluate(el=>el.getAnimations().length),0,'Success feedback ends without an idle loop');
 await page.evaluate(()=>RipprFeedback.confirm(document.querySelector('#feedback-probe')));await page.emulateMedia({reducedMotion:'reduce'});
 await page.waitForFunction(()=>document.querySelector('#feedback-probe').getAnimations().length===0);
 assert.equal(await page.evaluate(()=>RipprFeedback.confirm(document.querySelector('#feedback-probe'))),false,'Reduced motion retains static success text');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>{RipprFeedback.confirm(document.querySelector('#feedback-probe'));fixtureHidden=true;document.dispatchEvent(new Event('visibilitychange'))});
 assert.equal(await page.locator('#feedback-probe').evaluate(el=>el.getAnimations().length),0);assert.equal(await page.evaluate(()=>RipprFeedback.confirm(document.querySelector('#feedback-probe'))),false);
 await page.evaluate(()=>{fixtureHidden=false;document.dispatchEvent(new Event('visibilitychange'));RipprFeedback.confirm(document.querySelector('#feedback-probe'));window.dispatchEvent(new PageTransitionEvent('pagehide'))});
 assert.equal(await page.locator('#feedback-probe').evaluate(el=>el.getAnimations().length),0);assert.equal(await page.evaluate(()=>RipprFeedback.confirm(document.querySelector('#feedback-probe'))),false);
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow')));
 assert.equal(await page.evaluate(()=>RipprFeedback.confirm(null)),false);
 await page.locator('#feedback-probe').evaluate(el=>el.remove());
}
async function communityFeedback(page){
 const like=page.locator('[data-like="bob"]');await like.waitFor();
 await page.evaluate(()=>feedbackEffects.length=0);
 await like.click();await page.waitForFunction(()=>likePending.length===1);
 assert.equal(await page.evaluate(()=>feedbackEffects.length),0,'Optimistic/pending likes never announce success with a pulse');
 await page.evaluate(()=>likePending.shift().resolve({likedByMe:true,likeCount:1}));
 await page.waitForFunction(()=>feedbackEffects.length===1);
 assert.equal(await like.getAttribute('aria-pressed'),'true');assert.equal(await like.getAttribute('aria-busy'),'false');assert(await like.isEnabled());
 assert.equal((await page.evaluate(()=>feedbackEffects))[0].id,'bob');
 await page.waitForTimeout(420);
 await like.click();await page.waitForFunction(()=>likePending.length===1);await page.evaluate(()=>likePending.shift().reject(Error('Fixture declined')));
 await page.waitForFunction(()=>document.querySelector('#community-status').textContent.includes('couldn’t'));
 assert.equal(await page.evaluate(()=>feedbackEffects.length),1,'Failed like changes restore state without a success pulse');assert.equal(await like.getAttribute('aria-pressed'),'true');
 await like.click();await page.waitForFunction(()=>likePending.length===1);
 await page.locator('#community-query').fill('fresh view');await page.locator('#community-search button').click();
 await page.waitForFunction(()=>document.querySelector('#community-grid').getAttribute('aria-busy')==='false');
 await page.evaluate(()=>likePending.shift().resolve({likedByMe:false,likeCount:0}));await page.waitForFunction(()=>!document.querySelector('[data-like="bob"]').disabled);
 assert.equal(await page.evaluate(()=>feedbackEffects.length),1,'A stale result cannot pulse a replacement view');
 await page.emulateMedia({reducedMotion:'reduce'});await like.click();await page.waitForFunction(()=>likePending.length===1);
 await page.evaluate(()=>likePending.shift().resolve({likedByMe:true,likeCount:1}));await page.waitForFunction(()=>document.querySelector('#community-status').textContent==='Museum liked.');
 assert.equal(await page.evaluate(()=>feedbackEffects.length),1,'Reduced motion still confirms the outcome in text without movement');
}
async function iconStates(page,width){
 await page.emulateMedia({reducedMotion:'no-preference'});
 if(width<761){
  const before=await page.locator('.nav-shell').boundingBox();await page.locator('#nav-menu-toggle').click();await page.waitForTimeout(210);
  const states=await page.locator('#nav-menu-toggle').evaluate(el=>({expanded:el.getAttribute('aria-expanded'),icons:[...el.querySelectorAll('svg')].map(svg=>{const s=getComputedStyle(svg);return{display:s.display,opacity:s.opacity,duration:s.transitionDuration}})}));
  assert.equal(states.expanded,'true');assert.equal(states.icons[0].opacity,'0');assert.equal(states.icons[1].opacity,'1');assert(states.icons.every(s=>s.display!=='none'));
  assert.deepEqual(await page.locator('.nav-shell').boundingBox(),before,'Icon swapping keeps the header size unchanged');await page.keyboard.press('Escape');
 }
 await page.goto(origin+'/claw.html');
 assert((await page.locator('#claw-scene').evaluate(el=>getComputedStyle(el).touchAction)).includes('pinch-zoom'),'The scene preserves browser pinch zoom');
 await page.locator('#claw-mute').evaluate(el=>el.setAttribute('aria-pressed','false'));await page.waitForTimeout(210);
 const sound=await page.locator('#claw-mute').evaluate(el=>['.claw-sound-on','.claw-sound-off'].map(selector=>{const s=getComputedStyle(el.querySelector(selector));return{display:s.display,opacity:s.opacity}}));
 assert.equal(sound[0].opacity,'1');assert.equal(sound[1].opacity,'0');assert(sound.every(s=>s.display!=='none'));
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.locator('#claw-mute .claw-sound-off').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
 assert.equal(await page.locator('#claw-mute .claw-sound-off').evaluate(el=>getComputedStyle(el).filter),'none');
}
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [320,390,1440]){
  const {page,errors}=await fixture(browser,width);
  await page.goto(origin+'/community.html');await page.evaluate(()=>document.fonts.ready);await page.locator('[data-like="bob"]').waitFor();
  await feedbackLifecycle(page);await communityFeedback(page);await iconStates(page,width);
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS interaction motion '+width+'px: confirmed-only finite feedback, failure/stale isolation, reduced/hidden cleanup, stable icon states and pinch zoom');
 }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
