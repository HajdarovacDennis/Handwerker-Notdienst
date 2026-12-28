

'use strict';

const SUPABASE_URL =
 'https://hrrerupphqqtmcnhazud.supabase.co';

const SUPABASE_KEY =
 'sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';

const STORAGE =
 'nd24_customer_demo_token_v2';

const AGB_VERSION = 'nd24-demo-agb-2026-12-24-v2';
const PRIVACY_VERSION = 'nd24-demo-datenschutz-2026-12-26-v3';

const OLD_STORAGE =
 'nd24_customer_demo_token_v1';

const $ = id => document.getElementById(id);

// Rechtstexte lokal lesen: Die Formularfelder bleiben unverändert im DOM.
const legalDialog = $('legalDialog');
let legalTrigger = null;

function openLegal(section, trigger){
 const template = $('legalTemplate-' + section);
 if(!template) return;
 if(!legalDialog.open){
  legalTrigger = trigger;
 }
 $('legalDialogTitle').textContent = template.dataset.title;
 const body = $('legalDialogBody');
 body.replaceChildren(template.content.cloneNode(true));
 if(!legalDialog.open){
  legalDialog.showModal();
  document.documentElement.classList.add('legal-open');
 }
 body.scrollTop = 0;
 body.focus({preventScroll:true});
}

function closeLegal(){
 if(legalDialog.open) legalDialog.close();
}

legalDialog.addEventListener('close', () => {
 document.documentElement.classList.remove('legal-open');
 if(legalTrigger) legalTrigger.focus({preventScroll:true});
 legalTrigger = null;
});

$('legalCloseTop').addEventListener('click', closeLegal);
$('legalCloseBottom').addEventListener('click', closeLegal);
document.addEventListener('click', event => {
 const link = event.target.closest('a[data-legal-section]');
 if(!link || typeof legalDialog.showModal !== 'function') return;
 event.preventDefault();
 openLegal(link.dataset.legalSection, link);
});



const money = new Intl.NumberFormat(
 'de-DE',
 {
  style:'currency',
  currency:'EUR'
 }
);

let client;
let token = null;
let legacy = false;
let active = false;
let busy = false;
let state = null;
let selected = null;
let poll = null;
let clock = null;
let offset = 0;
let expiryCheckRequested = false;

