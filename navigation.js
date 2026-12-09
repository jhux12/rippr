/* A local accent for an action that has already succeeded; never a loading cue. */
(() => {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),effects=new Map();let suspended=false;
  function stop(){for(const effect of effects.values())effect.cancel();effects.clear()}
  function confirm(element){
    if(!(element instanceof Element)||!element.isConnected||!element.animate||reduced.matches||document.hidden||suspended||!element.getClientRects().length)return false;
    const style=getComputedStyle(element);if(style.visibility!=='visible'||style.display==='none')return false;
    effects.get(element)?.cancel();
    const baseScale=style.scale==='none'?'1':style.scale;
    const parts=baseScale.split(' ').map(Number),x=parts[0]||1,y=parts[1]||x;
    const shadow=style.boxShadow==='none'?'0 0 0 0 rgb(0 212 227 / 0)':style.boxShadow;
    let effect;
    try{effect=element.animate([
      {scale:baseScale,boxShadow:shadow},
      {scale:`${x*1.025} ${y*1.025}`,boxShadow:shadow+', 0 0 0 3px rgb(0 212 227 / .22)',offset:.4},
      {scale:baseScale,boxShadow:shadow}
    ],{duration:360,easing:'cubic-bezier(.2,.7,.2,1)'})}catch{return false}
    effects.set(element,effect);
    const release=()=>{if(effects.get(element)===effect)effects.delete(element)};
    effect.finished.then(release,release);return true;
  }
  window.RipprFeedback=Object.freeze({confirm});
  reduced.addEventListener('change',()=>{if(reduced.matches)stop()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  window.addEventListener('pagehide',()=>{suspended=true;stop()});
  window.addEventListener('pageshow',()=>{suspended=false});
})();

/* One brief entrance and one owned interaction effect; no idle logo loop. */
(() => {
  const brand=document.querySelector('.site-navigation .nav-brand'),mark=brand?.querySelector('svg'),word=brand?.querySelector('span');
  if(!mark?.animate||!word)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),effects=new Set();let pulse=null,suspended=false;
  function stop(){for(const effect of effects)effect.cancel();effects.clear();pulse=null}
  function play(element,frames,options){
    const effect=element.animate(frames,options);effects.add(effect);
    const release=()=>{effects.delete(effect);if(pulse===effect)pulse=null};effect.finished.then(release,release);return effect;
  }
  function paused(){return reduced.matches||document.hidden||suspended}
  function syncVisibility(){
    document.documentElement.toggleAttribute('data-brand-motion-paused',document.hidden||suspended);
    if(paused())stop();
  }
  if(!paused()){
    play(mark,[{opacity:0,transform:'rotate(-12deg) scale(.82)'},{opacity:1,transform:'rotate(0deg) scale(1)'}],{duration:480,easing:'cubic-bezier(.22,1,.36,1)'});
    play(word,[{opacity:0,transform:'translateX(4px)'},{opacity:1,transform:'translateX(0)'}],{duration:340,delay:120,fill:'backwards',easing:'ease-out'});
  }
  function accent(){
    if(paused()||pulse?.playState==='running')return;
    stop();pulse=play(mark,[{transform:'scale(1) rotate(0deg)',opacity:1},{transform:'scale(1.14) rotate(4deg)',opacity:.82,offset:.42},{transform:'scale(1) rotate(0deg)',opacity:1}],{duration:340,easing:'ease-out'});
  }
  brand.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')accent()});
  brand.addEventListener('pointerdown',event=>{if(event.isPrimary&&event.button===0)accent()});
  brand.addEventListener('focus',()=>{if(brand.matches(':focus-visible'))accent()});
  reduced.addEventListener('change',syncVisibility);
  document.addEventListener('visibilitychange',syncVisibility);
  window.addEventListener('pagehide',()=>{suspended=true;syncVisibility()});
  window.addEventListener('pageshow',()=>{suspended=false;syncVisibility()});
  syncVisibility();
})();

