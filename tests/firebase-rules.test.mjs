import assert from 'node:assert/strict';
import {initializeApp as initializeAdminApp,deleteApp as deleteAdminApp} from '../functions/node_modules/firebase-admin/lib/app/index.js';
import {getFirestore as getAdminFirestore} from '../functions/node_modules/firebase-admin/lib/firestore/index.js';
import {saveHomepageGrails as serverSaveHomepageGrails} from '../functions/homepage-grails-service.js';
import { before, after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc, serverTimestamp, collection, getDocs, query, where, orderBy, limit, Timestamp } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import { defaultPack, OWNER_PHONE } from '../src/catalog-model.js';
import { cleanLibraryCard, nameKey } from '../src/library-model.js';

let env,adminApp,adminDb;
const serverSave=(items,expectedVersion,overrides={},claims={sub:'owner',phone_number:OWNER_PHONE},uid='owner')=>serverSaveHomepageGrails(adminDb,uid,{action:'saveHomepageGrails',config:{items},expectedVersion,accountUid:uid,...overrides},claims);
const context = (phone, verified = true) => env.authenticatedContext(phone === OWNER_PHONE ? 'owner' : 'member', verified ? {phone_number:phone} : {});
const payload = (uid = 'owner', version = 1) => ({ items:defaultPack('basic').items, enabled:true, version, totalChanceBps:10000, updatedBy:uid, updatedAt:serverTimestamp() });
before(async () => {
  env = await initializeTestEnvironment({ projectId:'demo-rippr', firestore:{ host:'127.0.0.1',port:8080,rules:await readFile('firestore.rules','utf8') }, storage:{ host:'127.0.0.1',port:9199,rules:await readFile('storage.rules','utf8') } });
  await env.clearFirestore(); await env.clearStorage();
  adminApp=initializeAdminApp({projectId:'demo-rippr'},'homepage-rules-tests');adminDb=getAdminFirestore(adminApp);
});
after(async () => { await env?.cleanup(); if(adminApp)await deleteAdminApp(adminApp); });
test('owner may publish 1,000 pack entries while 1,001 and member writes remain blocked',async()=>{
  const owner=context(OWNER_PHONE),member=context('+12025550123');
  const items=Array.from({length:1000},(_,i)=>({...defaultPack('basic').items[0],id:'large-'+i,chanceBps:10}));
  const target=doc(owner.firestore(),'packContents/plus');
  await env.withSecurityRulesDisabled(async ctx=>deleteDoc(doc(ctx.firestore(),'packContents/plus')));
  const data={items,version:1,enabled:true,totalChanceBps:10000,priceCents:499,updatedBy:'owner',updatedAt:serverTimestamp()};
  await assertSucceeds(setDoc(target,data));
  await assertFails(setDoc(target,{...data,version:2,items:[...items,{...items[0],id:'extra'}]}));
  await assertFails(setDoc(doc(member.firestore(),'packContents/plus'),{...data,version:2,updatedBy:'member'}));
});
test('library added dates use server time, survive edits and cannot be fabricated from a later legacy update',async()=>{
  const db=context(OWNER_PHONE).firestore(),id='dated-library',target=doc(db,'cardLibrary/'+id);
  const card=cleanLibraryCard({id,name:'Dated card',image:'assets/card-placeholder.svg'});
  const data={...card,nameKey:nameKey(card.name),version:1,updatedBy:'owner',updatedAt:serverTimestamp(),createdAt:serverTimestamp()};
  await assertFails(setDoc(target,{...data,createdAt:Timestamp.fromMillis(1234)}));
  await assertSucceeds(setDoc(target,data));const createdAt=(await getDoc(target)).data().createdAt;
  await assertSucceeds(setDoc(target,{...data,createdAt,version:2,valueCents:500}));
  await assertFails(setDoc(target,{...data,createdAt:Timestamp.fromMillis(5678),version:3}));
  const legacy=doc(db,'cardLibrary/legacy-date'),legacyData={...data,id:'legacy-date'};delete legacyData.createdAt;
  await assertSucceeds(setDoc(legacy,legacyData));const first=(await getDoc(legacy)).data().updatedAt;
  await assertSucceeds(setDoc(legacy,{...legacyData,version:2,createdAt:first}));
  const unknown=doc(db,'cardLibrary/unknown-date'),unknownData={...legacyData,id:'unknown-date'};
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'cardLibrary/unknown-date'),{...unknownData,version:2}));
  await assertFails(setDoc(unknown,{...unknownData,version:3,createdAt:first}));
  await assertSucceeds(setDoc(unknown,{...unknownData,version:3}));
});
test('library is owner-only, versioned, validates values/grades and never grants member writes',async()=>{
  const owner=context(OWNER_PHONE),member=context('+12025550123'),anon=env.unauthenticatedContext();
  const card=cleanLibraryCard({id:'rules-library',name:'Charizard',image:'assets/card-placeholder.svg'});
  const data={...card,nameKey:nameKey(card.name),version:1,updatedBy:'owner',updatedAt:serverTimestamp()};
  const target=doc(owner.firestore(),'cardLibrary/rules-library');
  await assertSucceeds(setDoc(target,data));await assertSucceeds(getDoc(target));await assertSucceeds(getDocs(collection(owner.firestore(),'cardLibrary')));
  for(const ctx of [member,anon]){await assertFails(getDoc(doc(ctx.firestore(),'cardLibrary/rules-library')));await assertFails(getDocs(collection(ctx.firestore(),'cardLibrary')));await assertFails(setDoc(doc(ctx.firestore(),'cardLibrary/not-owner'),{...data,id:'not-owner'}))}
  for(const changes of [{valueCents:-1},{valueCents:100000001},{rarity:'Fake'},{grading:{company:'PSA',grade:'9.5'}},{referenceURL:'https://tcgplayer.com.evil.test/product/1'},{source:'fake'},{extra:'field'},{version:1}])await assertFails(setDoc(target,{...data,version:2,...changes}));
  await assertSucceeds(setDoc(target,{...data,version:2,rarity:'Rare',valueCents:250,grading:{company:'PSA',grade:'10'}}));
  await assertFails(deleteDoc(target));
});
test('verified phone owner can create and update a pack; visitors can read it', async () => {
  const target = doc(context(OWNER_PHONE).firestore(), 'packContents/basic');
  await assertSucceeds(setDoc(target,payload()));
  await assertSucceeds(setDoc(target,payload('owner',2)));
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'packContents/basic')));
});
test('anonymous, unverified phone owner and ordinary members cannot change contents', async () => {
  for (const client of [env.unauthenticatedContext(),context(OWNER_PHONE,false),context('+12025550123')]) await assertFails(setDoc(doc(client.firestore(),'packContents/plus'),payload('member')));
});
test('owner access cannot be forged through document fields or user profiles', async () => {
  const member = context('+12025550123');
  await assertFails(setDoc(doc(member.firestore(),'users/member'),{ isAdmin:true,phoneNumber:OWNER_PHONE }));
  await assertFails(setDoc(doc(member.firestore(),'packContents/plus'),{ ...payload('member'),isAdmin:true }));
});
test('owner writes cannot add tiers, delete packs, roll back versions or add arbitrary fields', async () => {
  const db = context(OWNER_PHONE).firestore();
  await assertFails(setDoc(doc(db,'packContents/new-tier'),payload()));
  await assertFails(deleteDoc(doc(db,'packContents/basic')));
  await assertFails(setDoc(doc(db,'packContents/basic'),payload()));
  await assertFails(setDoc(doc(db,'packContents/plus'),{ ...payload(),totalChanceBps:9999 }));
  await assertFails(setDoc(doc(db,'packContents/plus'),{ ...payload(),role:'admin' }));
});
test('owner can set or clear a price, while invalid or unauthorized prices fail', async () => {
  const db = context(OWNER_PHONE).firestore();
  await assertSucceeds(setDoc(doc(db,'packContents/elite'),{...payload(),priceCents:499}));
  await assertSucceeds(setDoc(doc(db,'packContents/elite'),{...payload('owner',2),priceCents:null}));
  for (const priceCents of [-1,1.5,'4.99',100000001]) await assertFails(setDoc(doc(db,'packContents/premium'),{...payload(),priceCents}));
  await assertFails(setDoc(doc(context('+12025550123').firestore(),'packContents/ultimate'),{...payload('member'),priceCents:499}));
});
test('Claw catalog is public, owner versioned, and cannot enable without its own price and cards',async()=>{
  const db=context(OWNER_PHONE).firestore(),target=doc(db,'packContents/claw');
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'packContents/claw')));
  await assertFails(setDoc(doc(context('+12025550123').firestore(),'packContents/claw'),{...payload('member'),priceCents:500}));
  await assertFails(setDoc(target,{...payload(),priceCents:null}));
  await assertFails(setDoc(target,{...payload(),priceCents:500,items:[]}));
  await assertSucceeds(setDoc(target,{...payload(),enabled:false,priceCents:null}));
  await assertSucceeds(setDoc(target,{...payload('owner',2),priceCents:500}));
  await assertFails(setDoc(target,{...payload('owner',3),priceCents:null}));
});
test('verified phone owner can upload card images and visitors can read them', async () => {
  const bytes = new Uint8Array([137,80,78,71]);
  await assertSucceeds(uploadBytes(ref(context(OWNER_PHONE).storage(),'card-images/owner-test.png'),bytes,{contentType:'image/png'}));
  await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(),'card-images/owner-test.png')));
});
test('card upload rules reject non-owners, SVGs, oversized files and overwrites', async () => {
  const bytes = new Uint8Array([1,2,3]);
  for (const client of [env.unauthenticatedContext(),context(OWNER_PHONE,false),context('+12025550123')]) await assertFails(uploadBytes(ref(client.storage(),'card-images/forbidden.png'),bytes,{contentType:'image/png'}));
  const storage = context(OWNER_PHONE).storage();
  await assertFails(uploadBytes(ref(storage,'card-images/unsafe.svg'),bytes,{contentType:'image/svg+xml'}));
  await assertFails(uploadBytes(ref(storage,'card-images/large.png'),new Uint8Array(5*1024*1024+1),{contentType:'image/png'}));
  await assertFails(uploadBytes(ref(storage,'card-images/owner-test.png'),bytes,{contentType:'image/png'}));
  await assertFails(uploadBytes(ref(storage,'card-images/owner-test.png'),new Uint8Array([9,8,7]),{contentType:'image/png'}));
});

