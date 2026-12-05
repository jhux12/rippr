import test from 'node:test';
import assert from 'node:assert/strict';
import {createClawAudio} from '../src/claw-audio.js';

function harness({stored,hidden=false,blocked=false,pending=false,storageThrows=false}={}){
 const values=new Map(stored===undefined?[]:[['rippr:claw-muted',stored]]),contexts=[],changes=[];
 const options={hidden,blocked,pending};
 class Param{
  events=[];
  setValueAtTime(value,at){this.events.push(['set',value,at])}
  linearRampToValueAtTime(value,at){this.events.push(['linear',value,at])}
  exponentialRampToValueAtTime(value,at){this.events.push(['exponential',value,at])}
 }
 class Node{
  connections=[];disconnected=false;
  connect(target){this.connections.push(target)}
  disconnect(){this.connections=[];this.disconnected=true}
 }
 class Gain extends Node{gain=new Param()}
 class Oscillator extends Node{
  frequency=new Param();starts=[];stops=[];
  start(at){this.starts.push(at)}
  stop(at){this.stops.push(at)}
  finish(){this.onended?.()}
 }
 class Engine{
  state='suspended';currentTime=100;destination={};sources=[];gains=[];resumes=0;suspends=0;
  constructor(){contexts.push(this)}
  createGain(){const gain=new Gain();this.gains.push(gain);return gain}
  createOscillator(){const source=new Oscillator();this.sources.push(source);return source}
  transition(state){this.state=state;this.onstatechange?.()}
  resume(){
   this.resumes++;
   if(options.blocked)return Promise.reject(new Error('Gesture required'));
   if(options.pending)return new Promise(resolve=>{this.completeResume=()=>{this.transition('running');resolve()}});
   this.transition('running');return Promise.resolve();
  }
  suspend(){this.suspends++;this.transition('suspended');return Promise.resolve()}
 }
 const storage={
  getItem:key=>{if(storageThrows)throw Error('Storage unavailable');return values.get(key)??null},
  setItem:(key,value)=>{if(storageThrows)throw Error('Storage unavailable');values.set(key,value)}
 };
 const audio=createClawAudio({storage,AudioEngine:Engine,hidden:()=>options.hidden,onChange:state=>changes.push(state)});
 return{audio,contexts,values,changes,options};
}

test('muted startup and muted interactions allocate no audio context or sources',async()=>{
 const h=harness();
 assert.equal(h.audio.snapshot().muted,true);
 assert.equal(h.audio.play('reveal',6),false);
 assert.equal(await h.audio.unlock(),false);
 assert.equal(await h.audio.setMuted(true),false);
 assert.equal(h.contexts.length,0);
 assert.equal(h.values.get('rippr:claw-muted'),'true');
});

test('unmute starts one gesture-time resume and concurrent unlocks share that resume',async()=>{
 const h=harness({pending:true});
 const unmuting=h.audio.setMuted(false);
 // These calls must happen synchronously in the user gesture, before awaiting.
 assert.equal(h.contexts.length,1);assert.equal(h.contexts[0].resumes,1);
 assert.equal(h.audio.play('click'),false,'Suspended context cannot queue a stale cue');
 const first=h.audio.unlock(),second=h.audio.unlock();
 assert.equal(first,second);assert.equal(h.contexts[0].resumes,1);
 h.contexts[0].completeResume();
 assert.equal(await unmuting,true);assert.equal(await first,true);
 assert.equal(h.audio.play('click'),true);
 assert.equal(h.contexts[0].sources.length,1);
 assert.equal(h.values.get('rippr:claw-muted'),'false');
 assert.equal(h.audio.snapshot().needsGesture,false);
});

test('blocked autoplay is recoverable on another gesture without creating a second context',async()=>{
 const h=harness({stored:'false',blocked:true});
 assert.equal(h.contexts.length,0,'A saved sound preference does not autoplay');
 assert.equal(await h.audio.unlock(),false);
 assert.equal(h.audio.snapshot().needsGesture,true);
 assert.equal(h.audio.play('ready',6),false);
 assert.equal(h.contexts[0].sources.length,0);
 h.options.blocked=false;
 assert.equal(await h.audio.unlock(),true);
 assert.equal(h.contexts.length,1);assert.equal(h.contexts[0].resumes,2);
 assert.equal(h.audio.play('ready',6),true);
 assert(h.contexts[0].sources.length>0);
});

test('repeated cues are bounded, naturally finish, and mute stops every scheduled voice',async()=>{
 const h=harness();await h.audio.setMuted(false);
 const context=h.contexts[0];
 for(let i=0;i<30;i++)h.audio.play('reveal',6);
 assert(context.sources.length>0&&context.sources.length<=16,'Repeated input cannot allocate unbounded voices');
 for(const source of context.sources){
  assert.equal(source.starts.length,1);assert.equal(source.stops.length,1);
  assert(source.stops[0]>source.starts[0]);assert(source.stops[0]-context.currentTime<1);
  assert(source.frequency.events.every(([,value,at])=>Number.isFinite(value)&&Number.isFinite(at)));
 }
 for(const source of context.sources)source.finish();
 assert.equal(h.audio.snapshot().voices,0);
 assert(context.sources.every(source=>source.disconnected));
 const before=context.sources.length;h.audio.play('upgrade',5);
 assert(context.sources.length>before,'Finished voices free the budget for the next cue');
 const scheduled=context.sources.slice(before);
 await h.audio.setMuted(true);
 assert.equal(context.state,'suspended');assert.equal(h.audio.snapshot().voices,0);
 assert(scheduled.every(source=>source.stops.includes(undefined)&&source.disconnected),'Mute cancels future notes as well as currently sounding notes');
 assert(context.gains.slice(1).every(gain=>gain.disconnected),'Per-voice gain nodes are disconnected');
 assert.equal(h.audio.play('reveal',6),false);
 await h.audio.setMuted(false);
 assert.equal(h.contexts.length,1);assert.equal(h.audio.snapshot().voices,0,'Unmute cannot resurrect old notes');
});

test('hidden/suspended playback cannot produce or preserve queued sound',async()=>{
 const h=harness({stored:'false',hidden:true});
 assert.equal(await h.audio.unlock(),false);assert.equal(h.contexts.length,0);
 h.options.hidden=false;await h.audio.unlock();
 h.audio.play('carry');const context=h.contexts[0],count=context.sources.length;
 h.options.hidden=true;assert.equal(h.audio.play('land'),false);assert.equal(context.sources.length,count);
 h.audio.suspend();assert.equal(h.audio.snapshot().voices,0);assert.equal(context.state,'suspended');
 h.options.hidden=false;await h.audio.unlock();h.audio.play('open');
 context.transition('interrupted');
 assert.equal(h.audio.snapshot().voices,0,'OS interruption clears the cue before any later resume');
 assert.equal(h.audio.play('reveal'),false);
});

test('preference synchronization and unavailable storage stay quiet and recoverable',async()=>{
 const h=harness({stored:'false'});await h.audio.unlock();h.audio.play('lower');
 h.values.set('rippr:claw-muted','true');h.audio.sync();
 assert.equal(h.audio.snapshot().muted,true);assert.equal(h.audio.snapshot().voices,0);
 assert.equal(h.contexts[0].state,'suspended');
 const unavailable=harness({storageThrows:true});
 assert.equal(unavailable.audio.snapshot().muted,true);assert.equal(unavailable.contexts.length,0);
 assert.equal(await unavailable.audio.setMuted(false),true,'Storage restrictions do not block an explicit sound gesture');
 assert.equal(unavailable.contexts.length,1);
});