(() => {
  'use strict';
  const header = document.querySelector('.site-navigation');
  if (!header) return;
  const toggle = header.querySelector('#nav-menu-toggle');
  const menu = header.querySelector('#mobile-navigation');
  const dialog = header.querySelector('#nav-dialog');
  const content = header.querySelector('#nav-dialog-content');
  const mobile = matchMedia('(max-width: 760px)');
  const packsTarget = document.querySelector('#packs') ? '#packs' : 'index.html#packs';
  let dialogTrigger;
  // Capture the full origin page, including pack queries and anchors.
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[href]');if(!link)return;
    const target=new URL(link.href,location.href);
    if(target.origin===location.origin&&/^\/auth(?:\.html)?\/?$/i.test(target.pathname)&&!target.searchParams.has('next')&&!/^\/auth(?:\.html)?\/?$/i.test(location.pathname)){
      target.searchParams.set('next',location.pathname+location.search+location.hash);link.href=target.href;
    }
  },true);


  header.querySelectorAll('[data-nav-packs]').forEach(link => link.setAttribute('href', packsTarget));
  function announceState() {
    document.dispatchEvent(new CustomEvent('rippr:navigationchange', {
      detail: { menuOpen: !menu.hidden, dialogOpen: dialog.open || Boolean(document.querySelector('.topup-dialog')?.open) }
    }));
  }
  function setMenu(open, restoreFocus = false) {
    const visible = Boolean(open && mobile.matches);
    menu.hidden = !visible;
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Close navigation menu' : 'Open navigation menu');
    if (restoreFocus && mobile.matches) toggle.focus({ preventScroll: true });
    announceState();
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => setMenu(menu.hidden));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden && !dialog.open) {
      event.preventDefault();
      setMenu(false, true);
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !header.contains(event.target)) setMenu(false);
  });
  header.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    if (!menu.hidden) setMenu(false, menu.contains(link));
  }));
  mobile.addEventListener('change', () => {
    const active = document.activeElement;
    const focusWasInMenu = menu.contains(active) || active === toggle;
    setMenu(false);
    if (!mobile.matches && focusWasInMenu) header.querySelector('.nav-brand').focus({ preventScroll: true });
  });

  function returnDialogFocus() {
    const target = mobile.matches ? toggle
      : header.querySelector(`.nav-links [data-nav-dialog="${dialogTrigger?.dataset.navDialog}"]`) || header.querySelector('.nav-brand');
    if (target) target.focus({ preventScroll: true });
    announceState();
  }
  header.querySelectorAll('[data-nav-dialog]').forEach(button => button.addEventListener('click', () => {
    if(button.dataset.navDialog==='collection'){ location.href='profile.html'; return; }
    if(button.dataset.navDialog==='how'){ location.href='how-it-works.html'; return; }
    dialogTrigger = button;
    setMenu(false);
    content.innerHTML = '<h2 id="nav-dialog-title">How it works</h2><ol><li>Add site credit through secure Stripe Checkout.</li><li>Choose a pack and open it using your balance.</li><li>Rip the foil. Your card is saved to your items.</li></ol><p>Each pack contains one card. Sellback adds site credit; no cash withdrawals.</p>';
    const explore = document.createElement('a');
    explore.className = 'nav-dialog-action';
    explore.href = packsTarget;
    explore.textContent = 'Explore packs';
    explore.addEventListener('click', () => dialog.close());
    content.append(explore);
    dialog.showModal();
    announceState();
  }));
  header.querySelector('.nav-dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', returnDialogFocus);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  function updateAccountLinks() {
    const user = window.RIPPR_ACCOUNT?.user;
    const login = header.querySelector('.nav-login');
    const signup = header.querySelector('.nav-signup');
    login.hidden = Boolean(user);
    signup.classList.toggle('nav-profile',Boolean(user));
    signup.replaceChildren();
    const displayName=window.RIPPR_ACCOUNT?.wallet?.displayName||user?.displayName||'Collector';
    function identity(link){
      const img=document.createElement('img');const photo=window.RIPPR_ACCOUNT?.wallet?.photoURL||user?.photoURL;img.src=photo&&/^https:\/\//.test(photo)?photo:(window.RIPPR_MASCOT_URLS?.welcome||'assets/mascot/pip-welcome.png');img.onerror=()=>{img.onerror=null;img.src='assets/mascot/pip-welcome.png'};img.alt='';img.width=32;img.height=32;
      const name=document.createElement('span');name.className='nav-display-name';name.textContent=displayName;
      link.replaceChildren(img,name);link.setAttribute('aria-label',`${displayName} — Your profile`);link.title=displayName;
    }
    if(user){identity(signup);}
    else {signup.textContent='Sign up';signup.removeAttribute('aria-label');signup.removeAttribute('title');}
    signup.href = user ? 'profile.html' : 'auth.html?mode=signup';
    const mobileAccount = menu.querySelector('a:last-child');
    mobileAccount.classList.toggle('mobile-profile',Boolean(user));
    if(user)identity(mobileAccount);else{mobileAccount.textContent='Log in';mobileAccount.removeAttribute('aria-label');mobileAccount.removeAttribute('title');}
    mobileAccount.href = user ? 'profile.html' : 'auth.html?mode=login';
  }
  document.addEventListener('rippr:authchange', updateAccountLinks);
  document.addEventListener('rippr:walletchange', updateAccountLinks);
  updateAccountLinks();
  setMenu(false);
})();