test('members can read only their test account and cannot mint balances or winnings', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(),'testAccounts/member'),{balanceCents:1000});
    await setDoc(doc(ctx.firestore(),'testAccounts/member/items/example'),{name:'Test card'});
  });
  const member=context('+12025550123').firestore();
  await assertSucceeds(getDoc(doc(member,'testAccounts/member')));
  await assertSucceeds(getDoc(doc(member,'testAccounts/member/items/example')));
  for(const ctx of [env.unauthenticatedContext(),context(OWNER_PHONE)]) await assertFails(getDoc(doc(ctx.firestore(),'testAccounts/member')));
  await assertFails(setDoc(doc(member,'testAccounts/member'),{balanceCents:1000000}));
  await assertFails(setDoc(doc(member,'testAccounts/member/items/fake'),{name:'Forged winning'}));
  await assertFails(setDoc(doc(member,'testAccounts/member/operations/fake'),{result:{balanceCents:999999}}));
});

test('recent pulls allow only bounded recent public lists and reject all browser writes and direct reads',async()=>{
 const now=Date.now(),week=7*24*60*60*1000;
 for(const name of ['testRecentPulls','liveRecentPulls']){
  await env.withSecurityRulesDisabled(async ctx=>{
   await setDoc(doc(ctx.firestore(),name+'/recent'),{name:'Card summary',valueCents:100,pulledAtMs:now,testOnly:name==='testRecentPulls'});
   await setDoc(doc(ctx.firestore(),name+'/old'),{name:'Old summary',valueCents:900,pulledAtMs:now-21*24*60*60*1000,testOnly:name==='testRecentPulls'});
  });
  for(const ctx of [env.unauthenticatedContext(),context('+12025550123'),context(OWNER_PHONE)]){
   const db=ctx.firestore(),summaries=collection(db,name),recent=query(summaries,where('pulledAtMs','>=',now-week),orderBy('pulledAtMs','desc'),limit(12));
   const snapshot=await assertSucceeds(getDocs(recent));assert.equal(snapshot.size,1);assert.equal(snapshot.docs[0].id,'recent');
   const biggest=await assertSucceeds(getDocs(query(summaries,where('pulledAtMs','>=',now-week),where('valueCents','>=',0),orderBy('valueCents','desc'),orderBy('pulledAtMs','desc'),limit(12))));assert.equal(biggest.size,1);assert.equal(biggest.docs[0].id,'recent');
   await assertFails(getDocs(summaries));
   await assertFails(getDocs(query(summaries,orderBy('pulledAtMs','desc'),limit(12))));
   await assertFails(getDocs(query(summaries,where('pulledAtMs','>=',now-week),orderBy('pulledAtMs','desc'))));
   await assertFails(getDocs(query(summaries,where('pulledAtMs','>=',now-week),orderBy('pulledAtMs','desc'),limit(13))));
   await assertFails(getDocs(query(summaries,where('pulledAtMs','>=',now-21*24*60*60*1000),orderBy('pulledAtMs','desc'),limit(12))));
   await assertFails(getDoc(doc(db,name+'/recent')));
   await assertFails(setDoc(doc(db,name+'/forged'),{name:'Invented pull',pulledAtMs:now}));
   await assertFails(setDoc(doc(db,name+'/recent'),{name:'Altered pull',pulledAtMs:now}));
   await assertFails(deleteDoc(doc(db,name+'/recent')));
   await assertFails(getDocs(query(collection(db,'liveAccounts/another-member/items'),limit(12))));
   await assertFails(getDocs(query(collection(db,'testAccounts/another-member/items'),limit(12))));
  }
 }
});