// Expliziter Kontoweg; der Gastmodus verwendet weiterhin ausschließlich
// den bisherigen anonymen Client und das bisherige Anfragetoken.
const pageParams = new URLSearchParams(window.location?.search || '');
const accountMode = pageParams.get('konto') === '1';
const newIntent = pageParams.get('neu') === '1';
const CHECKOUT_KEY = 'nd24_checkout_intent_v1';
let checkoutNotice = '';
// Older access tokens are kept only in the same tab, not in localStorage,
// the URL, the database, or the customer account.
const PREVIOUS_REQUESTS = 'nd24_customer_previous_requests_v1';
// The guest form must remain uncluttered. Keep earlier tab-local access
// tokens intact, but do not render their list or controls.
const SHOW_PREVIOUS_REQUESTS = false;
const requestUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Kunden-Push: getrennte Registrierung, freiwillig und auf diese Anfrage begrenzt.
// Ohne Einwilligung bleibt der bisherige, tabgebundene Gastzugang unverändert.
const CUSTOMER_PUSH_KEY = 'nd24_customer_push_access_v1';
const CUSTOMER_VAPID = 'BPL8h8HV8mOsUPlY5YI9jFKqxVvQLk2OU-fPndPBF0UhJaJE12kOGLoEp0drwP4Tz_wcJJHqiVwgWIIZ1y24_S0';
let customerPushBusy=false, customerPushRegistration=null, customerPushChecked=null, customerPushEnabled=null;
let customerPushMessage='';
function customerPushSupported(){
 return typeof navigator!=='undefined' && !!navigator.serviceWorker &&
  typeof Notification!=='undefined' && typeof PushManager!=='undefined' && window.isSecureContext===true;
}
function pushRecords(){
 try{
  const raw=window.localStorage.getItem(CUSTOMER_PUSH_KEY);
  const a=raw?JSON.parse(raw):[];
  if(!Array.isArray(a))return [];
  const clean=a.filter(x=>x&&requestUuid.test(x.id||'')&&requestUuid.test(x.token||'')&&
    typeof x.endpoint==='string'&&Number.isFinite(x.until)&&x.until>Date.now());
  if(clean.length!==a.length){
   if(clean.length)window.localStorage.setItem(CUSTOMER_PUSH_KEY,JSON.stringify(clean));
   else window.localStorage.removeItem(CUSTOMER_PUSH_KEY);
  }
  return clean;
 }catch{return []}
}
function writePushRecords(a){
 if(a.length)window.localStorage.setItem(CUSTOMER_PUSH_KEY,JSON.stringify(a));
 else window.localStorage.removeItem(CUSTOMER_PUSH_KEY);
}
function pushRecord(id){return pushRecords().find(x=>x.id===id)||null}
function keepPushRecord(record){
 const current=pushRecords().filter(x=>x.id!==record.id);
 writePushRecords([record,...current]);
}
function forgetPushRecord(id){
 writePushRecords(pushRecords().filter(x=>x.id!==id));
}
function restorePushAccess(){
 const requested=pageParams.get('push');
 const home=pageParams.get('push_home')==='1';
 if(!requested&&!home)return;
 if(home&&!requested&&(sessionStorage.getItem(STORAGE)||sessionStorage.getItem(OLD_STORAGE)))return;
 const records=pushRecords();
 // A UUID in the notification URL alone does not grant access.
 // Home-screen launch prefers the most recent opt-in on this device.
 const record=requested&&requestUuid.test(requested)?records.find(x=>x.id===requested):home?records[0]:null;
 if(record){
  const existing=sessionStorage.getItem(STORAGE);
  if(existing!==record.token || sessionStorage.getItem(OLD_STORAGE)){
   archiveCurrentRequests();
   sessionStorage.setItem(STORAGE,record.token);
  }
 }else if(requested){
  // Do not accidentally open an unrelated request in this tab. Preserve it in the tab archive.
  archiveCurrentRequests();
  message('Der Anfragezugang für diese Benachrichtigung ist auf diesem Gerät nicht mehr gespeichert. Öffnen Sie Ihre ursprüngliche Anfrage oder starten Sie eine neue.');
 }
 // Remove routing hints; the secret never appears in a URL.
 try{
  const url=new URL(window.location.href);
  url.searchParams.delete('push');url.searchParams.delete('push_home');
  window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
 }catch{}
}
function b64bytes(value){
 const base64=value.replace(/-/g,'+').replace(/_/g,'/');
 const decoded=atob(base64+'='.repeat((4-base64.length%4)%4));
 return Uint8Array.from(decoded,c=>c.charCodeAt(0));
}
function subscriptionKey(sub,key){
 const bytes=sub.getKey(key);
 if(!bytes)throw Error('PUSH_KEY_MISSING');
 return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function prepareCustomerWorker(){
 if(!customerPushSupported())return Promise.reject(Error('PUSH_UNAVAILABLE'));
 if(!customerPushRegistration){
  customerPushRegistration=(async()=>{
   const expected=new URL('./Kunden.html',window.location.href).href;
   const reg=await navigator.serviceWorker.register('./nd24-kunden-sw.js',{scope:'./Kunden.html',updateViaCache:'none'});
   if(reg.scope!==expected)throw Error('PUSH_SCOPE');
   const started=Date.now();
   while(!reg.active||reg.active.state!=='activated'){
    if(Date.now()-started>10000)throw Error('PUSH_WORKER_NOT_READY');
    await new Promise(resolve=>setTimeout(resolve,100));
   }
   return reg;
  })().catch(e=>{customerPushRegistration=null;throw e;});
 }
 return customerPushRegistration;
}
function renderCustomerPush(){
 const id=state?.id;
 const record=id&&requestUuid.test(id)?pushRecord(id):null;
 const pending=!!token&&!legacy&&state?.status==='pending'&&requestUuid.test(id||'');
 const relevant=pending||!!record;
 $('customerPushPanel').hidden=!relevant;
 if(!relevant)return;
 // Ein abgeschlossener Auftrag darf nicht weiter als aktives Push-Abo
 // erscheinen. Den Gerätezugang zur letzten Meldung bis zum Ablauf behalten.
 // Die globale Browser-Erlaubnis und andere Anfragen bleiben unverändert.
 const finished=!legacy&&(state?.search_closed===true||state?.status==='confirmed'||
   state?.status==='timeout');
 if(finished){
  customerPushChecked=null;customerPushEnabled=false;
  $('customerPushHeading').textContent='Benachrichtigungen beendet';
  $('customerPushDetail').textContent=state.status==='confirmed'
   ? 'Diese Anfrage ist abgeschlossen. Es werden keine weiteren Benachrichtigungen veranlasst.'
   : 'Die Suche ist beendet. Die letzte Ablaufbenachrichtigung kann noch eintreffen.';
  $('customerPushEnable').hidden=true;
  $('customerPushDisable').hidden=true;
  $('customerPushNote').hidden=true;
  $('customerPushMessage').textContent='';
  $('customerPushMessage').hidden=true;
  return;
 }
 const supported=customerPushSupported();
 const permission=supported?Notification.permission:'unsupported';
 const key=record&&record.id+'|'+record.endpoint;
 if(customerPushChecked!==key)customerPushEnabled=null;
 const enabled=!!record&&record.confirmed===true&&permission==='granted'&&customerPushEnabled!==false;
 $('customerPushHeading').textContent=enabled?'Benachrichtigungen aktiviert':'Nachricht erhalten, sobald ein Angebot vorliegt';
 $('customerPushDetail').textContent=enabled
  ? 'Wir informieren Sie beim ersten Angebot und wenn die Suchzeit abläuft.'
  : !supported
   ? 'Web-Push ist auf diesem Gerät nicht verfügbar. Auf iPhones/iPads öffnen Sie die zum Home-Bildschirm hinzugefügte Kunden-Web-App. Lassen Sie sonst diese Seite geöffnet.'
   : permission==='denied'
    ? 'Benachrichtigungen sind im Browser gesperrt. Ändern Sie die Berechtigung in den Einstellungen oder lassen Sie diese Seite geöffnet.'
    : 'Aktivieren Sie Push auf diesem persönlichen Gerät, um die Anfrage auch bei geschlossenem Fenster verfolgen zu können.';
 $('customerPushEnable').hidden=!pending||enabled||!supported||permission==='denied';
 $('customerPushEnable').disabled=customerPushBusy;
 $('customerPushDisable').hidden=!record;
 $('customerPushDisable').disabled=customerPushBusy;
 $('customerPushNote').hidden=enabled;
 $('customerPushMessage').textContent=customerPushMessage;
 $('customerPushMessage').hidden=!customerPushMessage;
 if(record&&customerPushChecked!==key&&!customerPushBusy){
  customerPushChecked=key;customerPushEnabled=null;
  rpc('nd24_customer_push_device_status',{p_token:record.token,p_endpoint:record.endpoint})
   .then(ok=>{if(customerPushChecked===key){customerPushEnabled=ok===true;renderCustomerPush();}})
   .catch(()=>{});
 }
}
async function enableCustomerPush(){
 if(customerPushBusy||legacy||!token||state?.status!=='pending'||!requestUuid.test(state.id||'')||!customerPushSupported())return;
 const jobId=state.id, access=token;
 customerPushBusy=true;customerPushMessage='';renderCustomerPush();
 let entry=null;
 try{
  // Permission request is initiated directly by the deliberate button click.
  const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
  if(permission!=='granted')throw Error('PUSH_PERMISSION');
  const reg=await prepareCustomerWorker();
  const sub=await reg.pushManager.getSubscription() ||
    await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64bytes(CUSTOMER_VAPID)});
  entry={id:jobId,token:access,endpoint:sub.endpoint,until:Date.now()+86400000,confirmed:false};
  const old=pushRecord(jobId);
  // If the browser replaced the push endpoint, revoke the old association.
  if(old&&old.endpoint!==sub.endpoint){
   await rpc('nd24_customer_push_disable',{p_token:access,p_endpoint:old.endpoint});
  }
  // Store the short-lived device-local access before the server may send.
  // If storage is unavailable, do not register an inaccessible push target.
  keepPushRecord(entry);
  const result=await rpc('nd24_customer_push_register',{p_token:access,p_endpoint:sub.endpoint,
   p_p256dh:subscriptionKey(sub,'p256dh'),p_auth_key:subscriptionKey(sub,'auth')});
  if(result?.enabled!==true||result.job_id!==jobId||!Number.isFinite(Date.parse(result.expires_at)))throw Error('PUSH_UNCONFIRMED');
  entry.confirmed=true;entry.until=Math.min(entry.until,Date.parse(result.expires_at));
  keepPushRecord(entry);customerPushEnabled=true;customerPushChecked=jobId+'|'+entry.endpoint;
  customerPushMessage='Benachrichtigungen für diese Anfrage sind eingeschaltet.';
 }catch(e){
  if(entry){
   // Best effort to revoke a registration with an uncertain response.
   try{await rpc('nd24_customer_push_disable',{p_token:access,p_endpoint:entry.endpoint});forgetPushRecord(jobId)}catch{}
  }
  customerPushEnabled=false;
  customerPushMessage='Aktivierung nicht bestätigt. Bitte prüfen Sie die Browserberechtigung und versuchen Sie es erneut. Die Anfrage läuft weiter.';
 }finally{customerPushBusy=false;renderCustomerPush();}
}
async function disableCustomerPush(){
 const entry=state?.id&&pushRecord(state.id);
 if(!entry||customerPushBusy)return;
 customerPushBusy=true;renderCustomerPush();
 try{
  const ok=await rpc('nd24_customer_push_disable',{p_token:entry.token,p_endpoint:entry.endpoint});
  if(ok!==true)throw Error('PUSH_DISABLE_FAILED');
  forgetPushRecord(entry.id);
  // Do not unsubscribe the whole browser: other opted-in requests may use it.
  customerPushEnabled=false;customerPushChecked=null;
  customerPushMessage='Benachrichtigungen für diese Anfrage sind ausgeschaltet.';
 }catch{customerPushMessage='Deaktivierung konnte nicht bestätigt werden. Bitte erneut versuchen oder in den Browser-Einstellungen sperren.'}
 finally{customerPushBusy=false;renderCustomerPush();}
}
// Bei einer bestätigten, endgültig beendeten Suche nur den zugehörigen
// Browserzugang entfernen. Keine anderen Anfragen/Konten oder Push-Abos ändern.
function returnAfterClosedSearch(data){
 if(legacy||data?.status!=='timeout'||data.search_closed!==true||!token)return;
 try{
  if(sessionStorage.getItem(STORAGE)===token)sessionStorage.removeItem(STORAGE);
 }catch(e){message('Die Suche ist beendet. Bitte zur Startseite wechseln.');return;}
 try{if(requestUuid.test(data.id||''))forgetPushRecord(data.id)}catch{}
 stop();
 active=false;
 selected=null;
 clearCheckoutIntent();
 token=null;
 if(typeof window.location.replace==='function')window.location.replace('index.html');
 else window.location.href='index.html';
}
function watchingSearchClosure(){
 return !legacy&&!!token&&state?.status==='timeout'&&state.search_closed===false
   &&Number.isFinite(Date.parse(state.close_deadline));
}
let cancelRunning=false;
let statusGeneration=0,checkingStatus=false;
async function cancelOpenRequest(id){
 const note=$(id+'Error');
 const warn=text=>{note.hidden=false;note.textContent=text;note.setAttribute('role','alert');};
 if(cancelRunning||legacy||!token||state?.status!=='pending'||!Number.isInteger(state.search_round))return;
 if(busy&&!checkingStatus){warn('Eine andere Aktion läuft. Bitte gleich erneut versuchen.');return;}
 if(!window.confirm('Anfrage wirklich abbrechen? Die Suche endet und alle Angebote verfallen. Es entstehen keine Kosten.'))return;
 const round=state.search_round,access=token;
 statusGeneration++;checkingStatus=false;cancelRunning=true;busy=true;stop();
 $('offerList').inert=true;
 $('back').disabled=true;
 renderSearchDecision(state);
 warn('Abbruch wird bestätigt …');
 let result,code='';
 try{
  try{
   result=await rpc('nd24_cancel_open_search',{p_token:access,p_expected_round:round});
   if(!['pending','confirmed','timeout'].includes(result?.status))throw Error();
  }catch(error){
   code=/^[A-Z0-9_]{3,24}$/.test(error?.code||'')?' ('+error.code+')':'';
   warn('Abbruch noch nicht bestätigt. Status wird geprüft …');
   result=await rpc('nd24_customer_offers_status',{p_token:access});
   if(!['pending','confirmed','timeout'].includes(result?.status))throw Error();
  }
  selected=null;clearCheckoutIntent();
  note.hidden=true;
  display(result);
  if(result.status==='pending'){
   $('cancelListError').textContent=(result.search_round!==round?'Die Suchrunde hat gewechselt.':'Anfrage noch offen. Abbruch nicht bestätigt'+code+'.')+' Bitte erneut abbrechen.';
   $('cancelListError').hidden=false;
  }
 }catch{
  warn('Status unklar'+code+'. Die Anfrage kann noch aktiv sein. Die Verbindung wird erneut geprüft.');
 }finally{
  cancelRunning=false;busy=false;$('offerList').inert=false;
  $('back').disabled=false;
  renderSearchDecision(state);schedule();
 }
}
// Die Suchrunde bleibt ausschließlich als serverseitiger Abbruchparameter erhalten.
function renderSearchDecision(data){
 const cancelable=!legacy&&data?.status==='pending'&&Number.isInteger(data.search_round);
 for(const id of ['cancelList','cancelReview']){
  $(id+'Box').hidden=!cancelable;
  $(id).disabled=cancelRunning;
 }
 if(cancelable&&!withinSearchWindow()){
  $('offerList').querySelectorAll('button').forEach(button=>{button.disabled=true;});
 }
 renderCheckoutControls();
}


