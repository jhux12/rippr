(()=>{'use strict';const root=document.querySelector('#tracking-content');if(!root)return;
const panel=document.createElement('section');panel.className='service-panel shipping-quote-panel';panel.innerHTML='<h2>Shipping payment</h2><p class="shipping-packing-note" hidden></p><p class="shipping-quote-note"></p><div class="shipping-quote-actions"><button class="button shipping-cancel-request" hidden>Cancel &amp; return to My items</button></div><p class="shipping-quote-status" role="status"></p>';
const support=root.querySelector('.tracking-support');if(support)support.parentNode.insertBefore(panel,support);else root.append(panel);
const $=s=>panel.querySelector(s),money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);let actor=null,id=null,data=null,busy=false,generation=0,stateGeneration=0,cancelOperation=null;
const call=(action,fields={},operationId)=>typeof window.RipprFirebase?.shippingAction==='function'?window.RipprFirebase.shippingAction(action,{shipmentId:id,...fields},operationId):Promise.reject(Error('Shipping service is temporarily unavailable. Refresh this page.'));
function render(){if(!data)return;panel.hidden=false;const packing=$('.shipping-packing-note');packing.hidden=!data.packaging;packing.textContent=data.packaging?data.packaging.label+' · '+data.parcel.weight+' oz including packaging.':'';const paid=data.feeStatus==='paid',closed=data.status==='canceled'||['shipped','delivered'].includes(data.status);$('.shipping-cancel-request').hidden=paid||closed;
 if(data.status==='canceled'){$('.shipping-quote-note').textContent=data.feeStatus==='refunded'?'Shipping refund processed. Your cards are available again.':'Request canceled. Your cards are available again.';return}
 if(paid){const rate=data.paidRate;$('.shipping-quote-note').textContent='Shipping paid: '+money(data.shippingPaidCents)+(rate?.markupCents?' (postage '+money(rate.carrierAmountCents)+' + handling '+money(rate.markupCents)+')':'')+'. '+(closed?'Follow the carrier tracking above for delivery updates.':'Your parcel will be prepared for dispatch.');return}
 $('.shipping-quote-note').textContent=closed?'Follow the carrier tracking above for delivery updates.':'This older request has not been paid. Cancel it to release your items, then select them in My items to review and pay shipping in the popup.';
}
async function load(){if(!window.RipprFirebase?.shippingAction||!id)return;const ticket=generation,stateTicket=++stateGeneration;try{const r=await call('shippingState');if(ticket!==generation||stateTicket!==stateGeneration)return;data=r.shipment;render()}catch(e){if(ticket===generation)$('.shipping-quote-status').textContent=e.message||'Shipping details are temporarily unavailable. Refresh this page.'}}
$('.shipping-cancel-request').addEventListener('click',async()=>{if(busy||!id||actor!==window.RIPPR_ACCOUNT?.user?.uid)return;const ticket=generation;busy=true;stateGeneration++;$('.shipping-cancel-request').disabled=true;cancelOperation=cancelOperation||crypto.randomUUID();$('.shipping-quote-status').textContent='Canceling request…';try{await call('cancelShipment',{expectedVersion:data.version},cancelOperation);if(ticket!==generation)return;location.href='profile.html#items'}catch(e){if(ticket===generation){$('.shipping-quote-status').textContent=window.RipprAccount?.errorMessage(e)||e.message;await load()}}finally{if(ticket===generation){busy=false;$('.shipping-cancel-request').disabled=false}}});
// The tracking page owns the Refresh control until carrier sync and account reads finish.
window.RipprShippingTracking={async sync(){
 if(busy||!id||actor!==window.RIPPR_ACCOUNT?.user?.uid)return false;
 if(data?.paidRate?.source==='manual'||!['shipped','delivered'].includes(data?.status))return true;
 const ticket=generation;busy=true;stateGeneration++;$('.shipping-quote-status').textContent='Refreshing carrier tracking…';
 try{await call('syncTracking');if(ticket!==generation)return false;$('.shipping-quote-status').textContent='Carrier tracking refreshed.';return true}
 catch(error){if(ticket===generation)$('.shipping-quote-status').textContent=error.message||'Tracking could not be refreshed.';return false}
 finally{if(ticket===generation)busy=false}
}};
document.addEventListener('rippr:shipmentloaded',event=>{const next=window.RIPPR_ACCOUNT?.user?.uid;if(actor!==next||id!==event.detail.id){generation++;actor=next;id=event.detail.id;busy=false;cancelOperation=null}data=event.detail.data;render();if(!busy)void load()});
document.addEventListener('rippr:authchange',()=>{if(actor!==window.RIPPR_ACCOUNT?.user?.uid){generation++;actor=null;id=null;data=null;panel.hidden=true}});
})();