test('reward settings are public display data but clients cannot edit them or mint unopened packs',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'rewardSettings/daily'),{enabled:true,version:1,prizes:[]});});
 await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'rewardSettings/daily')));
 for(const ctx of [context(OWNER_PHONE),context('+12025550123')])await assertFails(setDoc(doc(ctx.firestore(),'rewardSettings/daily'),{enabled:true}));
 await assertFails(setDoc(doc(context('+12025550123').firestore(),'testAccounts/member/packs/fake'),{packId:'ultimate',status:'available'}));
});


test('the previous email and a phone saved in a profile cannot grant owner rights',async()=>{
 const old=env.authenticatedContext('old-owner',{email:'jhuxf12@outlook.com',email_verified:true});
 await assertFails(setDoc(doc(old.firestore(),'packContents/ultimate'),payload('old-owner')));
 await assertFails(uploadBytes(ref(old.storage(),'card-images/old-owner.png'),new Uint8Array([1]),{contentType:'image/png'}));
 const forged=env.authenticatedContext('forged',{phoneNumber:OWNER_PHONE,isAdmin:true});
 await assertFails(setDoc(doc(forged.firestore(),'packContents/ultimate'),payload('forged')));
});


const homepageItem = (overrides = {}) => ({id:'moonstone',name:'Moonstone',image:'assets/grail-moonstone.svg',valueCents:800,...overrides});
const homepagePayload = (items = [homepageItem()], version = 1, updatedBy = 'owner') => ({items,version,updatedBy,updatedAt:serverTimestamp()});
test('homepage grails are publicly readable and saved only through the owner server action',async()=>{
 const target=doc(context(OWNER_PHONE).firestore(),'settings/homepageGrails');
 await serverSave([homepageItem()],0);
 await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'settings/homepageGrails')));
 await serverSave([homepageItem({image:'https://firebasestorage.googleapis.com/v0/b/rippr/o/homepage-grails%2Ftest.png?alt=media',valueCents:100000000})],1);
 await serverSave([],2);
 for(const ctx of [env.unauthenticatedContext(),context(OWNER_PHONE),context(OWNER_PHONE,false),context('+12025550123')])await assertFails(setDoc(doc(ctx.firestore(),'settings/homepageGrails'),homepagePayload([],4)));
 await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(),'settings')));
 await assertFails(deleteDoc(target));
 await assert.rejects(()=>serverSave([],0),{code:'aborted'});
 await assert.rejects(()=>serverSave([],4),{code:'aborted'});
 await assertFails(setDoc(doc(context(OWNER_PHONE).firestore(),'settings/other'),homepagePayload()));
});
test('homepage server validates every slot, metadata, image URL and integer dollar value',async()=>{
 const target=doc(context(OWNER_PHONE).firestore(),'settings/homepageGrails');
 const badItems=[
  homepageItem({id:''}),homepageItem({id:'bad/id'}),homepageItem({id:'x'.repeat(81)}),
  homepageItem({name:''}),homepageItem({name:' \t\n '}),homepageItem({name:'x'.repeat(161)}),
  homepageItem({image:'javascript:alert(1)'}),homepageItem({image:'data:image/png;base64,eA=='}),
  homepageItem({image:'assets/../secret.svg'}),homepageItem({image:'http://cards.example/image.png'}),
  homepageItem({image:'http://127.0.0.1:9199/v0/b/demo-rippr.appspot.com/o/test.png'}),
  homepageItem({image:'https://owner:password@cards.example/image.png'}),homepageItem({image:'https://example.com/'+ 'x'.repeat(2048)}),
  homepageItem({valueCents:-1}),homepageItem({valueCents:1.5}),homepageItem({valueCents:'800'}),homepageItem({valueCents:100000001}),
  {...homepageItem(),isAdmin:true},{id:'missing-fields'},null
 ];
 for(const invalid of badItems){
  // The sixth item must be checked as strictly as the first.
  await assert.rejects(()=>serverSave([...Array.from({length:5},(_,i)=>homepageItem({id:'valid-'+i})),invalid],3),{code:'invalid-argument'});
 }
 for(let later=1;later<6;later++)for(let earlier=0;earlier<later;earlier++){
  const duplicate=Array.from({length:6},(_,i)=>homepageItem({id:'slot-'+i}));duplicate[later].id=duplicate[earlier].id;
  await assert.rejects(()=>serverSave(duplicate,3),{code:'invalid-argument'});
 }
 await assert.rejects(()=>serverSave(Array.from({length:7},(_,i)=>homepageItem({id:'slot-'+i})),3),{code:'invalid-argument'});
 await assertFails(setDoc(target,{...homepagePayload([],4),updatedBy:'another-user'}));
 await assertFails(setDoc(target,{...homepagePayload([],4),updatedAt:new Date(0)}));
 await assertFails(setDoc(target,{...homepagePayload([],4),role:'admin'}));
 await assertFails(setDoc(target,{...homepagePayload([],4),items:{}}));
 await serverSave(Array.from({length:6},(_,i)=>homepageItem({id:'grail_'+i,image:'https://cards.example/image.png',valueCents:i===1?0:800})),3);
});
test('homepage grail image uploads allow public reads and immutable owner JPEG, PNG and WebP files',async()=>{
 const bytes=new Uint8Array([1,2,3]);
 for(const [ext,type] of [['jpg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
  const path='homepage-grails/owner-homepage.'+ext;
  await assertSucceeds(uploadBytes(ref(context(OWNER_PHONE).storage(),path),bytes,{contentType:type}));
  await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(),path)));
  await assertFails(uploadBytes(ref(context(OWNER_PHONE).storage(),path),bytes,{contentType:type}));
  await assertFails(deleteObject(ref(context(OWNER_PHONE).storage(),path)));
 }
 for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE,false),context('+12025550123')])await assertFails(uploadBytes(ref(client.storage(),'homepage-grails/forbidden.png'),bytes,{contentType:'image/png'}));
 const storage=context(OWNER_PHONE).storage();
 await assertFails(uploadBytes(ref(storage,'homepage-grails/unsafe.svg'),bytes,{contentType:'image/svg+xml'}));
 await assertFails(uploadBytes(ref(storage,'homepage-grails/unsafe.png'),bytes,{contentType:'text/html'}));
 await assertFails(uploadBytes(ref(storage,'homepage-grails/empty.png'),new Uint8Array(),{contentType:'image/png'}));
 await assertFails(uploadBytes(ref(storage,'homepage-grails/oversized.png'),new Uint8Array(5*1024*1024+1),{contentType:'image/png'}));
 await assertFails(uploadBytes(ref(storage,'homepage-grails/nested/file.png'),bytes,{contentType:'image/png'}));
});

