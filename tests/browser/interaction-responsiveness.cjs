/* Held-response UX checks. All state and requests are local fixtures. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
async function fixture(browser,name,scripts){
 const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());assert.equal(url.origin,origin);assert.equal(request.method(),'GET');
  const local=url.pathname.slice(1),file=path.resolve(root,local);assert(file.startsWith(root+path.sep));
  if(local.endsWith('.js')&&!scripts.includes(local))return route.fulfill({body:'',contentType:'application/javascript'});
  if(!fs.existsSync(file))return route.abort();return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(()=>{
  const item={id:'fixture-item-1',name:'Fixture card',status:'available',packId:'basic',rarity:'Epic',valueCents:4200,image:'assets/claw/wild-bloom.svg',wonAt:Date.now(),testItem:false};
  window.RIPPR_RUNTIME={mode:'live'};
  window.RIPPR_ACCOUNT={ready:true,accountReady:true,accountError:null,mode:'live',user:{uid:'member',phoneNumber:'+12025550123'},wallet:{displayName:'Collector',handle:'@collector',emailForUpdates:'',currency:'USD',balanceCents:10000,packsOpened:1,cardsCollected:1,grailsFound:0,preferences:{}},items:[item],packs:[],shipments:[],activity:[],pageInfo:{},inventoryLoading:{},inventoryErrors:{}};
  const shipment={id:'11111111-1111-4111-8111-111111111111',status:'shipped',createdAt:Date.now(),items:[item],address:{name:'Collector',line1:'123 Main Street',city:'Indianapolis',region:'IN',postalCode:'46204',country:'US'},carrier:'USPS',trackingNumber:'9400111111111111111111',feeStatus:'paid',shippingPaidCents:500,paidRate:{source:'shippo',service:'Ground'}};
  RIPPR_ACCOUNT.shipments=[shipment];
  window.responsiveFixture={calls:[],confirmations:[],held:{},failCarrier:false,shipment};
  const hold=kind=>new Promise((resolve,reject)=>responsiveFixture.held[kind]={resolve,reject});
  responsiveFixture.release=(kind,value)=>responsiveFixture.held[kind].resolve(value);
  window.RipprFeedback={confirm:element=>responsiveFixture.confirmations.push(element.id)};
  const ticket={id:'ticket-1',version:1,topic:'General question',status:'open',messages:[{author:'support',body:'How can we help?',createdAtMs:Date.now()}]};
  window.RipprFirebase={
   currentUser:()=>RIPPR_ACCOUNT.user,cancelPhoneChange(){},
   loadShipment:async()=>{responsiveFixture.calls.push('loadShipment');return structuredClone(shipment)},
   shippingAction:async action=>{responsiveFixture.calls.push(action);if(action==='syncTracking'){if(responsiveFixture.failCarrier)throw Error('Carrier unavailable');return hold('carrier')}if(action==='shippingState')return{shipment:structuredClone(shipment)};throw Error(action)},
   startPhoneChange:async()=>{responsiveFixture.calls.push('sendPhoneCode');return hold('phone')},
   readSupportScreenshot:async()=>{responsiveFixture.calls.push('attachment');return hold('attachment')}
  };
  window.RipprAccount={
   errorMessage:error=>error.message||'Try again.',
   refresh:async()=>{responsiveFixture.calls.push('accountRefresh');document.dispatchEvent(new Event('rippr:walletchange'))},
   act:async(action,data)=>{
    responsiveFixture.calls.push(action);
    if(action==='supportList')return{tickets:[ticket]};
    if(action==='sell'){const result=await hold('sell');RIPPR_ACCOUNT.items[0].status='sold';return result}
    if(action==='profile'){await hold('profile');RIPPR_ACCOUNT.wallet.displayName=data.displayName;return{}}
    if(action==='supportReply')return hold('reply');
    throw Error('Unexpected fixture action '+action);
   }
  };
 });
 await page.goto(origin+'/'+name,{waitUntil:'domcontentloaded'});await page.evaluate(()=>document.fonts.ready);
 return{page,errors,close:()=>page.close()};
}
async function tracking(browser){
 const f=await fixture(browser,'order-tracking.html?request=11111111-1111-4111-8111-111111111111',['catalog.js','settings-model.js','order-tracking.js','shipping-checkout.js']);const p=f.page;
 try{
  await p.locator('#tracking-content:not([hidden])').waitFor();await p.waitForFunction(()=>responsiveFixture.calls.includes('shippingState'));
  await p.waitForTimeout(50);const before=await p.evaluate(()=>responsiveFixture.calls.slice());
  await p.locator('#refresh-tracking').click();await p.waitForFunction(()=>!!responsiveFixture.held.carrier);
  assert(await p.locator('#refresh-tracking').isDisabled());assert.match(await p.locator('#refresh-tracking').textContent(),/Refreshing/);assert.equal(await p.locator('#refresh-tracking').getAttribute('aria-busy'),'true');
  await p.locator('#refresh-tracking').evaluate(button=>{button.dispatchEvent(new MouseEvent('click',{bubbles:true}));button.dispatchEvent(new MouseEvent('click',{bubbles:true}))});
  assert.equal(await p.evaluate(()=>responsiveFixture.calls.filter(x=>x==='syncTracking').length),1,'Repeated input cannot overlap carrier sync');
  assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),0,'Pending work never confirms success');
  await p.evaluate(()=>responsiveFixture.release('carrier',{}));await p.waitForFunction(()=>!document.querySelector('#refresh-tracking').disabled);
  const after=await p.evaluate(beforeLength=>responsiveFixture.calls.slice(beforeLength),before.length);
  assert.equal(after.filter(x=>x==='accountRefresh').length,1);assert.equal(after.filter(x=>x==='loadShipment').length,1,'Walletchange does not duplicate the final canonical read');
  assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),1);
  await p.evaluate(()=>responsiveFixture.failCarrier=true);await p.locator('#refresh-tracking').click();await p.waitForFunction(()=>!document.querySelector('#refresh-tracking').disabled);
  assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),1,'A failed carrier sync does not pulse successful completion');
  assert.match(await p.locator('.shipping-quote-status').textContent(),/Carrier unavailable/);assert.deepEqual(f.errors,[]);
  console.log('PASS tracking: immediate acknowledgement, one carrier sync, one canonical reload, held lock and no false success');
 }finally{await f.close()}
}
async function profile(browser){
 const f=await fixture(browser,'profile.html',['catalog.js','settings-model.js','artwork-loader.js','profile.js']),p=f.page;
 try{
  await p.locator('[data-sell]').first().click();await p.locator('#confirm-action').click();await p.waitForFunction(()=>!!responsiveFixture.held.sell);
  assert.match(await p.locator('#confirm-action').textContent(),/Selling/);assert(await p.locator('#confirm-action').isDisabled());assert.equal(await p.locator('#item-dialog').getAttribute('aria-busy'),'true');
  await p.locator('#confirm-action').evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  assert.equal(await p.evaluate(()=>responsiveFixture.calls.filter(x=>x==='sell').length),1);assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),0);
  await p.evaluate(()=>responsiveFixture.release('sell',{count:1,soldCents:4200}));await p.waitForFunction(()=>!document.querySelector('#item-dialog').open);
  assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),1);
  await p.locator('#edit-profile').click();await p.locator('#edit-name').fill('Updated Collector');await p.locator('#edit-form [type=submit]').click();await p.waitForFunction(()=>!!responsiveFixture.held.profile);
  assert.match(await p.locator('#edit-form [type=submit]').textContent(),/Saving/);assert.equal(await p.locator('#edit-form').getAttribute('aria-busy'),'true');
  await p.evaluate(()=>responsiveFixture.release('profile',{}));await p.waitForFunction(()=>!document.querySelector('#edit-dialog').open);assert.equal(await p.evaluate(()=>responsiveFixture.confirmations.length),2);assert.deepEqual(f.errors,[]);
  console.log('PASS profile: pending sell/save labels, busy semantics, one guarded request and confirmed-only feedback');
 }finally{await f.close()}
}
async function support(browser){
 const f=await fixture(browser,'contact-support.html',['catalog.js','contact-support.js']),p=f.page;
 try{
  await p.locator('.support-ticket-button').click();await p.locator('#support-reply').fill('Thanks for your help.');await p.locator('#support-reply-form [type=submit]').click();await p.waitForFunction(()=>!!responsiveFixture.held.reply);
  assert.match(await p.locator('#support-reply-form [type=submit]').textContent(),/Sending/);assert.equal(await p.locator('#support-reply-form').getAttribute('aria-busy'),'true');assert.match(await p.locator('#support-list-status').textContent(),/Sending reply/);
  assert.equal(await p.evaluate(()=>responsiveFixture.calls.filter(x=>x==='supportReply').length),1);
  await p.evaluate(()=>responsiveFixture.release('reply',{}));await p.waitForFunction(()=>document.querySelector('#support-reply-form').getAttribute('aria-busy')==='false');assert.deepEqual(f.errors,[]);
  console.log('PASS support: immediate reply acknowledgement and busy-state cleanup');
 }finally{await f.close()}
}
async function phone(browser){
 const f=await fixture(browser,'account-settings.html',['catalog.js','settings-model.js','account-settings.js']),p=f.page;
 try{
  await p.locator('#change-number').click();await p.locator('#phone-change-submit').click();await p.waitForFunction(()=>!!responsiveFixture.held.phone);
  assert.match(await p.locator('#phone-change-submit').textContent(),/Sending/);assert.equal(await p.locator('#phone-change-submit').getAttribute('aria-busy'),'true');assert.match(await p.locator('#phone-change-error').textContent(),/Sending verification/);
  await p.evaluate(()=>responsiveFixture.release('phone',{}));await p.waitForFunction(()=>document.querySelector('#phone-change-submit').textContent==='Verify code');
  assert.equal(await p.locator('#phone-change-submit').getAttribute('aria-busy'),'false');assert(await p.locator('#phone-change-submit').isEnabled());assert.deepEqual(f.errors,[]);
  console.log('PASS phone change: Sending acknowledgement precedes SMS response and Verify state follows confirmation');
 }finally{await f.close()}
}
module.exports={fixture,tracking,profile,support,phone};
if(require.main===module)(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});try{await tracking(browser);await profile(browser);await support(browser);await phone(browser)}finally{await browser.close()}})().catch(error=>{console.error(error);process.exitCode=1});
