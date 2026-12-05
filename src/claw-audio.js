// Short, gesture-unlocked arcade cues. No media downloads or idle audio loops.
export function createClawAudio({
 storage,AudioEngine,
 onChange=()=>{},hidden=()=>Boolean(globalThis.document?.hidden)
}={}){
 const key='rippr:claw-muted',voices=new Set();
 let muted=true,context=null,master=null,blocked=false,resuming=null;
 const engine=()=>AudioEngine||globalThis.AudioContext||globalThis.webkitAudioContext;
 try{muted=storage?.getItem(key)!=='false'}catch{}
 const snapshot=()=>({muted,available:Boolean(engine()),state:context?.state||'idle',needsGesture:!muted&&(blocked||context?.state!=='running'),voices:voices.size});
 const notify=()=>onChange(snapshot());
 function stop(){
  for(const voice of [...voices]){
   try{voice.source.stop()}catch{}
   voice.source.disconnect();voice.gain.disconnect();voices.delete(voice);
  }
 }
 function suspend(){stop();if(context?.state==='running')void context.suspend().catch(()=>{});notify()}
 function unlock(){
  if(muted||hidden()||!engine())return Promise.resolve(false);
  try{
   if(!context){
    const Engine=engine();context=new Engine();master=context.createGain();master.gain.value=.24;master.connect(context.destination);
    context.onstatechange=()=>{if(context.state!=='running')stop();else if(muted||hidden())suspend();notify()};
   }
   // Start/resume in the original pointer/key event, before any payment await.
   if(!resuming){
    const result=context.state==='running'?Promise.resolve():context.resume();
    resuming=Promise.resolve(result).then(()=>{blocked=context.state!=='running';return !blocked},()=>{blocked=true;return false}).finally(()=>{resuming=null;notify()});
   }
   return resuming;
  }catch{blocked=true;notify();return Promise.resolve(false)}
 }
 function voice({frequency=440,to=frequency,delay=0,length=.12,type='sine',level=.2}){
  if(voices.size>=16)return;
  const start=context.currentTime+delay,source=context.createOscillator(),gain=context.createGain();
  source.type=type;source.frequency.setValueAtTime(frequency,start);source.frequency.exponentialRampToValueAtTime(Math.max(25,to),start+length);
  gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+Math.min(.012,length/5));gain.gain.exponentialRampToValueAtTime(.0001,start+length);
  source.connect(gain);gain.connect(master);
  const item={source,gain};voices.add(item);
  source.onended=()=>{source.disconnect();gain.disconnect();voices.delete(item)};
  source.start(start);source.stop(start+length+.025);
 }
 function play(name,tier=0){
  if(muted||hidden()||context?.state!=='running')return false;
  if(name==='move'||name==='lower'||name==='lift'||name==='carry'){
   const f=name==='lower'?125:name==='lift'?155:140;
   voice({frequency:f,to:f*.78,length:.28,type:'triangle',level:.11});
   voice({frequency:f*2.01,to:f*1.56,length:.24,level:.06});
  }else if(name==='grip'){
   voice({frequency:720,to:150,length:.065,type:'triangle',level:.26});
   voice({frequency:1050,to:420,delay:.055,length:.045,level:.12});
  }else if(name==='land'||name==='chute'){
   voice({frequency:name==='chute'?165:210,to:58,length:.16,type:'triangle',level:.36});
   voice({frequency:420,to:100,delay:.075,length:.1,level:.12});
  }else if(name==='upgrade'||name==='ready'||name==='reveal'){
   const base=330*Math.pow(2,Math.min(6,Math.max(0,tier))/12),ready=name==='ready',reveal=name==='reveal';
   const notes=reveal?[1,1.25,1.5,2]:ready?[1,1.5,2]:[1,1.25,1.5];
   notes.forEach((ratio,i)=>voice({frequency:base*ratio,delay:i*(reveal?.065:.045),length:reveal?.42:ready?.32:.2,level:reveal?.2:.14}));
  }else if(name==='open'){
   voice({frequency:280,to:110,length:.08,type:'triangle',level:.25});
   voice({frequency:880,to:1320,delay:.04,length:.18,level:.12});
  }else voice({frequency:name==='nudge'?310:540,to:name==='nudge'?220:600,length:.07,level:.13});
  return true;
 }
 function setMuted(value,{persist=true}={}){
  muted=Boolean(value);if(persist)try{storage?.setItem(key,String(muted))}catch{}
  if(muted)suspend();notify();return muted?Promise.resolve(false):unlock();
 }
 function sync(){let value=true;try{value=storage?.getItem(key)!=='false'}catch{}void setMuted(value,{persist:false})}
 notify();
 return{unlock,play,stop,suspend,setMuted,sync,snapshot};
}