test('profile photos are immutable uploads owned by the authenticated member',async()=>{
 const own=env.authenticatedContext('photo-member'),other=env.authenticatedContext('other-member'),bytes=new Uint8Array([1,2,3]);
 for(const [extension,type]of [['jpg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
  const path=`profile-images/photo-member/avatar-${extension}.${extension}`;
  await assertSucceeds(uploadBytes(ref(own.storage(),path),bytes,{contentType:type}));
  await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(),path)));
  await assertFails(uploadBytes(ref(own.storage(),path),bytes,{contentType:type}));
  await assertFails(deleteObject(ref(own.storage(),path)));
 }
 for(const client of [other,env.unauthenticatedContext()])await assertFails(uploadBytes(ref(client.storage(),'profile-images/photo-member/forbidden.png'),bytes,{contentType:'image/png'}));
 await assertFails(uploadBytes(ref(own.storage(),'profile-images/photo-member/unsafe.svg'),bytes,{contentType:'image/svg+xml'}));
 await assertFails(uploadBytes(ref(own.storage(),'profile-images/photo-member/unsafe.png'),bytes,{contentType:'text/html'}));
 await assertFails(uploadBytes(ref(own.storage(),'profile-images/photo-member/oversized.png'),new Uint8Array(5*1024*1024+1),{contentType:'image/png'}));
});

