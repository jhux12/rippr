/* Catalog setup only: isolated fixture; no real account or Firestore writes. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {setup}=require('./library-admin.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try{for(const width of [320,390,1440]){
  const {p,errors}=await setup(browser,width);
  await p.evaluate(()=>{
   libraryDB['claw-raw']={...RipprLibrary.cleanLibraryCard({id:'claw-raw',name:'Claw raw card',image:'assets/claw/solar-flare.svg',rarity:'Common',valueCents:100}),version:1};
   window.clawSaves=[];
   RipprFirebase.savePackContents=async(id,pack,version)=>{
    const issues=RipprCatalog.validateItems(pack.items);if(issues.length)throw Error(issues[0]);
    clawSaves.push({id,pack:structuredClone(pack),version});return version+1;
   };
   document.querySelector('[data-view=packs]').click();
  });
  await p.locator('[data-pack=claw]').click();
  assert.equal(await p.evaluate(()=>RipprPackAdmin.snapshot().id),'claw');
  assert.equal(await p.evaluate(()=>RipprPackAdmin.snapshot().items.length),0,'The new game never copies demo pack prizes');
  assert.equal(await p.locator('#claw-setup-note').isVisible(),true);
  assert((await p.locator('#no-items').textContent()).includes('Browse site cards'));
  assert(!(await p.evaluate(()=>RIPPR_PACKS.some(pack=>pack.id==='claw'))),'The game is not inserted into core/limited vending tiers');
  assert.equal(await p.locator('#pack-card-unit').textContent(),'1 card per play');
  await p.locator('#pack-settings-tab').click();
  assert.equal(await p.locator('#pack-price-label').textContent(),'Play price');assert(!(await p.locator('#pack-enabled').isChecked()));
  await p.locator('#pack-enabled').check();await p.locator('#save-pack').click();
  assert((await p.locator('#pack-price-error').textContent()).includes('play price before enabling The Claw'));
  assert.equal(await p.evaluate(()=>clawSaves.length),0);
  await p.locator('#pack-price').fill('5.00');await p.locator('#save-pack').click();
  assert.equal(await p.evaluate(()=>clawSaves.length),0,'Price alone cannot publish a missing card pool');
  await p.locator('#contents-tab').click();await p.locator('#browse-site-cards').click();
  await p.locator('[data-site-card=claw-raw]').waitFor();
  await p.locator('[data-site-card=claw-raw]').check();await p.locator('[data-site-card=slab]').check();
  await p.locator('#pack-library-add-rarity').selectOption('Rare');await p.locator('#pack-library-add').click();
  await p.waitForFunction(()=>!document.querySelector('#pack-library-dialog').open);
  assert.equal(await p.evaluate(()=>RipprPackAdmin.snapshot().items.length),2);
  assert(await p.evaluate(()=>RipprPackAdmin.snapshot().items.every(card=>card.rarity==='Rare'&&card.chanceBps===0)));
  assert.equal(await p.evaluate(()=>libraryDB.slab.rarity),'Legendary','Pack-specific rarity does not rewrite the shared library');
  await p.locator('#save-pack').click();assert.equal(await p.evaluate(()=>clawSaves.length),0,'Zero-total pool cannot publish');
  for(const id of ['claw-raw','slab']){
   await p.locator('[data-item="'+id+'"] button').click();await p.locator('#item-chance').fill('50');await p.locator('#update-item').click();
  }
  assert.equal(await p.locator('#odds-total').textContent(),'Total odds: 100%');
  await p.locator('#save-pack').click();await p.waitForFunction(()=>clawSaves.length===1&&!RipprPackAdmin.busy);
  const saved=await p.evaluate(()=>clawSaves[0]);assert.equal(saved.id,'claw');assert.equal(saved.version,0);assert.equal(saved.pack.enabled,true);assert.equal(saved.pack.priceCents,500);
  assert.equal(saved.pack.items.reduce((sum,card)=>sum+card.chanceBps,0),10000);
  assert.equal(saved.pack.items.find(card=>card.id==='slab').grading.company,'PSA');assert.equal(saved.pack.items.find(card=>card.id==='slab').grading.grade,'10');
  assert((await p.locator('#admin-status').textContent()).includes('The Claw saved'));
  if(width===390)await p.screenshot({path:'/tmp/rippr-claw-admin-390.png',fullPage:true});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow at '+width);
  await p.locator('[data-pack=basic]').click();
  assert.equal(await p.locator('#pack-card-unit').textContent(),'1 card per pack');
  assert.deepEqual(await p.evaluate(()=>RipprPackAdmin.snapshot().items),await p.evaluate(()=>RipprCatalog.defaultPack('basic').items),'Editing Claw leaves Basic contents unchanged');
  assert.equal(await p.locator('#claw-setup-note').isVisible(),false);assert.deepEqual(errors,[]);
  await p.close();console.log('PASS Claw admin '+width+'px: empty default, own price, site-card/rarity/grade picker, 100% odds, isolated save and unchanged vending/core catalog');
 }
 const {p,errors}=await setup(browser,390);
 for(const [suffix,expected]of[['?pack=claw','claw'],['?pack=unknown-tier','basic'],['?pack=%3Cscript%3E','basic'],['','basic']]){
  await p.goto('http://localhost:3000/admin/index.html'+suffix);
  await p.waitForFunction(()=>window.RipprPackAdmin&&!RipprPackAdmin.busy);
  assert.equal(await p.evaluate(()=>RipprPackAdmin.snapshot().id),expected,'Admin query selects only a known editor tile');
  if(expected==='claw')assert.equal(await p.evaluate(()=>RipprPackAdmin.snapshot().items.length),0);
 }
 assert.deepEqual(errors,[]);await p.close();console.log('PASS Claw admin deep link: valid Claw selection; unknown, unsafe and ordinary URL default to Basic');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