function previousRequests(){
 const raw = sessionStorage.getItem(PREVIOUS_REQUESTS);
 if(!raw) return [];
 const items = JSON.parse(raw);
 if(!Array.isArray(items)) throw new Error('Anfragezugänge konnten nicht gelesen werden.');
 return items.filter(x => x && typeof x.token === 'string' && requestUuid.test(x.token)
    && typeof x.legacy === 'boolean' && Number.isFinite(x.savedAt));
}

function savePreviousRequests(items){
 if(items.length) sessionStorage.setItem(PREVIOUS_REQUESTS,JSON.stringify(items));
 else sessionStorage.removeItem(PREVIOUS_REQUESTS);
}

function archiveCurrentRequests(){
 const items = previousRequests();
 const current = [STORAGE,OLD_STORAGE].map(key => ({
  key,token:sessionStorage.getItem(key),legacy:key === OLD_STORAGE
 })).filter(x => x.token);
 // Save before clearing either key; a storage failure cannot lose an access token.
 for(const x of current){
  if(!requestUuid.test(x.token)) throw new Error('Ungültiger Anfragezugang.');
  if(!items.some(y => y.token === x.token && y.legacy === x.legacy))
   items.unshift({token:x.token,legacy:x.legacy,savedAt:Date.now()});
 }
 savePreviousRequests(items);
 for(const x of current) sessionStorage.removeItem(x.key);
}

function renderPreviousRequests(){
 const panel = $('previousRequests');
 const list = $('previousRequestList');
 panel.hidden = true;
 list.replaceChildren();
 if(!SHOW_PREVIOUS_REQUESTS || accountMode) return;
 try{
  const items = previousRequests();
  for(const [i,entry] of items.entries()){
   const date = new Date(entry.savedAt).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'});
   const button = el('button','Anfrage '+(i+1)+' öffnen · gespeichert '+date,'btn secondary');
   button.type = 'button';
   button.addEventListener('click',() => openPreviousRequest(entry));
   list.append(button);
  }
  panel.hidden = items.length === 0;
 }catch(e){message('Frühere Anfragezugänge konnten nicht geladen werden.')}
}

function openPreviousRequest(entry){
 if(active || busy || accountMode) return;
 if(['name','email','phone','address','plz','trade','problem'].some(id => $(id).value)
    && !window.confirm('Die noch nicht gesendeten Formulareingaben werden verworfen. Frühere Anfrage öffnen?')) return;
 try{
  // Preserve a token even if submission was attempted but the response failed.
  archiveCurrentRequests();
  const items = previousRequests();
  if(!items.some(x => x.token === entry.token && x.legacy === entry.legacy)) return;
  sessionStorage.setItem(entry.legacy ? OLD_STORAGE : STORAGE,entry.token);
  savePreviousRequests(items.filter(x => !(x.token === entry.token && x.legacy === entry.legacy)));
  window.location.href = 'Kunden.html';
 }catch(e){message('Der frühere Anfragezugang konnte nicht geöffnet werden. Bitte erneut versuchen.')}
}

let accountClient = null;
let accountReady = false;
let accountUserId = null;
let customerProfile = null;
let accountEpoch = 0;
let completionTimer = null;
let completionEpoch = 0;
let completionLinked = null;

// Same-tab account session; never pass JWTs or request tokens in URLs.
// This is browser-tab storage, not a server-side HttpOnly session.
function ensureAccountClient(){
 if(accountClient) return accountClient;
 accountClient = window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
  auth:{storage:window.sessionStorage,storageKey:'nd24-customer-auth-v2-tab',
   persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}
 });
 accountClient.auth.onAuthStateChange((event,session)=>{
  const priorUser=accountUserId;
  if(event==='SIGNED_OUT' || (priorUser && session?.user?.id!==priorUser)){
   ++accountEpoch;
   if(accountMode)accountUnavailable('Die Anmeldung hat sich geändert. Bitte erneut über das Kundenkonto öffnen.');
   renderCheckoutControls();
  }
 });
 return accountClient;
}
// The guest page never confirms a job, even with an existing account session.
function clearCheckoutIntent(){
 checkoutNotice='';
 try{sessionStorage.removeItem(CHECKOUT_KEY)}catch{}
}
function checkoutOffer(){
 return currentOffers().find(o=>o.id===selected && o.status==='offered' && calc(o));
}
function checkoutSnapshot(){
 if(legacy||!active||!token||!requestUuid.test(state?.id||'')||
    !requestUuid.test(selected||'')||!withinSearchWindow()||!checkoutOffer())return null;
 return {jobId:state.id,offerId:selected};
}
function renderCheckoutControls(){
 const available=!!checkoutSnapshot();
 $('checkoutConnect').hidden=legacy;
 $('checkoutConnect').disabled=!available||cancelRunning||(busy&&!checkingStatus);
 const statusText=legacy?'Diese ältere Anfrage kann hier nicht mehr bestätigt werden.':
  !available?'Das Angebot ist nicht mehr verfügbar oder die Suchzeit ist abgelaufen.':
  checkoutNotice||'Die Beauftragung erfolgt ausschließlich im Kundenkonto. Die Suchzeit läuft weiter.';
 if($('checkoutStatus').textContent!==statusText)$('checkoutStatus').textContent=statusText;
}
function goCheckoutAccount(){
 const snap=checkoutSnapshot();
 if(!snap||cancelRunning||(busy&&!checkingStatus))return false;
 try{
  sessionStorage.setItem(CHECKOUT_KEY,JSON.stringify({...snap,accountMode}));
  window.location.href='Kundenkonto.html?checkout=1';
  return true;
 }catch{
  checkoutNotice='Die Angebotsauswahl konnte in diesem Tab nicht gespeichert werden. Bitte erneut versuchen.';
  renderCheckoutControls();return false;
 }
}

function accountAvailable(){
 return !accountMode || accountReady;
}

function applyAccountContact(data, defaults=false){
 customerProfile = data;
 const p = data.profile;
 $('name').value = p.kunde_name;
 $('phone').value = p.kunde_telefon;
 $('email').value = data.email;
 if(defaults){
  if(!$('address').value) $('address').value = p.adresse || '';
  if(!$('plz').value) $('plz').value = p.plz || '';
 }
 $('accountStatus').textContent = 'Angemeldet als ' + data.email;
 $('contactHelp').textContent = 'Name, Telefon und E-Mail werden aus Ihrem Kundenprofil übernommen. Die Einsatzadresse und PLZ bleiben frei wählbar. Für die Demo nur eine eigene Test-E-Mail-Adresse und sonst fiktive Daten verwenden.';
}

function accountUnavailable(text){
 accountReady = false;
 accountUserId = null;
 customerProfile = null;
 for(const id of ['name','phone','email']) $(id).value = '';
 $('accountStatus').textContent = text;
 $('submitRequest').disabled = true;
}

async function verifiedAccount(){
 ensureAccountClient();
 const {data,error} = await accountClient.auth.getUser();
 if(error || !data?.user?.id) throw new Error('Bitte melden Sie sich im Kundenkonto an.');
 const result = await accountClient.rpc('nd24_get_customer_profile');
 if(result.error) throw result.error;
 if(!result.data?.profile || !result.data?.email) throw new Error('Bitte vervollständigen Sie zuerst Ihr Kundenprofil.');
 return {userId:data.user.id,data:result.data};
}

async function setupAccount(){
 if(!accountMode) return;
 $('guestChoice').hidden = true;
 $('accountChoice').hidden = false;
 $('submitRequest').disabled = true;
 $('requestForm').classList.add('account-form');
 for(const id of ['name','phone','email']) $(id).readOnly = true;
 try{
  ensureAccountClient();
  const run = accountEpoch;
  const result = await verifiedAccount();
  if(run !== accountEpoch) return;
  accountUserId = result.userId;
  accountReady = true;
  applyAccountContact(result.data,true);
  $('submitRequest').disabled = busy || active;
 }catch(e){
  accountUnavailable('Bitte melden Sie sich an und speichern Sie Ihr Kundenprofil. Eine Anfrage als Gast ist weiterhin möglich.');
 }
}

// Nach Beauftragung nur noch den Bearbeitungsstatus prüfen. Kein
// zusätzliches Polling während der laufenden Angebots-Sammelphase.
function stopCompletion(){
 ++completionEpoch;
 clearTimeout(completionTimer);
 completionTimer = null;
}

function setCompletionStage(stage,reviewed=false){
 const phases=['planned','working','completed'];
 const pos=Math.max(0,phases.indexOf(stage));
 $('completionCard').dataset.stage=phases[pos];
 $('completionCard').dataset.reviewed=String(reviewed);
 $('completionKicker').textContent=['Auftrag bestätigt','Bearbeitung läuft','Auftrag erledigt'][pos];
 $('completionArtCaption').hidden=pos===2;
 const offer=currentOffers().find(o=>o.status==='selected')||currentOffers()[0];
 const eta=Number(offer?.ankunft_minuten);
 const showEta=pos===0&&Number.isFinite(eta)&&eta>0;
 $('completionEta').hidden=!showEta;
 $('completionEta').textContent=showEta?arrivalLabel(offer):'';

 for(const [i,id] of ['stepConfirmed','stepWorking','stepCompleted'].entries()){
  const step=$(id);
  step.className='completion-step'+(i<pos?' is-complete':i===pos?' is-current':'');
  if(i===pos) step.setAttribute('aria-current','step');
  else step.removeAttribute('aria-current');
 }
}