test('support screenshots are private to their sender and verified owner',async()=>{
 const member=env.authenticatedContext('support-member'),other=env.authenticatedContext('support-other'),anonymous=env.unauthenticatedContext(),owner=context(OWNER_PHONE);
 const bytes=new Uint8Array([1,2,3]),path='support-attachments/support-member/12345678-1234-1234-1234-123456789012/screenshot.png';
 await assertSucceeds(uploadBytes(ref(member.storage(),path),bytes,{contentType:'image/png'}));
 await assertSucceeds(getBytes(ref(member.storage(),path)));await assertSucceeds(getBytes(ref(owner.storage(),path)));
 await assertFails(getBytes(ref(other.storage(),path)));await assertFails(getBytes(ref(anonymous.storage(),path)));
 await assertFails(uploadBytes(ref(other.storage(),path),bytes,{contentType:'image/png'}));
 await assertFails(uploadBytes(ref(member.storage(),path),bytes,{contentType:'image/png'}));await assertFails(deleteObject(ref(member.storage(),path)));
 await assertFails(uploadBytes(ref(member.storage(),path.replace('screenshot.png','screenshot.svg')),bytes,{contentType:'image/svg+xml'}));
 await assertFails(uploadBytes(ref(member.storage(),path.replace('12345678-1234-1234-1234-123456789012','another-test-id-1234')),new Uint8Array(5*1024*1024+1),{contentType:'image/png'}));
});

