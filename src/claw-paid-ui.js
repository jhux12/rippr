import {createClawAccount} from './claw-account.js';
import {RARITIES,conditionLabel} from './catalog-model.js';
const $=selector=>document.querySelector(selector);
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const usd=value=>money.format(value/100);
export function connectPaidClaw({onUpdate,onResume,onKeep,onAgain,panels}){
 let state=null,page=0,activeUid=null,activeMode=null,artRecovery=null,artNotice=null;
 const account=()=>window.RIPPR_ACCOUNT||{},sale=$('#claw-sale-dialog'),odds=$('#claw-odds');
 const store={getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),removeItem:key=>sessionStorage.removeItem(key)};
 const controller=createClawAccount({
  client:window.RipprFirebase,getAccount:account,storage:store,newId:()=>crypto.randomUUID(),
  refresh:()=>window.RipprAccount?.refresh(),
  onChange:next=>{
   const changed=next.uid!==activeUid||next.mode!==activeMode;
   activeUid=next.uid;activeMode=next.mode;state=next;
   if(changed){artRecovery?.cancel();artNotice?.remove();artNotice=null;panels.closeAll({restoreFocus:false})}
   render();onUpdate?.(next,{identityChanged:changed});
  }
 });
 function canPlay(){
  const a=account();
  return Boolean(state?.catalog?.enabled&&!state.loading&&!state.busy&&!state.selling&&!state.intent&&a.ready&&a.user&&a.accountReady&&!a.accountError&&!a.wallet?.paymentHold&&!a.wallet?.closureStatus&&
   (a.mode!=='live'||a.livePurchasesEnabled===true)&&Number.isSafeInteger(a.wallet?.balanceCents)&&a.wallet.balanceCents>=state.catalog.priceCents);
 }
 function render(){
  if(!state)return;
  const a=account(),price=state.intent?.payload.expectedPriceCents??state.catalog?.priceCents;
  $('#claw-price').textContent=Number.isSafeInteger(price)?usd(price):'—';
  $('#claw-drop-price').textContent=state.busy?'Checking opening…':Number.isSafeInteger(price)?usd(price):'Unavailable';
  $('#claw-signin').hidden=Boolean(a.user)||!a.ready;
  $('#claw-topup').hidden=!a.user||!state.catalog?.enabled||!a.accountReady||state.intent!==null||!Number.isSafeInteger(a.wallet?.balanceCents)||a.wallet.balanceCents>=state.catalog.priceCents;
  $('#claw-purchase-retry').hidden=!a.user||!state.intent||Boolean(state.card)||state.busy;
  $('#claw-purchase-retry').textContent=state.intent?'Resume '+usd(state.intent.payload.expectedPriceCents)+' opening':'Resume opening';
  $('#claw-service-retry').hidden=state.loading||state.busy||Boolean(state.catalog&&!a.accountError&&!state.error);
  $('#claw-purchase-retry').disabled=state.busy||!a.accountReady;
  $('#claw-service-retry').disabled=state.busy;
  let text;
  if(state.busy)text='Completing your opening. Please wait…';
  else if(state.selling)text='Selling your card…';
  else if(state.intent&&!state.card)text=state.error||'An opening is waiting. Resume the same opening safely.';
  else if(state.card)text=state.resolution==='sold'?'Card sold for site credit.':state.saleUncertain?'A sale needs confirmation. Open your card to retry the same sale.':'Your card is already saved to My items.';
  else if(state.loading)text='Loading cards and price…';
  else if(!state.catalog)text=state.error||'The Claw is not configured yet. Please check back soon.';
  else if(!state.catalog.enabled)text='The Claw is currently paused.';
  else if(!a.ready)text='Loading your account…';
  else if(!a.user)text='Sign in to play. '+usd(price)+' per opening.';
  else if(!a.accountReady)text='Loading your balance…';
  else if(a.accountError)text=a.accountError;
  else if(a.wallet?.paymentHold||a.wallet?.closureStatus)text='Your account needs review before playing.';
  else if(a.mode==='live'&&a.livePurchasesEnabled!==true)text='Openings are currently paused.';
  else if(!Number.isSafeInteger(a.wallet?.balanceCents)||a.wallet.balanceCents<price)text='Add funds to play. '+usd(price)+' per opening.';
  else text=state.error||usd(price)+' per play · One card based on the listed odds.';
  $('#claw-account-status').textContent=text;
  let configure=$('#claw-configure');
  if(!configure){configure=document.createElement('a');configure.id='claw-configure';configure.href='/admin?pack=claw';configure.textContent='Configure The Claw';$('.claw-account-actions').append(configure)}
  configure.hidden=!a.user?.isAdmin||Boolean(state.catalog?.enabled);
  $('#claw-odds-open').disabled=!state.catalog;
  renderCardActions();
 }
 function renderCardActions(){
  if(!state?.card)return;
  const card=state.card,unavailable=!['available','kept'].includes(state.resolution),busy=state.selling||state.busy;
  $('#claw-keep').disabled=busy||state.saleUncertain||unavailable;
  $('#claw-keep').textContent=state.resolution==='sold'?'Sold':unavailable?'Saved to My items':'Add to inventory';
  $('#claw-sell').disabled=busy||unavailable&&!state.saleUncertain;
  $('#claw-sell').textContent=state.selling?'Selling…':state.saleUncertain?'Retry sale':state.resolution==='sold'?'Sold for '+usd(card.soldCents??card.valueCents):'Sell for '+usd(card.valueCents);
  $('#claw-play-again').disabled=busy||state.saleUncertain;
  $('#claw-reveal-status').textContent=state.saleUncertain?'Sale pending. Retry to confirm.':state.resolution==='sold'?'Sold for '+usd(card.soldCents??card.valueCents)+' in site credit.':unavailable?'Card '+state.resolution+'. View My items.':'Saved to My items.';
  $('#claw-reveal-status').dataset.kind=state.saleUncertain?'pending':state.resolution==='sold'?'sold':unavailable?'unavailable':'saved';
  $('#claw-reveal').setAttribute('aria-busy',String(busy));
  $('#claw-sale-confirm').disabled=busy;$('#claw-sale-cancel').disabled=busy;$('#claw-sale-skip').disabled=busy;
 }
 function renderOdds(){
  const items=state?.catalog?.items||[],pages=Math.max(1,Math.ceil(items.length/24));page=Math.max(0,Math.min(page,pages-1));
  const list=$('#claw-odds-list');list.replaceChildren();
  for(const card of items.slice(page*24,page*24+24)){
   const article=document.createElement('article');article.className='claw-odds-card';article.setAttribute('role','listitem');
   const img=document.createElement('img');img.src=window.RIPPR_ASSET_URLS?.[card.image]||card.image;img.alt=card.name;img.loading='lazy';img.decoding='async';
   const title=document.createElement('h3');title.textContent=card.name;
   const details=document.createElement('p');details.textContent=card.rarity+' · '+(card.chanceBps/100).toFixed(2)+'%';
   const value=document.createElement('p');value.textContent=usd(card.valueCents);
   const condition=document.createElement('span');condition.className='condition-badge';condition.textContent=conditionLabel(card);
   article.append(img,title,details,value,condition);list.append(article);
   window.RipprArtwork?.watch(img,{onError:()=>{if(!article.querySelector('.artwork-retry'))article.append(window.RipprArtwork.retryButton(img))}});
  }
  $('#claw-odds-summary').textContent=items.length+' cards · Page '+(page+1)+' of '+pages+' · Chances total '+(items.reduce((sum,card)=>sum+card.chanceBps,0)/100).toFixed(2)+'%';
  $('#claw-odds-page').textContent=(page+1)+' / '+pages;
  $('#claw-odds-prev').disabled=page===0;$('#claw-odds-next').disabled=page>=pages-1;
 }
 function presentCard(card){
  const art=$('#claw-reveal-art'),source=window.RIPPR_ASSET_URLS?.[card.image]||card.image;art.alt=card.name;
  const restore=()=>{art.hidden=false;artNotice?.remove();artNotice=null};
  if(artRecovery)artRecovery.load(source);
  else{
   art.src=source;
   artRecovery=window.RipprArtwork?.watch(art,{onLoad:restore,onRetry:restore,onError:()=>{
    art.hidden=true;artNotice?.remove();artNotice=document.createElement('p');artNotice.className='claw-art-notice';
    artNotice.append('Artwork is taking a moment. ',window.RipprArtwork.retryButton(art));art.after(artNotice);
   }});
  }
  $('#claw-reveal-name').textContent=card.name;$('#claw-reveal-name').title=card.name;$('#claw-reveal-rarity').textContent=card.rarity;
  $('#claw-reveal-value').textContent=usd(card.valueCents);$('#claw-reveal-condition').textContent=conditionLabel(card);$('#claw-reveal-condition').hidden=false;
  $('#claw-reveal').style.setProperty('--capsule-color',RARITIES.find(t=>t.name===card.rarity)?.color||'#adbdcf');
  renderCardActions();
 }
 function openSale(){
  if(!state?.card||state.selling||state.busy||state.resolution!=='available'&&!state.saleUncertain)return;
  $('#claw-sale-name').textContent=state.card.name;$('#claw-sale-description').textContent=usd(state.card.valueCents)+' will be added to your '+(state.mode==='live'?'site credit balance':'test balance')+'. This card will leave your available inventory.';
  $('#claw-sale-confirm').textContent=state.saleUncertain?'Retry sale':'Sell for '+usd(state.card.valueCents);
  try{$('#claw-sale-skip').checked=localStorage.getItem('rippr:skip-sale-confirmation:'+state.uid)==='true'}catch{$('#claw-sale-skip').checked=false}
  $('#claw-sale-error').hidden=true;
  if($('#claw-sale-skip').checked||state.saleUncertain){void submitSale();return}
  panels.open(sale,{stack:true});
 }
 async function submitSale(){
  const uid=state?.uid,mode=state?.mode,remember=$('#claw-sale-skip').checked;
  try{
   const result=await controller.sell();if(!result||uid!==state?.uid||mode!==state?.mode)return;
   if(remember)try{localStorage.setItem('rippr:skip-sale-confirmation:'+uid,'true')}catch{}
   if(sale.open)panels.close(sale);renderCardActions();
  }catch(error){
   if(uid!==state?.uid||mode!==state?.mode)return;
   $('#claw-sale-error').textContent=window.RipprAccount?.errorMessage(error)||error.message;$('#claw-sale-error').hidden=false;
   if(!sale.open)panels.open(sale,{stack:true});
   try{await window.RipprAccount?.refresh()}catch{}
  }
 }
 $('#claw-odds-open').addEventListener('click',()=>{renderOdds();panels.open(odds)});
 $('[data-close-odds]')?.addEventListener('click',()=>panels.close(odds));
 $('#claw-odds-prev').addEventListener('click',()=>{page--;renderOdds();odds.scrollTop=0});$('#claw-odds-next').addEventListener('click',()=>{page++;renderOdds();odds.scrollTop=0});
 $('#claw-service-retry').addEventListener('click',async()=>{await Promise.allSettled([controller.load(),window.RipprAccount?.refresh()])});
 $('#claw-purchase-retry').addEventListener('click',()=>onResume());
 $('#claw-topup').addEventListener('click',()=>document.querySelector('.topup-trigger')?.click());
 $('#claw-keep').addEventListener('click',()=>{if(controller.keep())onKeep()});
 $('#claw-sell').addEventListener('click',openSale);
 $('#claw-sale-confirm').addEventListener('click',()=>void submitSale());
 $('#claw-sale-cancel').addEventListener('click',()=>{if(!state.selling)panels.close(sale)});
 sale.addEventListener('cancel',event=>{if(state.selling)event.preventDefault()});
 sale.addEventListener('close',()=>{if($('#claw-reveal').open)$('#claw-sell').focus({preventScroll:true})});
 const sync=()=>controller.sync();
 for(const name of ['rippr:authchange','rippr:walletchange','rippr:runtimechange'])document.addEventListener(name,sync);
 controller.sync();void controller.load();
 return{
  state:()=>state,canPlay,presentCard,sync,
  async purchase(resume=false){try{return await controller.purchase({resume})}catch(error){
   if(['functions/failed-precondition','functions/invalid-argument'].includes(error.code)&&!state.intent)void controller.load();
   if(error.code==='functions/resource-exhausted')document.querySelector('.topup-trigger')?.click();
   throw error;
  }},
  finish:()=>controller.finish(),retry:()=>controller.purchase({resume:true})
 };
}