function beginCompletion(refresh=false){
 stopCompletion();
 if(!refresh) completionLinked = null;
 if(legacy || !token) {
  $('completionCard').hidden = true;
  return;
 }
 $('completionCard').hidden = false;
 if(!refresh){
  setCompletionStage('planned');
  $('completionTitle').textContent = 'Ihr Einsatz ist geplant';
  $('completionText').textContent = 'Der Partnerbetrieb ist beauftragt. Sobald er die Bearbeitung startet, ändert sich hier der Status.';
  $('completionLink').textContent = 'Auftrag im Kundenkonto ansehen';
 }
 const run = completionEpoch;
 const requestedToken = token;
 async function checkCompletion(){
  if(run !== completionEpoch || token !== requestedToken || state?.status !== 'confirmed') return;
  let completed = false;
  try{
   const result = await rpc('nd24_customer_job_completion',{p_token:requestedToken});
   if(run !== completionEpoch || token !== requestedToken) return;
   completionLinked = result.linked_to_account === true;
   completed = result.status === 'confirmed' && result.bearbeitungsstatus === 'completed';
   const reviewed = completed && result.platform_reviewed === true;
   const working = result.status === 'confirmed' && result.bearbeitungsstatus === 'in_progress';
   setCompletionStage(completed ? 'completed' : working ? 'working' : 'planned',reviewed);
   $('completionTitle').textContent = completed ? 'Auftrag abgeschlossen' : working ? 'Ihr Handwerker ist im Einsatz' : 'Ihr Einsatz ist geplant';
   $('completionText').textContent = reviewed
    ? 'Ihre Bewertung von Notdienst24 wurde bereits gespeichert. Vielen Dank!'
    : completed
      ? 'Der Partnerbetrieb hat den Auftrag als abgeschlossen gemeldet. Wie zufrieden sind Sie mit der Vermittlung durch Notdienst24?'
      : working ? 'Der Partnerbetrieb bearbeitet den Auftrag.' : 'Der Partnerbetrieb ist beauftragt. Sobald er die Bearbeitung startet, ändert sich hier der Status.';
   $('completionLink').textContent = reviewed
    ? 'Zum Kundenkonto'
    : completed
      ? 'Notdienst24 bewerten'
      : completionLinked ? 'Zum Kundenkonto' : 'Auftrag im Kundenkonto speichern (freiwillig)';
  }catch(e){
   if(run !== completionEpoch || token !== requestedToken) return;
   $('completionText').textContent = 'Bearbeitungsstatus wird erneut geprüft. Im Kundenkonto sehen Sie bereits zugeordnete Anfragen.';
  }finally{
   if(run === completionEpoch && token === requestedToken && !completed)
    completionTimer = setTimeout(checkCompletion,30000);
  }
 }
 checkCompletion();
}

// Safari can restore this page from its back-forward cache after a review.
// Recheck the server without starting permanent polling for a completed job.
window.addEventListener('pageshow', event => {
 if(event.persisted){
  try{
   const currentToken = sessionStorage.getItem(STORAGE) || sessionStorage.getItem(OLD_STORAGE);
   if(currentToken !== token){
    window.location.reload();
    return;
   }
  }catch(e){}
 }
 if(event.persisted && state?.status === 'confirmed' && token && !legacy) beginCompletion(true);
 if(event.persisted&&(active||watchingSearchClosure())&&!busy){clearTimeout(poll);checkStatus();}
});
document.addEventListener('visibilitychange', () => {
 if(document.visibilityState === 'visible' && state?.status === 'confirmed' && token && !legacy) beginCompletion(true);
 if(document.visibilityState==='visible'&&(active||watchingSearchClosure())&&!busy){clearTimeout(poll);checkStatus();}
});

// Explicit new-request navigation never discards a pending or in-progress
// request. A completed linked request is already in the customer history;
// an unlinked old request needs the user's confirmation before forgetting
// its tab-local secret.
function clearNewFlag(){
 if(!newIntent) return;
 try{
  const url = new URL(window.location.href);
  url.searchParams.delete('neu');
  window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
 }catch(e){}
}
async function restoreOrStart(){
 // Only an explicit guest entry starts a fresh form. A plain reload still
 // resumes the current request, including the collection and selection phase.
 if(newIntent && !accountMode){
  clearCheckoutIntent();
  archiveCurrentRequests();
 }else if(!newIntent){
  restorePushAccess();
 }
 token = sessionStorage.getItem(STORAGE);
 if(!token){
  token = sessionStorage.getItem(OLD_STORAGE);
  legacy = !!token;
 }
 if(newIntent && accountMode && token && !legacy){
  const oldToken = token;
  active = true;
  show('waiting');
  $('searchTitle').textContent = 'Anfrage wird geprüft';
  $('searchText').textContent = 'Wir prüfen, ob eine vorherige Anfrage noch läuft.';
  $('offerBar').hidden = true;
  try{
   const info = await rpc('nd24_customer_job_completion',{p_token:oldToken});
   const terminal = info.status === 'timeout' ||
      (info.status === 'confirmed' && info.bearbeitungsstatus === 'completed');
   if(terminal && (info.linked_to_account === true ||
      window.confirm('Die frühere Anfrage ist beendet, aber nicht mit einem Kundenkonto verknüpft. Wenn Sie eine neue Anfrage starten, verlieren Sie den bisherigen Gastzugang in diesem Tab. Neue Anfrage starten?'))){
    // Leave the actual database record untouched; clear only the old token.
    sessionStorage.removeItem(STORAGE);
    token = null;
    legacy = false;
    active = false;
    state = null;
    selected = null;
    stopCompletion();
    $('completionCard').hidden = true;
    show('formPanel');
    message();
   }
  }catch(e){
   // A check failure must not discard the only copy of the old token.
   // If the previous request has no server record, normal status recovery
   // handles it as before.
  }
 }
 clearNewFlag();
 if(token){
  active = true;
  show('waiting');
  checkStatus();
 }else{
  active = false;
  show('formPanel');
 }
 renderPreviousRequests();
 setupAccount();
}


// SEITENBEREICHE ANZEIGEN

function show(id){

 for(const p of [
  'formPanel',
  'waiting',
  'found',
  'done'
 ]){
  $(p).hidden = p !== id;
 }

}


// MELDUNGEN

function message(s=''){

 $('notice').textContent = s;
 $('notice').hidden = !s;

}


// SICHERE HTML-ELEMENTE ERSTELLEN

function el(tag,txt,cls){

 const node = document.createElement(tag);

 if(txt != null){
  node.textContent = txt;
 }

 if(cls){
  node.className = cls;
 }

 return node;

}


function btn(txt,cls,fn){

 const b = el('button',txt,'btn '+cls);

 b.type = 'button';

 b.addEventListener('click',fn);

 return b;

}


// PREISBERECHNUNG

function amount(v){

 return v != null &&
 v !== '' &&
 Number.isFinite(Number(v)) &&
 Number(v) >= 0
 ? Number(v)
 : null;

}


function calc(o){

 const a = [
  'anfahrt',
  'notdienstzuschlag',
  'arbeitspreis',
  'materialpauschale',
  'mwst',
  'vermittlungsgebuehr'
 ].map(k => amount(o[k]));

 if(a.some(x => x === null) || a[4] > 100){
  return null;
 }

 const [
  travel,
  extra,
  hour,
  material,
  tax,
  fee
 ] = a;

 const cents = n =>
  Math.round((n + Number.EPSILON) * 100);

 const net =
  cents(travel) +
  cents(extra) +
  cents(hour) +
  cents(material);

 const vat = Math.round(net * tax / 100);

 return {
  travel,
  extra,
  hour,
  material,
  tax,
  fee,
  net:net/100,
  vat:vat/100,
  gross:(net+vat)/100,
  total:(net+vat+cents(fee))/100
 };

}


// ANGEBOTSKARTE ERSTELLEN

function plannedArrival(offer){
 const start=Date.parse(offer?.angebot_erstellt_am);
 const minutes=Number(offer?.ankunft_minuten);
 return Number.isFinite(start)&&Number.isInteger(minutes)&&minutes>=1&&minutes<=1440
  ?start+minutes*60000:null;
}
function arrivalLabel(offer){
 const time=plannedArrival(offer);
 if(time===null)return 'Ankunft ca. '+offer.ankunft_minuten+' Min. ab Angebotsabgabe';
 const date=new Date(time);
 return 'Geplante Ankunft: '+date.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})+
  ' · '+date.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' Uhr';
}
function compareArrival(a,b){
 const x=plannedArrival(a),y=plannedArrival(b);
 if(x===null&&y===null)return Number(a.ankunft_minuten)-Number(b.ankunft_minuten);
 return (x??Infinity)-(y??Infinity);
}