test('Icy Rush is public catalog data but only owner can configure and enable a priced pack', async () => {
  const target = doc(context(OWNER_PHONE).firestore(),'packContents/icy-rush');
  await assertFails(setDoc(target,payload()));
  await assertSucceeds(setDoc(target,{...payload(),enabled:false}));
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'packContents/icy-rush')));
  await assertFails(setDoc(target,{...payload('owner',2),priceCents:null}));
  await assertSucceeds(setDoc(target,{...payload('owner',2),priceCents:1500}));
  await assertFails(setDoc(doc(context('+12025550123').firestore(),'packContents/icy-rush'),{...payload('member',3),priceCents:1}));
});


test('museum directory and likes are only accessible through the callable projection',async()=>{
 const path='museumDirectory/root/profiles/owner';
 await env.withSecurityRulesDisabled(async context=>setDoc(doc(context.firestore(),path),{published:true,title:'Published museum',likeCount:0}));
 for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE),context('+12025550123')]){
  await assertFails(getDoc(doc(client.firestore(),path)));
  await assertFails(setDoc(doc(client.firestore(),path),{published:true,likeCount:999}));
  await assertFails(setDoc(doc(client.firestore(),path+'/likes/member'),{liked:true}));
 }
});

test('homepage slab metadata is owner-only, validated and backward compatible',async()=>{
 const target=doc(context(OWNER_PHONE).firestore(),'settings/homepageGrails');
 await env.withSecurityRulesDisabled(async ctx=>deleteDoc(doc(ctx.firestore(),'settings/homepageGrails')));
 const item={id:'slab',name:'Graded card',image:'assets/card-placeholder.svg',valueCents:1000};
 const data=(items,version)=>({items,version,updatedBy:'owner',updatedAt:serverTimestamp()});
 await serverSave([item],0);
 await serverSave([{...item,grading:{company:'PSA',grade:'10'}}],1);
 for(const grading of [{company:'PSA',grade:'9.5'},{company:'PSA',grade:'11'},{company:'Unknown',grade:'10'},{company:'PSA',grade:'10',extra:true}])await assert.rejects(()=>serverSave([{...item,grading}],2),{code:'invalid-argument'});
 await serverSave([{...item,grading:{company:'CGC',grade:'9.5'}}],2);
 await assertFails(setDoc(doc(context('+12025550123').firestore(),'settings/homepageGrails'),{...data([item],4),updatedBy:'member'}));
});

