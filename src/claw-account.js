import {RARITIES,safeImageURL,validateItems,validPackPrice} from './catalog-model.js';

const rejectedCodes=new Set(['unauthenticated','permission-denied','invalid-argument','failed-precondition','already-exists','resource-exhausted','not-found']);
const uncertainError=error=>!rejectedCodes.has(String(error?.code||'').replace(/^functions\//,''));
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{16,90}$/.test(value);
const problem=(code,message)=>Object.assign(new Error(message),{code});
export const clawStorageKey=(uid,mode)=>'rippr:claw:opening:v1:'+mode+':'+encodeURIComponent(uid);
export function readClawIntent(text,uid,mode){
 try{
  const value=JSON.parse(text),p=value?.payload;
  if(value.v!==1||value.uid!==uid||value.mode!==mode||!validId(value.operationId)||p?.packId!=='claw'||p.quantity!==1||!Number.isSafeInteger(p.expectedVersion)||p.expectedVersion<1||!Number.isSafeInteger(p.expectedPriceCents)||!validPackPrice(p.expectedPriceCents))return null;
  if(value.saleOperationId!==undefined&&!validId(value.saleOperationId))return null;
  return{v:1,uid,mode,operationId:value.operationId,payload:{packId:'claw',quantity:1,expectedPriceCents:p.expectedPriceCents,expectedVersion:p.expectedVersion},...(value.saleOperationId?{saleOperationId:value.saleOperationId}:{})};
 }catch{return null}
}
export function validateClawAward(result,intent){
 const card=result?.cards?.[0];
 if(!Array.isArray(result?.cards)||result.cards.length!==1||result.totalCents!==intent.payload.expectedPriceCents||!card||!validId(card.id)||card.packId!=='claw'||typeof card.name!=='string'||!card.name.trim()||card.name.length>100||!safeImageURL(card.image)||!RARITIES.some(t=>t.name===card.rarity)||!Number.isSafeInteger(card.valueCents)||card.valueCents<0||card.valueCents>100000000)throw problem('functions/unknown','Your opening could not be verified. Retry the same opening to recover it.');
 return{...card};
}
export function createClawAccount({client,getAccount,storage,newId,refresh=async()=>{},onChange=()=>{}}){
 let generation=0,loadTicket=0;
 let state={uid:null,mode:null,catalog:null,loading:false,error:null,busy:false,intent:null,card:null,resolution:null,uncertain:false,selling:false,saleUncertain:false};
 const emit=()=>onChange(api.getState());
 const current=()=>{const a=getAccount()||{};return{uid:a.user?.uid||null,mode:a.mode==='live'?'live':'test',account:a}};
 const same=(uid,mode,version)=>generation===version&&current().uid===uid&&current().mode===mode;
 function persist(intent){
  try{storage.setItem(clawStorageKey(intent.uid,intent.mode),JSON.stringify(intent))}
  catch{throw problem('claw/storage','Enable site storage before playing so an interrupted opening can be safely recovered.')}
 }
 function forget(intent){if(!intent)return;try{storage.removeItem(clawStorageKey(intent.uid,intent.mode))}catch{}}
 function message(error){return error?.name==='TypeError'?'The Claw could not connect. Reload cards or retry the saved opening.':error?.message||'The account service is unavailable. Retry the same opening.'}
 const api={
  getState(){return{...state,catalog:state.catalog?{...state.catalog,items:state.catalog.items.map(item=>({...item}))}:null,intent:state.intent?{...state.intent,payload:{...state.intent.payload}}:null,card:state.card?{...state.card}:null}},
  sync(){
   const context=current();
   if(context.uid===state.uid&&context.mode===state.mode){
    const item=context.account.items?.find(item=>item.id===state.card?.id);
    if(item&&item.status!=='available'&&state.card){state.card={...state.card,status:item.status};state.resolution=item.status}
    emit();return false;
   }
   generation++;
   let intent=null;
   if(context.uid)try{intent=readClawIntent(storage.getItem(clawStorageKey(context.uid,context.mode)),context.uid,context.mode)}catch{}
   state={...state,uid:context.uid,mode:context.mode,error:null,busy:false,intent,card:null,resolution:null,uncertain:Boolean(intent),selling:false,saleUncertain:Boolean(intent?.saleOperationId)};
   emit();return true;
  },
  async load(){
   const ticket=++loadTicket;state.loading=true;state.error=null;emit();
   try{
    const pack=await client.loadPackContents('claw');
    if(ticket!==loadTicket)return;
    if(validateItems(pack?.items).length||!Number.isSafeInteger(pack?.version)||pack.version<1||!Number.isSafeInteger(pack?.priceCents)||!validPackPrice(pack.priceCents)||typeof pack.enabled!=='boolean')throw problem('claw/unconfigured','The Claw is not configured yet. Please check back soon.');
    state.catalog={...pack,items:pack.items.map(item=>({...item}))};
   }catch(error){
    if(ticket!==loadTicket)return;
    state.catalog=null;state.error=error.code==='catalog/unconfigured'?'The Claw is not configured yet. Please check back soon.':message(error);
   }finally{if(ticket===loadTicket){state.loading=false;emit()}}
  },
  async purchase({resume=false}={}){
   api.sync();const {uid,mode,account}=current(),version=generation;
   if(state.busy||state.selling)return null;
   if(!uid)throw problem('functions/unauthenticated','Sign in to play.');
   if(!account.accountReady||account.accountError)throw problem('claw/account','Your account is still loading. Please retry in a moment.');
   if(state.card)return{card:{...state.card},recovered:true};
   if(state.intent&&!resume)throw problem('claw/pending','Resume your pending opening before starting another play.');
   let intent=state.intent;
   if(!intent){
    const pack=state.catalog;
    if(!pack?.enabled||state.loading)throw problem('claw/unavailable','The Claw is currently unavailable.');
    if(mode==='live'&&account.livePurchasesEnabled!==true)throw problem('claw/unavailable','Openings are currently paused.');
    if(account.wallet?.paymentHold||account.wallet?.closureStatus)throw problem('claw/account','Your account needs review before playing.');
    if(!Number.isSafeInteger(account.wallet?.balanceCents)||account.wallet.balanceCents<pack.priceCents)throw problem('functions/resource-exhausted','Not enough balance. Top up to continue.');
    intent={v:1,uid,mode,operationId:newId(),payload:{packId:'claw',quantity:1,expectedPriceCents:pack.priceCents,expectedVersion:pack.version}};
    persist(intent);state.intent=intent;
   }
   state.busy=true;state.error=null;state.uncertain=false;emit();
   try{
    const result=await client.accountAction('purchase',{...intent.payload,accountUid:uid},intent.operationId);
    const card=validateClawAward(result,intent);
    if(!same(uid,mode,version))return null;
    state.card=card;state.resolution='available';state.uncertain=false;state.saleUncertain=Boolean(intent.saleOperationId);
    // Keep the operation, not a trusted client-side card copy, until the user
    // finishes. Reloads verify the same server receipt before showing its card.
    state.busy=false;emit();
    try{await refresh()}catch{}
    if(same(uid,mode,version))api.sync();
    return same(uid,mode,version)?{card:{...state.card},recovered:resume}:null;
   }catch(error){
    if(!same(uid,mode,version))return null;
    state.error=message(error);
    // A pre-transaction policy gate cannot prove an earlier request did not commit.
    if(uncertainError(error)||resume&&error?.details?.noOpeningCommitted!==true){state.uncertain=true}
    else{forget(intent);state.intent=null;state.uncertain=false}
    throw error;
   }finally{if(same(uid,mode,version)){state.busy=false;emit()}}
  },
  async sell(){
   api.sync();const {uid,mode}=current(),version=generation;
   if(!uid||!state.card||!state.intent)throw problem('claw/account','Sign in and resume your card before selling.');
   if(state.selling||state.busy)return null;
   if(state.resolution!=='available'&&!(state.saleUncertain&&state.intent.saleOperationId))throw problem('claw/item','This card is no longer available to sell.');
   const intent={...state.intent,saleOperationId:state.intent.saleOperationId||newId()},card={...state.card};
   persist(intent);state.intent=intent;state.selling=true;state.error=null;emit();
   try{
    const result=await client.accountAction('sell',{itemIds:[card.id],accountUid:uid},intent.saleOperationId);
    if(!same(uid,mode,version))return null;
    if(result?.count!==1||!Number.isSafeInteger(result.soldCents)||result.soldCents!==card.valueCents)throw problem('functions/unknown','The sale could not be verified. Retry the same sale.');
    state.resolution='sold';state.card={...card,status:'sold',soldCents:result.soldCents};state.saleUncertain=false;state.selling=false;emit();
    try{await refresh()}catch{}
    return same(uid,mode,version)?result:null;
   }catch(error){
    if(!same(uid,mode,version))return null;
    state.error=message(error);state.saleUncertain=uncertainError(error);
    if(!state.saleUncertain){delete intent.saleOperationId;persist(intent);state.intent=intent}
    throw error;
   }finally{if(same(uid,mode,version)){state.selling=false;emit()}}
  },
  keep(){
   if(state.busy||state.selling||state.uncertain||state.saleUncertain||!state.card)return false;
   state.resolution=state.resolution==='sold'?'sold':'kept';emit();return true;
  },
  finish(){
   if(state.busy||state.selling||state.uncertain||state.saleUncertain||state.intent&&!state.card)return false;
   forget(state.intent);state.intent=null;state.card=null;state.resolution=null;state.error=null;emit();return true;
  }
 };
 return api;
}