function offerCard(o,actions=false){

 const card = el('article',null,'offer');

 const c = calc(o);

 card.append(
  el('h3',o.partner_name || 'Partnerbetrieb')
 );

 if(o.ankunft_minuten != null){

  const etaLine=el('p');
  etaLine.append(el('strong',arrivalLabel(o)));
  card.append(etaLine);

 }

 if(c){

  const t = el('table',null,'costs');

  const rows = [

   ['Anfahrt (netto)',c.travel],

   ['Notdienstzuschlag (netto)',c.extra],

   ['Arbeitspreis pro Stunde (netto)',c.hour],

   ['Materialpauschale (netto)',c.material],

   ['Zwischensumme netto (1 Std.)',c.net],

   ['MwSt. ('+c.tax+' %)',c.vat],

   ['Handwerkerkosten brutto (1 Std.)',c.gross],

   ['Vermittlungsgebühr (Demo)',c.fee],

   ['Beispiel-Gesamtpreis',c.total]

  ];

  for(const [label,value] of rows){

   const tr = el(
    'tr',
    null,
    label === 'Beispiel-Gesamtpreis'
     ? 'total'
     : ''
   );

   tr.append(
    el('td',label),
    el('td',money.format(value))
   );

   t.append(tr);

  }

  card.append(

   t,

   el(
    'p',
    'Rechenbeispiel für eine Arbeitsstunde einschließlich Materialpauschale. Weitere Arbeitszeit oder zusätzlicher Materialbedarf können Mehrkosten verursachen.',
    'mini'
   )

  );

 }else{

  card.append(
   el(
    'p',
    'Preiskonditionen fehlen oder sind ungültig.',
    'mini'
   )
  );

 }

 if(actions){

  const bar = el('div',null,'offerActions');

  const choose = btn(
   'Angebot auswählen',
   '',
   () => chooseOffer(o.id)
  );

  choose.disabled = !c || !withinSearchWindow();

  const reject=btn('Ablehnen','outline',()=>rejectOffer(o.id));
  reject.disabled=!withinSearchWindow();
  bar.append(choose,reject);

  card.append(bar);

 }

 if(o.partner_phone){

  card.append(
   el('p','Telefon: '+o.partner_phone)
  );

 }

 return card;

}


// TIMER STOPPEN

function stop(){

 clearTimeout(poll);
 clearInterval(clock);

 poll = null;
 clock = null;

}


// VERFÜGBARE ANGEBOTE

function currentOffers(){

 return Array.isArray(state?.offers)
  ? state.offers
  : [];

}


// ANGEBOTE ANZEIGEN UND SORTIEREN

function renderOffers(){

 const list = $('offerList');

 list.replaceChildren();

 const offers = currentOffers()
  .slice()
  .sort((a,b) =>

   $('sort').value === 'arrival'

   ? compareArrival(a,b)

   : (calc(a)?.total ?? Infinity) -
     (calc(b)?.total ?? Infinity)

  );

 $('offerCount').textContent =

  offers.length + ' ' +

  (offers.length === 1
   ? 'Angebot'
   : 'Angebote');

 if(!offers.length){

  list.append(

   el(
    'div',

    legacy

     ? 'Wir warten auf eine Auftragsannahme.'

     : !withinSearchWindow()

      ? 'Suchzeit beendet. Der Serverstatus wird geprüft.'

      : 'Noch keine Angebote eingegangen. Wir suchen weiter.',

    'empty'

   )

  );

 }

 for(const o of offers){

  list.append(offerCard(o,true));

 }

}


// COUNTDOWN: gemeinsame serverseitige Frist für Angebot und Auswahl.
// Die Browseruhr dient nur der Anzeige und der vorsorglichen Sperre.
// Nur ein bestätigter Serverstatus beendet die Anfrage.
function searchDeadline(data=state){
 return Date.parse(data?.deadline);
}
function withinSearchWindow(){
 if(legacy)return true;
 const end=searchDeadline();
 return state?.status==='pending'&&Number.isFinite(end)&&end>Date.now()+offset;
}
function updateClock(){
 if(cancelRunning)return;
 const end=searchDeadline();
 const sec=Number.isFinite(end)
  ? Math.max(0,Math.ceil((end-Date.now()-offset)/1000))
  : null;
 $('timer').textContent=sec===null?'--:--':
  String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
 $('confirmTime').textContent=legacy||sec===null?'':sec===0
  ? 'Suchzeit abgelaufen. Abschluss wird geprüft …'
  : 'Verbleibende Suchzeit: '+$('timer').textContent;
 $('timerLabel').textContent=sec===0
  ? 'Suchzeit abgelaufen · Abschluss wird geprüft …'
  : 'Verbleibende Suchzeit';
 if(!legacy&&state?.status==='pending'&&sec===0){
  $('offerList').querySelectorAll('button').forEach(button=>{button.disabled=true;});
  // Einmalige sofortige Statusprüfung am Fristende. Bei Verbindungsfehlern
  // übernimmt anschließend die vorhandene Wiederholungslogik.
  if(!expiryCheckRequested&&!busy&&active&&token){
   expiryCheckRequested=true;
   clearTimeout(poll);
   checkStatus();
  }
 }else if(sec!==null&&sec>0){
  expiryCheckRequested=false;
 }
 renderCheckoutControls();
}
function requireOpenSearch(){
 if(legacy||withinSearchWindow())return true;
 if(active&&state?.status==='pending'){
  message('Die Suchzeit ist abgelaufen oder wird noch geprüft. Bitte warten Sie auf den bestätigten Status.');
  updateClock();
 }
 return false;
}


// DATENBANKSTATUS VERARBEITEN

function display(data){

 if(!data || typeof data.status !== 'string'){

  throw new Error('Ungültige Serverantwort.');

 }

 state = data;

 const server = Date.parse(data.server_now);

 if(Number.isFinite(server)){

  offset = server - Date.now();

 }
 renderCustomerPush();
 renderSearchDecision(data);

 // BESTÄTIGT ODER ABGELAUFEN

 if(
  data.status === 'confirmed' ||
  data.status === 'timeout'
 ){

  active = false;

  stop();

  const ok = data.status === 'confirmed';
  clearCheckoutIntent();

  $('doneTitle').textContent =

   ok

    ? 'Demo-Auftrag erfolgreich bestätigt'

    : (!legacy&&data.search_closed!==true) ? 'Suche wird beendet' : 'Suche beendet';

  $('doneTitle').className =

   ok ? 'success' : '';

  $('doneText').textContent =

   ok

    ? 'Der Demo-Auftrag wurde bestätigt. Es ist kein echter Vertrag entstanden und es wurde kein Geld abgebucht.'

    : (!legacy&&data.search_closed!==true)
      ? 'Die Suchzeit ist abgelaufen. Der endgültige Abschluss wird vom Server geprüft.'
      : 'Es wurde kein Angebot bestätigt. Es wird keine Vermittlungsgebühr berechnet.';

  $('donePartner').replaceChildren();

  if(ok){

   const o = currentOffers()
    .find(x => x.status === 'selected')

    || currentOffers()[0];

   if(o){

    $('donePartner').append(
     offerCard(o)
    );

   }else if(legacy){

    $('donePartner').append(

     el(

      'p',

      (data.partner_name || 'Partnerbetrieb')

      +

      (
       data.partner_phone
        ? ' · Telefon: '+data.partner_phone
        : ''
      )

     )

    );

   }

  }

  show('done');
  if(ok) beginCompletion();
  else {
   stopCompletion();
   $('completionCard').hidden = true;
   returnAfterClosedSearch(data);
  }

  return;

 }


 // ÄLTERE ANFRAGEN UNTERSTÜTZEN

 if(legacy && data.status === 'accepted'){

  $('selectedOffer').replaceChildren(

   el('h2',data.partner_name || 'Partnerbetrieb'),

   el(
    'p',
    'Vermittlungsgebühr: ' +
    money.format(Number(data.fee)||49)
   ),

   el(
    'p',
    'Ältere Anfrage: keine hinterlegten Preisangebote.'
   )

  );


  $('back').hidden = true;
  clearCheckoutIntent();
  renderCheckoutControls();

  $('confirmTime').textContent = '';

  show('found');

  return;

 }


 // SAMMELPHASE

 if(data.status !== 'pending'){

  throw new Error(
   'Unbekannter Auftragsstatus: ' + data.status
  );

 }

 active = true;
 $('offerBar').hidden = legacy;

 $('searchTitle').textContent =

  legacy ? 'Wir suchen einen passenden Partner' : 'Wir sammeln Angebote';

 $('searchText').textContent =

  legacy ? 'Ältere Anfrage wird weitergeführt.'
   : 'Vergleichen Sie eintreffende Angebote und wählen Sie innerhalb der 30-minütigen Suchzeit Ihren Handwerker. Danach endet die Suche automatisch.';

 renderOffers();

 updateClock();

 if(!clock){

  clock = setInterval(updateClock,1000);

 }

 if(
  selected &&
  !currentOffers().some(o => o.id === selected)
 ){

  selected = null;
  clearCheckoutIntent();

  show('waiting');

  message('Dieses Angebot ist nicht mehr verfügbar.');

  return;

 }

 if(!selected){

  show('waiting');

 }

}


