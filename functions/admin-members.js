import {HttpsError} from 'firebase-functions/v2/https';
import {FieldValue} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {isAdminToken,PACK_IDS,packName,packImage,readStoredPack} from './catalog-model.js';
import {postCredits,readCredits} from './wallet-ledger.js';
const fail=(code,message)=>{throw new HttpsError(code,message)};
const validUid=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const summary=(id,w)=>({uid:id,displayName:w.displayName||'Collector',handle:w.handle||'',balanceCents:w.balanceCents||0,currency:w.currency,creditBuckets:w.creditBuckets||null,packsOpened:w.packsOpened||0,cardsCollected:w.cardsCollected||0,paymentHold:Boolean(w.paymentHold||w.legacyPaymentHold||w.paymentDebtCents>0||w.paymentReviewCount>0)});
export async function adminMembers(db,uid,input,claims,{lookup=async(kind,value)=>kind==='phone'?getAuth().getUserByPhoneNumber(value):getAuth().getUserByEmail(value),now=Date.now}={}){
 if(!uid||!isAdminToken(claims,uid))fail('permission-denied','Only the verified owner may manage members.');
 if(input.accountUid&&input.accountUid!==uid)fail('unauthenticated','Your sign-in changed.');
 if(input.action==='adminMembers'){
  let query=db.collection('testAccounts').orderBy('__name__');
  if(input.cursor){if(!validUid(input.cursor))fail('invalid-argument','Reload members.');query=query.startAfter(input.cursor)}
  const found=await query.limit(26).get(),rows=found.docs.slice(0,25);
  return{members:rows.map(doc=>summary(doc.id,doc.data())),cursor:found.docs.length>25?rows.at(-1).id:null};
 }
 if(input.action==='adminFindMember'){
  let value=typeof input.value==='string'?input.value.trim():'';if(!value||value.length>254)fail('invalid-argument','Enter a UID, handle, email or international phone number.');
  let id;
  if(['phone','email'].includes(input.kind)){
   if(input.kind==='phone'&&!/^\+[1-9]\d{6,14}$/.test(value))fail('invalid-argument','Use an international phone number, for example +17654794230.');
   try{id=(await lookup(input.kind,value)).uid}catch(error){if(error.code==='auth/user-not-found')fail('not-found','No sign-in account matches that search.');throw error}
  }else if(input.kind==='handle'){
   value=value.replace(/^@/,'').toLowerCase();if(!/^[a-z0-9_]{3,40}$/.test(value))fail('invalid-argument','Enter an exact handle.');
   const found=await db.collection('testAccounts').where('handle','==',value).limit(2).get();
   if(found.docs.length!==1)fail('not-found','No unique account matches this handle. Use the UID instead.');id=found.docs[0].id;
  }else if(input.kind==='uid'&&validUid(value))id=value;else fail('invalid-argument','Choose a valid search type and value.');
  if(!validUid(id))fail('invalid-argument','This sign-in UID is not supported by the account wallet.');
  const account=db.doc('testAccounts/'+id),[wallet,closure,history]=await Promise.all([db.runTransaction(tx=>tx.get(account)),db.runTransaction(tx=>tx.get(db.doc('accountClosureState/'+id))),account.collection('activity').orderBy('createdAt','desc').limit(15).get()]);
  if(!wallet.exists)fail('not-found','This sign-in account has not initialized a wallet in this site mode. Ask the user to sign in first.');
  return{member:summary(id,wallet.data()),closureStatus:closure.data()?.status||null,activity:history.docs.map(doc=>({id:doc.id,label:doc.data().label||doc.data().type||'Activity',amountCents:doc.data().amountCents||0}))};
 }
 if(input.action!=='adminGrantMember')fail('invalid-argument','Unknown member action.');
 const {customerUid,operationId,kind,amountCents,packId,quantity}=input,note=typeof input.note==='string'?input.note.trim():'';
 if(!validUid(customerUid)||!/^[a-zA-Z0-9-]{16,76}$/.test(operationId||'')||note.length<10||note.length>500)fail('invalid-argument','Select a member and enter a reason of 10–500 characters.');
 if(kind==='credit'){if(!Number.isSafeInteger(amountCents)||amountCents<1||amountCents>100000)fail('invalid-argument','Grant between $0.01 and $1,000.');}
 else if(kind==='packs'){if(!PACK_IDS.includes(packId)||packId==='claw'||!Number.isSafeInteger(quantity)||quantity<1||quantity>10)fail('invalid-argument','Select a card pack and grant 1–10 packs.');}
 else fail('invalid-argument','Choose credit or packs.');
 const account=db.doc('testAccounts/'+customerUid),op=db.doc('testAccounts/'+uid+'/operations/'+operationId),fingerprint=JSON.stringify({customerUid,kind,amountCents:kind==='credit'?amountCents:null,packId:kind==='packs'?packId:null,quantity:kind==='packs'?quantity:null,note});
 return db.runTransaction(async tx=>{
  const [prior,saved,closure,catalog]=await Promise.all([tx.get(op),tx.get(account),tx.get(db.doc('accountClosureState/'+customerUid)),kind==='packs'?tx.get(db.doc('packContents/'+packId)):Promise.resolve(null)]);
  if(prior.exists){if(prior.data().fingerprint!==fingerprint)fail('already-exists','This request ID was used for a different grant.');return prior.data().result}
  if(!saved.exists)fail('not-found','Member wallet not found.');
  const wallet=saved.data(),mode=db.mode||'test';
  if(closure.data()?.status&&closure.data().status!=='canceled'||wallet.paymentHold||wallet.legacyPaymentHold||wallet.paymentDebtCents>0||wallet.paymentReviewCount>0)fail('failed-precondition','Resolve the account closure or payment review before granting rewards.');
  if(kind==='packs'){let pack;try{pack=catalog?.exists?readStoredPack(catalog.data()):null}catch{}if(!pack?.enabled||!pack.items?.length)fail('failed-precondition','Enable and configure that pack before granting it.');}
  readCredits(wallet,{mode});
  const atMs=now(),stamp=FieldValue.serverTimestamp(),audit={actor:uid,customerUid,action:kind==='credit'?'member-promotional-credit':'member-pack-grant',kind,note,atMs,...(kind==='credit'?{amountCents}:{packId,quantity})};
  let balanceCents=wallet.balanceCents;
  if(kind==='credit'){
   const patch=postCredits(tx,account,wallet,{id:operationId,kind:'admin-promotional-credit',moves:[{bucket:'promotionalCents',cents:amountCents}],mode,atMs,reference:{actor:uid,note}});
   balanceCents=patch.balanceCents;tx.update(account,{...patch,updatedAt:stamp});
  }else for(let i=0;i<quantity;i++){const id=operationId+'-'+i;tx.create(account.collection('packs').doc(id),{id,packId,name:packName(packId)+' pack',image:packImage(packId),status:'available',source:'admin-grant',testItem:mode!=='live',wonAt:stamp});}
  const result={customerUid,kind,balanceCents,...(kind==='credit'?{amountCents}:{packId,quantity})};
  tx.create(op,{action:'adminGrantMember',fingerprint,result,createdAt:stamp});
  tx.create(db.doc('paymentAuditByAccount/'+customerUid+'/entries/'+operationId),audit);
  tx.create(account.collection('activity').doc(operationId),{type:'admin-grant',label:kind==='credit'?'Promotional credit from rippr':quantity+' × '+packName(packId)+' pack from rippr',amountCents:kind==='credit'?amountCents:0,createdAt:stamp});
  return result;
 });
}