test('Mythic is public to read, owner configured, and requires a price before enabling',async()=>{
 const target=doc(context(OWNER_PHONE).firestore(),'packContents/mythic');
 await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'packContents/mythic')));
 await assertFails(setDoc(doc(context('+12025550123').firestore(),'packContents/mythic'),payload('member')));
 await assertFails(setDoc(target,{...payload(),priceCents:null}));
 await assertSucceeds(setDoc(target,{...payload(),enabled:false,priceCents:null}));
 await assertSucceeds(setDoc(target,{...payload('owner',2),priceCents:2500}));
});


test('email outbox cannot be read, created or changed by clients, including the owner',async()=>{
 for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE),context('+12025550123')]){
  const target=doc(client.firestore(),'emailOutbox/private-email');
  await assertFails(getDoc(target));await assertFails(setDoc(target,{status:'pending',to:'victim@example.test',type:'welcome'}));
 }
});


test('browsers cannot manufacture SMS consent or consent history',async()=>{
 const member=context('+12025550123');
 await assertFails(setDoc(doc(member.firestore(),'testAccounts/member'),{smsConsent:{enabled:true}}));
 await assertFails(setDoc(doc(member.firestore(),'testAccounts/member/smsConsentEvents/forged'),{enabled:true,source:'account-settings'}));
 await assertFails(getDoc(doc(context(OWNER_PHONE).firestore(),'testAccounts/member/smsConsentEvents/forged')));
});


test('Stripe webhook ledger and funding records cannot be forged from the browser',async()=>{
 const member=context('+12025550123');
 await assertFails(setDoc(doc(member.firestore(),'stripeTestWebhookEvents/evt_forged'),{status:'credited'}));
 await assertFails(getDoc(doc(member.firestore(),'stripeTestWebhookEvents/evt_forged')));
 await assertFails(setDoc(doc(member.firestore(),'testAccounts/member/stripeTestTopups/forged'),{status:'credited',amountCents:100000}));
});


test('payment review and owner notes remain server-only',async()=>{
 for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE),context('+12025550123')])for(const path of ['paymentReviewQueue/root/cases/private','paymentReviewAudit/private','paymentAuditByAccount/member/entries/private']){await assertFails(getDoc(doc(client.firestore(),path)));await assertFails(setDoc(doc(client.firestore(),path),{balanceCents:10000,note:'forged'}))}
 await assertFails(setDoc(doc(context('+12025550123').firestore(),'testAccounts/member/creditLedger/forged'),{delta:{purchasedCents:10000}}));
});

test('DOB and policy acceptance records cannot be read or forged by browser clients',async()=>{
 for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE),context('+12025550123')])for(const path of ['accountEligibility/member','accountEligibility/member/acceptances/private']){await assertFails(getDoc(doc(client.firestore(),path)));await assertFails(setDoc(doc(client.firestore(),path),{birthDate:'1990-01-01',adultSelfAttested:true,termsVersion:'forged'}))}
});

test('closure requests and lifecycle state are server-only',async()=>{for(const client of [env.unauthenticatedContext(),context(OWNER_PHONE),context('+12025550123')])for(const path of ['accountClosureRequests/member','accountClosureRequests/member/audit/private','accountClosureState/member']){await assertFails(getDoc(doc(client.firestore(),path)));await assertFails(setDoc(doc(client.firestore(),path),{status:'completed'}))}});

test('closed-account tokens cannot read retained account data or upload new photos',async()=>{
 await env.withSecurityRulesDisabled(async admin=>{await setDoc(doc(admin.firestore(),'accountClosureState/member'),{status:'completed'});await setDoc(doc(admin.firestore(),'testAccounts/member'),{currency:'TEST_USD',balanceCents:0})});
 await assertFails(getDoc(doc(context('+12025550123').firestore(),'testAccounts/member')));
 await assertFails(uploadBytes(ref(context('+12025550123').storage(),'profile-images/member/closed-avatar.png'),new Uint8Array([1,2,3]),{contentType:'image/png'}));
});

