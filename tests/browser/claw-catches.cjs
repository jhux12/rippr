/* Read-only public-feed fixtures. Network and account mutations never leave this process. */
const {chromium}=require('playwright'),{buildSync}=require('esbuild');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const compiled=Buffer.from(buildSync({stdin:{contents:"import {connectClawCatches} from './src/claw-catches.js';connectClawCatches();",resolveDir:root},bundle:true,write:false,format:'iife',target:['es2020']}).outputFiles[0].contents);
const section=fs.readFileSync(path.join(root,'claw.html'),'utf8').match(/<section id="claw-catches"[\s\S]*?<\/section>/)?.[0];
assert(section,'The real Claw page contains the fresh catches section');
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="claw-catches.css"><style>body{margin:0;padding:16px;background:#080e15;font:16px sans-serif}main{max-width:1160px;margin:auto}*{box-sizing:border-box}</style><script src="artwork-loader.js" defer></script><script src="fixture-catches.js" defer></script></head><body><main>'+section+'</main></body></html>';

async function fixture(browser,width,kind='normal'){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[];
 let active=0,maxActive=0;page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());assert.equal(request.method(),'GET');
  if(url.origin==='https://assets.tcgdex.net'){
   active++;maxActive=Math.max(active,maxActive);await new Promise(resolve=>setTimeout(resolve,40));
   try{return await route.fulfill({body:fs.readFileSync(path.join(root,'assets/landing/charizard-slab.webp')),contentType:'image/webp'})}finally{active--}
  }
  assert.equal(url.origin,origin,'Only intercepted local/public-art fixtures are requested');
  if(url.pathname==='/fixture.html')return route.fulfill({body:html,contentType:'text/html'});
  if(url.pathname==='/fixture-catches.js')return route.fulfill({body:compiled,contentType:'application/javascript'});
  const file=path.resolve(root,url.pathname.slice(1));assert(file.startsWith(root+path.sep));
  return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.css')?'text/css':'application/javascript'});
 });
 await page.addInitScript(kind=>{
  window.kind=kind;window.RIPPR_RUNTIME={mode:'live'};window.catchReads=[];window.releaseCatch=[];
  window.RipprFirebase={loadRecentPulls:async options=>{
   const mode=RIPPR_RUNTIME.mode;catchReads.push({mode,...options});if(kind==='held'&&mode==='live')await new Promise(resolve=>releaseCatch.push(resolve));
   if(window.kind==='failed')throw Error('Unavailable');
   const items=Array.from({length:12},(_,i)=>({
    id:(i+1).toString(16).padStart(64,'0'),name:(mode==='test'?'Sandbox ':'')+'Claw card '+(i+1),
    image:'https://assets.tcgdex.net/en/sv/sv03.5/'+(i+1)+'/high.webp',rarity:'Epic',valueCents:1500+i,
    packId:i===0||window.kind==='empty'?'basic':'claw',pulledAtMs:Date.now()-i*10000,testOnly:mode==='test',
    email:'private@example.com',displayName:'PRIVATE-NAME',uid:'PRIVATE-UID'
   }));
   return{mode,source:'firebase',items};
  }};
 },kind);
 await page.goto(origin+'/fixture.html');return{page,errors,maxActive:()=>maxActive};
}

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  for(const width of [320,390,1440]){
   const f=await fixture(browser,width),{page}=f;
   await page.waitForFunction(()=>document.querySelectorAll('[data-claw-catch]').length===6);
   await page.waitForFunction(()=>document.querySelectorAll('.claw-catch-art.is-ready').length===6);
   assert(f.maxActive()<=2,'At most two public card artwork requests start together');
   assert.equal((await page.evaluate(()=>catchReads))[0].sort,'latest');
   assert.equal(await page.locator('[data-claw-catch]').first().locator('h3').textContent(),'Claw card 2','Normal packs are filtered');
   assert.equal(await page.locator('#claw-catches-mode').isHidden(),true);
   const markup=await page.locator('#claw-catches').innerHTML();for(const value of ['private@example.com','PRIVATE-NAME','PRIVATE-UID'])assert(!markup.includes(value));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Cards scroll in their own strip');
   assert((await page.locator('#claw-catches-refresh').boundingBox()).height>=44);
   const reads=await page.evaluate(()=>catchReads.length);await page.clock.install();await page.clock.fastForward(300000);assert.equal(await page.evaluate(()=>catchReads.length),reads,'No polling timer');await page.clock.resume();
   await page.locator('#claw-catches-refresh').click();await page.waitForFunction(()=>!document.querySelector('#claw-catches-refresh').disabled);
   assert((await page.evaluate(()=>catchReads)).at(-1).force,'Explicit refresh bypasses the shared snapshot cache');
   await page.evaluate(()=>{RIPPR_RUNTIME={mode:'test'};document.dispatchEvent(new Event('rippr:runtimechange'))});
   await page.waitForFunction(()=>document.querySelector('#claw-catches-list h3')?.textContent.startsWith('Sandbox'));
   assert(await page.locator('#claw-catches-mode').isVisible());
   assert.deepEqual(f.errors,[]);await page.close();
   console.log('PASS Claw catches '+width+'px: bounded actual Claw cards, two artwork jobs, no polling, no private data, responsive and runtime isolated');
  }
  const empty=await fixture(browser,390,'empty');await empty.page.waitForFunction(()=>document.querySelector('#claw-catches-status').textContent.includes('No Claw catches'));
  assert.equal(await empty.page.locator('[data-claw-catch]').count(),0);await empty.page.close();
  const failed=await fixture(browser,390,'failed');await failed.page.waitForFunction(()=>document.querySelector('#claw-catches-status').textContent.includes('taking a moment'));
  await failed.page.evaluate(()=>kind='normal');await failed.page.locator('#claw-catches-refresh').click();await failed.page.waitForFunction(()=>document.querySelectorAll('[data-claw-catch]').length===6);await failed.page.close();
  const held=await fixture(browser,390,'held');await held.page.waitForFunction(()=>releaseCatch.length===1);
  await held.page.evaluate(()=>{RIPPR_RUNTIME={mode:'test'};document.dispatchEvent(new Event('rippr:runtimechange'))});
  await held.page.waitForFunction(()=>document.querySelector('#claw-catches-list h3')?.textContent.startsWith('Sandbox'));
  await held.page.evaluate(()=>releaseCatch.forEach(resolve=>resolve()));await held.page.waitForTimeout(100);
  assert((await held.page.locator('#claw-catches-list h3').allTextContents()).every(name=>name.startsWith('Sandbox')),'Old runtime response cannot repopulate the rail');assert.deepEqual(held.errors,[]);await held.page.close();
  console.log('PASS Claw catches honest empty/error recovery and delayed prior-runtime isolation');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
