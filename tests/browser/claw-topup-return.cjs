/* Hosted Checkout is a local fixture; returning to The Claw must never start a play. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000',storageKey='rippr:topup-pack-return:v1';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{for(const [width,route] of [[320,'/claw?pack=basic&quantity=5&next=https://example.test'],[390,'/claw/'],[1440,'/claw.html']]){
  const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'}),errors=[],calls=[];
  page.on('pageerror',error=>errors.push(error.message));await page.exposeFunction('clawPaymentCall',call=>calls.push(call));
  await page.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.origin==='https://checkout.stripe.com')return r.fulfill({body:'<!doctype html><h1>Hosted Checkout fixture</h1>',contentType:'text/html'});
   assert.equal(url.origin,origin,'No external payment or service is contacted');assert.equal(r.request().method(),'GET');
   const name=/^\/claw\/?$/.test(url.pathname)?'claw.html':url.pathname.slice(1);
   if(name.endsWith('.js')&&!['navigation.js','stripe-return.js'].includes(name))return r.fulfill({body:'',contentType:'application/javascript'});
   const file=path.resolve(root,name);assert(file.startsWith(root+path.sep));if(!fs.existsSync(file))return r.abort();
   return r.fulfill({body:fs.readFileSync(file),contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream'});
  });
  await page.addInitScript(()=>{
   const loading=sessionStorage.getItem('claw-return-await-auth')==='yes';
   window.RIPPR_RUNTIME={mode:'live'};
   window.RIPPR_ACCOUNT={ready:!loading,accountReady:!loading,mode:'live',user:loading?null:{uid:'alice'},wallet:{balanceCents:0,currency:'USD'},stripeLiveTopups:true,stripeTestTopups:false,freeTopups:false};
   window.clawPlayCalls=0;
   window.RipprAccount={act:async()=>{clawPlayCalls++;throw Error('Returning from funding cannot start a play')},errorMessage:error=>error.message,refresh:async()=>{RIPPR_ACCOUNT.wallet.balanceCents=2500;document.dispatchEvent(new Event('rippr:walletchange'))}};
   window.RipprFirebase={accountAction:async()=>{clawPlayCalls++;throw Error('Returning from funding cannot start a play')},stripeAction:async(action,data={},operationId)=>{
    await clawPaymentCall({action,data,operationId});
    return action==='checkout'?{url:window.invalidClawCheckout?'https://example.test/payment':'https://checkout.stripe.com/c/pay/test_fixture',topupId:operationId}:{status:'credited',amountCents:2500};
   }};
  });
  async function seed(extra={}){await page.evaluate(({key,extra})=>sessionStorage.setItem(key,JSON.stringify({packId:'claw',quantity:1,accountUid:'alice',mode:'live',createdAtMs:Date.now(),...extra})),{key:storageKey,extra})}
  await page.goto(origin+route,{waitUntil:'domcontentloaded'});
  await page.locator('.nav-balance').click();await page.evaluate(()=>invalidClawCheckout=true);await page.locator('.topup-continue').click();
  await page.waitForFunction(()=>document.querySelector('.topup-notice').textContent.includes('Invalid Checkout redirect'));
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),storageKey),null,'Invalid Stripe redirect cannot create a Claw return');
  await page.evaluate(()=>invalidClawCheckout=false);await page.locator('.topup-continue').click();await page.waitForURL('https://checkout.stripe.com/**');
  await page.goto(origin+'/payment-success.html?stripe_topup=11111111-1111-1111-1111-111111111111',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#payment-result-title').textContent==='You’re topped up.');
  assert.equal(await page.locator('.payment-primary').textContent(),'Continue to The Claw');
  assert.equal(await page.locator('.payment-primary').getAttribute('href'),'/claw');
  const saved=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),storageKey);
  assert.deepEqual(Object.keys(saved).sort(),['accountUid','createdAtMs','mode','packId','quantity']);
  assert.equal(saved.packId,'claw');assert.equal(saved.quantity,1,'Claw return never retains batch quantities or arbitrary query parameters');
  assert.equal(await page.evaluate(()=>clawPlayCalls),0);assert(calls.every(call=>['checkout','status'].includes(call.action)));
  const beforeCancel=calls.filter(call=>call.action==='status').length;
  await page.goto(origin+'/payment-canceled.html');assert.equal(await page.locator('.payment-primary').textContent(),'Back to The Claw');
  assert.equal(await page.locator('.payment-primary').getAttribute('href'),'/claw');
  assert.equal(calls.filter(call=>call.action==='status').length,beforeCancel,'Canceled Checkout cannot create/check a new payment');
  await page.locator('.payment-primary').click();await page.waitForURL(origin+'/claw');
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),storageKey),null,'Explicit navigation consumes the saved return context');
  assert.equal(await page.evaluate(()=>clawPlayCalls),0);

  await seed({quantity:5,returnUrl:'https://example.test',next:'//example.test'});
  await page.goto(origin+'/payment-canceled.html');assert.equal(await page.locator('.payment-primary').getAttribute('href'),'/claw','Return URL is fixed, even if stored data contains an external destination or batch quantity');
  for(const extra of [{accountUid:'bob'},{mode:'test'},{packId:'//example.test'},{packId:'unknown'},{createdAtMs:Date.now()-3*60*60*1000},{createdAtMs:Date.now()+60000}]){
   await seed(extra);await page.goto(origin+'/payment-canceled.html');
   assert.equal(await page.locator('.payment-primary').getAttribute('href'),'index.html#packs');
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),storageKey),null);
  }
  await seed();await page.goto(origin+'/payment-canceled.html');assert.equal(await page.locator('.payment-primary').textContent(),'Back to The Claw');
  await page.evaluate(()=>{RIPPR_ACCOUNT.user=null;document.dispatchEvent(new Event('rippr:authchange'))});
  assert.equal(await page.locator('.payment-primary').getAttribute('href'),'index.html#packs');
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),storageKey),null,'Sign-out removes another account’s Claw return');
  await page.evaluate(()=>sessionStorage.setItem('claw-return-await-auth','yes'));await seed();
  await page.goto(origin+'/payment-canceled.html');assert.equal(await page.locator('.payment-primary').textContent(),'Explore packs');
  assert.notEqual(await page.evaluate(key=>sessionStorage.getItem(key),storageKey),null,'Initial auth loading preserves the return until verified');
  await page.evaluate(()=>{RIPPR_ACCOUNT.ready=true;RIPPR_ACCOUNT.user={uid:'alice'};sessionStorage.removeItem('claw-return-await-auth');document.dispatchEvent(new Event('rippr:authchange'))});
  assert.equal(await page.locator('.payment-primary').textContent(),'Back to The Claw');assert.equal(await page.locator('.payment-primary').getAttribute('href'),'/claw');
  assert.equal(await page.evaluate(()=>clawPlayCalls),0);assert.deepEqual(errors,[]);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.close();console.log('PASS Claw top-up return '+width+'px: all Claw routes, safe success/cancel navigation, one-play metadata, account/mode/expiry guards and no automatic play');
 }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