// SUPABASE FUNKTION AUFRUFEN

async function rpc(name,args){

 const {data,error} = await client.rpc(name,args);

 if(error){

  throw error;

 }

 return data;

}


// AUTOMATISCHE AKTUALISIERUNG

function schedule(){
 if(cancelRunning)return;

 clearTimeout(poll);

 if(active){

  poll = setTimeout(checkStatus,2500);

 }else if(watchingSearchClosure()){
  // Kompatibilität: Ein noch nicht endgültig geschlossener Altstatus
  // wird weiter geprüft, ohne eine Verlängerung anzubieten.
  const remaining=Date.parse(state.close_deadline)-(Date.now()+offset);
  poll=setTimeout(checkStatus,remaining>0?Math.max(1000,remaining):5000);
 }

}


async function checkStatus(){

 if((!active && !watchingSearchClosure()) || !token){

  return;

 }

 if(busy){

  schedule();

  return;

 }

 const generation=statusGeneration;checkingStatus=true;
 busy = true;

 try{

  const data = await rpc(

   legacy

    ? 'nd24_customer_status'

    : 'nd24_customer_offers_status',

   {
    p_token:token
   }

  );

  if(generation!==statusGeneration)return;
  message();

  display(data);

 }catch(e){
  if(generation!==statusGeneration)return;

  if(

   e.code === 'P0001' &&

   e.message === 'Anfrage nicht gefunden' &&

   !state &&

   !legacy

  ){

   active = false;

   stop();

   show('formPanel');

   message(
    'Noch keine gespeicherte Anfrage gefunden. Bitte senden Sie das Formular erneut.'
   );

  }else{

   message(
    'Status momentan nicht verfügbar. Wir versuchen es erneut: ' +
    e.message
   );

  }

 }finally{
  if(generation!==statusGeneration)return;
  checkingStatus=false;

  busy = false;
  renderSearchDecision(state);

  schedule();

 }

}


// KUNDENANFRAGE ERSTELLEN

// ND24: lokale Plausibilitätsprüfung. Keine Aussage über Echtheit,
// Erreichbarkeit oder Übereinstimmung von Straße, Hausnummer und PLZ.
function nd24NormalizePhone(value){
 let v=String(value??'').replace(/[\u00a0\u202f]/g,' ').trim();
 if(v.length<1||v.length>40||!/^[+0-9 ()/ .-]+$/.test(v))return null;
 v=v.replace(/^(\+49|0049)[ .-]*\(0\)/,'+49').replace(/[ ()/.-]/g,'');
 if(v.startsWith('00'))v='+'+v.slice(2);
 else if(v.startsWith('0'))v='+49'+v.slice(1);
 if(!/^\+[1-9][0-9]{6,14}$/.test(v)||v.startsWith('+49')&&!/^\+49[1-9][0-9]{4,12}$/.test(v))return null;
 return v;
}
function nd24AddressError(address,postcode){
 const a=String(address??'').replace(/[\u00a0\u202f]/g,' ').trim(), z=String(postcode??'').trim();
 if(!/^[0-9]{5}$/.test(z)||z==='00000')return 'Bitte eine fünfstellige deutsche PLZ eingeben.';
 if(a.length<3||a.length>250||/[\u0000-\u001f\u007f-\u009f]/.test(a)||
    !/\p{L}.*[0-9]+[ ]*[A-Za-z]?(?:[ ]*[-/–][ ]*[0-9]+[ ]*[A-Za-z]?)?$/u.test(a))
   return 'Bitte Straße und Hausnummer vollständig eingeben.';
 return '';
}


// Adressprüfung nur beim bewussten Absenden, nie bei Tastatureingaben.
const addressReviewStatuses = new Set(['needs_review','not_found','provider_unavailable','quota_or_rate_limit']);
let addressProof = null;
let addressRevision = 0;
const requestFields = ['name','email','phone','address','plz','trade','problem'];
function requestSnapshot(){
 const values = {};
 for(const id of requestFields) values[id] = $(id).value;
 return {values,agb:$('agbAccepted').checked,privacy:$('privacyAcknowledged').checked,
  accountUser:accountUserId,accountEpoch,addressRevision};
}
function sameRequest(snapshot){
 return requestFields.every(id=>$(id).value===snapshot.values[id]) &&
  $('agbAccepted').checked===snapshot.agb && $('privacyAcknowledged').checked===snapshot.privacy &&
  snapshot.addressRevision===addressRevision && accountAvailable() &&
  (!accountMode || (accountEpoch===snapshot.accountEpoch && accountUserId===snapshot.accountUser));
}
// The asynchronous provider response often arrives after tapping Submit at
// the bottom of the mobile form. Focus the notice above the address fields,
// not the checkbox below. Scroll again after rendering when necessary.
let addressNoticeVersion=0;
function revealAddressNotice(){
 const status=$('addressCheckStatus');
 const revision=addressNoticeVersion;
 const current=()=>revision===addressNoticeVersion&&!status.hidden&&!$('formPanel').hidden;
 if(!current())return;
 status.focus({preventScroll:true});
 const jump=()=>{
  if(!current())return;
  status.scrollIntoView?.({block:'start',inline:'nearest',behavior:'auto'});
 };
 jump();
 // Wait until the updated message and the final submit-button state are laid out.
 window.requestAnimationFrame?.(()=>{
  if(!current())return;
  jump();
  // Safari can reposition the visual viewport as its keyboard closes.
  // Correct the scroll only if the notice is still the target and is outside view.
  setTimeout(()=>{
   if(!current()||!status.getBoundingClientRect||
      (document.activeElement&&document.activeElement!==status&&document.activeElement!==document.body))return;
   const box=status.getBoundingClientRect();
   const top=window.visualViewport?.offsetTop||0;
   const height=window.visualViewport?.height||window.innerHeight;
   if(!height||!(box.top<top||box.top>=top+height||box.bottom>top+height))return;
   jump();
   if(window.scrollTo&&Number.isFinite(window.scrollY)){
    const after=status.getBoundingClientRect();
    if(after.top<top||after.top>top+height-60){
     window.scrollTo({top:Math.max(0,window.scrollY+after.top-top-18),behavior:'auto'});
    }
   }
  },180);
 });
}
function addressStatus(text='',kind=''){
 const status=$('addressCheckStatus');
 ++addressNoticeVersion;
 status.textContent=text;
 status.dataset.state=kind;
 status.hidden=!text;
 for(const id of ['address','plz']){
  if(kind==='mismatch')$(id).setAttribute('data-address-review','true');
  else $(id).removeAttribute('data-address-review');
 }
 if(kind==='error'||kind==='mismatch')revealAddressNotice();
}
function resetAddressProof(){
 ++addressRevision;
 addressProof=null;
 $('addressConfirmed').checked=false;
 $('addressConfirmChoice').hidden=true;
 addressStatus();
}
function sameAddressProof(proof,args,status){
 return !!proof && proof.token===args.p_token && proof.address===args.p_adresse &&
  proof.postcode===args.p_plz && proof.status===status && proof.revision===addressRevision;
}
function showAddressReview(args,status){
 addressProof={token:args.p_token,address:args.p_adresse,postcode:args.p_plz,status,revision:addressRevision};
 $('addressConfirmed').checked=false;
 $('addressConfirmChoice').hidden=false;
 const unavailable=status==='provider_unavailable'||status==='quota_or_rate_limit';
 addressStatus(unavailable
  ? 'Adressprüfung vorübergehend nicht verfügbar. Bitte prüfen und bestätigen Sie die Adresse unter den Eingabefeldern. Anschließend erneut absenden.'
  : 'Adresse nicht eindeutig gefunden. Bitte prüfen Sie Straße, Hausnummer und PLZ. Korrigieren Sie die Angaben oder bestätigen Sie die Adresse unter den Eingabefeldern, falls sie richtig ist.',unavailable?'review':'mismatch');
 if(unavailable)revealAddressNotice();
}
async function requestAddressCheck(args){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),25000);
 try{
  const response=await fetch(SUPABASE_URL+'/functions/v1/nd24-validate-address',{
   method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY},
   body:JSON.stringify({token:args.p_token,adresse:args.p_adresse,plz:args.p_plz}),
   cache:'no-store',credentials:'omit',signal:controller.signal
  });
  const result=await response.json();
  if(response.status===409 && result?.status==='already_used')return {alreadyUsed:true};
  if(!response.ok){
   if(response.status===429 || result?.status==='rate_limited')throw Object.assign(new Error('Das Adressprüfkontingent ist momentan ausgeschöpft. Bitte später erneut versuchen.'),{addressNoticeKind:'review'});
   if(result?.status==='in_progress')throw Object.assign(new Error('Die Adressprüfung läuft bereits. Bitte kurz warten und erneut absenden.'),{addressNoticeKind:'review'});
   if(result?.status==='invalid_input')throw Object.assign(new Error('Bitte prüfen Sie Straße, Hausnummer und PLZ auf unzulässige Zeichen oder fehlende Angaben.'),{addressNoticeKind:'mismatch'});
   throw Object.assign(new Error('Die Adressprüfung ist zurzeit nicht verfügbar. Bitte erneut versuchen.'),{addressNoticeKind:'review'});
  }
  if(result?.status==='matched' && result.matched===true && result.plz===args.p_plz &&
   result.country==='DE')return result;
  if(addressReviewStatuses.has(result?.status) && result.matched===false)return result;
  throw new Error('Die Antwort der Adressprüfung war unvollständig. Bitte erneut versuchen.');
 }finally{clearTimeout(timeout);}
}
async function ensureRequestAddress(args,snapshot){
 const prior=addressProof;
 const wasConfirmed=$('addressConfirmed').checked;
 addressStatus('Einsatzadresse wird geprüft …','checking');
 let result;
 try{result=await requestAddressCheck(args);}
 catch(e){
  if(sameRequest(snapshot)){
   const kind=e?.addressNoticeKind==='mismatch'?'mismatch':'review';
   // Netzwerk-/Anbieterfehler sind keine Aussage zur Richtigkeit der Adresse.
   addressStatus(e?.name==='AbortError'?'Die Adressprüfung hat zu lange gedauert. Bitte erneut versuchen.':
    (e?.addressNoticeKind&&typeof e.message==='string'?e.message:'Die Adressprüfung ist zurzeit nicht verfügbar. Bitte erneut versuchen.'),kind);
   if(kind==='review')revealAddressNotice();
  }
  return false;
 }
 if(!sameRequest(snapshot)){
  addressStatus('Die Angaben wurden während der Prüfung geändert. Bitte erneut absenden.','review');
  return false;
 }
 if(result.alreadyUsed){
  // Der frühere Schreibaufruf kann trotz Netzwerkfehler erfolgreich gewesen sein.
  // Nur einen bereits gespeicherten Zugriff wiederherstellen, nie einen neuen Auftrag anlegen.
  if(sessionStorage.getItem(STORAGE)===args.p_token){
   active=true;
   state=null;
   show('waiting');
  }else{
   resetAddressProof();
   token=null;
   addressStatus('Der Anfragezugang wurde bereits verwendet. Bitte erneut absenden, um einen neuen Zugang zu erzeugen.','error');
  }
  return false;
 }
 if(result.status==='matched'){
  addressProof={token:args.p_token,address:args.p_adresse,postcode:args.p_plz,status:'matched',revision:addressRevision};
  $('addressConfirmed').checked=false;
  $('addressConfirmChoice').hidden=true;
  const place=typeof result.ort==='string' && result.ort ? ' · '+result.ort : '';
  addressStatus('✓ Einsatzadresse abgeglichen: '+args.p_adresse+', '+args.p_plz+place,'matched');
  return true;
 }
 if(!wasConfirmed || !$('addressConfirmed').checked ||
   !sameAddressProof(prior,args,result.status)){
  showAddressReview(args,result.status);
  return false;
 }
 try{
  const ok=await rpc('nd24_confirm_customer_address',{
   p_token:args.p_token,p_adresse:args.p_adresse,p_plz:args.p_plz
  });
  if(!sameRequest(snapshot) || !$('addressConfirmed').checked){
   addressStatus('Die Angaben wurden geändert. Bitte erneut absenden.','review');
   return false;
  }
  if(ok!==true){
   showAddressReview(args,result.status);
   addressStatus('Der Prüfnachweis ist nicht mehr gültig. Bitte bestätigen und erneut absenden.','error');
   return false;
  }
  addressStatus('Adresse selbst bestätigt · nicht automatisch verifiziert','review');
  return true;
 }catch{
  addressStatus('Die Bestätigung konnte nicht gespeichert werden. Bitte erneut versuchen.','error');
  return false;
 }
}

