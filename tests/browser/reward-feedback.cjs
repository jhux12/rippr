/* Pending/confirmed feedback timing. All services and clipboard calls are local fakes. */
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const scripts=new Set(['catalog.js','reward-model.js','spark-model.js','referral-model.js','rewards.js','referrals.js']);

async function fixture(browser,width){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  assert.equal(url.origin,origin,'The fixture never calls a real service');assert.equal(request.method(),'GET');
  const name=url.pathname.slice(1);
  if(name.endsWith('.js')&&!scripts.has(name))return route.fulfill({body:'',contentType:'application/javascript'});
  const file=path.resolve(root,name);assert(file.startsWith(root+path.sep));if(!fs.existsSync(file))return route.abort();
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(()=>{
  window.calls=[];window.feedback=[];window.releaseClaims=[];window.releaseCopies=[];
  const config={enabled:true,version:1,prizes:[{id:'basic-pack',kind:'pack',packId:'basic',chanceBps:10000}]};
  window.RIPPR_RUNTIME={mode:'live'};
  window.RIPPR_ACCOUNT={ready:true,mode:'live',user:{uid:'alice'},wallet:{sparkUnits:5000},items:[],packs:[],shipments:[],activity:[]};
  window.RipprFeedback={confirm:element=>feedback.push({id:element.id,uid:RIPPR_ACCOUNT.user?.uid})};
  window.RipprFirebase={
   accountAction:async(action,data)=>{
    calls.push({action,data});
    if(action==='sparkState')return{config,points:{sparkUnits:5000,sparkDebtUnits:0},reviewRequired:false,extras:{welcome:{eligible:true,claimed:false}}};
    if(action==='referralState')return{code:'INVITE123',count:0,config:{enabled:true,minimumCents:1000,limit:20},applied:false};
    throw Error('Unexpected mock action '+action);
   },loadSparkSettings:async()=>config
  };
  window.RipprAccount={
   errorMessage:error=>error.message,refresh:async()=>{},
   act:(action,data)=>{calls.push({action,data});return new Promise((resolve,reject)=>releaseClaims.push({resolve,reject}))}
  };
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:text=>{
   calls.push({action:'clipboard',text});return new Promise((resolve,reject)=>releaseCopies.push({resolve,reject}));
  }}});
 });
 await page.goto(origin+'/rewards.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!document.querySelector('#claim-welcome').disabled);
 assert.equal(await page.locator('.wheel-prize img').count(),8);
 assert.equal(await page.locator('.wheel-prize img').first().getAttribute('src'),'assets/packs/basic.webp');
 assert(await page.locator('#reward-error').isHidden(),'Pack prize art must load without a false account-service error');
 return{page,errors,close:()=>page.close()};
}
async function openReferral(page){
 await page.locator('.referral-details summary').click();
 await page.waitForFunction(()=>!document.querySelector('#copy-referral').disabled);
}
async function welcome(page){
 const button=page.locator('#claim-welcome');
 await button.click();
 assert.equal(await button.textContent(),'Claiming…');assert.equal(await button.getAttribute('aria-busy'),'true');
 assert(await button.isDisabled());assert(await page.locator('#open-case').isDisabled());
 assert(!/spinning/i.test(await page.locator('#open-case').textContent()),'Claiming a pack must not pretend the wheel is spinning');
 await button.evaluate(node=>node.click());
 assert.equal(await page.evaluate(()=>calls.filter(call=>call.action==='claimWelcomeCase').length),1,'Duplicate claim clicks are ignored');
 assert.equal(await page.evaluate(()=>feedback.length),0,'No success pulse occurs while the claim is pending');
 await page.evaluate(()=>releaseClaims[0].resolve({extras:{welcome:{eligible:false,claimed:true}}}));
 await page.waitForFunction(()=>document.querySelector('#claim-welcome').textContent==='Case claimed');
 assert.equal(await button.getAttribute('aria-busy'),'false');assert(await button.isDisabled());
 assert.deepEqual(await page.evaluate(()=>feedback.map(item=>item.id)),['claim-welcome']);
 assert.match(await page.locator('#live-status').textContent(),/Basic pack is saved/);

 await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!document.querySelector('#claim-welcome').disabled);
 await button.click();assert.equal(await button.textContent(),'Claiming…');
 await page.evaluate(()=>releaseClaims[0].reject(Object.assign(Error('Claim unavailable. Retry.'),{code:'functions/unavailable'})));
 await page.waitForFunction(()=>!document.querySelector('#claim-welcome').disabled);
 assert.equal(await button.getAttribute('aria-busy'),'false');assert.equal(await button.textContent(),'Open bonus case');
 assert.match(await page.locator('#reward-error').textContent(),/unavailable/);
 assert.equal(await page.evaluate(()=>feedback.length),0,'A failed claim cannot pulse a success');
}
async function copyFeedback(page){
 await openReferral(page);const button=page.locator('#copy-referral');
 await button.click();
 assert.equal(await button.textContent(),'Copying…');assert.equal(await button.getAttribute('aria-busy'),'true');assert(await button.isDisabled());
 await button.evaluate(node=>node.click());
 assert.equal(await page.evaluate(()=>calls.filter(call=>call.action==='clipboard').length),1);
 assert.equal(await page.evaluate(()=>feedback.length),0,'Clipboard permission/pending state is not success');
 const copied=await page.evaluate(()=>calls.find(call=>call.action==='clipboard').text);
 assert.match(copied,/auth\.html\?mode=signup&ref=INVITE123/);
 await page.evaluate(()=>releaseCopies[0].resolve());await page.waitForFunction(()=>document.querySelector('#referral-message').textContent==='Invite link copied.');
 assert.equal(await button.getAttribute('aria-busy'),'false');assert.equal(await button.textContent(),'Copy invite');assert(await button.isEnabled());
 assert.deepEqual(await page.evaluate(()=>feedback.map(item=>item.id)),['copy-referral']);

 await page.evaluate(()=>feedback.length=0);await button.click();
 await page.evaluate(()=>releaseCopies[1].reject(Error('Clipboard denied')));
 await page.waitForFunction(()=>document.querySelector('#referral-message').textContent.includes('selected invite code'));
 assert.equal(await button.getAttribute('aria-busy'),'false');assert(await button.isEnabled());
 assert.equal(await page.evaluate(()=>feedback.length),0,'Fallback selection does not claim the clipboard write succeeded');

 await button.click();
 await page.evaluate(()=>{RIPPR_ACCOUNT.user=null;document.dispatchEvent(new Event('rippr:authchange'))});
 await page.evaluate(()=>releaseCopies[2].resolve());
 await page.waitForFunction(()=>document.querySelector('#copy-referral').getAttribute('aria-busy')==='false');
 assert.equal(await page.evaluate(()=>feedback.length),0,'An old account clipboard reply cannot pulse the new auth state');
 assert.equal(await page.locator('#referral-message').textContent(),'');assert(await button.isDisabled());
 assert.equal(await button.textContent(),'Copy invite');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  for(const width of [390,1440]){
   const f=await fixture(browser,width);
   try{await welcome(f.page);await copyFeedback(f.page);assert.deepEqual(f.errors,[]);
    console.log('PASS rewards feedback '+width+'px: immediate claim/copy acknowledgement, duplicate guards, verified-only success and auth isolation');
   }finally{await f.close()}
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
