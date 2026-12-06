/* Paid claw browser fixtures. All account calls terminate in this in-memory fake server. */
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const skipped=new Set(['firebase-config.js','firebase-client.js','account-state.js','conversion.js','runtime-ui.js','footer.js','footer-config.js']);
const clone=value=>JSON.parse(JSON.stringify(value));
function catalog(count=2){
 const items=Array.from({length:count},(_,index)=>({
  id:'fixture-card-'+index,name:index===count-1?'Server Legendary':'Catalog card '+(index+1),
  image:'assets/claw/'+(index===count-1?'wild-bloom':'solar-flare')+'.svg',
  rarity:index===count-1?'Legendary':'Common',valueCents:index===count-1?4200:100+index,
  chanceBps:Math.floor(10000/count)+(index===0?10000%count:0),grail:index===count-1
 }));
 return{enabled:true,priceCents:650,savedPriceCents:650,version:7,source:'firebase',items};
}
function fakeServer(initial){
 const state={catalog:clone(initial),calls:[],wallets:{alice:10000,bob:10000},items:new Map(),receipts:new Map(),sequence:0,unknownPurchase:false,unknownSale:false,hold:null};
 state.handle=async call=>{
  state.calls.push(clone(call));
  const {action,data={},uid,operationId,flags={}}=call;
  if(!uid)return{error:{code:'functions/unauthenticated',message:'Log in to continue.'}};
  const receiptKey=uid+':'+action+':'+operationId;
  if(state.receipts.has(receiptKey))return{result:clone(state.receipts.get(receiptKey))};
  if(action==='snapshot')return{result:{account:{balanceCents:state.wallets[uid],currency:'USD',displayName:uid},items:[...state.items.values()].filter(item=>item.uid===uid),packs:[],shipments:[],activity:[]}};
  if(action==='purchase'){
   if(flags.holdPurchase)await new Promise(resolve=>{state.hold=resolve});
   if(flags.purchaseError==='before-once'&&!state.unknownPurchase){state.unknownPurchase=true;return{error:{code:'functions/unavailable',message:'Retry the same request.'}}}
   if(data.packId!=='claw'||data.quantity!==1)return{error:{code:'functions/invalid-argument',message:'One claw play at a time.'}};
   if(!state.catalog.enabled)return{error:{code:'functions/failed-precondition',message:'This pack is currently unavailable.'}};
   if(data.expectedPriceCents!==state.catalog.priceCents||data.expectedVersion!==state.catalog.version)return{error:{code:'functions/failed-precondition',message:'The pack price or contents changed. Reload the page before opening.'}};
   if(flags.purchaseError==='rejected')return{error:{code:'functions/failed-precondition',message:'The pack price or contents changed. Reload the page before opening.'}};
   if(state.wallets[uid]<state.catalog.priceCents)return{error:{code:'functions/resource-exhausted',message:'Not enough balance. Top up to continue.'}};
   const source=state.catalog.items.find(item=>item.rarity===flags.awardRarity)||state.catalog.items.find(item=>item.rarity==='Legendary')||state.catalog.items[0];
   const id='11111111-1111-4111-8111-'+String(++state.sequence).padStart(12,'0')+'-0';
   const card={...source,id,catalogItemId:source.id,packId:'claw',status:'available',testItem:false,pack:1,wonAt:Date.now(),uid};
   delete card.chanceBps;delete card.symbol;
   state.wallets[uid]-=state.catalog.priceCents;state.items.set(id,card);
   const result={cards:[card],balanceCents:state.wallets[uid],totalCents:state.catalog.priceCents};
   state.receipts.set(receiptKey,result);
   if(flags.purchaseError==='after-once'&&!state.unknownPurchase){state.unknownPurchase=true;return{error:{code:'functions/unavailable',message:'Retry to safely continue the same request.'}}}
   return{result:clone(result)};
  }
  if(action==='sell'){
   const item=state.items.get(data.itemIds?.[0]);
   if(flags.saleError==='before-once'&&!state.unknownSale){state.unknownSale=true;return{error:{code:'functions/unavailable',message:'Sale is temporarily unavailable. Retry.'}}}
   if(!item||item.uid!==uid||item.status!=='available')return{error:{code:'functions/failed-precondition',message:'An item is no longer available.'}};
   item.status='sold';state.wallets[uid]+=item.valueCents;
   const result={balanceCents:state.wallets[uid],soldCents:item.valueCents,count:1};state.receipts.set(receiptKey,result);
   if(flags.saleError==='after-once'&&!state.unknownSale){state.unknownSale=true;return{error:{code:'functions/unavailable',message:'Retry the same sale.'}}}
   return{result};
  }
  return{error:{code:'functions/invalid-argument',message:'Unexpected fake-server action '+action}};
 };
 return state;
}
async function fixture(browser,width=390,options={}){
 const pack=options.catalog||catalog(options.poolCount||2),server=fakeServer(pack);
 if(options.balance!==undefined)server.wallets.alice=options.balance;
 const context=await browser.newContext({viewport:{width,height:options.height||1000},hasTouch:width<701,reducedMotion:options.reducedMotion||'reduce'});
 const page=await context.newPage(),errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 await page.exposeFunction('clawFakeServer',call=>server.handle(call));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());requests.push({url:url.href,method:request.method()});
  assert.equal(url.origin,origin,'Only local fixture assets may load');assert.equal(request.method(),'GET','No real account or payment write is sent');
  const name=/^\/claw\/?$/.test(url.pathname)?'claw.html':url.pathname.slice(1);
  if(skipped.has(name))return route.fulfill({body:'',contentType:'application/javascript'});
  let file=path.resolve(root,name);
  assert(file.startsWith(root+path.sep));if(!fs.existsSync(file)&&!path.extname(file))file+='.html';
  if(!fs.existsSync(file))return route.abort();
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(({pack,signedIn,balance,catalogError,flags})=>{
  window.RIPPR_RUNTIME={mode:'live',livePurchasesEnabled:true,policyVersion:'test-policy'};
  window.clawFixture={catalog:pack,catalogError,flags:flags||{},calls:[]};
  window.RIPPR_ACCOUNT={
   ready:true,accountReady:true,accountError:null,error:null,mode:'live',livePurchasesEnabled:true,
   user:signedIn?{uid:'alice',displayName:'Alice',phoneNumber:'+15555550123'}:null,
   wallet:signedIn?{balanceCents:balance,currency:'USD',displayName:'Alice',purchasedCents:balance}:null,
   items:[],packs:[],shipments:[],activity:[],pageInfo:{},stripeLiveTopups:true,stripeTestTopups:false,freeTopups:false
  };
  const notify=()=>document.dispatchEvent(new Event('rippr:walletchange'));
  async function backend(action,data={},operationId){
   const call={action,data,operationId,uid:window.RIPPR_ACCOUNT.user?.uid,flags:window.clawFixture.flags};
   window.clawFixture.calls.push(call);const response=await window.clawFakeServer(call);
   if(response.error)throw Object.assign(new Error(response.error.message),{code:response.error.code});
   if(response.result.balanceCents!==undefined&&window.RIPPR_ACCOUNT.wallet&&window.RIPPR_ACCOUNT.user?.uid===call.uid){window.RIPPR_ACCOUNT.wallet.balanceCents=response.result.balanceCents;notify()}
   return response.result;
  }
  window.RipprFirebase={
   ready:Promise.resolve(),currentUser:()=>window.RIPPR_ACCOUNT.user,runtimeMode:()=>window.RIPPR_ACCOUNT.mode,
   loadPackContents:async id=>{if(id!=='claw')throw Error('Unexpected catalog '+id);if(window.clawFixture.catalogError)throw Object.assign(new Error('Catalog could not load.'),{code:'catalog/unavailable'});return structuredClone(window.clawFixture.catalog)},
   accountAction:backend,
   signOut:async()=>{window.RIPPR_ACCOUNT.user=null;window.RIPPR_ACCOUNT.wallet=null;document.dispatchEvent(new Event('rippr:authchange'))}
  };
  window.RipprAccount={
   errorMessage:error=>error.message||'Account service unavailable.',
   refresh:async()=>{if(!RIPPR_ACCOUNT.user)return;const snapshot=await backend('snapshot');RIPPR_ACCOUNT.wallet=snapshot.account;RIPPR_ACCOUNT.items=snapshot.items;notify()},
   act:async(action,data={})=>{
    const key='fixture:operation:'+RIPPR_ACCOUNT.user?.uid+':'+action+':'+JSON.stringify(data);
    let operationId=sessionStorage.getItem(key);if(!operationId){operationId=crypto.randomUUID();sessionStorage.setItem(key,operationId)}
    try{const result=await backend(action,{...data,accountUid:RIPPR_ACCOUNT.user?.uid},operationId);sessionStorage.removeItem(key);await window.RipprAccount.refresh();return result}
    catch(error){if(!['functions/unavailable','functions/internal','functions/deadline-exceeded','functions/unknown'].includes(error.code))sessionStorage.removeItem(key);throw error}
   }
  };
 },{pack:clone(pack),signedIn:options.signedIn!==false,balance:server.wallets.alice,catalogError:options.catalogError===true,flags:options.flags||{}});
 await page.goto(origin+'/claw',{waitUntil:'domcontentloaded',timeout:60000});await page.evaluate(()=>document.fonts.ready);
 return{page,context,server,requests,errors,close:()=>context.close()};
}
const snapshot=page=>page.evaluate(()=>window.RipprClaw?.snapshot());
async function rendered(page){await page.waitForFunction(()=>window.RipprClaw?.snapshot().rendererReady,null,{timeout:30000})}
async function purchasable(page){await rendered(page);await page.waitForFunction(()=>!document.querySelector('#claw-drop').disabled,null,{timeout:30000})}
async function finalCapsule(page){await page.waitForFunction(()=>window.RipprClaw?.snapshot().phase==='won',null,{timeout:30000});assert(await page.locator('#claw-open').isEnabled());assert(!/free practice|practice card|demo collectible/i.test(await page.locator('body').innerText()),'A paid result never uses practice/demo wording')}
async function openCard(page){await page.locator('#claw-open').click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open,null,{timeout:15000});await page.waitForFunction(()=>document.querySelector('#claw-reveal-art').naturalWidth>0,null,{timeout:15000});assert(!/practice card|demo collectible/i.test(await page.locator('#claw-reveal').innerText()),'A paid reveal describes the actual saved card')}
function purchases(server){return server.calls.filter(call=>call.action==='purchase')}
function sales(server){return server.calls.filter(call=>call.action==='sell')}
async function invariant(f){
 assert.deepEqual(f.errors,[]);assert(f.requests.every(request=>request.method==='GET'));
 assert(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow');
}
async function confirmation(page){
 for(const selector of ['#claw-sale-confirm','#claw-confirm-sell','#claw-sale-confirm-button']){
  const target=page.locator(selector);if(await target.count()&&await target.isVisible()){await target.click();return}
 }
}
async function paidFlow(browser,width){
 const f=await fixture(browser,width),{page,server}=f;
 try{
  await purchasable(page);
  assert(/6\.50/.test(await page.locator('#claw-price').textContent()),'Saved catalog price is visible before authorizing purchase');
  assert.equal(purchases(server).length,0,'Loading the machine does not buy a play');
  assert(!/free practice|practice card|demo collectible/i.test(await page.locator('body').innerText()),'Customer page describes actual configured cards');
  const before=await snapshot(page);assert.equal(before.view,'machine');assert.equal(before.neutral,true);
  assert.equal(await page.locator('.claw-control-deck button').count(),3);
  await page.locator('#claw-drop').click();
  assert(await page.locator('#claw-drop').isDisabled());
  await finalCapsule(page);
  assert.equal(purchases(server).length,1,'One Drop produces one account purchase');
  assert.equal(server.wallets.alice,9350,'The play costs the shown configured price once');
  assert.equal(server.items.size,1,'The paid card already exists independently of animation');
  const call=purchases(server)[0];assert.equal(call.data.packId,'claw');assert.equal(call.data.quantity,1);assert.equal(call.data.expectedPriceCents,650);assert.equal(call.data.expectedVersion,7);
  assert(/Legendary/.test(await page.locator('#claw-stage-rarity').textContent()),'The server-selected card controls the explicit rarity badge, regardless of the gray visual capsule');
  assert(await page.locator('#claw-open').isEnabled());
  const current=await snapshot(page);assert.equal(current.rarityHistory[0],0);assert.equal(current.rarityHistory.at(-1),current.wonTier);
  await openCard(page);
  assert.equal((await page.locator('#claw-reveal-name').textContent()).trim(),'Server Legendary');
  assert(/42\.00/.test(await page.locator('#claw-reveal-value').textContent()),'Reveal displays the actual server card value');
  await page.locator('#claw-keep').click();
  assert.equal(server.items.size,1,'Add to inventory does not award another copy');
  assert.equal(purchases(server).length,1);
  await invariant(f);
  if([390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'/tmp/rippr-claw-paid-'+width+'.png',fullPage:true})}
  console.log('PASS paid claw '+width+'px: saved price, one purchase, authoritative result, inventory keep and responsive layout');
 }finally{await f.close()}
}
async function gatedStates(browser){
 for(const options of [{signedIn:false},{catalog:{...catalog(),enabled:false}},{catalog:{...catalog(),priceCents:null,savedPriceCents:null}},{catalogError:true},{balance:0}]){
  const f=await fixture(browser,390,options);try{
   await rendered(f.page);await f.page.waitForTimeout(100);
   assert(await f.page.locator('#claw-drop').isDisabled(),'Unavailable or unauthorized machine cannot buy');
   assert.equal(purchases(f.server).length,0);await invariant(f);
  }finally{await f.close()}
 }
 console.log('PASS paid claw sign-in, unavailable catalog, missing price, catalog failure and insufficient balance gates');
}
async function poolOdds(browser){
 const f=await fixture(browser,390,{poolCount:50});try{
  await purchasable(f.page);await f.page.locator('#claw-odds-open').click();
  assert(await f.page.locator('#claw-odds').evaluate(node=>node.open));
  const cards=f.page.locator('#claw-odds-list').locator(':scope > *');const firstCount=await cards.count();
  assert(firstCount>0&&firstCount<=24,'The configured card pool is paginated');
  assert((await f.page.locator('#claw-odds-list').textContent()).includes('Catalog card'));
  assert(await f.page.locator('#claw-odds-next').isEnabled());await f.page.locator('#claw-odds-next').click();
  assert((await f.page.locator('#claw-odds-summary').textContent()).trim().length>0);
  assert.equal(purchases(f.server).length,0,'Viewing cards and odds makes no purchase');
  await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw configured card pool and odds pagination');
}
async function doubleDrop(browser){
 const f=await fixture(browser,390,{flags:{holdPurchase:true}});try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();
  await f.page.waitForFunction(()=>clawFixture.calls.some(call=>call.action==='purchase'));
  await f.page.locator('#claw-drop').evaluate(button=>{button.click();button.click()});
  assert.equal(purchases(f.server).length,1,'Repeated Drop while waiting cannot create additional requests');
  assert(f.server.hold);f.server.hold();await finalCapsule(f.page);
  assert.equal(purchases(f.server).length,1);assert.equal(f.server.items.size,1);assert.equal(f.server.wallets.alice,9350);await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw double-click/request-in-flight purchase lock');
}
async function unknownRetry(browser){
 const f=await fixture(browser,390,{flags:{purchaseError:'after-once'}});try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();await f.page.waitForFunction(()=>!document.querySelector('#claw-purchase-retry').hidden);
  assert.equal(f.server.items.size,1);assert.equal(f.server.wallets.alice,9350);
  const original=purchases(f.server)[0];
  assert(await f.page.locator('#claw-drop').isDisabled(),'An unknown purchase cannot be replaced by another charged play');
  if(await f.page.locator('#claw-reset').isEnabled())await f.page.locator('#claw-reset').click();assert(await f.page.locator('#claw-purchase-retry').isVisible(),'Reset cannot forget an uncertain payment');
  const next={...catalog(),priceCents:900,savedPriceCents:900,version:8};f.server.catalog=next;
  await f.page.evaluate(pack=>{clawFixture.catalog=pack},next);
  await f.page.locator('#claw-purchase-retry').click();await finalCapsule(f.page);
  const calls=purchases(f.server);assert.equal(calls.length,2);assert.equal(calls[1].operationId,original.operationId);assert.deepEqual(calls[1].data,original.data,'Retry retains the exact request authorized before the price change');
  assert.equal(f.server.items.size,1);assert.equal(f.server.wallets.alice,9350);await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw unknown-after-commit retry preserves identity, authorized price and single debit');
}
async function reloadAndAuthIsolation(browser){
 const f=await fixture(browser,390,{flags:{purchaseError:'after-once'}});
 try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();await f.page.waitForFunction(()=>!document.querySelector('#claw-purchase-retry').hidden);
  const first=purchases(f.server)[0];await f.page.reload({waitUntil:'domcontentloaded'});await rendered(f.page);
  await f.page.waitForFunction(()=>!document.querySelector('#claw-purchase-retry').hidden);
  assert.equal(purchases(f.server).length,1,'Reload does not silently send another debit request');
  await f.page.locator('#claw-purchase-retry').click();await finalCapsule(f.page);
  assert.equal(purchases(f.server)[1].operationId,first.operationId);assert.equal(f.server.wallets.alice,9350);assert.equal(f.server.items.size,1);await invariant(f);
 }finally{await f.close()}
 const switched=await fixture(browser,390,{flags:{holdPurchase:true}});
 try{
  await purchasable(switched.page);await switched.page.locator('#claw-drop').click();await switched.page.waitForFunction(()=>clawFixture.calls.some(call=>call.action==='purchase'));
  await switched.page.evaluate(()=>{RIPPR_ACCOUNT.user={uid:'bob',displayName:'Bob'};RIPPR_ACCOUNT.wallet={balanceCents:10000,currency:'USD',displayName:'Bob'};RIPPR_ACCOUNT.items=[];document.dispatchEvent(new Event('rippr:authchange'));document.dispatchEvent(new Event('rippr:walletchange'))});
  assert(switched.server.hold);switched.server.hold();await switched.page.waitForTimeout(400);
  assert.equal(switched.server.wallets.alice,9350);assert.equal(switched.server.wallets.bob,10000);
  assert.equal([...switched.server.items.values()][0].uid,'alice');
  assert.equal(await switched.page.locator('#claw-reveal').evaluate(dialog=>dialog.open),false);
  assert(!/Server Legendary/.test(await switched.page.locator('body').innerText()),'A late purchase from Alice never reveals to Bob');
  assert(!await switched.page.locator('#claw-purchase-retry').isVisible(),'Another account cannot resume the previous account request');await invariant(switched);
 }finally{await switched.close()}
 console.log('PASS paid claw explicit reload recovery and account-switch isolation');
}
async function emptyLaneAward(browser){
 const f=await fixture(browser,390);try{
  await purchasable(f.page);await f.page.locator('#claw-scene').focus();await f.page.keyboard.down('ArrowRight');
  try{await f.page.waitForFunction(()=>RipprClaw.snapshot().claw.x>=2.85,null,{timeout:20000})}finally{await f.page.keyboard.up('ArrowRight')}
  await f.page.locator('#claw-drop').click();await finalCapsule(f.page);await openCard(f.page);
  assert.equal(purchases(f.server).length,1);assert.equal(f.server.items.size,1);assert.equal(f.server.wallets.alice,9350);
  assert.equal((await f.page.locator('#claw-reveal-name').textContent()).trim(),'Server Legendary','A paid play always presents its authoritative card even when the visual claw starts over an empty edge');await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw empty visual lane still delivers the paid card');
}
async function uncertainSale(browser){
 const f=await fixture(browser,390,{flags:{saleError:'after-once'}});try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();await finalCapsule(f.page);await openCard(f.page);
  await f.page.locator('#claw-sell').click();await confirmation(f.page);
  await f.page.waitForFunction(()=>clawFixture.calls.some(call=>call.action==='sell'));
  await f.page.waitForFunction(()=>!document.querySelector('#claw-sale-error').hidden);
  assert.equal(f.server.wallets.alice,13550);assert.equal([...f.server.items.values()][0].status,'sold');
  await f.page.evaluate(()=>RipprAccount.refresh());
  const first=sales(f.server)[0];assert(await f.page.locator('#claw-sale-confirm').isEnabled(),'An unknown sale remains verifiable even if inventory already shows sold');
  await f.page.locator('#claw-sale-confirm').click();
  await f.page.waitForFunction(()=>clawFixture.calls.filter(call=>call.action==='sell').length===2);
  assert.equal(sales(f.server)[1].operationId,first.operationId);assert.equal(f.server.wallets.alice,13550,'Idempotent verification does not add sellback twice');await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw unknown committed sale can retry after inventory refresh');
}

async function rejectedPrice(browser){
 const f=await fixture(browser,390);try{
  await purchasable(f.page);const changed={...catalog(),priceCents:900,savedPriceCents:900,version:8};
  f.server.catalog=clone(changed);await f.page.evaluate(pack=>{clawFixture.catalog=pack},changed);
  await f.page.locator('#claw-drop').click();
  await f.page.waitForFunction(()=>/9\.00/.test(document.querySelector('#claw-price').textContent)&&!document.querySelector('#claw-drop').disabled,null,{timeout:15000});
  assert.equal(f.server.items.size,0,'A stale price is rejected before any award');assert.equal(f.server.wallets.alice,10000);assert.equal(purchases(f.server).length,1);
  assert.equal(purchases(f.server)[0].data.expectedPriceCents,650);
  await f.page.locator('#claw-drop').click();await finalCapsule(f.page);
  assert.equal(purchases(f.server).length,2);assert.equal(purchases(f.server)[1].data.expectedPriceCents,900);assert.equal(purchases(f.server)[1].data.expectedVersion,8);
  assert.notEqual(purchases(f.server)[1].operationId,purchases(f.server)[0].operationId,'A newly shown price requires a fresh authorized click');
  assert.equal(f.server.wallets.alice,9100);assert.equal(f.server.items.size,1);await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw stale price rejects safely and requires a new click at the updated price');
}
async function resetPaidAward(browser){
 const f=await fixture(browser,390);try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();
  await f.page.waitForFunction(()=>Boolean(RipprClaw.snapshot().awardedItemId),null,{timeout:15000});
  const itemId=(await snapshot(f.page)).awardedItemId;
  await f.page.locator('#claw-reset').click();await finalCapsule(f.page);
  assert.equal((await snapshot(f.page)).awardedItemId,itemId,'Reset recovers the same server award');
  assert.equal(purchases(f.server).length,1);assert.equal(f.server.wallets.alice,9350);assert.equal(f.server.items.size,1);
  await openCard(f.page);assert.equal((await f.page.locator('#claw-reveal-name').textContent()).trim(),'Server Legendary');await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw Reset preserves the paid item without another charge');
}

async function sale(browser){
 const f=await fixture(browser,390);try{
  await purchasable(f.page);await f.page.locator('#claw-drop').click();await finalCapsule(f.page);await openCard(f.page);
  await f.page.locator('#claw-sell').click();await confirmation(f.page);
  await f.page.waitForFunction(()=>clawFixture.calls.some(call=>call.action==='sell'));
  await f.page.waitForTimeout(100);
  assert.equal(sales(f.server).length,1);assert.equal(f.server.wallets.alice,13550);
  assert.equal([...f.server.items.values()][0].status,'sold');await invariant(f);
 }finally{await f.close()}
 console.log('PASS paid claw server sellback credits the existing card once');
}
if(require.main===module)(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  if(process.env.CLAW_PAID_CASE==='gates'){await gatedStates(browser);return}
  if(process.env.CLAW_PAID_CASE==='retry'){await unknownRetry(browser);return}
  if(process.env.CLAW_PAID_CASE==='auth'){await reloadAndAuthIsolation(browser);return}
  if(process.env.CLAW_PAID_CASE==='sale'){await sale(browser);await uncertainSale(browser);return}
  if(process.env.CLAW_PAID_CASE==='empty'){await emptyLaneAward(browser);return}
  for(const width of(process.env.CLAW_PAID_WIDTHS||'390,1440').split(',').map(Number))await paidFlow(browser,width);
  if(process.env.CLAW_PAID_CASE==='flow')return;
  await gatedStates(browser);await poolOdds(browser);await doubleDrop(browser);await rejectedPrice(browser);await unknownRetry(browser);await reloadAndAuthIsolation(browser);await emptyLaneAward(browser);await resetPaidAward(browser);await sale(browser);await uncertainSale(browser);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

module.exports={fixture,snapshot,rendered,purchasable,finalCapsule,openCard,purchases,sales,invariant,catalog};
