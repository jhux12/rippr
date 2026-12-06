/* In-machine Claw presentation. Only local assets and mocked account services. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {fixture,snapshot,purchasable,finalCapsule,openCard,purchases,sales,invariant,catalog}=require('./claw-paid.cjs');

const rarities=[
 ['Common','#adbdcf'],['Uncommon','#63dcad'],['Rare','#69b9ff'],
 ['Epic','#cf83ff'],['Ultra rare','#ff5c63'],['Special rare','#ecb6df'],['Legendary','#ffcf70']
];
const size=page=>page.locator('#claw-scene').evaluate(node=>({width:node.clientWidth,height:node.clientHeight}));
async function stable(page,expected){assert.deepEqual(await size(page),expected,'Every in-machine state preserves the glass/canvas dimensions')}
async function contained(page,selector){
 const box=await page.locator(selector).boundingBox(),glass=await page.locator('.claw-window').boundingBox();
 assert(box&&glass,selector+' is visible');
 assert(box.width>0&&box.height>0,selector+' has visible area');
 assert(box.x>=glass.x-1&&box.y>=glass.y-1&&box.x+box.width<=glass.x+glass.width+1&&box.y+box.height<=glass.y+glass.height+1,selector+' stays inside the machine glass');
}
async function inlinePanel(page,selector,bounds){
 await page.waitForFunction(selector=>document.querySelector(selector).open,selector);
 await contained(page,selector);await stable(page,bounds);
 assert(await page.locator(selector).evaluate(node=>node.closest('.claw-window')!==null),'The panel is physically inside the machine');
 assert.equal(await page.locator(selector).evaluate(node=>node.matches(':modal')),false,'Claw panels do not enter the viewport modal top layer');
 assert.equal(await page.locator('dialog:modal').count(),0,'The page is not covered by a global modal');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden','In-machine UI does not lock page scrolling');
}
async function actionInside(page,selector){
 const node=page.locator(selector);await node.scrollIntoViewIfNeeded();
 await contained(page,selector);
 assert(await node.isVisible(),selector+' remains visible');
 const rect=await node.boundingBox();assert(rect.height>=40,selector+' keeps a usable touch target');
}
async function panelsAndFlow(browser,width){
 const f=await fixture(browser,width,{height:width<700?844:1000,poolCount:50}),{page,server}=f;
 try{
  await purchasable(page);const bounds=await size(page);
  for(const [trigger,panel]of [['#claw-help-open','#claw-help'],['#claw-odds-open','#claw-odds']]){
   await page.locator(trigger).click();await inlinePanel(page,panel,bounds);
   if(panel==='#claw-odds'){
    await actionInside(page,'#claw-odds-next');await page.locator('#claw-odds-next').click();
    assert.match(await page.locator('#claw-odds-page').textContent(),/2\s*\/\s*3/,'Odds pagination stays functional inside the glass');
   }
   await page.keyboard.press('Escape');
   await page.waitForFunction(selector=>!document.querySelector(selector).open,panel);
   await page.waitForFunction(id=>document.activeElement.id===id,trigger.slice(1));
   assert.equal(await page.evaluate(()=>document.activeElement.id),trigger.slice(1),'Escape returns focus to its trigger');
   await stable(page,bounds);
  }
  assert.equal(purchases(server).length,0,'Help and odds never purchase a play');
  await page.locator('#claw-drop').click();await finalCapsule(page);
  await stable(page,bounds);await contained(page,'#claw-prize-view');await contained(page,'#claw-stage-rarity');
  assert.equal((await page.locator('#claw-stage-rarity').textContent()).trim(),'Legendary');
  await openCard(page);await inlinePanel(page,'#claw-reveal',bounds);
  for(const selector of ['#claw-reveal-rarity','#claw-reveal-value','#claw-keep','#claw-sell','#claw-play-again'])await contained(page,selector);
  assert.equal((await page.locator('#claw-reveal-rarity').textContent()).trim(),'Legendary');
  assert.equal(purchases(server).length,1);assert.equal(server.items.size,1);assert.equal(server.wallets.alice,9350);
  await page.locator('#claw-sell').click();await inlinePanel(page,'#claw-sale-dialog',bounds);
  await actionInside(page,'#claw-sale-confirm');await actionInside(page,'#claw-sale-cancel');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#claw-sale-dialog').open);
  assert(await page.locator('#claw-reveal').evaluate(node=>node.open),'Cancel returns to the same visible card');
  await page.waitForFunction(()=>document.activeElement.id==='claw-sell');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'claw-sell','Cancel restores focus to Sell');
  assert.equal(sales(server).length,0,'Cancel does not sell or charge anything');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#claw-reveal').open);
  await page.waitForFunction(()=>RipprClaw.snapshot().phase==='won',null,{timeout:5000});
  assert.equal((await snapshot(page)).phase,'won');
  await page.waitForFunction(()=>document.activeElement.id==='claw-open');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'claw-open','Closing a result returns to its existing capsule');
  await openCard(page);await page.locator('#claw-play-again').click();await purchasable(page);
  assert.equal(purchases(server).length,1,'Play again resets without buying another play');
  await stable(page,bounds);await invariant(f);
  await page.locator('.claw-cabinet').screenshot({path:'/tmp/rippr-claw-contained-ready-'+width+'.png'});
  console.log('PASS in-machine Claw '+width+'px: help/odds/capsule/result/sale contained, stable sizing, focus/Escape and one debit');
 }finally{await f.close()}
}
async function rarityMatrix(browser){
 const pack=catalog(7);pack.items=pack.items.map((card,index)=>({...card,name:'Actual '+rarities[index][0]+' card',rarity:rarities[index][0]}));
 const f=await fixture(browser,390,{height:844,catalog:pack}),{page,server}=f;
 try{
  await purchasable(page);const bounds=await size(page);
  for(let index=0;index<rarities.length;index++){
   const [name,color]=rarities[index];
   await page.evaluate(name=>{clawFixture.flags.awardRarity=name},name);
   await page.locator('#claw-drop').click();await finalCapsule(page);
   await stable(page,bounds);await contained(page,'#claw-stage-rarity');
   assert.equal((await page.locator('#claw-stage-rarity').textContent()).trim(),name,'The capsule names the actual awarded rarity');
   const visibleColor=await page.locator('#claw-stage-rarity').evaluate(node=>{
    const style=getComputedStyle(node);return[style.color,style.borderColor,style.backgroundColor];
   });
   const rgb='rgb('+color.slice(1).match(/../g).map(part=>parseInt(part,16)).join(', ')+')';
   assert(visibleColor.includes(rgb),'The '+name+' stage label visibly uses its canonical rarity color');
   assert.equal((await snapshot(page)).wonTier,index);assert.equal((await snapshot(page)).rarityHistory.at(-1),index);
   await openCard(page);await inlinePanel(page,'#claw-reveal',bounds);
   assert.equal((await page.locator('#claw-reveal-rarity').textContent()).trim(),name);
   assert.equal((await page.locator('#claw-reveal-name').textContent()).trim(),'Actual '+name+' card');
   assert.equal(purchases(server).length,index+1);assert.equal(server.items.size,index+1);assert.equal(server.wallets.alice,10000-650*(index+1));
   if(['Common','Ultra rare','Legendary'].includes(name))await page.locator('.claw-cabinet').screenshot({path:'/tmp/rippr-claw-contained-'+name.toLowerCase().replace(/ /g,'-')+'.png'});
   await page.locator('#claw-play-again').click();await purchasable(page);
  }
  await invariant(f);
  console.log('PASS in-machine Claw: all seven actual rarities have explicit names, canonical visible colors and matching server cards');
 }finally{await f.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  if(process.env.CLAW_CONTAINED_CASE==='rarities'){await rarityMatrix(browser);return}
  for(const width of(process.env.CLAW_CONTAINED_WIDTHS||'320,390,768,1440').split(',').map(Number))await panelsAndFlow(browser,width);
  if(process.env.CLAW_CONTAINED_CASE!=='layout')await rarityMatrix(browser);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
