/* Local-only source provenance checks; no account action or purchase is permitted. */
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const root=path.resolve(__dirname,'../..'),origin='http://localhost:3000';
const catalog=Buffer.from(buildSync({entryPoints:[path.join(root,'src/catalog-model.js')],bundle:true,write:false,format:'iife',globalName:'RipprCatalog',target:['es2020']}).outputFiles[0].contents);
const scripts=new Set(['packs.js','recent-pulls.js','museum.js']);
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
async function fixture(browser,width){
 const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'}),errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());requests.push({origin:url.origin,method:request.method()});
  assert.equal(url.origin,origin,'Source cards do not contact external services');assert.equal(request.method(),'GET');
  const name=url.pathname.slice(1);
  if(name==='catalog.js')return route.fulfill({body:catalog,contentType:'application/javascript'});
  if(name.endsWith('.js')&&!scripts.has(name))return route.fulfill({body:'',contentType:'application/javascript'});
  const file=path.resolve(root,name);assert(file.startsWith(root+path.sep));if(!fs.existsSync(file))return route.abort();
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 await page.addInitScript(()=>{
  window.RIPPR_RUNTIME={mode:'live'};window.sourceWrites=0;
  const card=(id,packId,name)=>({id,name,image:'assets/landing/charizard-slab.webp',rarity:'Epic',valueCents:1500,packId,pulledAtMs:Date.now()-1000,testOnly:false,status:'available'});
  window.sourceCards=[card('owned-claw','claw','A card from The Claw'),card('owned-plus','plus','A card from Plus'),card('owned-unknown','not-a-pack','Unknown source card')];
  window.RIPPR_ACCOUNT={ready:true,user:{uid:'owner'},wallet:{},items:[],packs:[],activity:[]};
  window.RipprAccount={act:async()=>{sourceWrites++;throw Error('Source previews cannot purchase')}};
  window.RipprFirebase={
   ready:Promise.resolve(),runtimeMode:()=>RIPPR_RUNTIME.mode,
   loadRecentPulls:async()=>({mode:'live',source:'firebase',items:[
    {...sourceCards[0],id:'claw-pull',valueCents:2500},
    {...sourceCards[1],id:'plus-pull'},
    {...sourceCards[2],id:'unknown-pull'}
   ]}),
   museumAction:async(action)=>{if(!['own','get'].includes(action)){sourceWrites++;throw Error('Source inspection is read-only')}return{museum:{uid:'owner',title:'My museum',description:'Source provenance fixture',cards:sourceCards,cardIds:sourceCards.map(item=>item.id),published:true,version:1},canEdit:true}}
  };
 });
 return{page,errors,requests};
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{for(const width of [390,1440]){
  const {page,errors,requests}=await fixture(browser,width);
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelectorAll('#recent-pulls-track [data-recent-pull]').length===2);
  assert.equal(await page.evaluate(()=>RIPPR_PACKS.some(pack=>pack.id==='claw')),false,'The Claw stays out of the home vending tiers');
  const claw=page.locator('[data-recent-pull="claw-pull"]');
  assert.equal(await claw.locator('.recent-pull-source').getAttribute('href'),'/claw');
  assert.equal(await claw.locator('.recent-pull-source').getAttribute('aria-label'),'View The Claw, source of A card from The Claw');
  assert.equal(await page.locator('[data-recent-pull="unknown-pull"]').count(),0,'Unknown source IDs are rejected');
  assert.equal(await page.locator('[data-recent-pull="plus-pull"] .recent-pull-source').getAttribute('href'),'opening.html?pack=plus','Existing pack source route is unchanged');
  await claw.locator('.recent-pull-inspect').click();
  const recentSource=page.locator('#recent-pull-preview .pull-preview-pack');
  assert.equal(await recentSource.getAttribute('href'),'/claw');
  assert.equal(await recentSource.locator('span').first().textContent(),'View The Claw');
  assert.equal(await recentSource.locator('img').getAttribute('src'),await page.evaluate(()=>RipprCatalog.packImage('claw')));
  await recentSource.locator('img').evaluate(image=>image.decode());
  assert.equal(await page.evaluate(()=>sourceWrites),0);await page.keyboard.press('Escape');

  await page.goto(origin+'/museum.html',{waitUntil:'domcontentloaded'});
  await page.locator('#museum-inspect:not([hidden])').waitFor();await page.locator('#museum-inspect').click();
  const museumSource=page.locator('#museum-card-pack');
  assert(await museumSource.isVisible());assert.equal(await museumSource.getAttribute('href'),'/claw');
  assert.equal(await museumSource.getAttribute('aria-label'),'View The Claw');
  assert.equal(await page.locator('#museum-card-pack-name').textContent(),'The Claw');
  assert.equal(await page.locator('#museum-card-pack-image').getAttribute('src'),await page.evaluate(()=>RipprCatalog.packImage('claw')));
  await page.locator('#museum-card-pack-image').evaluate(image=>image.decode());
  await page.keyboard.press('Escape');await page.locator('#museum-next').click();await page.locator('#museum-inspect').click();
  assert.equal(await museumSource.getAttribute('href'),'opening.html?pack=plus');
  assert.equal(await page.locator('#museum-card-pack-name').textContent(),'Plus pack');
  await page.keyboard.press('Escape');await page.locator('#museum-next').click();await page.locator('#museum-inspect').click();
  assert(await museumSource.isHidden());assert.equal(await museumSource.getAttribute('href'),null,'Unknown provenance never falls back to Basic or Claw');
  assert.equal(await page.evaluate(()=>sourceWrites),0);assert.deepEqual(errors,[]);assert(requests.every(request=>request.origin===origin&&request.method==='GET'));
  await page.close();console.log('PASS Claw source links '+width+'px: recent pulls and museum route to /claw with correct artwork, normal packs preserved, unknown IDs blocked');
 }}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