// Native Browser-Bubbles werden für dieses Formular durch örtliche,
// zugängliche Fehlermeldungen ersetzt. Servervalidierung bleibt unverändert.
const formFieldOrder=['trade','problem','address','plz','name','phone','email','agbAccepted','privacyAcknowledged'];
function requestFieldError(id){
 const field=$(id);
 const value=String(field.value??'').trim();
 switch(id){
  case 'trade':
   return ['Elektriker','Sanitär','Heizung','Schlüsseldienst','Schreiner','Sonstiges'].includes(value)?'':'Bitte wählen Sie ein Gewerk aus.';
  case 'problem':
   return value.length>=1&&value.length<=3000?'':'Bitte beschreiben Sie Ihr Anliegen (maximal 3000 Zeichen).';
  case 'address':
   return nd24AddressError(value,'80331');
  case 'plz':
   return /^[0-9]{5}$/.test(value)&&value!=='00000'?'':'Bitte geben Sie eine gültige fünfstellige PLZ ein.';
  case 'name':
   return value.length>=1&&value.length<=120?'':(accountMode?'Bitte ergänzen Sie Ihren Namen im Kundenkonto.':'Bitte geben Sie Vor- und Nachnamen ein.');
  case 'phone':
   if(nd24NormalizePhone(field.value))return '';
   if(accountMode)return 'Die Telefonnummer im Kundenprofil ist ungültig. Bitte korrigieren Sie sie im Kundenkonto.';
   return value?'Bitte geben Sie eine Telefonnummer mit gültigem Format und Vorwahl ein, z. B. 089 99998 000 oder +49 89 99998 000.':'Bitte geben Sie Ihre Telefonnummer mit Vorwahl ein.';
  case 'email':
   return value.length<=254&&/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(value)&&!field.validity?.typeMismatch
    ?'':(accountMode?'Bitte prüfen Sie Ihre E-Mail-Adresse im Kundenkonto.':'Bitte geben Sie eine gültige E-Mail-Adresse ein.');
  case 'agbAccepted':
   return field.checked?'':'Bitte akzeptieren Sie die Demo-AGB.';
  case 'privacyAcknowledged':
   return field.checked?'':'Bitte bestätigen Sie die Kenntnisnahme der Datenschutzhinweise.';
  default:return '';
 }
}
function requestFieldTarget(id){return $(id==='trade'?'tradeChoices':id);}
function setRequestFieldError(id,text=''){
 const target=requestFieldTarget(id);
 const error=$(id+'Error');
 error.textContent=text;
 error.hidden=!text;
 if(text)target.setAttribute('aria-invalid','true');
 else target.removeAttribute('aria-invalid');
}
function revealRequestField(id){
 const target=requestFieldTarget(id);
 const group=target.closest?.('.field, .check, .trade-choices')||target;
 target.focus({preventScroll:true});
 group.scrollIntoView?.({block:'center',inline:'nearest'});
}
function refreshRequestError(id){
 // Beim Eingeben nur bestehende Fehler aktualisieren, nicht neue Fehler provozieren.
 if(!$(id+'Error').hidden)setRequestFieldError(id,requestFieldError(id));
}
function requestFormFeedback(text='',reveal=true){
 const feedback=$('requestFormFeedback');
 feedback.textContent=text;
 feedback.hidden=!text;
 if(text&&reveal){
  feedback.focus({preventScroll:true});
  feedback.scrollIntoView?.({block:'center',inline:'nearest'});
 }
}
function clearRequestErrors(){
 for(const id of formFieldOrder)setRequestFieldError(id);
 requestFormFeedback();
}
function validateRequestFields(){
 let first=null;
 for(const id of formFieldOrder){
  const text=requestFieldError(id);
  setRequestFieldError(id,text);
  if(text&&first===null)first=id;
 }
 if(first!==null)revealRequestField(first);
 return first===null;
}
function showRequestCreationError(error){
 const text=String(error?.message??'');
 let field=null;
 if(/Telefonnummer/i.test(text))field='phone';
 else if(/fünfstellige.*PLZ|Postleitzahl/i.test(text))field='plz';
 else if(/Straße und Hausnummer/i.test(text))field='address';
 else if(/Vor- und Nachnamen/i.test(text))field='name';
 else if(/gültige E-Mail-Adresse/i.test(text))field='email';
 else if(/gültiges Gewerk/i.test(text))field='trade';
 else if(/fiktives Problem/i.test(text))field='problem';
 if(field){
  setRequestFieldError(field,requestFieldError(field)||
   (field==='phone'?'Die Telefonnummer konnte nicht akzeptiert werden. Bitte prüfen Sie das Format und die Vorwahl.':'Diese Angabe konnte nicht akzeptiert werden. Bitte prüfen Sie sie.'));
  revealRequestField(field);
  return;
 }
 if(/Einsatzadresse zuerst abgleichen/i.test(text)){
  resetAddressProof();
  addressStatus('Der Adressnachweis ist nicht mehr gültig. Bitte senden Sie das Formular erneut ab.','error');
  return;
 }
 requestFormFeedback(/Rechtstexte wurden aktualisiert/i.test(text)
  ?'Die Rechtstexte wurden aktualisiert. Bitte laden Sie die Seite neu.'
  :'Anfrage konnte nicht bestätigt werden. Bitte erneut versuchen.');
}

