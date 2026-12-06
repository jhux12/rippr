// Native nonmodal dialogs stay in the cabinet instead of the browser top layer.
export function createClawPanels({cabinet,dialogs,onChange=()=>{}}){
 let order=[];const returns=new WeakMap(),suppress=new WeakSet();
 const layers=[...cabinet.querySelectorAll('.claw-scene,#claw-prize-view,.claw-control-deck,.claw-status-actions,.claw-account-actions,#claw-help-open,#claw-odds-open')];
 const active=()=>order.filter(panel=>panel.open).at(-1)||null;
 function sync(){
  order=order.filter(panel=>panel.open);const top=active();
  for(const panel of dialogs){panel.inert=Boolean(panel.open&&panel!==top);panel.setAttribute('aria-modal','false')}
  for(const layer of layers)layer.inert=Boolean(top);
  cabinet.dataset.panel=top?.id||'';onChange(top);
 }
 function close(panel,{restoreFocus=true}={}){
  if(!panel.open)return;
  if(!restoreFocus)suppress.add(panel);
  panel.close();sync();
 }
 function closeAll({restoreFocus=false}={}){
  for(const panel of dialogs)if(panel.open){if(!restoreFocus)suppress.add(panel);panel.close()}
  sync();
 }
 function open(panel,{stack=false}={}){
  if(!dialogs.includes(panel))return;
  if(panel.open){sync();return}
  const opener=document.activeElement;
  if(!stack)closeAll({restoreFocus:false});
  returns.set(panel,opener);suppress.delete(panel);order.push(panel);
  panel.show();sync();
  panel.scrollTop=0;
  const focus=panel.querySelector('[autofocus],button:not(:disabled),a[href],input:not(:disabled)');
  focus?.focus({preventScroll:true});
 }
 for(const panel of dialogs){
  panel.setAttribute('aria-modal','false');
  panel.addEventListener('close',()=>{
   // A queued close event must not disturb the same panel if it was reopened.
   if(panel.open)return;
   const blocked=suppress.has(panel);suppress.delete(panel);sync();
   const target=returns.get(panel);returns.delete(panel);
   if(!blocked&&target?.isConnected&&!target.closest('[inert]')&&target.getClientRects().length)target.focus({preventScroll:true});
  });
 }
 cabinet.addEventListener('keydown',event=>{
  const panel=active();if(!panel||event.key!=='Escape'||event.defaultPrevented)return;
  event.preventDefault();event.stopPropagation();
  if(panel.dispatchEvent(new Event('cancel',{cancelable:true})))close(panel);
 });
 sync();return{open,close,closeAll,active,isOpen:()=>Boolean(active())};
}