test('Spark configuration is readable but all point settings and ledgers remain server-written',async()=>{
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'rewardSettings/spark'),{enabled:true,version:1});await setDoc(doc(c.firestore(),'testAccounts/member'),{sparkUnits:2500});});
 const member=context('+12025550123'),owner=context(OWNER_PHONE);
 await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'rewardSettings/spark')));
 for(const c of [member,owner]){await assertFails(setDoc(doc(c.firestore(),'rewardSettings/spark'),{enabled:true,version:2}));await assertFails(setDoc(doc(c.firestore(),'testAccounts/member'),{sparkUnits:999999}));await assertFails(setDoc(doc(c.firestore(),'testAccounts/member/sparkLedger/forged'),{earnedUnits:999999}));}
});

test('promotion aggregates are served only by owner-authorized Functions',async()=>{
 for(const c of [context(OWNER_PHONE),context('+12025550123'),env.unauthenticatedContext()]){await assertFails(getDoc(doc(c.firestore(),'promotionDays/2026-11-13')));await assertFails(setDoc(doc(c.firestore(),'promotionDays/2026-11-13'),{day:'2026-11-13',spark:{awards:100}}));}
});

test('live balances and inventory remain server-written and account-scoped',async()=>{
 await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'liveAccounts/member'),{currency:'USD',balanceCents:500});await setDoc(doc(c.firestore(),'liveAccounts/member/items/award'),{status:'available',testItem:false});await setDoc(doc(c.firestore(),'liveAccounts/member/creditLedger/posted'),{revision:1});});
 const member=context('+12025550123'),other=env.authenticatedContext('other',{phone_number:'+12025550124'});
 await assertSucceeds(getDoc(doc(member.firestore(),'liveAccounts/member')));await assertSucceeds(getDoc(doc(member.firestore(),'liveAccounts/member/creditLedger/posted')));await assertFails(getDoc(doc(other.firestore(),'liveAccounts/member/creditLedger/posted')));await assertFails(getDoc(doc(other.firestore(),'liveAccounts/member')));
 for(const c of [member,context(OWNER_PHONE)]){await assertFails(setDoc(doc(c.firestore(),'liveAccounts/member'),{balanceCents:99999}));await assertFails(setDoc(doc(c.firestore(),'liveAccounts/member/items/forged'),{valueCents:99999}));await assertFails(getDoc(doc(c.firestore(),'livePaymentReviewQueue/root/cases/private')));}
});

test('six graded homepage grails save through the owner server transaction without Rules budget limits',async()=>{
 const target=doc(context(OWNER_PHONE).firestore(),'settings/homepageGrails');
 await env.withSecurityRulesDisabled(c=>deleteDoc(doc(c.firestore(),'settings/homepageGrails')));
 const items=Array.from({length:6},(_,i)=>homepageItem({id:'graded-'+i,grading:{company:'PSA',grade:'10'}}));
 await assert.rejects(()=>serverSave(items,1),{code:'aborted'});
 await serverSave(items,0);
 await serverSave(items,0); // Lost-response retry is safe.
 await assert.rejects(()=>serverSave(items.map((x,i)=>i===5?{...x,id:items[0].id}:x),1),{code:'invalid-argument'});
 await assert.rejects(()=>serverSave(items.map((x,i)=>i===5?{...x,grading:{company:'PSA',grade:'9.5'}}:x),1),{code:'invalid-argument'});
 await serverSave(items.map(x=>({...x,grading:{company:'CGC',grade:'9.5'}})),1);
 await serverSave(items.map((x,i)=>({...x,image:'https://firebasestorage.googleapis.com/v0/b/demo-rippr.appspot.com/o/homepage-grails%2Fimage.png?alt=media',grading:{company:['PSA','CGC','BGS','SGC','TAG','ACE'][i],grade:'10'}})),2);
 const saved=await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'settings/homepageGrails')));
 assert.equal(saved.data().items.length,6);assert.equal(saved.data().version,3);assert.equal(saved.data().updatedBy,'owner');
 assert.equal(typeof saved.data().updatedAt.toMillis(),'number');
 await assertFails(setDoc(target,homepagePayload(items,4)));
});
