/* Native Chromium touch gestures plus defensive event coverage, with all services blocked. */
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const allowed=new Set(['packs.js','catalog.js','app.js','vending-machine.js','recent-pulls.js','artwork-loader.js']);
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const p=await context.newPage(),errors=[],unexpectedRequests=[];
  let accountActions=0;
  p.on('pageerror',error=>errors.push(error.message));
  await context.exposeBinding('__heroAccountAction',()=>{accountActions++});
  await p.route('**/*',route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.origin!==origin||request.method()!=='GET'){
    unexpectedRequests.push(request.method()+' '+u.origin+u.pathname);return route.abort();
   }
   const name=u.pathname.slice(1);
   if(name.endsWith('.js')&&!allowed.has(name))return route.fulfill({body:'',contentType:'application/javascript'});
   const file=path.resolve(root,name);assert(file.startsWith(root+path.sep));
   if(!fs.existsSync(file))return route.abort();
   return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
  });
  await p.addInitScript(()=>{
   window.RIPPR_RUNTIME={mode:'live'};
   window.RipprAccount={act:async()=>{await window.__heroAccountAction();throw Error('Gesture checks never perform account actions')}};
   window.RipprFirebase={
    loadHomepageGrails:async()=>({...RipprCatalog.defaultHomepageGrails(),source:'firebase',version:1}),
    loadRecentPulls:async()=>({source:'firebase',mode:'live',items:[]}),
    loadPackContents:async id=>({...RipprCatalog.defaultPack(id),source:'firebase',version:2,enabled:true,savedPriceCents:100,priceCents:100})
   };
  });
  const open=async()=>{
   await p.goto(origin+'/index.html');
   await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
   await p.waitForFunction(()=>document.querySelector('#hero-dots')?.children.length===5&&document.querySelector('#pack-carousel')?.getAttribute('aria-busy')==='false'&&document.querySelectorAll('#homepage-grails .grail-preview').length===3);
   await p.evaluate(()=>document.fonts.ready);
   await p.evaluate(()=>{
    window.heroProbe={changes:0,events:[],ctaClicks:0};
    const hero=document.querySelector('.home-hero');
    new MutationObserver(records=>{heroProbe.changes+=records.filter(record=>record.attributeName==='data-hero').length}).observe(hero,{attributes:true,attributeFilter:['data-hero']});
    for(const type of ['touchstart','touchmove','touchend','touchcancel','click'])hero.addEventListener(type,event=>{
     heroProbe.events.push({type,trusted:event.isTrusted,touches:event.touches?.length});
    });
    document.querySelector('#hero-cta').addEventListener('click',()=>{heroProbe.ctaClicks++});
   });
  };
  const scene=()=>p.locator('.home-hero').getAttribute('data-hero');
  const cdp=await context.newCDPSession(p);
  const nativeTouch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const swipeCTA=async()=>{
   const cta=await p.locator('#hero-cta').boundingBox();
   const start={id:1,x:Math.round(cta.x+cta.width-10),y:Math.round(cta.y+cta.height/2)};
   await nativeTouch('touchStart',[start]);
   for(const dx of [20,45,70])await nativeTouch('touchMove',[{...start,x:start.x-dx}]);
   await nativeTouch('touchEnd',[]);
  };
  // Synthetic TouchEvents exercise identity and lifecycle branches that native scrolling
  // may cancel before touchend. Native pinch/swipe/scroll checks below stay separate.
  const fireTouch=(type,touches,changed=touches)=>p.locator('.home-hero').evaluate((hero,{type,touches,changed})=>{
   const make=point=>new Touch({target:hero,identifier:point.id,clientX:point.x,clientY:point.y});
   const active=touches.map(make);
   hero.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:active,targetTouches:active,changedTouches:changed.map(make)}));
  },{type,touches,changed});
  const start={id:11,x:240,y:140},end={...start,x:150};

  await open();
  assert.match(await p.locator('.home-hero').evaluate(el=>getComputedStyle(el).touchAction),/pinch-zoom/,'Hero permits native pinch zoom');
  const heroBox=await p.locator('.home-hero').boundingBox(),pinchY=Math.round(heroBox.y+heroBox.height/2);
  await nativeTouch('touchStart',[{id:1,x:120,y:pinchY},{id:2,x:240,y:pinchY}]);
  for(const delta of [10,20,30,40,50,60]){
   await nativeTouch('touchMove',[{id:1,x:120-delta,y:pinchY},{id:2,x:240+delta,y:pinchY}]);
   await p.waitForTimeout(40);
  }
  await nativeTouch('touchEnd',[]);
  assert(await p.evaluate(()=>visualViewport.scale>1.2),'Trusted two-finger spread zooms the page');
  assert.equal(await scene(),'signature','Native pinch never advances the hero');
  assert.equal(await p.evaluate(()=>heroProbe.changes),0);
  assert(await p.evaluate(()=>heroProbe.events.some(event=>event.type==='touchstart'&&event.trusted&&event.touches===2)));

  await open();
  await swipeCTA();
  assert.equal(await scene(),'daily-discovery','One-finger left swipe advances one slide');
  assert.equal(await p.evaluate(()=>heroProbe.changes),1,'Moves and touchend together cause exactly one slide change');
  assert.equal(p.url(),origin+'/index.html','Native CTA swipe does not navigate');
  assert.equal(await p.evaluate(()=>heroProbe.ctaClicks),0,'Chromium emits no CTA activation for the native swipe');
  // Chromium suppresses its own compatibility click after this drag. Explicitly
  // inject a pointer click to verify the additional application capture guard.
  const defensiveClick=await p.locator('#hero-cta').evaluate(cta=>{
   const event=new PointerEvent('click',{bubbles:true,cancelable:true,pointerType:'touch',detail:1});
   return{accepted:cta.dispatchEvent(event),prevented:event.defaultPrevented,targetCalls:heroProbe.ctaClicks};
  });
  assert.deepEqual(defensiveClick,{accepted:false,prevented:true,targetCalls:0},'Following pointer click is stopped before CTA target handlers');
  assert.equal(p.url(),origin+'/index.html');

  await open();
  await swipeCTA();
  const freshClick=await p.locator('#hero-cta').evaluate(cta=>{
   cta.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse',button:0,isPrimary:true}));
   const click=new PointerEvent('click',{bubbles:true,cancelable:true,pointerType:'mouse',detail:1});
   return cta.dispatchEvent(click);
  });
  assert(freshClick,'A fresh pointer contact is distinct from the old swipe click');
  await p.waitForURL('**/rewards.html');

  await open();
  await swipeCTA();
  // Finish Chromium's native gesture suppression before checking a separate real tap.
  // The application guard itself is tested immediately with pointer events above/below.
  await p.waitForTimeout(550);
  await p.locator('#hero-cta').tap();
  await p.waitForURL('**/rewards.html');

  await open();
  await swipeCTA();
  await p.locator('#hero-cta').focus();
  await p.keyboard.press('Enter');
  await p.waitForURL('**/rewards.html');

  await open();
  const verticalBox=await p.locator('.home-hero').boundingBox();
  const verticalStart={id:1,x:290,y:Math.round(verticalBox.y+verticalBox.height*.65)};
  await nativeTouch('touchStart',[verticalStart]);
  for(const dy of [20,45,80,120,155]){
   await nativeTouch('touchMove',[{...verticalStart,y:verticalStart.y-dy}]);
   await p.waitForTimeout(25);
  }
  await nativeTouch('touchEnd',[]);
  await p.waitForFunction(()=>scrollY>20);
  assert.equal(await scene(),'signature','Native vertical scrolling does not advance the hero');
  assert.equal(await p.evaluate(()=>heroProbe.changes),0);

  await open();
  await fireTouch('touchstart',[{id:1,x:100,y:100}]);
  await fireTouch('touchmove',[{id:1,x:105,y:135}]);
  await fireTouch('touchend',[],[{id:1,x:200,y:140}]);
  assert.equal(await scene(),'signature','Vertical intent stays vertical despite later horizontal drift');
  const first={id:1,x:100,y:140},second={id:2,x:250,y:140};
  await fireTouch('touchstart',[first,second]);
  await fireTouch('touchend',[first],[second]);
  await fireTouch('touchend',[],[first]);
  assert.equal(await scene(),'signature','Releasing a stationary second contact cannot impersonate a swipe');
  await fireTouch('touchstart',[first]);
  await fireTouch('touchstart',[first,second],[second]);
  await fireTouch('touchend',[second],[{...first,x:30}]);
  await fireTouch('touchend',[],[second]);
  assert.equal(await scene(),'signature','Adding a contact cancels an already-started one-finger gesture');
  await fireTouch('touchstart',[start]);
  await fireTouch('touchend',[],[{...end,id:12}]);
  await fireTouch('touchend',[],[end]);
  assert.equal(await scene(),'signature','An unmatched touch identifier and its later stale end cannot advance');

  await p.clock.install();
  await fireTouch('touchstart',[start]);
  await p.clock.fastForward(1250);
  await fireTouch('touchend',[],[end]);
  assert.equal(await scene(),'signature','Long touches cannot become a late swipe');
  for(const reset of ['touchcancel','visibilitychange','blur','resize','pagehide','contextmenu']){
   await fireTouch('touchstart',[start]);
   if(reset==='touchcancel')await fireTouch('touchcancel',[],[start]);
   else await p.evaluate(reset=>{
    if(reset==='visibilitychange'){
     // Deterministic hidden-tab signal; restore the native property immediately.
     Object.defineProperty(document,'hidden',{configurable:true,value:true});
     document.dispatchEvent(new Event(reset));delete document.hidden;
     document.dispatchEvent(new Event(reset));
    }else if(reset==='contextmenu')document.querySelector('.home-hero').dispatchEvent(new Event(reset,{bubbles:true}));
    else window.dispatchEvent(new Event(reset));
   },reset);
   await fireTouch('touchend',[],[end]);
   assert.equal(await scene(),'signature',reset+' clears an unfinished gesture');
  }

  await open();
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.mouse.move(388,830);
  await p.locator('#hero-rotation').evaluate(button=>button.click());
  assert.equal(await p.locator('#hero-rotation').textContent(),'Pause');
  await fireTouch('touchstart',[start]);
  await p.clock.fastForward(20000);
  assert.equal(await scene(),'signature','Rotation waits while a finger remains on the hero');
  await fireTouch('touchend',[],[start]);
  await p.clock.fastForward(6499);
  assert.equal(await scene(),'signature','Rotation restarts a full interval after contact ends');
  await p.clock.fastForward(2);
  assert.equal(await scene(),'daily-discovery','Rotation resumes after contact ends');
  await p.emulateMedia({reducedMotion:'reduce'});

  for(const width of [320,390]){
   await p.setViewportSize({width,height:844});
   await open();
   await p.waitForFunction(()=>!document.querySelector('.homepage-grail-controls').hidden);
   const geometry=await p.evaluate(()=>{
    const rect=el=>{const r=el.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    const title=document.querySelector('#grails-title'),range=document.createRange();range.selectNodeContents(title);
    const text=range.getBoundingClientRect();
    return{viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,title:rect(title),titleText:{left:text.left,right:text.right},heading:rect(title.parentElement),controls:[...document.querySelectorAll('.homepage-grail-controls button')].map(rect)};
   });
   assert(!geometry.overflow,'No mobile document overflow at '+width+'px');
   assert(geometry.heading.left>=0&&geometry.heading.right<=geometry.viewport+1,'Grail heading stays inside the mobile viewport');
   assert(geometry.titleText.left>=geometry.title.left-1&&geometry.titleText.right<=geometry.title.right+1,'Grail heading text fits its available width at '+width+'px');
   for(const control of geometry.controls){
    assert(control.width>=43.5&&control.height>=43.5,'Grail controls have 44px touch targets at '+width+'px');
    assert(control.left>=0&&control.right<=geometry.viewport+1,'Grail controls fit the mobile viewport');
    assert(control.top>=geometry.title.bottom-1||control.left>=geometry.title.right-1,'Grail controls do not overlap the heading');
   }
  }
  assert.equal(accountActions,0,'No account actions or purchases');
  assert.deepEqual(unexpectedRequests,[],'All requests stay local and read-only');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS hero gestures: trusted pinch zoom, one-slide swipe, native vertical scrolling, defensive click suppression, fresh tap/keyboard links, identity/lifecycle/timeout guards, contact-paused rotation and 320/390px grail targets/heading');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
