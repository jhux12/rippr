/* Paid Claw presentation checks. Only mocked account calls and local assets. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {fixture,snapshot,purchasable,purchases,invariant,catalog}=require('./claw-paid.cjs');

const stageBounds=page=>page.locator('#claw-scene').evaluate(node=>{
 const rect=node.getBoundingClientRect();return{width:rect.width,height:rect.height};
});
async function stableStage(page,expected){
 const current=await stageBounds(page);
 assert(Math.abs(current.width-expected.width)<1,'Opening preserves stage width');
 assert(Math.abs(current.height-expected.height)<1,'Opening preserves stage height');
}
async function quietFrames(page){
 // Startup ResizeObserver/shader work and finite springs can settle at different
 // rates on software WebGL. Require bounded quiescence, not a fixed frame delay.
 const deadline=Date.now()+6000;let previous=(await snapshot(page)).frameCount,stableSince=Date.now();
 while(Date.now()<deadline){
  await page.waitForTimeout(100);const count=(await snapshot(page)).frameCount;
  if(count!==previous){previous=count;stableSince=Date.now()}
  if(Date.now()-stableSince>=800)return;
 }
 assert.fail('The resting renderer did not become quiescent within six seconds');
}
async function instrumentAudio(page){
 await page.evaluate(()=>{
  const Original=window.AudioContext||window.webkitAudioContext;
  window.clawAudioTrace={contexts:[],sources:0,ended:0};
  if(!Original)return;
  class TrackedAudioContext extends Original{
   constructor(...args){super(...args);window.clawAudioTrace.contexts.push(this)}
   createOscillator(){return this.track(super.createOscillator())}
   createBufferSource(){return this.track(super.createBufferSource())}
   track(node){window.clawAudioTrace.sources++;node.addEventListener('ended',()=>window.clawAudioTrace.ended++);return node}
  }
  window.AudioContext=TrackedAudioContext;
  if(window.webkitAudioContext)window.webkitAudioContext=TrackedAudioContext;
 });
}
async function skipAndReplay(browser,width,reducedMotion){
 const f=await fixture(browser,width,{height:width<700?844:1000,reducedMotion,flags:{holdPurchase:true}}),{page,server}=f;
 try{
  await purchasable(page);await instrumentAudio(page);
  const bounds=await stageBounds(page),skip=page.locator('#claw-skip-animation');
  assert(await skip.isHidden(),'There is no animation to skip before a paid award');
  assert.equal((await snapshot(page)).muted,true,'Game sound begins muted');
  await quietFrames(page);
  await page.locator('#claw-drop').click();
  await page.waitForFunction(()=>clawFixture.calls.some(call=>call.action==='purchase'));
  assert(await skip.isHidden(),'Skip cannot invent an award while payment is pending');
  await stableStage(page,bounds);
  assert(server.hold);server.hold();
  await skip.waitFor({state:'visible',timeout:20000});
  assert.equal(purchases(server).length,1);
  const paidId=(await snapshot(page)).awardedItemId;
  await skip.click();
  await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
  assert.equal((await snapshot(page)).awardedItemId,paidId,'Skip shows the card that already belongs to this opening');
  assert.equal(server.wallets.alice,9350);assert.equal(server.items.size,1);
  assert.equal((await page.locator('#claw-reveal-name').textContent()).trim(),'Server Legendary');
  assert(await skip.isHidden(),'Skip is removed after the reveal');
  await stableStage(page,bounds);await quietFrames(page);

  // Return to the machine twice; each new explicit Drop charges exactly once.
  await page.evaluate(()=>{clawFixture.flags.holdPurchase=false});
  for(let play=2;play<=3;play++){
   await page.locator('#claw-play-again').click();await purchasable(page);
   assert.equal(purchases(server).length,play-1,'Play again resets without purchasing');
   await stableStage(page,bounds);await quietFrames(page);
   await page.locator('#claw-drop').click();await skip.waitFor({state:'visible',timeout:20000});
   await skip.click();await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
   assert.equal(purchases(server).length,play);assert.equal(server.items.size,play);
   assert.equal(server.wallets.alice,10000-650*play);
   await stableStage(page,bounds);
  }
  assert.equal(await page.evaluate(()=>clawAudioTrace.contexts.length),0,'Muted openings allocate no audio context');
  await invariant(f);
  console.log('PASS Claw polish '+width+'px '+reducedMotion+': gated skip, actual award, three explicit plays, stable stage, idle renderer and muted audio');
 }finally{await f.close()}
}
async function mutePreference(browser){
 const f=await fixture(browser,390),{page}=f;
 try{
  await purchasable(page);await instrumentAudio(page);
  await page.locator('#claw-mute').click();
  assert.equal((await snapshot(page)).muted,false);
  await page.waitForFunction(()=>clawAudioTrace.contexts.length===1);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(()=>clawAudioTrace.contexts[0].state),'running','A direct unmute gesture unlocks sound');
  assert(await page.evaluate(()=>clawAudioTrace.sources>0),'Unmute produces audible confirmation');
  await page.reload({waitUntil:'domcontentloaded'});await purchasable(page);
  assert.equal((await snapshot(page)).muted,false,'Sound preference survives reload');
  assert.equal(await page.locator('#claw-mute').getAttribute('aria-pressed'),'false');
  // A remembered enabled setting still needs a fresh gesture after reload.
  if((await page.locator('#claw-mute').getAttribute('aria-label'))==='Enable sound'){
   await page.locator('#claw-mute').click();
   await page.waitForFunction(()=>RipprClaw.snapshot().audio.state==='running');
  }
  await page.locator('#claw-mute').click();
  assert.equal((await snapshot(page)).muted,true);
  await page.reload({waitUntil:'domcontentloaded'});await purchasable(page);
  assert.equal((await snapshot(page)).muted,true,'Muted preference survives reload');
  assert.equal(purchases(f.server).length,0,'Sound controls never buy a play');await invariant(f);
  console.log('PASS Claw sound: user-gesture unlock, audible confirmation, persistent mute setting and no purchases');
 }finally{await f.close()}
}
async function normalLadder(browser){
 const f=await fixture(browser,390,{height:844,reducedMotion:'no-preference'}),{page,server}=f;
 try{
  await purchasable(page);const bounds=await stageBounds(page);
  await page.locator('#claw-drop').click();
  await page.waitForFunction(()=>RipprClaw.snapshot().view==='capsule',null,{timeout:30000});
  await stableStage(page,bounds);
  await page.waitForFunction(()=>RipprClaw.snapshot().phase==='won',null,{timeout:30000});
  const result=await snapshot(page);
  assert.deepEqual(result.rarityHistory,[0,1,2,3,4,5,6],'The high-rarity suspense ladder retains every gray-to-Legendary landing');
  assert.equal(result.wonTier,6);assert.equal(purchases(server).length,1);assert.equal(server.items.size,1);
  assert(await page.locator('#claw-open').isVisible(),'The final capsule waits for a deliberate tap');
  assert.equal(await page.locator('#claw-reveal').evaluate(node=>node.open),false,'Rarity animation does not reveal before the final tap');
  await stableStage(page,bounds);await quietFrames(page);await invariant(f);
  console.log('PASS Claw normal-motion ladder: all rarity landings, tap-to-open, stable stage and idle renderer');
 }finally{await f.close()}
}
async function interruptedOpening(browser){
 const f=await fixture(browser,390,{height:844,reducedMotion:'no-preference'}),{page,server}=f;
 try{
  await purchasable(page);await page.locator('#claw-mute').click();
  await page.waitForFunction(()=>RipprClaw.snapshot().audio.state==='running');
  await page.locator('#claw-drop').click();
  await page.waitForFunction(()=>RipprClaw.snapshot().awardedItemId);
  const award=(await snapshot(page)).awardedItemId;
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await page.waitForFunction(()=>RipprClaw.snapshot().paused&&RipprClaw.snapshot().audio.state==='suspended');
  const frame=(await snapshot(page)).frameCount;await page.waitForTimeout(200);
  assert.equal((await snapshot(page)).frameCount,frame,'A hidden opening suspends its renderer');
  assert.equal((await snapshot(page)).audio.voices,0,'Hiding the page stops scheduled audio cues');
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.waitForFunction(()=>!RipprClaw.snapshot().paused&&RipprClaw.snapshot().audio.state==='running');
  await page.locator('#claw-skip-animation').click();
  await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
  assert.equal((await snapshot(page)).awardedItemId,award);
  assert.equal(purchases(server).length,1);assert.equal(server.wallets.alice,9350);assert.equal(server.items.size,1);
  await page.locator('[data-close-reveal]').click();
  await page.locator('#claw-mute').click();
  assert.equal((await snapshot(page)).audio.voices,0,'Mute stops already scheduled reveal sounds');
  await invariant(f);
  console.log('PASS Claw interrupted opening: renderer and sound pause/resume, same award, one debit, immediate mute cleanup');
 }finally{await f.close()}
}
async function compactGradedReveal(browser,width=320,height=568){
 const pack=catalog();
 const name='Giratina V · Alternate Full Art · Lost Origin #186/196 · Special Collection Edition · PSA 10';
 pack.items[1]={...pack.items[1],name,image:'assets/landing/charizard-slab.webp',grading:{company:'PSA',grade:'10'}};
 const f=await fixture(browser,width,{height,catalog:pack}),{page}=f;
 try{
  await purchasable(page);await page.locator('#claw-drop').click();
  await page.locator('#claw-skip-animation').waitFor({state:'visible',timeout:20000});
  await page.locator('#claw-skip-animation').click();
  await page.waitForFunction(()=>document.querySelector('#claw-reveal').open);
  await page.waitForFunction(()=>document.querySelector('#claw-reveal-art').complete&&document.querySelector('#claw-reveal-art').naturalWidth>0);
  assert.equal((await page.locator('#claw-reveal-name').textContent()).trim(),name);
  assert.equal((await page.locator('#claw-reveal-condition').textContent()).trim(),'PSA 10');
  const panel=await page.locator('#claw-reveal').evaluate(node=>({client:node.clientWidth,scroll:node.scrollWidth}));
  assert(panel.scroll<=panel.client,'A long graded-card name does not horizontally overflow the machine result panel');
  for(const selector of ['#claw-keep','#claw-sell','#claw-play-again']){
   const action=page.locator(selector);await action.scrollIntoViewIfNeeded();
   const rect=await action.boundingBox(),glass=await page.locator('.claw-window').boundingBox();
   assert(rect&&glass&&rect.x>=glass.x&&rect.y>=glass.y&&rect.x+rect.width<=glass.x+glass.width+1&&rect.y+rect.height<=glass.y+glass.height+1,'Each result action remains reachable inside the machine glass');
  }
  await page.screenshot({path:'/tmp/rippr-claw-polished-'+width+'-graded.png',fullPage:false});
  await page.locator('#claw-play-again').click();await purchasable(page);
  assert.equal(purchases(f.server).length,1,'The reachable Play again action does not silently purchase');await invariant(f);
  console.log('PASS Claw compact graded reveal: decoded raster, full long name, PSA badge, no overflow and all actions contained in the machine at '+width+'×'+height);
 }finally{await f.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  if(process.env.CLAW_POLISH_CASE==='extras'){await interruptedOpening(browser);await compactGradedReveal(browser);return}
  if(process.env.CLAW_POLISH_CASE==='raster'){await compactGradedReveal(browser,320,568);await compactGradedReveal(browser,1440,1000);return}
  for(const width of [320,390,1440])await skipAndReplay(browser,width,width===390?'no-preference':'reduce');
  await mutePreference(browser);await normalLadder(browser);await interruptedOpening(browser);await compactGradedReveal(browser);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