(() => {
  'use strict';
  const header = document.querySelector('.site-navigation');
  const actions = header?.querySelector('.nav-actions');
  if (!actions) return;

  // Restore only a known opening after hosted Checkout; never store arbitrary return URLs.
  const packReturnKey='rippr:topup-pack-return:v1',packReturnAge=2*60*60*1000;
  const packReturnNames={basic:'Basic',plus:'Plus',premium:'Premium',elite:'Elite',ultimate:'Ultimate',mythic:'Mythic','icy-rush':'Icy Rush',claw:'The Claw'};
  function clearPackReturn(){try{sessionStorage.removeItem(packReturnKey)}catch{}}
  function cleanPackReturn(){
    let saved;try{const raw=sessionStorage.getItem(packReturnKey);if(!raw)return;saved=JSON.parse(raw)}catch{clearPackReturn();return}
    const account=window.RIPPR_ACCOUNT,mode=window.RIPPR_RUNTIME?.mode||account?.mode;
    if(!saved||!Object.hasOwn(packReturnNames,saved.packId)||!Number.isSafeInteger(saved.createdAtMs)||saved.createdAtMs>Date.now()+5000||Date.now()-saved.createdAtMs>packReturnAge){clearPackReturn();return}
    if(account?.ready&&(saved.accountUid!==account.user?.uid||saved.mode!==mode))clearPackReturn();
  }
  function savePackReturn(uid){
    const current=new URL(location.href),isClaw=/^\/claw(?:\.html)?\/?$/i.test(current.pathname),packId=isClaw?'claw':current.searchParams.get('pack')||'basic';
    if((!isClaw&&!/^\/opening(?:\.html)?\/?$/i.test(current.pathname))||!Object.hasOwn(packReturnNames,packId)){clearPackReturn();return}
    try{sessionStorage.setItem(packReturnKey,JSON.stringify({packId,quantity:packId!=='claw'&&/^[1-5]$/.test(current.searchParams.get('quantity')||'')?Number(current.searchParams.get('quantity')):1,accountUid:uid,mode:window.RIPPR_ACCOUNT?.mode==='live'?'live':'test',createdAtMs:Date.now()}))}catch{}
  }
  document.addEventListener('rippr:authchange',cleanPackReturn);document.addEventListener('rippr:runtimechange',cleanPackReturn);cleanPackReturn();

  const initialBalanceCents = window.RIPPR_ACCOUNT?.wallet?.balanceCents || 0;
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const balance = currency.format(initialBalanceCents / 100);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'topup-trigger nav-balance';
  trigger.hidden = !window.RIPPR_ACCOUNT?.user;
  trigger.setAttribute('aria-label', `Balance ${balance}. Open top up`);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'topup-dialog');
  trigger.title = 'Top up balance';
  trigger.innerHTML = `<svg class="nav-wallet-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 8V5a1 1 0 0 0-1.2-1L5.4 6.5A3 3 0 0 0 3 9.4V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H6a3 3 0 0 1-2.4-1.2"/><path d="M21 12h-5a2 2 0 0 0 0 4h5"/><path d="M16.5 14h.01"/></svg><span class="nav-balance-amount">${balance}</span><span class="nav-balance-add" aria-hidden="true"><svg viewBox="0 0 16 16" focusable="false"><path d="M8 3v10M3 8h10"/></svg></span>`;
  actions.prepend(trigger);

  const dialog = document.createElement('dialog');
  dialog.id = 'topup-dialog';
  dialog.className = 'topup-dialog';
  dialog.setAttribute('aria-labelledby', 'topup-title');
  dialog.innerHTML = `<div class="topup-heading"><span>rippr<b aria-hidden="true">✦</b></span><button type="button" class="topup-close" aria-label="Close top up" autofocus>×</button></div><h2 id="topup-title">Top up your balance</h2><p class="topup-mode-badge">SANDBOX · NO REAL CHARGE</p><p class="topup-muted sr-only">Stripe test mode. No real charge.</p><div class="topup-balance sr-only"><span>Current balance</span><strong id="topup-current-balance">${balance}</strong></div><div class="topup-presets" role="group" aria-label="Choose amount">${[10,25,50,100].map(n => `<button type="button" data-amount="${n}" aria-pressed="${n === 25}">$${n}</button>`).join('')}</div><form novalidate><label for="topup-amount">Custom amount</label><div class="topup-input"><span aria-hidden="true">$</span><input id="topup-amount" inputmode="decimal" type="text" value="25.00" autocomplete="off" aria-describedby="topup-limits topup-error"></div><p id="topup-limits" class="topup-limits">Minimum $10 · Maximum $1,000</p><p id="topup-error" class="topup-error" role="alert" hidden></p><div class="topup-spark"><span aria-hidden="true">✦</span><div><strong>Earn 1 Spark Point per $1 spent</strong><p>Points are earned when purchased credit is used on packs.</p></div></div><aside class="topup-welcome" hidden><img src="assets/packs/basic.webp" width="62" height="96" alt="rippr Basic pack"><div><strong id="topup-welcome-title">Your first deposit. A little extra.</strong><p id="topup-welcome-copy">Unlock one Basic pack</p><span class="topup-once">Once per account</span><a href="rewards.html" class="topup-bonus-link" hidden>View bonus case ↗</a></div></aside><div class="topup-checkout"><div class="topup-total"><span>Site credit</span><strong id="topup-total">$25.00</strong></div><button class="topup-continue" type="submit">Continue to checkout <span aria-hidden="true">→</span></button><p class="topup-provider"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span>Payments processed by Stripe</span></p><p class="topup-review">Credit stays on rippr. No cash withdrawals.</p></div><p class="topup-notice" role="status" tabindex="-1"></p></form>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input');
  const error = dialog.querySelector('#topup-error');
  const notice = dialog.querySelector('.topup-notice');
  const menu = header.querySelector('#mobile-navigation');
  const menuToggle = header.querySelector('#nav-menu-toggle');

  function announceState() {
    document.dispatchEvent(new CustomEvent('rippr:navigationchange', {
      detail: { menuOpen: !menu.hidden, dialogOpen: dialog.open || header.querySelector('#nav-dialog').open }
    }));
  }
  const minimumTopup=()=>window.RIPPR_ACCOUNT?.mode==='live'||window.RIPPR_RUNTIME?.mode==='live'?1000:100;
  function amount() {
    const value = input.value.trim();
    return /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN;
  }
  function update() {
    const cents = amount();
    const valid = Number.isSafeInteger(cents) && cents >= minimumTopup() && cents <= 100000;
    dialog.querySelector('#topup-total').textContent = valid ? currency.format(cents / 100) : '—';
    dialog.querySelectorAll('[data-amount]').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.amount) * 100 === cents));
    });
    error.hidden = true;
    input.removeAttribute('aria-invalid');
    return valid;
  }
  dialog.querySelectorAll('[data-amount]').forEach(button => button.addEventListener('click', () => {
    input.value = Number(button.dataset.amount).toFixed(2);
    update();
  }));
  input.addEventListener('input', update);
  trigger.addEventListener('click', () => {
    if(!window.RIPPR_ACCOUNT?.user)return;
    if (menuToggle.getAttribute('aria-expanded') === 'true') menuToggle.click();
    notice.textContent = !(window.RIPPR_ACCOUNT?.stripeTestTopups||window.RIPPR_ACCOUNT?.stripeLiveTopups)&&window.RIPPR_ACCOUNT?.freeTopups===false?'TOP-UPS PAUSED':'';
    update();
    dialog.showModal();
    announceState();
  });
  dialog.querySelector('.topup-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    (trigger.hidden?header.querySelector('.nav-brand'):trigger).focus({ preventScroll: true });
    announceState();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  let lastStripeMode=null,topupBusy=false;
  function updateBalance(){
    const account=window.RIPPR_ACCOUNT;
    trigger.hidden=!account?.user;
    if(trigger.hidden&&dialog.open)dialog.close();
    const value=account?.user&&!account.wallet?'—':currency.format((account?.wallet?.balanceCents||0)/100);
    trigger.querySelector('.nav-balance-amount').textContent=value;
    trigger.setAttribute('aria-label',`Balance ${value}. Open top up`);
    dialog.querySelector('#topup-current-balance').textContent=value;
    const live=account?.mode==='live'||window.RIPPR_RUNTIME?.mode==='live',stripeMode=account?.stripeTestTopups===true||account?.stripeLiveTopups===true,paused=!stripeMode&&(live||account?.freeTopups===false);
    const fundingMode=stripeMode?(live?'stripe-live':'stripe'):paused?'paused':'free';dialog.querySelector('.topup-mode-badge').hidden=live;
    dialog.querySelector('#topup-limits').textContent=`Minimum $${minimumTopup()/100} · Maximum $1,000`;
    const wallet=account?.wallet,claimed=!!wallet?.welcomeCaseClaimedAtMs,depositAt=wallet?.lastVerifiedDepositAtMs??wallet?.firstVerifiedDepositAtMs,blocked=!!(wallet?.paymentHold||wallet?.paymentDebtCents>0||wallet?.paymentReviewCount>0||wallet?.legacyPaymentHold),reversed=!!wallet?.lastPromotionReversalAtMs&&!(depositAt>wallet.lastPromotionReversalAtMs),eligible=Number.isSafeInteger(depositAt)&&depositAt>0&&depositAt<=Date.now()&&!blocked&&!reversed;
    dialog.querySelector('.topup-welcome').hidden=!stripeMode||!wallet||claimed;
    dialog.querySelector('#topup-welcome-title').textContent=blocked?'Bonus pending payment review.':reversed?'Deposit bonus paused.':eligible?'Your bonus case is ready.':'Your first deposit. A little extra.';
    dialog.querySelector('#topup-welcome-copy').textContent=blocked?'Resolve payment review before claiming.':reversed?'A refunded deposit does not unlock a bonus.':eligible?'Claim your Basic pack on Rewards.':'Unlock one Basic pack';
    dialog.querySelector('.topup-bonus-link').hidden=!eligible;
    dialog.querySelector('.topup-spark').hidden=!stripeMode;
    dialog.querySelector('.topup-provider').hidden=!stripeMode;
    dialog.querySelector('.topup-mode-badge').textContent=stripeMode?'SANDBOX · NO REAL CHARGE':paused?'TOP-UPS PAUSED':'FREE TEST CREDIT · NO CHARGE';
    if(fundingMode!==lastStripeMode){
      lastStripeMode=fundingMode;
      dialog.querySelector('.topup-muted').textContent=stripeMode?(live?'Secure Checkout with Stripe.':'Secure Checkout in Stripe test mode.'):'Free test credit. No payment required.';
      dialog.querySelector('.topup-continue').innerHTML=stripeMode?'Continue to checkout <span aria-hidden="true">→</span>':'Add free test credit <span aria-hidden="true">+</span>';
      dialog.querySelector('.topup-review').textContent=stripeMode?'Credit stays on rippr. No cash withdrawals.':'Temporary test balance · no cash value.';
      notice.textContent='';
      if(paused){dialog.querySelector('.topup-muted').textContent='Balance funding is temporarily unavailable.';dialog.querySelector('.topup-continue').textContent='Top-ups unavailable';notice.textContent='TOP-UPS PAUSED';}
      dialog.querySelector('.topup-continue').disabled=paused||topupBusy;
    }

  }
  document.addEventListener('rippr:walletchange',updateBalance);
  document.addEventListener('rippr:authchange',updateBalance);
  updateBalance();
  dialog.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    if(topupBusy||(!(window.RIPPR_ACCOUNT?.stripeTestTopups||window.RIPPR_ACCOUNT?.stripeLiveTopups)&&(window.RIPPR_ACCOUNT?.mode==='live'||window.RIPPR_ACCOUNT?.freeTopups===false)))return;
    if (!update()) {
      error.textContent = `Enter an amount from $${minimumTopup()/100} to $1,000 with up to two decimal places.`;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    if(!window.RIPPR_ACCOUNT?.user){location.href='auth.html?mode=login&next='+encodeURIComponent(location.pathname+location.search+location.hash);return;}
    const submit=dialog.querySelector('.topup-continue');
    topupBusy=true;submit.disabled=true;input.disabled=true;dialog.querySelectorAll('[data-amount]').forEach(b=>b.disabled=true);
    const stripeMode=window.RIPPR_ACCOUNT.stripeTestTopups===true||window.RIPPR_ACCOUNT.stripeLiveTopups===true;
    notice.textContent=stripeMode?'Opening secure Stripe Checkout…':'Adding test credit…';
    try{
      if(stripeMode){
        const uid=window.RIPPR_ACCOUNT.user.uid,cents=amount(),key='rippr:stripe-topup:'+(window.RIPPR_ACCOUNT?.mode==='live'?'live:':'')+uid+':'+cents;
        let operationId;try{operationId=sessionStorage.getItem(key)}catch{}operationId||=crypto.randomUUID();try{sessionStorage.setItem(key,operationId)}catch{}
        let result;try{result=await window.RipprFirebase.stripeAction('checkout',{amountCents:cents},operationId)}catch(error){if(['functions/failed-precondition','functions/invalid-argument','functions/already-exists'].includes(error.code))try{sessionStorage.removeItem(key)}catch{}throw error}
        const url=new URL(result.url);
        if(result.topupId!==operationId||url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.username||url.password)throw new Error('Invalid Checkout redirect');
        document.dispatchEvent(new Event('rippr:checkoutstarted'));await Promise.race([window.RipprConversion?.track('checkout'),new Promise(resolve=>setTimeout(resolve,350))]);
        if(window.RIPPR_ACCOUNT.user?.uid!==uid)throw new Error('Account changed');
        savePackReturn(uid);location.assign(url.href);
      }else{await window.RipprAccount.act('topup',{amountCents:amount()});notice.textContent='Test credit added. You’re ready to open packs.';}
    }
    catch(error){
      const messages={key:window.RIPPR_ACCOUNT?.mode==='live'?'The live payment key needs configuration.':'Stripe rejected the sandbox key. Check STRIPE_TEST_SECRET_KEY in Firebase.',tax:'Automatic tax needs a valid tax code. Disable automatic tax for now.',site:'The payment service needs the correct site URL.',permission:'The payment service needs a permission update. Check server logs.',checkout:'Stripe rejected the Checkout setup. Check server logs for details.',retry:'Stripe is processing this attempt. Wait a moment and retry.',temporary:'Stripe Checkout is temporarily unavailable. Retry the same top-up.'};
      const detail=error?.details;
      const publicMessage=minimumTopup()===1000&&detail?.reason!=='retry'?'Checkout is temporarily unavailable. Please try again or contact support.':messages[detail?.reason];
      notice.textContent=detail?.provider==='stripe'&&publicMessage?publicMessage+(typeof detail.reference==='string'&&/^req_[A-Za-z0-9]{1,80}$/.test(detail.reference)?' Reference: '+detail.reference:''):window.RipprAccount?.errorMessage(error)||'Account services are temporarily unavailable. Please try again.';
    }
    finally{topupBusy=false;submit.disabled=!(window.RIPPR_ACCOUNT?.stripeTestTopups||window.RIPPR_ACCOUNT?.stripeLiveTopups)&&window.RIPPR_ACCOUNT?.freeTopups===false;input.disabled=false;dialog.querySelectorAll('[data-amount]').forEach(b=>b.disabled=false);notice.focus();}
  });
})();