async function submitRequest(e){

 e.preventDefault();

 if(busy || active){
  return;
 }
 message();
 requestFormFeedback();
 if(!accountAvailable()){
  requestFormFeedback('Bitte melden Sie sich im Kundenkonto an oder wählen Sie den Gastzugang.');
  return;
 }

 if(!validateRequestFields())return;
 const normalizedPhone=nd24NormalizePhone($('phone').value);

 const snapshot=requestSnapshot();
 busy = true;

 $('submitRequest').disabled = true;
 $('submitRequest').textContent = 'Adresse wird geprüft …';

 message();

 try{

  if(accountMode){
   const before = accountUserId;
   const checked = await verifiedAccount();
   if(!accountReady || before !== accountUserId || before !== checked.userId){
    accountUnavailable('Bitte erneut über das Kundenkonto anmelden.');
    requestFormFeedback('Bitte melden Sie sich erneut über das Kundenkonto an.');
    return;
   }
   const actual = checked.data;
   if(actual.email !== customerProfile.email ||
      actual.profile.kunde_name !== customerProfile.profile.kunde_name ||
      actual.profile.kunde_telefon !== customerProfile.profile.kunde_telefon){
    applyAccountContact(actual,false);
    $('agbAccepted').checked = false;
    $('privacyAcknowledged').checked = false;
    requestFormFeedback('Ihre Kontaktdaten wurden aktualisiert. Bitte prüfen und erneut bestätigen.',false);
    if(validateRequestFields())requestFormFeedback('Ihre Kontaktdaten wurden aktualisiert. Bitte prüfen und erneut bestätigen.');
    return;
   }
  }

  if(!sameRequest(snapshot)){
   requestFormFeedback('Die Angaben wurden geändert. Bitte prüfen und erneut absenden.');
   return;
  }
  if(!token){
   token = crypto.randomUUID();
  }

  const args = {
   p_token:token,
   p_adresse:$('address').value.trim(),
   p_plz:$('plz').value.trim(),
   p_gewerk:$('trade').value,
   p_beschreibung:$('problem').value.trim(),
   p_agb_version:AGB_VERSION,
   p_datenschutz_version:PRIVACY_VERSION,
   p_agb_accepted:$('agbAccepted').checked,
   p_datenschutz_acknowledged:$('privacyAcknowledged').checked
  };
  if(!await ensureRequestAddress(args,snapshot))return;
  if(!sameRequest(snapshot)){
   addressStatus('Die Angaben wurden geändert. Bitte erneut absenden.','review');
   return;
  }
  // Den geheimen Zugang erst unmittelbar vor dem Anlage-RPC speichern.
  // Nach einem Abbruch der reinen Adressprüfung gibt es keinen Auftrag zum Wiederherstellen.
  sessionStorage.setItem(STORAGE,token);
  $('submitRequest').textContent = 'Anfrage wird gesendet …';

  if(accountMode){
   // Kontaktdaten bestimmt der Server aus dem verifizierten Konto.
   const {error} = await accountClient.rpc('nd24_create_account_customer_job',args);
   if(error) throw error;
  }else{
   await rpc('nd24_create_customer_job_v4',{
    ...args,
    p_name:$('name').value.trim(),
    p_email:$('email').value.trim(),
    p_telefon:normalizedPhone
   });
  }

  active = true;

  state = null;

  show('waiting');

 }catch(e){

  showRequestCreationError(e);

 }finally{

  busy = false;

  $('submitRequest').textContent = 'Kostenlose Demo-Anfrage absenden';
  $('submitRequest').disabled = !accountAvailable();

  if(active){

   checkStatus();

  }

 }

}


// ANGEBOT AUSWÄHLEN

function chooseOffer(id){
 if(cancelRunning||!requireOpenSearch())return;

 if(!active){

  return;

 }

 const o = currentOffers()
  .find(x => x.id === id);

 if(!o || o.status!=='offered' || !calc(o)){

  return;

 }

 clearCheckoutIntent();
 selected = id;

 updateClock();

 $('selectedOffer').replaceChildren(
  offerCard(o)
 );

 $('back').hidden = false;

 message();

 show('found');
 renderCheckoutControls();
 // Direct transition; only show the review fallback if navigation fails.
 goCheckoutAccount();

}


// ANGEBOTSAKTION

async function action(name,args){

 if(busy){

  message(
   'Bitte einen Moment warten und erneut versuchen.'
  );

  return;

 }

 busy = true;

 clearTimeout(poll);


 message();

 try{

  const data = await rpc(name,args);

  display(data);

 }catch(e){

  message(

   'Aktion konnte nicht bestätigt werden: ' +

   e.message

  );

 }finally{

  busy = false;
  renderSearchDecision(state);

  schedule();

 }

}


// ANGEBOT ABLEHNEN

function rejectOffer(id){
 if(cancelRunning||!requireOpenSearch())return;

 if(

  !active ||

  legacy ||

  !currentOffers().some(o => o.id === id)

 ){

  return;

 }

 if(

  !window.confirm(

   'Dieses Angebot ablehnen? Sie können anschließend weitere Angebote abwarten.'

  )

 ){

  return;

 }

 action(

  'nd24_reject_customer_offer',

  {

   p_token:token,

   p_offer_id:id

  }

 );

}


// NEUE ANFRAGE STARTEN

function newRequest(){

 if(active || busy){
  return;
 }
 if(accountMode && !legacy && state?.status === 'confirmed' && completionLinked !== true
    && !window.confirm('Dieser Auftrag ist in diesem Tab möglicherweise noch nicht mit einem Kundenkonto verknüpft. Bei einer neuen Anfrage verlieren Sie den bisherigen Gastzugang. Möchten Sie trotzdem eine neue Anfrage starten?')){
  return;
 }

 try{

  if(!accountMode) archiveCurrentRequests();
  else sessionStorage.removeItem(legacy ? OLD_STORAGE : STORAGE);

 }catch(e){

  message(

   'Der bisherige Anfragezugang konnte nicht sicher gespeichert oder gewechselt werden.'

  );

  return;

 }

 stop();
 stopCompletion();
 completionLinked = null;
 $('completionCard').hidden = true;

 clearCheckoutIntent();
 token = null;
 legacy = false;
 state = null;
 selected = null;
 offset = 0;
 expiryCheckRequested=false;
 customerPushMessage = "";
 customerPushChecked = null;
 customerPushEnabled = null;
 renderCustomerPush();
 renderSearchDecision(null);

 $('requestForm').reset();
 resetAddressProof();
 clearRequestErrors();
 if(accountMode && accountReady && customerProfile) applyAccountContact(customerProfile,true);
 $('submitRequest').disabled = !accountAvailable();
 $('agbAccepted').checked = false;
 $('privacyAcknowledged').checked = false;


 message();

 show('formPanel');
 renderPreviousRequests();

}


// SUPABASE INITIALISIEREN

try{

 try{window.localStorage.removeItem('nd24-customer-auth-v1')}catch{}
 if(!window.supabase){

  throw new Error(

   'Supabase konnte nicht geladen werden.'

  );

 }

 client = window.supabase.createClient(

  SUPABASE_URL,

  SUPABASE_KEY,

  {

   auth:{

    storageKey:'nd24-customer-auth',

    persistSession:false,

    autoRefreshToken:false,

    detectSessionInUrl:false

   }

  }

 );

 $('requestForm').addEventListener(

  'submit',

  submitRequest

 );
 // Erst nach registriertem Submit-Handler die native Bubble-Validierung deaktivieren.
 $('requestForm').noValidate=true;
 clearRequestErrors();
 for(const id of formFieldOrder.filter(key=>key!=='trade')){
  $(id).addEventListener('input',()=>refreshRequestError(id));
  $(id).addEventListener('change',()=>refreshRequestError(id));
 }
 for(const id of ['address','plz']){
  $(id).addEventListener('input',resetAddressProof);
  $(id).addEventListener('change',()=> {
   if(addressProof && (addressProof.address!==$('address').value.trim() ||
      addressProof.postcode!==$('plz').value.trim()))resetAddressProof();
  });
 }

 $('sort').addEventListener(

  'change',

  renderOffers

 );

 $('checkoutConnect').addEventListener('click',goCheckoutAccount);

 $('back').addEventListener(

  'click',

  () => {

   if(cancelRunning)return;
   selected = null;
   clearCheckoutIntent();
   show('waiting');

  }

 );

 $('newRequest').addEventListener(

  'click',

  newRequest

 );


 $('customerPushEnable').addEventListener('click',enableCustomerPush);
 $('customerPushDisable').addEventListener('click',disableCustomerPush);
 for(const id of ['cancelList','cancelReview'])$(id).addEventListener('click',()=>cancelOpenRequest(id));

 // Bestehende Anfrage wiederherstellen oder explizit neu starten.
 restoreOrStart().catch(e=>{
  message('Der Anfragezugang konnte nicht geladen werden. Bitte laden Sie die Seite erneut.');
  $('submitRequest').disabled = true;
 });

}catch(e){

 message(e.message);

 $('submitRequest').disabled = true;

}

