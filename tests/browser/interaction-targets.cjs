/* Computed touch geometry on real markup, with local assets and mocked admin data. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {setup}=require('./library-admin.cjs');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const types={'.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
async function measure(page,selector){
 const controls=await page.locator(selector).evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>({id:node.id||node.className,height:node.getBoundingClientRect().height,width:node.getBoundingClientRect().width})));
 assert(controls.length,'Visible controls match '+selector);
 for(const control of controls)assert(control.height>=43.5,control.id+' has a 44px touch target, got '+control.height);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No document overflow');
 return controls.length;
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:true,reducedMotion:'reduce'});
  await page.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());assert.equal(url.origin,origin);assert.equal(request.method(),'GET');
   const file=path.resolve(root,url.pathname.slice(1));assert(file.startsWith(root+path.sep));
   if(file.endsWith('.js'))return route.fulfill({body:'',contentType:'application/javascript'});
   if(!fs.existsSync(file))return route.abort();return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
  });
  await page.goto(origin+'/auth.html');await page.evaluate(()=>{document.querySelectorAll('details').forEach(node=>node.open=true)});
  await measure(page,'.legacy-access summary,#reset-password');
  await page.goto(origin+'/rewards.html');await page.evaluate(()=>{document.querySelectorAll('details').forEach(node=>node.open=true)});
  await measure(page,'#spark-how,#view-prizes,#referral-terms,#referral-refresh,#copy-referral');
  await page.goto(origin+'/account-settings.html');await page.evaluate(()=>{document.querySelector('#settings-content').hidden=false;document.querySelector('#account-gate').hidden=true});
  await measure(page,'#change-photo,#change-number,#edit-address,#settings-signout,.settings-profile-footer .guide-primary,.sms-policy-links button');
  assert(await page.locator('#display-name').evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=16),'Settings fields preserve mobile input text sizing');
  await page.close();
  const {p,errors}=await setup(browser,width);
  try{
   await p.evaluate(()=>document.querySelector('[data-view=packs]').click());
   await p.locator('[data-item] button').first().click();
   const count=await measure(p,'#sidebar-toggle,#close-editor,#update-item,#delete-item,.pack-tabs button,.toolbar-actions .button,.odds-presets button');
   assert(count>=5,'Core admin touch controls were actually measured');
   assert(await p.locator('#item-name').evaluate(node=>node.getBoundingClientRect().height>=44&&parseFloat(getComputedStyle(node).fontSize)>=16));
   assert(await p.locator('.item-preview img').evaluate(node=>getComputedStyle(node).objectFit==='contain'),'Taller touch fields do not crop the card preview');
   assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>saveCalls),0);assert.equal(await p.evaluate(()=>savedPack),null);
  }finally{await p.close()}
  console.log('PASS touch targets '+width+'px: auth, rewards/referrals, account settings, admin controls and intact card preview');
 }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
