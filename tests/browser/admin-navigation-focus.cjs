/* Admin drawer focus/inert checks. setup() serves only local files and fake services. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {setup}=require('./library-admin.cjs');

async function state(page){return page.evaluate(()=>({
 open:document.body.classList.contains('sidebar-open'),
 inert:document.querySelector('#workspace').inert,
 expanded:document.querySelector('#sidebar-toggle').getAttribute('aria-expanded'),
 focus:document.activeElement.id,
 inWorkspace:Boolean(document.activeElement.closest('#workspace')),
 inSidebar:Boolean(document.activeElement.closest('#admin-sidebar'))
}))}
async function openDrawer(page){
 await page.locator('#sidebar-toggle').click();
 await page.waitForFunction(()=>document.body.classList.contains('sidebar-open'));
 const opened=await state(page);assert(opened.open&&opened.inert);assert.equal(opened.expanded,'true');
 assert(opened.inSidebar,'Opening navigation moves focus into its current/first link');
 assert(await page.locator('#admin-sidebar [aria-current]').evaluate(node=>document.activeElement===node),'The current section is the initial drawer focus');
}
async function noWorkspaceTab(page){
 // Inert must prevent programmatic focus as well as native Tab traversal.
 await page.evaluate(()=>{
  const controls=[...document.querySelectorAll('#workspace button,#workspace input,#workspace a[href]')];
  const control=controls.find(node=>!node.disabled&&node.getClientRects().length);
  if(!control)throw Error('The fixture needs a visible workspace control');
  control.focus();
 });
 assert(!(await state(page)).inWorkspace,'The covered workspace cannot receive focus');
 for(let i=0;i<20;i++){
  await page.keyboard.press('Tab');
  assert(!(await state(page)).inWorkspace,'Tab skips every covered workspace control');
 }
}
async function mobile(browser,width){
 const {p:page,errors}=await setup(browser,width);
 try{
  assert.equal((await state(page)).inert,false);
  await openDrawer(page);await noWorkspaceTab(page);
  await page.evaluate(()=>document.querySelector('#confirm-dialog').showModal());
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#confirm-dialog').open);
  assert((await state(page)).open&&(await state(page)).inert,'Escape dismisses the active confirmation before the drawer underneath it');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.body.classList.contains('sidebar-open'));
  assert.deepEqual(await state(page),{open:false,inert:false,expanded:'false',focus:'sidebar-toggle',inWorkspace:false,inSidebar:false});

  await openDrawer(page);await page.locator('#admin-sidebar [data-view="packs"]').click();
  await page.waitForFunction(()=>document.querySelector('#page-title').textContent==='Packs');
  const selected=await state(page);
  assert(!selected.open&&!selected.inert);assert.equal(selected.expanded,'false');
  assert.equal(selected.focus,'workspace','Selecting a view focuses its workspace after removing inert');

  await openDrawer(page);
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(()=>!document.body.classList.contains('sidebar-open'));
  assert.equal((await state(page)).inert,false,'Desktop resize removes overlay inert');
  await page.locator('#workspace').focus();assert((await state(page)).inWorkspace,'The desktop workspace remains interactive');
  await page.setViewportSize({width,height:900});
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#sidebar-toggle')).display!=='none');
  assert(!(await state(page)).open);assert.equal((await state(page)).inert,false);

  await openDrawer(page);
  await page.evaluate(()=>{owner=null;document.dispatchEvent(new Event('rippr:authchange'))});
  await page.locator('#access-gate:not([hidden])').waitFor();
  const signedOut=await state(page);
  assert(!signedOut.open&&!signedOut.inert,'Sign-out clears the drawer and workspace inert');
  assert.equal(signedOut.expanded,'false');assert(!signedOut.inSidebar,'Focus does not remain in the hidden owner drawer');
  assert(await page.locator('#admin-layout').isHidden());assert(await page.locator('#sidebar-toggle').isHidden());
  assert.equal(await page.evaluate(()=>saveCalls),0);assert.equal(await page.evaluate(()=>savedPack),null,'Navigation never publishes a pack');
  assert.deepEqual(errors,[]);
  console.log('PASS admin navigation '+width+'px: covered-workspace inert, current-link focus, Tab/Escape, view focus, resize and sign-out cleanup');
 }finally{await page.close()}
}
async function desktop(browser){
 const {p:page,errors}=await setup(browser,1440);
 try{
  assert.equal((await state(page)).inert,false);assert(!(await state(page)).open);
  assert(await page.locator('#sidebar-toggle').isHidden());
  await page.locator('#admin-sidebar [data-view="packs"]').click();
  await page.waitForFunction(()=>document.querySelector('#page-title').textContent==='Packs');
  assert.equal((await state(page)).inert,false);
  await page.locator('#workspace').focus();assert((await state(page)).inWorkspace);
  await page.keyboard.press('Tab');assert((await state(page)).inWorkspace,'Tab enters the ordinary desktop workspace');
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>saveCalls),0);assert.equal(await page.evaluate(()=>savedPack),null);
  console.log('PASS admin navigation 1440px: persistent sidebar leaves workspace interactive without an overlay');
 }finally{await page.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{for(const width of [320,390])await mobile(browser,width);await desktop(browser)}
 finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
