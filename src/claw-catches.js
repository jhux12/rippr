import {readRecentPull, RECENT_PULL_LIMIT} from './recent-pulls-model.js';
import {conditionLabel, RARITIES} from './catalog-model.js';

const colors=new Map(RARITIES.map(rarity=>[rarity.name,rarity.color]));
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});

// This is deliberately a view of the existing, bounded latest-openings feed.
// It is not a second activity log, nor does it claim to find every Claw play.
export function clawCatchItems(result,{mode,nowMs=Date.now()}={}){
 if(!['live','test'].includes(mode)||result?.source!=='firebase'||result.mode!==mode||!Array.isArray(result.items))return null;
 const seen=new Set(),items=[];
 for(const item of result.items.slice(0,RECENT_PULL_LIMIT)){
  if(typeof item?.id!=='string'||!/^[a-f0-9]{64}$/.test(item.id)||seen.has(item.id)||item.packId!=='claw')continue;
  const clean=readRecentPull(item,{mode,nowMs});if(!clean)continue;
  seen.add(item.id);items.push({id:item.id,...clean});
 }
 return items.sort((a,b)=>b.pulledAtMs-a.pulledAtMs).slice(0,6);
}

export function connectClawCatches({section=document.querySelector('#claw-catches')}={}){
 if(!section)return null;
 const list=section.querySelector('#claw-catches-list'),status=section.querySelector('#claw-catches-status');
 const refresh=section.querySelector('#claw-catches-refresh'),badge=section.querySelector('#claw-catches-mode');
 if(!list||!status||!refresh||!badge)return null;
 let ticket=0,fetching=false,near=false,suspended=false,activeMode=runtime();
 const imageJobs=new Set();let activeImages=0;
 function runtime(){const mode=window.RIPPR_RUNTIME?.mode;return ['test','live'].includes(mode)?mode:null}
 function clearImages(){
  for(const job of imageJobs){job.cancelled=true;job.loader?.cancel();if(!job.image.complete)job.image.removeAttribute('src')}
  imageJobs.clear();activeImages=0;
 }
 function message(text){
  clearImages();list.replaceChildren();list.hidden=true;status.textContent=text;status.hidden=false;
 }
 function drainImages(){
  if(suspended||document.hidden||!near)return;
  for(const job of imageJobs){if(activeImages>=2)break;if(!job.started){job.started=true;activeImages++;job.start()}}
 }
 function since(atMs){
  const minutes=Math.max(0,Math.floor((Date.now()-atMs)/60000));
  return minutes<1?'Just now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':Math.floor(minutes/1440)+'d ago';
 }
 function tile(item){
  const li=document.createElement('li');li.className='claw-catch';li.dataset.clawCatch=item.id;
  li.style.setProperty('--catch-accent',colors.get(item.rarity));
  const art=document.createElement('div');art.className='claw-catch-art';
  const image=document.createElement('img');image.alt=item.name;image.width=250;image.height=350;image.decoding='async';image.loading='eager';image.referrerPolicy='no-referrer';image.draggable=false;
  const job={image,started:false,cancelled:false,loader:null,start:null,done:false};
  function finish(){if(job.cancelled||job.done)return;job.done=true;activeImages=Math.max(0,activeImages-1);drainImages()}
  function failed(){
   if(job.cancelled)return;image.hidden=true;art.classList.add('is-unavailable');
   if(!art.querySelector('span')){const text=document.createElement('span');text.textContent='Artwork unavailable';art.append(text)}
   finish();
  }
  function loaded(){
   if(job.cancelled)return;image.hidden=false;art.classList.add('is-ready');art.classList.remove('is-unavailable');art.querySelector('span')?.remove();finish();
  }
  job.start=()=>{
   image.src=window.RIPPR_ASSET_URLS?.[item.image]||item.image;
   if(window.RipprArtwork?.watch)job.loader=window.RipprArtwork.watch(image,{onLoad:loaded,onError:failed});
   else{image.addEventListener('load',loaded,{once:true});image.addEventListener('error',failed,{once:true});if(image.complete&&image.naturalWidth)loaded()}
  };
  imageJobs.add(job);art.append(image);
  const name=document.createElement('h3');name.textContent=item.name;name.title=item.name;
  const rarity=document.createElement('span');rarity.className='claw-catch-rarity';rarity.textContent=item.rarity;
  const condition=document.createElement('span');condition.className='claw-catch-condition';condition.textContent=conditionLabel(item);
  const detail=document.createElement('div');detail.className='claw-catch-detail';
  const value=document.createElement('strong');value.textContent=money.format(item.valueCents/100);value.title='Card value recorded when pulled';
  const time=document.createElement('time');time.dateTime=new Date(item.pulledAtMs).toISOString();time.textContent=since(item.pulledAtMs);time.title=new Date(item.pulledAtMs).toLocaleString();
  detail.append(value,time);li.append(art,name,rarity,condition,detail);return li;
 }
 async function load(force=false){
  if(suspended||!near||fetching&&!force||!runtime())return;
  const current=++ticket,mode=runtime();activeMode=mode;fetching=true;refresh.disabled=true;
  section.setAttribute('aria-busy','true');badge.hidden=mode!=='test';let timeout;
  try{
   if(window.RIPPR_AUTH_OFFLINE||typeof window.RipprFirebase?.loadRecentPulls!=='function')throw Error('Unavailable');
   const result=await Promise.race([
    window.RipprFirebase.loadRecentPulls({sort:'latest',force}),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Unavailable')),10000)})
   ]);
   if(suspended||current!==ticket||runtime()!==mode)return;
   const items=clawCatchItems(result,{mode});if(!items)throw Error('Changed');
   if(!items.length){message('No Claw catches in the latest openings yet.');return}
   clearImages();list.replaceChildren(...items.map(tile));list.hidden=false;status.hidden=true;drainImages();
  }catch{
   if(suspended||current!==ticket)return;
   if(list.hidden)message('Fresh catches are taking a moment. Try Refresh.');
   else{status.textContent='Couldn’t refresh right now. These are the last loaded catches.';status.hidden=false}
  }finally{
   clearTimeout(timeout);if(current===ticket){fetching=false;refresh.disabled=false;section.setAttribute('aria-busy','false')}
  }
 }
 refresh.addEventListener('click',()=>{near=true;void load(true)});
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  near=entries.some(entry=>entry.isIntersecting);if(near){drainImages();if(!list.childElementCount&&!fetching)void load()}
 },{rootMargin:'400px 0px'}):null;
 observer?.observe(section);if(!observer){near=true;void load()}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){drainImages();if(near&&!list.childElementCount&&!fetching)void load()}});
 document.addEventListener('rippr:runtimechange',()=>{
  const mode=runtime();if(activeMode===mode)return;activeMode=mode;ticket++;fetching=false;
  refresh.disabled=false;section.setAttribute('aria-busy','false');badge.hidden=mode!=='test';message('Fresh catches will appear here.');if(near)void load(true);
 });
 window.addEventListener('pagehide',()=>{suspended=true;ticket++;fetching=false;clearImages()});
 window.addEventListener('pageshow',event=>{if(event.persisted){suspended=false;refresh.disabled=false;message('Fresh catches will appear here.');if(near)void load(true)}});
 return{refresh:()=>{if(near)return load(true)}};
}
