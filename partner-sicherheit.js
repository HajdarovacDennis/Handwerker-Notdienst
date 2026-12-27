

(() => {

'use strict';

const SUPABASE_URL =
'https://hrrerupphqqtmcnhazud.supabase.co';

const SUPABASE_KEY =
'sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';

if(!window.supabase){

 document.getElementById('notice').textContent =
 'Die Supabase-Bibliothek konnte nicht geladen werden. Bitte lade die Seite erneut.';

 document.getElementById('notice').className =
 'status error';

 return;

}

// Den Rücksetzlink vor der SDK-Initialisierung erkennen: Das SDK entfernt
// die URL-Fragmente nach erfolgreicher Authentifizierung.
const initialAuthUrl = new URL(window.location.href || (window.location.origin + window.location.pathname));
const initialAuthFragment = new URL('https://localhost/?'+initialAuthUrl.hash.slice(1)).searchParams;
const initialRecoveryType = initialAuthFragment.get('type') === 'recovery';
let recoveryMode = initialAuthUrl.searchParams.get('reset') === '1' || initialRecoveryType;
const initialRecoveryError = recoveryMode && (
 initialAuthFragment.has('error') || initialAuthFragment.has('error_code') ||
 initialAuthUrl.searchParams.has('error') || initialAuthUrl.searchParams.has('error_code')
);
// Eine Wiederherstellung benutzt ausschließlich eine flüchtige Sitzung.
// Die normale Partner-/Verwaltungsanmeldung wird nicht überschrieben.
let sessionClosed=false;
function closeRevokedSession(){
 if(sessionClosed||recoveryMode)return;
 sessionClosed=true;
 currentUser=null;
 partner=null;
 document.body.hidden=true;
 try{
  stopJobsRefresh();
  clearAssignedJobs();
  resetOffers();
  resetPasskeyPanel();
 }finally{
  document.body.replaceChildren();
  window.location.replace('./index.html');
 }
}
async function checkedPartnerFetch(input,init){
 const raw=typeof input==='string'?input:input?.url||String(input);
 const url=new URL(raw,window.location.href);
 const api=url.origin===SUPABASE_URL && url.pathname.startsWith('/rest/v1/');
 const user=currentUser;
 const response=await window.fetch(input,init);
 if(api&&response.status===403&&user&&currentUser===user&&!recoveryMode){
  const payload=await response.clone().json().catch(()=>null);
  if(currentUser===user&&payload?.code==='PT403'&&payload.message==='ND24_SESSION_REVOKED'){
   closeRevokedSession();
  }
 }
 return response;
}

const client = recoveryMode
 ? window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
    auth:{storageKey:'nd24-partner-recovery-v1',persistSession:false,
      autoRefreshToken:false,detectSessionInUrl:true,flowType:'implicit'}
   })
 : window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
    global:{fetch:checkedPartnerFetch},
    // Keine dauerhafte Ablage der Partner-Sitzung, auch nicht im sessionStorage.
    auth:{experimental:{passkey:true},storageKey:'nd24-partner-memory-v1',persistSession:false,
      autoRefreshToken:true,detectSessionInUrl:true}
   });
let recoveryEventSeen=false;
let recoveryUserId=null;
let recoveryReady=false;
let recoveryComplete=false;
let recoveryChecking=false;
let recoveryBusy=false;
let resetRequestBusy=false;
let lastResetRequestAt=0;

const $ = id => document.getElementById(id);

let currentUser=null;
let partner=null;
let jobsTimer=null;
let authBusy=false;
let accountDeleteBusy=false;
let accountStateUncertain=false;

let postcodes=[];
let postcodeReady=false;
let postcodeBusy=false;
let postcodeGeneration=0;

let jobsBusy=false;
let historyGeneration=0;
let historyFlight=null;

let workspaceTab='orders';
let archiveOrders=[];
let archiveReady=false;
let archiveError='';
let archiveSignature='';
let archiveRenderKey='';
let archiveDayLimit=7;

const archiveDayStates=new Map();

const archiveTimeZone='Europe/Berlin';

const archiveDateKeyFormat=new Intl.DateTimeFormat(
 'en-CA',
 {
  timeZone:archiveTimeZone,
  year:'numeric',
  month:'2-digit',
  day:'2-digit'
 }
);

const archiveDayFormat=new Intl.DateTimeFormat(
 'de-DE',
 {
  timeZone:archiveTimeZone,
  weekday:'long',
  day:'2-digit',
  month:'long',
  year:'numeric'
 }
);

const busyActions=new Map();

const priceFields=[
 ['priceTravel','anfahrt'],
 ['priceSurcharge','notdienstzuschlag'],
 ['priceHourly','arbeitspreis'],
 ['priceMaterial','materialpauschale'],
 ['priceVat','mwst']
];

const priceMoney=new Intl.NumberFormat(
 'de-DE',
 {
  style:'currency',
  currency:'EUR'
 }
);

let priceGeneration=0;
let pricesReady=false;
let pricesBusy=false;
let pricesSaved=null;

let offerGeneration=0;

let offerJobsCache=[];
let offerJobError='';
let offerListReady=false;
let offerSignature='';
let sentSignature='';

const offerDrafts=new Map();
const clockDrafts=new Map();
const arrivalByJob=new Map();
const arrivalLabels=new Map();
const berlinClock=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function offerArrival(o){
 const n=Number(o.ankunft_minuten);
 if(!o.created_at||!Number.isInteger(n)||n<1||n>1440)return '';
 const d=new Date(new Date(o.created_at).getTime()+60000*n);
 if(!Number.isFinite(d.getTime()))return '';
 return d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})+' · '+berlinClock.format(d)+' Uhr';
}
function syncArrivalLabels(){
 for(const [id,el] of arrivalLabels){
  const time=arrivalByJob.get(id);
  el.hidden=!time;el.style.display=time?'block':'none';
  el.textContent=time?'Geplante Ankunft · '+time:'';
 }
}
const offerSubmits=new Map();


// MELDUNGEN

function message(text,type=''){

 $('notice').textContent=text;

 $('notice').hidden=!text;

 $('notice').className=
 'status'+(type?' '+type:'');

}


// EINSTELLUNGSBEREICHE

let openSettings=null;

function setSettingsPanel(name){

 openSettings=name;

 for(const [key,panelId,buttonId] of [

  ['postcodes','postcodePanel','postcodeToggle'],

  ['prices','pricePanel','priceToggle']

 ]){

  const opened=name===key;

  $(panelId).hidden=!opened;

  $(buttonId).setAttribute(
   'aria-expanded',
   String(opened)
  );

 }

}

function toggleSettingsPanel(name){

 if(
  !currentUser||
  !partner||
  accountDeleteBusy||
  accountStateUncertain||
  partner.status==='deleted'
 )return;

 setSettingsPanel(
  openSettings===name?null:name
 );

}

$('postcodeToggle').addEventListener(
 'click',
 ()=>toggleSettingsPanel('postcodes')
);

$('priceToggle').addEventListener(
 'click',
 ()=>toggleSettingsPanel('prices')
);

$('postcodeClose').addEventListener('click',()=>{

 setSettingsPanel(null);

 $('postcodeToggle').focus();

});

$('priceClose').addEventListener('click',()=>{

 setSettingsPanel(null);

 $('priceToggle').focus();

});

function updatePostcodeSummary(){

 $('postcodeSummary').textContent=

 postcodeReady

 ?(postcodes.length+1)+' PLZ im Einsatzgebiet'

 :postcodeBusy

 ?'Wird geladen …'

 :'Einsatzgebiete ansehen';

}

function updatePriceSummary(){

 const draft=readPrices();

 const changed=pricesReady&&priceFields.some(
  ([id,key])=>

  pricesSaved

  ?draft?.[key]!==pricesSaved[key]

  :$(id).value!==''
 );

 $('priceSummary').textContent=

 pricesBusy?'Wird verarbeitet …'

 :!pricesReady?'Konditionen ansehen'

 :changed?'Ungespeicherte Änderungen'

 :pricesSaved?'Konditionen hinterlegt'

 :'Konditionen noch nicht hinterlegt';

}


// AUFTRAGSREITER

function selectWorkspaceTab(name,focus=false){

 workspaceTab=name==='archive'?'archive':'orders';

 const historyOpen=workspaceTab==='archive';

 $('ordersTab').setAttribute(
  'aria-selected',
  String(!historyOpen)
 );

 $('archiveTab').setAttribute(
  'aria-selected',
  String(historyOpen)
 );

 $('ordersTab').tabIndex=historyOpen?-1:0;

 $('archiveTab').tabIndex=historyOpen?0:-1;

 $('ordersPanel').hidden=historyOpen;

 $('archivePanel').hidden=!historyOpen;

 if(historyOpen){

  setSettingsPanel(null);

  renderDailyArchive();
  if(board.active&&!board.flight&&!board.next)void refreshAllJobs();

 }

 if(focus){

  $(historyOpen?'archiveTab':'ordersTab').focus();

 }

}

function canOpenWorkspace(){

 return !!currentUser&&!!partner&&
 !accountDeleteBusy&&!accountStateUncertain&&
 partner.status!=='deleted';

}

for(const [id,name] of [

 ['ordersTab','orders'],

 ['archiveTab','archive']

]){

 $(id).addEventListener('click',()=>{

  if(canOpenWorkspace())selectWorkspaceTab(name);

 });

 $(id).addEventListener('keydown',e=>{

  if(!canOpenWorkspace())return;

  if(
   ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)
  ){

   e.preventDefault();

   const target=

   e.key==='Home'?'orders':

   e.key==='End'?'archive':

   name==='orders'?'archive':'orders';

   selectWorkspaceTab(target,true);

  }

 });

}


// DATUMSBERECHNUNG FÜR TAGESHISTORIE

function archiveDateKey(value){

 if(value==null||value==='')return '';

 const date=new Date(value);

 if(Number.isNaN(date.getTime()))return '';

 const parts=Object.fromEntries(

  archiveDateKeyFormat.formatToParts(date)
  .map(p=>[p.type,p.value])

 );

 return parts.year+'-'+parts.month+'-'+parts.day;

}

function archiveDateTitle(key,today){

 if(!key)return 'Abschlussdatum unbekannt';

 const label=archiveDayFormat.format(

  new Date(key+'T12:00:00Z')

 );

 return key===today?'Heute · '+label:label;

}


// TAGESHISTORIE ZURÜCKSETZEN

function resetDailyArchive(){

 archiveOrders=[];

 archiveReady=false;

 archiveError='';

 archiveSignature='';

 archiveRenderKey='';

 archiveDayLimit=7;

 archiveDayStates.clear();

 $('archiveDate').value='';

 $('archiveInfo').textContent='';

 $('historyCount').textContent='';

 $('historyCount').hidden=true;

 $('archiveClearDate').hidden=true;

 $('archiveMore').hidden=true;

 $('completedHistory').replaceChildren();

 if(workspaceTab==='archive')renderDailyArchive();

}


// ABGESCHLOSSENE AUFTRÄGE ÜBERNEHMEN

function setDailyArchive(orders,error=''){

 archiveOrders=[...orders].sort((a,b)=>{

  const at=Date.parse(a.abgeschlossen_am||'')||0;

  const bt=Date.parse(b.abgeschlossen_am||'')||0;

  return bt-at||
  String(a.id).localeCompare(String(b.id));

 });

 archiveSignature=JSON.stringify(archiveOrders);

 archiveReady=!error;

 archiveError=error;

 $('historyCount').textContent=
 String(archiveOrders.length);

 $('historyCount').hidden=!archiveReady;

 if(workspaceTab==='archive')renderDailyArchive();

}


// TAGESHISTORIE ANZEIGEN

function renderDailyArchive(){

 if(workspaceTab!=='archive')return;

 const today=archiveDateKey(new Date());

 $('archiveDate').max=today;

 const selected=$('archiveDate').value;

 const renderKey=JSON.stringify([

  archiveSignature,

  archiveReady,

  archiveError,

  selected,

  today,

  archiveDayLimit

 ]);

 if(renderKey===archiveRenderKey)return;

 archiveRenderKey=renderKey;

 $('archiveClearDate').hidden=!selected;

 $('archiveMore').hidden=true;

 $('archiveInfo').textContent='';

 if(archiveError){

  historyEmpty(
   archiveError,
   'completedHistory'
  );

  return;

 }

 if(!archiveReady){

  historyEmpty(
   'Abgeschlossene Aufträge werden geladen.',
   'completedHistory'
  );

  return;

 }

 const grouped=new Map();

 for(const order of archiveOrders){

  const key=archiveDateKey(order.abgeschlossen_am);

  if(!grouped.has(key))grouped.set(key,[]);

  grouped.get(key).push(order);

 }

 const allDays=[...grouped.keys()].sort(
  (a,b)=>b.localeCompare(a)
 );

 const days=

 selected

 ?allDays.filter(key=>key===selected)

 :allDays;

 const shown=days.slice(0,archiveDayLimit);

 const total=

 selected

 ?(grouped.get(selected)?.length||0)

 :archiveOrders.length;

 $('archiveInfo').textContent=

 total===1

 ?'1 abgeschlossener Auftrag'

 :total+' abgeschlossene Aufträge';

 if(!days.length){

  historyEmpty(

   selected

   ?'An diesem Tag wurden keine Aufträge abgeschlossen.'

   :'Noch keine abgeschlossenen Aufträge.',

   'completedHistory'

  );

  return;

 }

 const fragment=document.createDocumentFragment();

 for(const key of shown){

  const orders=grouped.get(key);

  const group=document.createElement('section');

  group.className='archive-day';

  const button=document.createElement('button');

  button.type='button';

  button.className='archive-day-toggle';

  const content=document.createElement('span');

  const title=document.createElement('strong');

  title.textContent=archiveDateTitle(key,today);

  const count=document.createElement('small');

  count.textContent=

  orders.length===1

  ?'1 Auftrag'

  :orders.length+' Aufträge';

  content.append(title,count);

  button.append(content);

  const body=document.createElement('div');

  body.className='archive-day-body';

  body.id='archive-day-'+(key||'unknown');

  button.setAttribute('aria-controls',body.id);

  let opened=

  archiveDayStates.has(key)

  ?archiveDayStates.get(key)

  :key===today||!!selected;

  const applyOpen=()=>{

   button.setAttribute(
    'aria-expanded',
    String(opened)
   );

   body.hidden=!opened;

   if(opened){

    body.replaceChildren(
     ...orders.map(buildAssignedCard)
    );

   }else{

    body.replaceChildren();

   }

  };

  button.addEventListener('click',()=>{

   opened=!opened;

   archiveDayStates.set(key,opened);

   applyOpen();

  });

  applyOpen();

  group.append(button,body);

  fragment.append(group);

 }

 $('completedHistory').replaceChildren(fragment);

 $('archiveMore').hidden=
 !!selected||shown.length>=days.length;

}


// DATUMSSUCHE

$('archiveDate').addEventListener('change',()=>{

 const selected=$('archiveDate').value;

 if(selected)archiveDayStates.set(selected,true);

 archiveDayLimit=7;

 renderDailyArchive();

});

$('archiveClearDate').addEventListener('click',()=>{

 $('archiveDate').value='';

 archiveDayLimit=7;

 renderDailyArchive();

 $('archiveDate').focus();

});

$('archiveMore').addEventListener('click',()=>{

 archiveDayLimit+=7;

 renderDailyArchive();

});


// ANSICHTEN

function showView(view){

 $('pageHeading').hidden=view==='dashboard';

 if(view!=='dashboard'){

  selectWorkspaceTab('orders');

  setSettingsPanel(null);

  $('accountDeleteMessage').hidden=true;

  resetPostcodes();

  clearAssignedJobs();

  resetOffers();

  resetPrices();

 }

 $('authView').classList.toggle(
  'hidden',view!=='auth'
 );
 $('resetRequestView').classList.toggle('hidden',view!=='resetRequest');
 $('recoveryView').classList.toggle('hidden',view!=='recovery');

 $('profileView').classList.toggle(
  'hidden',view!=='profile'
 );

 $('dashboardView').classList.toggle(
  'hidden',view!=='dashboard'
 );

}


function esc(value){

 return String(value??'').replace(/[&<>"']/g,c=>({

  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&#39;'

 }[c]));

}


// Nur lesende Dashboard-Aufrufe. Schreibvorgänge werden nie wiederholt.
// Technische Meldungen getrennt von Geschäftsvorgängen behandeln.
function rememberReports(m){
 try{sessionStorage.setItem(m.key,JSON.stringify({id:m.id,queue:m.queue}));}catch{}
}
function monitorCycle(b,result){
 try{
  if(board!==b||!currentUser||partner?.status!=='approved'||!window.crypto?.randomUUID)return;
  const now=Date.now();
  if(!b.metrics){
   const key='nd24-monitor-v1-'+partner.id;
   let saved;
   try{saved=JSON.parse(sessionStorage.getItem(key));}catch{}
   b.metrics={key,id:saved?.id||crypto.randomUUID(),queue:Array.isArray(saved?.queue)?saved.queue.slice(-96):[],
    calls:0,failures:0,ms:0,last:0,state:'',next:0,sending:false};
  }
  const m=b.metrics;
  const rows=Object.values(result);
  const errors=rows.filter(x=>x.failed);
  m.calls+=rows.length;m.failures+=errors.length;
  m.ms+=rows.reduce((n,x)=>n+x.elapsed,0);
  const state=b.failures>=3?'open':b.failures?'degraded':'ok';
  const recovered=state==='ok'&&m.state&&m.state!=='ok';
  if(state!==m.state||now-m.last>=300000||m.calls>=4500){
   const reason=errors[0]?.reason||'none';
   m.queue.push({p_dashboard_id:m.id,p_report_id:crypto.randomUUID(),
    p_observed_at:new Date(now).toISOString(),p_state:recovered?'recovered':state,
    p_calls:m.calls,p_failures:m.failures,p_duration_ms:m.ms,p_reason:reason});
   m.queue=m.queue.slice(-96);
   m.state=state;m.last=now;m.calls=m.failures=m.ms=0;
   rememberReports(m);
  }
  if(m.queue.length&&!m.sending&&now>=m.next&&navigator.onLine!==false&&
     !errors.some(x=>x.auth)&&(!errors.length||errors.length<rows.length)){
   void sendReports(b,m);
  }
 }catch{console.warn('Monitoring vorübergehend nicht verfügbar.');}
}
async function sendReports(b,m){
 m.sending=true;
 try{
  for(let i=0;i<5&&board===b&&m.queue.length;i++){
   const item=m.queue[0];
   const age=Date.now()-Date.parse(item.p_observed_at);
   if(!Number.isFinite(age)||age>=86340000||age< -120000){
    m.queue.shift();rememberReports(m);continue;
   }
   const controller=new AbortController();
   m.controller=controller;
   const timer=setTimeout(()=>controller.abort(),8000);
   try{
    const reply=await client.rpc('nd24_monitor_report',item).abortSignal(controller.signal);
    if(board!==b)return;
    if(reply.error||reply.data!==true){
     if(['22023','22P02','23514','23502'].includes(reply.error?.code)){
      m.queue.shift();rememberReports(m);continue;
     }
     throw Error();
    }
    if(m.queue[0]===item)m.queue.shift();
    rememberReports(m);
   }finally{clearTimeout(timer);m.controller=null;}
  }
  if(m.queue.length)m.next=Date.now()+65000;
 }catch{
  m.next=Date.now()+65000+Math.random()*15000;
  if(board===b)console.warn('Monitoring wird später erneut übertragen.');
 }finally{m.sending=false;}
}

let board=newBoard();
function newBoard(){
 return {ticks:0,pending:false,assigned:false,legacy:false,flight:null,again:false,failures:0,probe:null,next:0,stale:new Set(),notes:new Map(),active:false};
}
function stopJobsRefresh(){
 board.controls?.destroy();
 board.metrics?.controller?.abort();
 clearTimeout(jobsTimer);
 jobsTimer=null;
 for(const note of board.notes.values())note.remove();
 board=newBoard();
 // Keine Aufträge eines vorherigen Benutzers anzeigen.
 $('jobs')?.replaceChildren();
}
function boardNotice(b,id,text){
 let el=b.notes.get(id);
 if(!text){if(el)el.hidden=true;return;}
 if(!el){
  el=document.createElement('p');
  el.setAttribute('role','status');
  el.style.cssText='padding:12px;border-radius:10px;background:#fff3d6;color:#714100;font-size:15px';
  $(id).before(el);
  b.notes.set(id,el);
 }
 el.hidden=false;
 el.textContent=text;
}
function staleAction(id){
 if(!board.stale.has(id))return false;
 board.notes.get(id)?.scrollIntoView?.({block:'center'});
 return true;
}
async function boardRead(name){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const {data,error,status}=await client.rpc(name).abortSignal(controller.signal);
  if(error||!Array.isArray(data)){
   console.warn('Dashboard',name,status,error?.code);
   return {failed:true,auth:status===401||status===403,reason:controller.signal.aborted?"timeout":status===401||status===403?"auth":status===429?"rate_limit":status>=500?"server":!status?"network":"other"};
  }
  return {data};
 }catch{
  console.warn('Dashboard-Abruf fehlgeschlagen',name);
  return {failed:true,reason:controller.signal.aborted?'timeout':'network'};
 }finally{clearTimeout(timeout);}
}
function scheduleBoard(b,first=false){
 if(board!==b||!b.active)return;
 clearTimeout(jobsTimer);
 // Hintergrund und nicht verfügbare Betriebe benötigen weniger Abrufe.
 const slow=document.hidden||(!partner?.online&&!b.pending&&!b.assigned);
 const interval=slow?55000+Math.random()*10000:
  !partner?.online&&!b.pending?27000+Math.random()*6000:
  first?5000+Math.random()*10000:9000+Math.random()*2000;
 const wait=b.next?Math.max(1,b.next-Date.now()):interval;
 jobsTimer=setTimeout(()=>{
  if(board!==b)return;
  if(!currentUser||!partner||accountDeleteBusy||accountStateUncertain||partner.status==='deleted'){
   b.next=Date.now()+10000;scheduleBoard(b);return;
  }
  void refreshAllJobs(false);
 },Math.ceil(wait));
}
// Auftragsdaten aktualisieren, ohne die ganze Seite neu zu laden.
function mountBoardRefresh(b){
 const root=$('dashboardView');
 if(!root||b.controls)return;
 const row=document.createElement('div');
 row.style.cssText='display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:14px 0';
 const button=document.createElement('button');
 button.type='button';
 button.className='btn secondary';
 button.style.cssText='width:auto;min-height:44px;padding:10px 16px';
 button.textContent='↻ Aufträge aktualisieren';
 const status=document.createElement('span');
 status.style.cssText='font-size:14px;color:#475467';
 status.setAttribute('role','status');
 row.append(button,status);
 $('businessSummary').before(row);
 let drag=null,last=0;
 const ready=()=>board===b&&b.active&&currentUser&&partner&&partner.status!=='deleted'&&
  !root.classList.contains('hidden')&&!accountDeleteBusy&&!accountStateUncertain;
 const time=ms=>new Date(ms).toLocaleTimeString('de-DE');
 function pause(){
  status.textContent='Abrufe pausiert bis '+time(b.next)+' Uhr.';
 }
 async function refresh(){
  if(!ready()||button.disabled)return;
  if(b.next>Date.now()){pause();return;}
  // Mehrfachgesten behalten die letzte erfolgreiche Uhrzeit.
  if(last&&Date.now()-last<4000)return;
  button.disabled=true;
  status.textContent='Aufträge werden geladen …';
  try{
   if(b.flight)await b.flight;
   if(!ready())return;
   if(b.next>Date.now()){pause();return;}
   if(b.flight){status.textContent='Aktualisierung läuft bereits.';return;}
   last=Date.now();
   await refreshAllJobs(true);
   if(!ready())return;
   if(b.next>Date.now())pause();
   else if(b.flight)status.textContent='Aktualisierung läuft …';
   else status.textContent='Aufträge aktualisiert um '+time(Date.now())+' Uhr.';
  }finally{button.disabled=false;}
 }
 button.addEventListener('click',refresh);
 const top=()=>Math.max(window.scrollY||0,document.scrollingElement?.scrollTop||0,root.scrollTop||0)<=1;
 function cancel(){
  if(drag?.pulled)status.textContent=drag.previous;
  drag=null;
 }
 function start(e){
  cancel();
  if(!ready()||button.disabled||e.touches.length!==1||!top()||
   e.target.closest?.('input,textarea,select,button,label,a,summary,[contenteditable],dialog'))return;
  const t=e.touches[0];
  if(t.clientX<24||t.clientX>window.innerWidth-24)return;
  drag={x:t.clientX,y:t.clientY,previous:status.textContent};
 }
 function move(e){
  if(!drag)return;
  if(e.touches.length!==1||!ready()||!top()){cancel();return;}
  const t=e.touches[0],dy=t.clientY-drag.y,dx=Math.abs(t.clientX-drag.x);
  if(dy<0||dx>Math.max(10,dy*0.7)){cancel();return;}
  if(dy<=0)return;
  if(e.cancelable)e.preventDefault();
  drag.pulled=true;
  drag.armed=dy>=80;
  if(last&&Date.now()-last<4000&&b.next<=Date.now()){
   status.textContent=drag.previous;
   return;
  }
  status.textContent=drag.armed?'Loslassen zum Aktualisieren':'Zum Aktualisieren weiterziehen';
 }
 function end(e){
  const go=drag?.armed&&e.touches.length===0&&top();
  cancel();
  if(go){
   if(e.cancelable)e.preventDefault();
   void refresh();
  }
 }
 const listeners={touchstart:start,touchmove:move,touchend:end,touchcancel:cancel};
 for(const [name,fn] of Object.entries(listeners))root.addEventListener(name,fn,{passive:name!=='touchmove'&&name!=='touchend'});
 b.controls={
  sync(){
   if(b.next>Date.now())pause();
   else if(!button.disabled&&status.textContent.startsWith('Abrufe pausiert'))status.textContent='';
   else if(!button.disabled&&status.textContent.startsWith('Aktualisierung läuft'))status.textContent='';
  },
  destroy(){
   for(const [name,fn] of Object.entries(listeners))root.removeEventListener(name,fn);
   row.remove();
  }
 };
}
function startJobsRefresh(){
 board.active=true;
 mountBoardRefresh(board);
 board.controls?.sync();
 scheduleBoard(board,true);
}
// Bei Rückkehr einmal mit kleinem Zeitversatz neu synchronisieren.
document.addEventListener?.('visibilitychange',()=>{
 const b=board;
 if(!b.active||b.flight||b.next)return;
 if(document.hidden){scheduleBoard(b);return;}
 clearTimeout(jobsTimer);
 jobsTimer=setTimeout(()=>{
  if(b===board&&b.active&&!b.flight&&!b.next)void refreshAllJobs();
 },250+Math.random()*1750);
});
async function refreshAllJobs(full=true){
 const b=board;
 if(!currentUser||!partner||accountDeleteBusy||accountStateUncertain||partner.status==='deleted')return;
 if(b.flight){b.again=true;return b.flight;}
 if(b.next>Date.now()){scheduleBoard(b);return;}
 clearTimeout(jobsTimer);
 b.flight=readDashboard(b,full||!!b.failures||!!b.next).catch(()=>{
  console.warn('Dashboard konnte nicht aktualisiert werden.');
  if(board===b)b.next=Date.now()+15000;
 }).finally(()=>{
  b.flight=null;
  if(board!==b)return;
  b.controls?.sync();
  const again=b.again;
  b.again=false;
  if(again&&b.next<=Date.now())void refreshAllJobs();
  else scheduleBoard(b);
 });
 return b.flight;
}
async function readDashboard(b,full){
 const owner=partner,uid=currentUser.id,online=owner.online;
 const approved=owner.status==='approved';
 const valid=()=>board===b&&partner===owner&&currentUser?.id===uid&&
  !b.again&&owner.online===online&&!accountDeleteBusy&&!accountStateUncertain;
 const names={history:'nd24_get_partner_jobs_v2',jobs:'get_matching_jobs',
  offerJobs:'nd24_get_offer_jobs',offerSent:'nd24_get_my_offers'};
 // Manuelle Änderungen und Wiederanläufe holen den vollständigen Stand.
 // Im Normalbetrieb ist ein Takt ca. 10 Sekunden plus Laufzeit.
 const tick=full?0:(b.ticks+1)%6;
 const all=full||document.hidden||tick===0;
 const keys=[];
 if(approved&&(all||(!online&&!b.pending)||tick%(b.assigned?3:6)===0))keys.push('history');
 if(approved&&online){
  if(all||b.legacy||tick%3===0)keys.push('jobs');
  keys.push('offerJobs');
 }
 if(all||b.pending||!online||!approved)keys.push('offerSent');
 const result={};
 const read=async k=>{
  const started=performance.now();
  result[k]=await boardRead(names[k]);
  result[k].elapsed=Math.min(120000,Math.max(0,Math.round(performance.now()-started)));
 };
 // Nach Öffnung nur einen Testabruf erlauben.
 if(b.failures>=3){
  const key=keys.includes(b.probe)?b.probe:keys[0];
  await read(key);
  if(!valid())return;
  if(result[key].failed){markFailures(b,[key],result,true);return;}
 }
 await Promise.all(keys.filter(k=>!result[k]).map(read));
 if(!valid())return;
 // Eine neue Auswahl darf nicht bis zur nächsten Historienabfrage warten.
 const sent=result.offerSent?.data;
 if(sent&&!result.history&&approved&&sent.some(o=>o.status==='selected'&&o.job_id&&!arrivalByJob.has(o.job_id))){
  keys.push('history');
  await read('history');
  if(!valid())return;
 }
 const bad=keys.filter(k=>result[k].failed);
 if(bad.some(k=>result[k].auth)){
  clearAssignedJobs();
  resetOffers();
  $('jobs').replaceChildren();
  markFailures(b,Object.keys(names),result,false);
  b.probe=bad[0];
  return;
 }
 b.ticks=tick;
 if(sent)b.pending=sent.some(o=>o.status==='offered'&&
  (!Number.isFinite(Date.parse(o.expires_at))||Date.parse(o.expires_at)>Date.now()));
 if(result.history?.data)b.assigned=result.history.data.some(o=>o.bearbeitungsstatus!=='completed');
 if(result.jobs?.data)b.legacy=result.jobs.data.length>0;
 if(!online||!approved)b.legacy=false;
 if(!online||!approved||result.jobs?.data)await renderJobs(result.jobs||{data:[]});
 if(!valid())return;
 if(!approved||result.history?.data)await renderAssignedJobs(result.history||{data:[]});
 if(!valid())return;
 await renderOfferArea(online&&approved?result.offerJobs:{data:[]},result.offerSent);
 if(!valid())return;
 markFailures(b,bad,result,false);
}
function markFailures(b,bad,result,probeFailed){
 b.failures=bad.length?b.failures+1:0;
 b.probe=bad[0];
 monitorCycle(b,result);
 const n=b.failures;
 const wait=n===0?0:n===1?15000+Math.random()*3000:n===2?30000+Math.random()*5000:
  Math.min(270000,60000*2**Math.min(3,n-3))+Math.random()*30000;
 b.next=wait?Date.now()+Math.ceil(wait):0;
 for(const id of ['jobs','history','offerJobs','offerSent']){
  if(n<3&&!bad.includes(id)&&!probeFailed){
   b.stale.delete(id);boardNotice(b,id,'');continue;
  }
  if(n<3&&!bad.includes(id)&&!b.stale.has(id))continue;
  b.stale.add(id);
  const text=result[id]?.auth?'Zugriff fehlgeschlagen. Bitte Anmeldung prüfen. ':
   'Daten eventuell veraltet. ';
  boardNotice(b,id,text+(n>=3?'Abrufe pausiert. ':'')+'Nächster Versuch gegen '+
   new Date(b.next).toLocaleTimeString('de-DE')+' Uhr.');
 }

}


// EINSATZGEBIETE

function postcodeMessage(text,type=''){

 const e=$('postcodeMessage');

 e.textContent=text;

 e.className='status'+(type?' '+type:'');

 e.hidden=!text;

}

function postcodeEditable(){

 return !!currentUser&&!!partner&&
 !accountDeleteBusy&&!accountStateUncertain&&
 ['pending','approved'].includes(partner.status);

}

function postcodeContext(){

 const generation=postcodeGeneration;

 const userId=currentUser?.id;

 const partnerId=partner?.id;

 return ()=>generation===postcodeGeneration&&
 !!userId&&!!partnerId&&
 currentUser?.id===userId&&partner?.id===partnerId;

}

function readPostcodeResponse(data){

 if(
  !Array.isArray(data)||
  data.some(v=>typeof v!=='string'||!/^\d{5}$/.test(v))
 ){

  throw new Error(
   'Die PLZ-Liste konnte nicht bestätigt werden.'
  );

 }

 return [...new Set(data)]
 .filter(plz=>plz!==partner?.plz)
 .sort();

}

function renderPostcodes(){

 updatePostcodeSummary();

 $('mainPostcode').textContent=partner?.plz||'–';

 const editable=postcodeEditable();

 const locked=
 !editable||!postcodeReady||postcodeBusy;

 $('postcodeInput').disabled=locked;

 $('postcodeAddBtn').disabled=locked;

 const list=$('postcodeList');

 list.replaceChildren();

 if(!postcodeReady)return;

 if(!postcodes.length){

  const note=document.createElement('span');

  note.className='muted';

  note.textContent=
  'Noch keine weiteren Einsatzgebiete.';

  list.append(note);

  return;

 }

 for(const plz of postcodes){

  const chip=document.createElement('span');

  chip.className='postcode-chip';

  const label=document.createElement('span');

  label.textContent=plz;

  chip.append(label);

  if(editable){

   const remove=document.createElement('button');

   remove.type='button';

   remove.className='postcode-remove';

   remove.textContent='×';

   remove.ariaLabel='PLZ '+plz+' entfernen';

   remove.title='PLZ '+plz+' entfernen';

   remove.disabled=locked;

   remove.addEventListener(
    'click',
    ()=>removePostcode(plz)
   );

   chip.append(remove);

  }

  list.append(chip);

 }

}

function resetPostcodes(){

 postcodeGeneration++;

 postcodes=[];

 postcodeReady=false;

 postcodeBusy=false;

 $('postcodeInput').value='';

 renderPostcodes();

 postcodeMessage('Einsatzgebiete werden geladen.');

}

async function loadPostcodes(){

 resetPostcodes();

 if(!currentUser||!partner||partner.status==='deleted')return;

 const valid=postcodeContext();

 postcodeBusy=true;

 renderPostcodes();

 try{

  const {data,error}=await client.rpc(
   'nd24_get_partner_postcodes'
  );

  if(!valid())return;

  if(error)throw error;

  postcodes=readPostcodeResponse(data);

  postcodeReady=true;

  postcodeMessage(

   postcodeEditable()

   ?''

   :'Dein Betrieb kann derzeit keine Einsatzgebiete ändern.'

  );

 }catch(e){

  if(valid())postcodeMessage(

   'Einsatzgebiete konnten nicht geladen werden: '+
   (e.message||'Unbekannter Fehler')+
   '. Bitte lade die Seite neu.',

   'error'

  );

 }finally{

  if(valid()){

   postcodeBusy=false;

   renderPostcodes();

  }

 }

}

async function refreshPostcodesAfterError(valid){

 try{

  const {data,error}=await client.rpc(
   'nd24_get_partner_postcodes'
  );

  if(!valid())return false;

  if(error)throw error;

  postcodes=readPostcodeResponse(data);

  postcodeReady=true;

  return true;

 }catch(_){

  if(valid())postcodeReady=false;

  return false;

 }

}

async function addPostcodes(e){

 e.preventDefault();

 if(!postcodeReady||postcodeBusy||!postcodeEditable())return;

 const input=$('postcodeInput');

 const raw=input.value.trim();

 if(!raw){

  postcodeMessage('Bitte gib eine PLZ ein.','error');

  return;

 }

 const entered=raw.split(/[\s,;]+/).filter(Boolean);

 if(
  !entered.length||
  entered.some(plz=>!/^\d{5}$/.test(plz))
 ){

  postcodeMessage(
   'Bitte nur fünfstellige PLZ eingeben, getrennt durch Komma oder Leerzeichen.',
   'error'
  );

  return;

 }

 const requested=[...new Set(entered)];

 const newCodes=requested.filter(

  plz=>plz!==partner.plz&&!postcodes.includes(plz)

 );

 if(!newCodes.length){

  input.value='';

  postcodeMessage(
   'Diese PLZ sind bereits eingetragen oder deine Haupt-PLZ.'
  );

  return;

 }

 if(postcodes.length+newCodes.length>200){

  postcodeMessage(
   'Es sind maximal 200 zusätzliche PLZ möglich.',
   'error'
  );

  return;

 }

 const valid=postcodeContext();

 postcodeBusy=true;

 renderPostcodes();

 let added=0;

 let failed=[];

 let firstError='';

 try{

  for(const plz of newCodes){

   if(!valid()||!postcodeEditable())return;

   postcodeMessage('Speichere PLZ '+plz+' …');

   try{

    const {data,error}=await client.rpc(

     'nd24_partner_postcode_action',

     {
      p_plz:plz,
      p_action:'add'
     }

    );

    if(!valid())return;

    if(error)throw error;

    postcodes=readPostcodeResponse(data);

    if(!postcodes.includes(plz)){

     throw new Error('Speicherung nicht bestätigt.');

    }

    added++;

   }catch(error){

    if(!valid())return;

    failed.push(plz);

    if(!firstError){

     firstError=error.message||'Unbekannter Fehler';

    }

   }

   renderPostcodes();

  }

  if(!valid())return;

  if(failed.length){

   const refreshed=await refreshPostcodesAfterError(valid);

   if(!valid())return;

   if(refreshed){

    failed=failed.filter(
     plz=>!postcodes.includes(plz)
    );

   }

   input.value=failed.join(', ');

   if(!failed.length&&refreshed){

    postcodeMessage(
     'Alle angegebenen PLZ sind jetzt gespeichert.',
     'success'
    );

   }else{

    postcodeMessage(

     added+' PLZ hinzugefügt. Nicht bestätigt: '+
     failed.join(', ')+'. '+
     firstError+
     (refreshed?'':' Bitte lade die Seite neu.'),

     'error'

    );

   }

  }else{

   input.value='';

   postcodeMessage(

    added===1

    ?'PLZ wurde gespeichert.'

    :added+' PLZ wurden gespeichert.',

    'success'

   );

  }

 }finally{

  if(valid()){

   postcodeBusy=false;

   renderPostcodes();

   if(postcodeReady&&postcodeEditable())input.focus();

   if(added||failed.length)await refreshAllJobs();

  }

 }

}

async function removePostcode(plz){

 if(
  !postcodeReady||
  postcodeBusy||
  !postcodeEditable()||
  !postcodes.includes(plz)
 )return;

 const valid=postcodeContext();

 postcodeBusy=true;

 renderPostcodes();

 postcodeMessage('Entferne PLZ '+plz+' …');

 try{

  const {data,error}=await client.rpc(

   'nd24_partner_postcode_action',

   {
    p_plz:plz,
    p_action:'remove'
   }

  );

  if(!valid())return;

  if(error)throw error;

  postcodes=readPostcodeResponse(data);

  if(postcodes.includes(plz)){

   throw new Error('Entfernung nicht bestätigt.');

  }

  postcodeMessage(
   'PLZ '+plz+' wurde entfernt.',
   'success'
  );

 }catch(e){

  if(!valid())return;

  const refreshed=await refreshPostcodesAfterError(valid);

  if(!valid())return;

  if(refreshed&&!postcodes.includes(plz)){

   postcodeMessage(
    'PLZ '+plz+' ist nicht mehr eingetragen.',
    'success'
   );

  }else{

   postcodeMessage(

    'PLZ konnte nicht entfernt werden: '+
    (e.message||'Unbekannter Fehler')+
    (refreshed?'':' Bitte lade die Seite neu.'),

    'error'

   );

  }

 }finally{

  if(valid()){

   postcodeBusy=false;

   renderPostcodes();

   await refreshAllJobs();

  }

 }

}

$('postcodeForm').addEventListener(
 'submit',
 addPostcodes
);


// PREISVORGABEN

function priceMessage(text,type=''){

 $('priceMessage').textContent=text;

 $('priceMessage').className=
 'status'+(type?' '+type:'');

}

function priceEditable(){

 return !!currentUser&&!!partner&&
 !accountDeleteBusy&&!accountStateUncertain&&
 ['approved','pending'].includes(partner.status);

}

function priceControls(){

 const locked=
 !pricesReady||pricesBusy||!priceEditable();

 for(const [id] of priceFields){

  $(id).disabled=locked;

 }

 $('priceSave').disabled=locked;

 updatePriceSummary();

 paintOfferJobs();

}

function resetPrices(){

 priceGeneration++;

 pricesReady=false;

 pricesBusy=false;

 pricesSaved=null;

 for(const [id] of priceFields){

  $(id).value='';

 }

 priceControls();

 renderPriceTotals();

 priceMessage('Preisvorgaben werden geladen.');

}

function readPrices(){

 const v={};

 for(const [id,key] of priceFields){

  const raw=$(id).value.trim();

  if(raw==='')return null;

  const n=Number(raw);

  if(
   !Number.isFinite(n)||
   n<0||
   n>100000||
   Math.abs(n*100-Math.round(n*100))>0.000001
  )return null;

  v[key]=n;

 }

 return [0,7,19].includes(v.mwst)?v:null;

}


function renderPriceTotals(){

 const v=readPrices();

 if(!v){

  for(const id of [

   'priceNet',

   'priceTax',

   'priceGross',

   'priceTotal'

  ]){

   $(id).textContent='–';

  }

  return;

 }

 const net=[

  v.anfahrt,

  v.notdienstzuschlag,

  v.arbeitspreis,

  v.materialpauschale

 ].reduce(
  (a,b)=>a+Math.round(b*100),0
 );

 const tax=Math.round(net*v.mwst/100);

 $('priceNet').textContent=
 priceMoney.format(net/100);

 $('priceTax').textContent=
 priceMoney.format(tax/100);

 $('priceGross').textContent=
 priceMoney.format((net+tax)/100);

 $('priceTotal').textContent=
 priceMoney.format((net+tax+4900)/100);

}

function fillPrices(data){

 for(const [id,key] of priceFields){

  $(id).value=
  data?.[key]==null?'':String(data[key]);

 }

 renderPriceTotals();

 pricesSaved=readPrices();

}

function priceContext(){

 const generation=priceGeneration;

 const userId=currentUser?.id;

 const partnerId=partner?.id;

 return ()=>generation===priceGeneration&&
 !!userId&&!!partnerId&&
 currentUser?.id===userId&&
 partner?.id===partnerId;

}


// PREISE LADEN

async function loadPrices(){

 resetPrices();

 if(!currentUser||!partner)return;

 const valid=priceContext();

 pricesBusy=true;

 priceControls();

 try{

  const {data,error}=await client.rpc(
   'nd24_get_partner_prices'
  );

  if(!valid())return;

  if(error)throw error;

  fillPrices(data);

  pricesReady=true;

  priceMessage(

   !priceEditable()

   ?'Dein Betrieb kann derzeit keine Preise ändern.'

   :pricesSaved

   ?'Deine gespeicherten Preisvorgaben wurden geladen.'

   :'Noch keine Preise hinterlegt. Bitte alle Felder ausfüllen.'

  );

 }catch(e){

  if(valid())priceMessage(

   'Preise konnten nicht geladen werden: '+
   (e.message||'Unbekannter Fehler')+
   '. Bitte Seite neu laden.',

   'error'

  );

 }finally{

  if(valid()){

   pricesBusy=false;

   priceControls();

  }

 }

}


// PREISE SPEICHERN

async function savePrices(event){

 event.preventDefault();

 if(!pricesReady||pricesBusy||!priceEditable())return;

 const v=readPrices();

 if(!v){

  priceMessage(
   'Bitte gültige Preise mit maximal zwei Nachkommastellen und einen MwSt.-Satz eingeben.',
   'error'
  );

  return;

 }

 const valid=priceContext();

 pricesBusy=true;

 priceControls();

 priceMessage('Preisvorgaben werden gespeichert.');

 try{

  const {data,error}=await client.rpc(

   'nd24_save_partner_prices',

   {

    p_anfahrt:v.anfahrt,

    p_notdienstzuschlag:v.notdienstzuschlag,

    p_arbeitspreis:v.arbeitspreis,

    p_materialpauschale:v.materialpauschale,

    p_mwst:v.mwst

   }

  );

  if(!valid())return;

  if(error)throw error;

  if(!data||priceFields.some(([,key])=>data[key]==null)){

   throw new Error(
    'Speicherung konnte nicht bestätigt werden'
   );

  }

  fillPrices(data);

  if(!pricesSaved){

   throw new Error('Ungültige Preisantwort');

  }

  priceMessage(
   'Deine Preisvorgaben wurden gespeichert.',
   'success'
  );

 }catch(e){

  if(valid())priceMessage(

   'Preise konnten nicht gespeichert werden: '+
   (e.message||'Unbekannter Fehler'),

   'error'

  );

 }finally{

  if(valid()){

   pricesBusy=false;

   priceControls();

  }

 }

}

for(const [id] of priceFields){

 const changed=()=>{

  renderPriceTotals();

  if(pricesReady&&!pricesBusy){

   priceMessage('Noch nicht gespeicherte Änderungen.');

   updatePriceSummary();

  }

 };

 $(id).addEventListener('input',changed);

 $(id).addEventListener('change',changed);

}

$('priceForm').addEventListener(
 'submit',
 savePrices
);


// ANGEBOTSVERWALTUNG

function resetOffers(){

 offerGeneration++;

 

 offerJobsCache=[];

 offerJobError='';

 offerListReady=false;

 offerSignature='';

 sentSignature='';

 offerDrafts.clear();
 clockDrafts.clear();arrivalByJob.clear();syncArrivalLabels();

 offerSubmits.clear();

 $('offerJobs').replaceChildren();

 $('offerSent').replaceChildren();

}


function offerContext(){

 const generation=offerGeneration;

 const userId=currentUser?.id;

 const partnerId=partner?.id;

 return ()=>generation===offerGeneration&&
 !!userId&&!!partnerId&&
 currentUser?.id===userId&&
 partner?.id===partnerId;

}


function offerEmpty(id,text){

 const el=document.createElement('div');

 el.className='empty';

 el.textContent=text;

 $(id).replaceChildren(el);

}


// BRUTTOPREIS EINES ANGEBOTS

function grossOffer(v){

 const net=[

  v.anfahrt,

  v.notdienstzuschlag,

  v.arbeitspreis,

  v.materialpauschale

 ].reduce(
  (a,b)=>a+Math.round(Number(b)*100),0
 );

 return (

  net+Math.round(net*Number(v.mwst)/100)

 )/100;

}


function offerDetails(card,v){

 const box=document.createElement('div');

 box.className='order-details';

 detail(
  box,
  'Anfahrt netto',
  priceMoney.format(Number(v.anfahrt))
 );

 detail(
  box,
  'Notdienstzuschlag netto',
  priceMoney.format(Number(v.notdienstzuschlag))
 );

 detail(
  box,
  'Arbeitspreis pro Std. netto',
  priceMoney.format(Number(v.arbeitspreis))
 );

 detail(
  box,
  'Materialpauschale netto',
  priceMoney.format(Number(v.materialpauschale))
 );

 detail(
  box,
  'MwSt.',
  String(v.mwst)+' %'
 );

 detail(
  box,
  'Handwerkerkosten bei 1 Std. brutto',
  priceMoney.format(grossOffer(v))
 );

 card.append(box);

}


function offerHeading(card,j){

 const h=document.createElement('h3');

 h.textContent=

 (j.gewerk||'Notdienst')+

 ' · PLZ '+

 (j.plz||'–');

 card.append(h);

}


// NEUE ANGEBOTSANFRAGEN ANZEIGEN

function paintOfferJobs(){

 if(!currentUser||!partner)return;

 const available=

 partner.status==='approved'&&partner.online;

 const signature=JSON.stringify([

  available,

  offerListReady,

  offerJobError,

  offerJobsCache,

  pricesReady,

  pricesBusy,

  pricesSaved,

  [...offerSubmits.keys()]

 ]);

 if(signature===offerSignature)return;

 offerSignature=signature;

 if(!available){

  offerEmpty(
   'offerJobs',
   'Du bist offline oder noch nicht freigeschaltet.'
  );

  return;

 }

 if(offerJobError){

  offerEmpty('offerJobs',offerJobError);

  return;

 }

 if(!offerListReady){

  offerEmpty(
   'offerJobs',
   'Anfragen werden geladen.'
  );

  return;

 }

 if(!offerJobsCache.length){

  offerEmpty(
   'offerJobs',
   'Aktuell keine passenden Angebotsanfragen.'
  );

  return;

 }

 const fragment=document.createDocumentFragment();

 for(const j of offerJobsCache){

  const card=document.createElement('article');

  card.className='job offer-card';

  offerHeading(card,j);

  detail(card,'Problem',j.beschreibung);

  const deadline=new Date(j.collect_until);

  if(!Number.isNaN(deadline.getTime())){

   detail(
    card,
    'Angebotsabgabe bis',
    deadline.toLocaleString('de-DE')
   );

  }

  if(!pricesReady||!pricesSaved){

   const note=document.createElement('p');

   note.textContent=
   'Bitte zuerst deine Preisvorgaben speichern.';

   card.append(note);

  }else{

   const snapshot={...pricesSaved};

   offerDetails(card,snapshot);

   const form=document.createElement('form');

   const label=document.createElement('label');

   label.className='field';

   label.textContent=
   'Voraussichtliche Ankunft in Minuten ab Angebotsabgabe';

   const input=document.createElement('input');

   input.type='number';

   input.min='1';

   input.max='1440';

   input.step='1';

   input.required=true;

   input.placeholder='z. B. 30';

   input.value=offerDrafts.get(j.id)||'';

   input.disabled=
   pricesBusy||offerSubmits.has(j.id);

   input.addEventListener('input',()=>{

    offerDrafts.set(j.id,input.value);

   });

   label.append(input);

   const box=document.createElement('div');
   box.className='eta-picker';
   form.append(box);
   function element(parent,tag,text,cls){
    const el=document.createElement(tag);el.className=cls||'';el.textContent=text;parent.append(el);return el;
   }
   function action(parent,text,fn){
    const b=element(parent,'button',text);b.type='button';b.disabled=input.disabled;
    b.addEventListener('click',fn);return b;
   }
   element(box,'strong','Wann bist du vor Ort?');
   const modes=element(box,'div','','eta-modes');
   const quick=element(box,'div','','eta-grid');
   const exact=element(box,'div','','eta-exact');
   const nav=element(exact,'div','','eta-nav');
   const slots=element(exact,'div','','eta-grid');
   const custom=element(box,'div','','eta-manual');
   custom.append(label);
   const preview=element(box,'div','','eta-preview');
   preview.setAttribute('role','status');
   const minutes=[15,30,45,60,90,120,180,240,360];
   let target=clockDrafts.get(j.id)||0;
   let mode=target?'clock':input.value&&!minutes.includes(Number(input.value))?'manual':'quick';
   const firstSlot=()=>Math.floor(Date.now()/900000)*900000+900000;
   let start=target?Math.max(firstSlot(),target-3*900000):firstSlot();
   const dayName=t=>archiveDateKey(t)===archiveDateKey(Date.now())?'Heute':'Morgen';
   const caption=t=>dayName(t)+' · '+berlinClock.format(t)+' Uhr';
   const duration=n=>n<60?n+' Min.':Math.floor(n/60)+' Std.'+(n%60?' '+n%60+' Min.':'');
   const readMinutes=()=>mode==='clock'?(target?Math.floor(target/60000)-Math.floor(Date.now()/60000):0):Number(input.value);
   function showTime(){
    const n=readMinutes();
    const valid=Number.isInteger(n)&&n>=1&&n<=1440;
    preview.textContent=valid?'Ankunft ca. '+caption(target||Date.now()+n*60000):
     target?'Zeit abgelaufen. Bitte neu wählen.':'Bitte Ankunft wählen';
    preview.className='eta-preview'+(valid?' eta-ready':'');
   }
   function choose(n,t){
    target=t;
    input.value=n?String(n):'';
    if(t){clockDrafts.set(j.id,t);offerDrafts.delete(j.id);}
    else {clockDrafts.delete(j.id);offerDrafts.set(j.id,input.value);}
    showTime();
   }
   const tabs=['Dauer','Uhrzeit','Minuten'].map((title,i)=>action(modes,title,()=>{
    const next=['quick','clock','manual'][i];
    if(mode===next)return;
    mode=next;start=firstSlot();choose(0,0);draw();
    if(mode==='manual')input.focus();
   }));
   const choices=minutes.map(n=>action(quick,duration(n),()=>{choose(n,0);draw();}));
   const prev=action(nav,'‹',()=>{start=Math.max(firstSlot(),start-9*900000);draw();});
   prev.setAttribute('aria-label','Frühere Uhrzeiten');
   const pageTitle=element(nav,'strong','');
   const next=action(nav,'›',()=>{start+=9*900000;draw();});
   next.setAttribute('aria-label','Spätere Uhrzeiten');
   function draw(){
    tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(mode===['quick','clock','manual'][i])));
    quick.hidden=mode!=='quick';exact.hidden=mode!=='clock';custom.hidden=mode!=='manual';
    input.required=mode==='manual';
    choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(Number(input.value)===minutes[i])));
    if(mode==='clock'){
     const first=firstSlot(),last=first+95*900000;
     start=Math.max(start,first);
     prev.disabled=input.disabled||start===first;next.disabled=input.disabled||start+9*900000>last;
     const end=Math.min(last,start+8*900000);
     const mixed=dayName(start)!==dayName(end);
     pageTitle.textContent=mixed?'Heute / Morgen':dayName(start);
     slots.replaceChildren();
     for(let t=start;t<=end;t+=900000){
      const b=action(slots,berlinClock.format(t),()=>{choose(0,t);draw();});
      if(mixed)element(b,'small',dayName(t));
      b.setAttribute('aria-label',caption(t));b.setAttribute('aria-pressed',String(t===target));
     }
    }
    showTime();
   }
   input.addEventListener('input',showTime);
   draw();
   form.addEventListener('focusin',showTime);
   const refreshTime=()=>{
    if(!box.isConnected)return;
    if(mode==='clock'&&start<firstSlot())draw();else showTime();
    setTimeout(refreshTime,60000-Date.now()%60000+50);
   };
   setTimeout(refreshTime,60000-Date.now()%60000+50);
   const button=document.createElement('button');

   button.type='submit';

   button.className='btn';

   button.textContent=

   offerSubmits.has(j.id)

   ?'Wird gespeichert …'

   :'Angebot übermitteln';

   button.disabled=

   pricesBusy||offerSubmits.has(j.id);

   form.append(button);

   form.addEventListener('submit',e=>{

    e.preventDefault();

    const raw=readMinutes();
    if(!Number.isInteger(raw)||raw<1||raw>1440){
     preview.textContent='Bitte eine Ankunft innerhalb der nächsten 24 Stunden wählen.';
     preview.className='status error';return;
    }
    return submitOffer(
     j,
     raw,
     snapshot
    );

   });

   card.append(form);

  }

  fragment.append(card);

 }

 $('offerJobs').replaceChildren(fragment);

}


// EIGENE ABGEGEBENE ANGEBOTE ANZEIGEN

function paintSentOffers(list){
 arrivalByJob.clear();
 for(const o of list){
  if(o.status==='selected'&&o.job_id)arrivalByJob.set(o.job_id,offerArrival(o));
 }
 syncArrivalLabels();

 // Kalendertag in Deutschland, analog zur Auftragshistorie.
 // Bei jeder Aktualisierung neu berechnen (auch über Mitternacht).
 const today=archiveDateKey(new Date());
 const dailyOffers=list.filter(o=>archiveDateKey(o.created_at)===today);
 const signature=JSON.stringify(dailyOffers);

 if(signature===sentSignature)return;

 sentSignature=signature;

 if(!dailyOffers.length){

  offerEmpty(
   'offerSent',
   'Du hast heute noch keine Angebote abgegeben.'
  );

  return;

 }

 const fragment=document.createDocumentFragment();

 const labels={

  offered:[
   'Wartet auf Kundenentscheidung',
   'order-waiting'
  ],

  selected:[
   'Vom Kunden ausgewählt · Demo-Zahlung',
   'order-confirmed'
  ],

  rejected:[
   'Vom Kunden abgelehnt',
   'order-waiting'
  ],

  released:[
   'Nicht beauftragt · freigegeben',
   'order-waiting'
  ],

  expired:[
   'Angebot abgelaufen',
   'order-waiting'
  ]

 };

 for(const o of dailyOffers){

  const card=document.createElement('article');

  card.className='job offer-card';

  const badge=document.createElement('span');

  const label=labels[o.status]||
  ['Status unbekannt','order-waiting'];

  badge.className='order-badge '+label[1];

  badge.textContent=label[0];

  card.append(badge);

  offerHeading(card,o);
  if(offerArrival(o))detail(card,'Geplante Ankunft',offerArrival(o));

  detail(
   card,
   'Ankunft ab Angebotsabgabe',
   o.ankunft_minuten+' Minuten'
  );

  const created=new Date(o.created_at);

  if(!Number.isNaN(created.getTime())){

   detail(
    card,
    'Abgegeben',
    created.toLocaleString('de-DE',{timeZone:archiveTimeZone})
   );

  }

  offerDetails(card,o);

  fragment.append(card);

 }

 $('offerSent').replaceChildren(fragment);

}


// ANGEBOTE AUS SUPABASE LADEN

async function renderOfferArea(matching,own){
 if(matching&&!matching.failed){
  offerListReady=true;
  offerJobError='';
  offerJobsCache=matching.data;
  paintOfferJobs();
 }
 if(own&&!own.failed)paintSentOffers(own.data);
}

// ANGEBOT VERBINDLICH ÜBERMITTELN

async function submitOffer(job,raw,snapshot){
 if(staleAction('offerJobs'))return;

 if(
  !currentUser||
  !partner||
  partner.status!=='approved'||
  !partner.online||
  !pricesReady||
  !pricesSaved||
  pricesBusy||
  offerSubmits.has(job.id)
 )return;

 const arrival=Number(raw);

 if(
  String(raw).trim()===''||
  !Number.isInteger(arrival)||
  arrival<1||
  arrival>1440
 ){

  message(
   'Bitte eine gültige Ankunftszeit zwischen 1 und 1440 Minuten eingeben.',
   'error'
  );

  return;

 }

 if(priceFields.some(
  ([,key])=>snapshot[key]!==pricesSaved[key]
 )){

  offerSignature='';

  paintOfferJobs();

  message(
   'Bitte prüfe die aktualisierten Preisvorgaben.',
   'error'
  );

  return;

 }

 const valid=offerContext();

 const request={};

 offerSubmits.set(job.id,request);

 if(!clockDrafts.has(job.id))offerDrafts.set(job.id,String(arrival));

 paintOfferJobs();

 try{

  const {data,error}=await client.rpc(

   'nd24_submit_job_offer_checked',

   {

    p_job_id:job.id,

    p_ankunft_minuten:arrival,

    p_expected_prices:snapshot

   }

  );

  if(!valid())return;

  if(error)throw error;

  if(typeof data!=='string'||!data){

   throw new Error(
    'Das Angebot konnte nicht bestätigt werden.'
   );

  }

  offerDrafts.delete(job.id);clockDrafts.delete(job.id);

  offerJobsCache=offerJobsCache.filter(
   j=>j.id!==job.id
  );

  message(
   'Angebot übermittelt. Du wartest jetzt auf die Kundenentscheidung.',
   'success'
  );

 }catch(e){

  if(valid()){

   message(

    'Angebot konnte nicht übermittelt werden: '+

    (e.message||'Unbekannter Fehler'),

    'error'

   );

  }

 }finally{

  if(valid()&&offerSubmits.get(job.id)===request){

   offerSubmits.delete(job.id);

   paintOfferJobs();

   

   await refreshAllJobs();

  }

 }

}


// PARTNERDATEN LADEN

async function loadPartnerOnce(){

 const userId=currentUser?.id;

 if(!userId)return;

 const {data,error}=await client
 .from('partner')
 .select(
  'id,user_id,betrieb_name,email,telefon,gewerk,plz,online,status'
 )
 .eq('user_id',userId)
 .maybeSingle();

 if(error)throw error;

 if(currentUser?.id!==userId)return;

 accountStateUncertain=false;

 partner=data;

 if(!partner){

  showView('profile');

  message(
   'Bitte vervollständige jetzt deine Betriebsdaten.'
  );

  return;

 }

 showView('dashboard');
 resetPasskeyPanel();

 if(

  $('notice').textContent.trim()===

  'Bitte anmelden oder einen Partnerzugang registrieren.'

 ){

  message('');

 }

 $('businessSummary').textContent=

 partner.betrieb_name+

 ' · '+partner.gewerk+

 ' · PLZ '+partner.plz;

 const approved=partner.status==='approved';

 const deleted=partner.status==='deleted';

 $('online').checked=approved&&!!partner.online;

 $('online').disabled=!approved||accountDeleteBusy;

 renderAccountControls();

 if(deleted){

  stopJobsRefresh();

  clearAssignedJobs();

  resetOffers();

  resetPrices();

  resetPostcodes();

  $('approvalText').textContent=
   'Dein Betrieb ist deaktiviert. Falls die Kontolöschung noch nicht abgeschlossen ist, kannst du sie oben bei den Kontoaktionen erneut versuchen.';

  $('approvalText').className='status error';

  return;

 }

 if(approved){

  $('approvalText').textContent=
   'Dein Betrieb ist freigeschaltet.';

  $('approvalText').className='status success';

 }else if(partner.status==='suspended'){

  $('approvalText').textContent=
   'Dein Betrieb ist gesperrt.';

  $('approvalText').className='status error';

 }else{

  $('approvalText').textContent=
   'Dein Betrieb wartet auf die Freischaltung durch Notdienst 24.';

  $('approvalText').className='status';

 }

 await Promise.all([

  loadPostcodes(),

  loadPrices(),

  refreshAllJobs()

 ]);

 if(
  currentUser&&
  partner&&
  partner.status!=='deleted'&&
  !accountDeleteBusy
 ){

  startJobsRefresh();

 }

}


// ANMELDUNG UND SITZUNG

async function enterAuthenticatedArea(user){

 if(recoveryMode||authBusy||accountDeleteBusy)return;

 authBusy=true;

 accountStateUncertain=false;

 selectWorkspaceTab('orders');

 setSettingsPanel(null);

 $('accountDeleteMessage').hidden=true;

 resetPostcodes();

 stopJobsRefresh();

 clearAssignedJobs();

 resetOffers();

 resetPrices();

 currentUser=user||null;
 resetPasskeyPanel();

 if(!currentUser){

  partner=null;

  showView('auth');

  authBusy=false;

  return;

 }

 try{

  await loadPartnerOnce();

 }catch(e){

  showView('auth');

  message(

   'Partnerdaten konnten nicht geladen werden: '+

   (e.message||'Unbekannter Fehler'),

   'error'

  );

 }finally{

  authBusy=false;

 }

}


// BETRIEBSDATEN SPEICHERN

async function saveProfile(){

 if(!currentUser)return;

 const business=$('business').value.trim();

 const phone=$('phone').value.trim();

 const trade=$('trade').value;

 const plz=$('plz').value.trim();

 if(!business||!phone||!/^\d{5}$/.test(plz)){

  message(
   'Bitte Betriebsname, Telefonnummer und eine gültige fünfstellige PLZ eingeben.',
   'error'
  );

  return;

 }

 const button=$('saveProfileBtn');

 button.disabled=true;

 try{

  const {data,error}=await client
   .from('partner')
   .insert({

    user_id:currentUser.id,

    betrieb_name:business,

    email:currentUser.email,

    telefon:phone,

    gewerk:trade,

    plz:plz,

    online:false,

    status:'pending'

   })
   .select(
    'id,user_id,betrieb_name,email,telefon,gewerk,plz,online,status'
   )
   .single();

  if(error)throw error;

  partner=data;

  message(
   'Betriebsdaten gespeichert. Dein Betrieb wartet jetzt auf die Freischaltung.',
   'success'
  );

  await loadPartnerOnce();

 }catch(e){

  message(

   'Speichern fehlgeschlagen: '+

   (e.message||'Unbekannter Fehler'),

   'error'

  );

 }finally{

  button.disabled=false;

 }

}


// AUFTRAGSVERWALTUNG

function clearAssignedJobs(){
 arrivalLabels.clear();

 historyGeneration++;

 historyFlight=null;

 busyActions.clear();

 $('history').replaceChildren();

 resetDailyArchive();

}

function historyEmpty(text,target='history'){

 const el=document.createElement('div');

 el.className='empty';

 el.textContent=text;

 $(target).replaceChildren(el);

}

function detail(parent,label,value){

 const p=document.createElement('p');

 const bold=document.createElement('b');

 bold.textContent=label+': ';

 p.append(

  bold,

  document.createTextNode(

   value==null||value===''

   ?'–'

   :String(value)

  )

 );

 parent.append(p);

}


// AUFTRAGSKARTE ERSTELLEN

function buildAssignedCard(order){

 const card=document.createElement('article');

 card.className='job';

 const confirmed=order.status==='confirmed';

 const progress=

 order.bearbeitungsstatus||'not_started';

 const completed=

 confirmed&&progress==='completed';

 const inProgress=

 confirmed&&progress==='in_progress';

 const badge=document.createElement('span');

 badge.className='order-badge '+(

  completed?'order-completed':

  inProgress?'order-progress':

  confirmed?'order-confirmed':

  'order-waiting'

 );

 badge.textContent=

 completed?'Abgeschlossen · Demo-Zahlung':

 inProgress?'In Bearbeitung · Demo-Zahlung':

 confirmed?'Vom Kunden bestätigt · Demo-Zahlung':

 'Wartet auf Kundenbestätigung';

 card.append(badge);

 const title=document.createElement('h3');

 title.textContent=

 (order.gewerk||'Auftrag')+

 ' · PLZ '+

 (order.plz||'–');

 card.append(title);

 if(confirmed&&!completed&&order.id){
  const eta=document.createElement('p');
  eta.className='order-badge order-confirmed';
  eta.hidden=true;
  arrivalLabels.set(order.id,eta);
  card.append(eta);
  syncArrivalLabels();
 }
 detail(card,'Problem',order.beschreibung);

 const created=new Date(order.created_at);

 if(!Number.isNaN(created.getTime())){

  detail(
   card,
   'Eingegangen',
   created.toLocaleString('de-DE')
  );

 }

 const details=document.createElement('div');

 details.className='order-details';

 if(confirmed){

  detail(details,'Kundenname',order.kunde_name);

  detail(details,'Telefon',order.kunde_telefon);

  detail(details,'E-Mail',order.kunde_email);

  detail(

   details,

   'Einsatzadresse',

   [order.adresse,order.plz]
   .filter(Boolean)
   .join(', ')

  );

 }else{

  const note=document.createElement('p');

  note.textContent=
  'Die Kontaktdaten werden nach der Kundenbestätigung freigegeben.';

  details.append(note);

 }

 card.append(details);

 if(confirmed&&order.bearbeitung_begonnen_am){

  const started=
  new Date(order.bearbeitung_begonnen_am);

  if(!Number.isNaN(started.getTime())){

   detail(
    details,
    'Begonnen',
    started.toLocaleString('de-DE')
   );

  }

 }

 if(completed&&order.abgeschlossen_am){

  const finished=
  new Date(order.abgeschlossen_am);

  if(!Number.isNaN(finished.getTime())){

   detail(

    details,

    'Abgeschlossen',

    finished.toLocaleString(
     'de-DE',
     {timeZone:archiveTimeZone}
    )

   );

  }

 }

 if(

  confirmed&&

  (
   progress==='not_started'||
   progress==='in_progress'
  )

 ){

  const button=document.createElement('button');

  const action=inProgress?'complete':'start';

  button.type='button';

  button.className=

  inProgress?'btn finish':'btn';

  button.textContent=

  inProgress

  ?'Auftrag abschließen'

  :'Auftrag starten';

  button.disabled=busyActions.has(order.id);

  button.addEventListener(

   'click',

   ()=>updateOrder(order,action,button)

  );

  card.append(button);

 }

 return card;

}


// AUFTRÄGE UND HISTORIE LADEN

async function renderAssignedJobs(response){

 if(
  !currentUser||
  !partner||
  partner.status!=='approved'
 ){

  clearAssignedJobs();

  historyEmpty(
   'Deine Aufträge werden nach der Freischaltung angezeigt.'
  );

  setDailyArchive(
   [],
   'Nach Freischaltung verfügbar.'
  );

  return;

 }

 if(historyFlight)return;

 const request={

  generation:historyGeneration,

  userId:currentUser.id,

  partnerId:partner.id

 };

 historyFlight=request;

 const stillCurrent=()=>

 historyFlight===request&&

 request.generation===historyGeneration&&

 currentUser?.id===request.userId&&

 partner?.id===request.partnerId;

 try{

  const {data,error}=response;

  if(!stillCurrent())return;

  if(error)throw error;

  const cards=document.createDocumentFragment();

  arrivalLabels.clear();
  const completedOrders=[];

  let activeCount=0;

  for(const order of (Array.isArray(data)?data:[])){

   if(

    order.status==='confirmed'&&

    order.bearbeitungsstatus==='completed'

   ){

    completedOrders.push(order);

   }else{

    cards.append(buildAssignedCard(order));

    activeCount++;

   }

  }

  if(stillCurrent()){

   if(activeCount){

    $('history').replaceChildren(cards);

   }else{

    historyEmpty(
     'Du hast aktuell keine laufenden Aufträge.'
    );

   }

   setDailyArchive(completedOrders);

  }

 }catch(e){

  if(stillCurrent()){

   historyEmpty(

    'Eigene Aufträge konnten nicht geladen werden: '+

    (e.message||'Unbekannter Fehler')

   );

   setDailyArchive(
    [],
    'Auftragshistorie konnte nicht geladen werden.'
   );

  }

 }finally{

  if(historyFlight===request){

   historyFlight=null;

  }

 }

}


// AUFTRÄGE STARTEN UND ABSCHLIESSEN

async function updateOrder(order,action,button){
 if(staleAction('history'))return;

 if(
  !currentUser||
  !partner||
  partner.status!=='approved'||
  order.status!=='confirmed'||
  busyActions.has(order.id)
 )return;

 if(

  action==='complete'&&

  !confirm('Diesen Auftrag wirklich abschließen?')

 )return;

 const request={

  userId:currentUser.id,

  partnerId:partner.id

 };

 busyActions.set(order.id,request);

 button.disabled=true;

 const stillCurrent=()=>

 busyActions.get(order.id)===request&&

 currentUser?.id===request.userId&&

 partner?.id===request.partnerId;

 try{

  const {data,error}=await client.rpc(

   'nd24_update_partner_job',

   {

    p_job_id:order.id,

    p_action:action

   }

  );

  if(!stillCurrent())return;

  if(error)throw error;

  if(data!==true){

   message(

    'Der Auftrag konnte nicht geändert werden. Der aktuelle Stand wird neu geladen.',

    'error'

   );

  }else{

   message(

    action==='start'

    ?'Der Auftrag ist jetzt in Bearbeitung.'

    :'Der Auftrag wurde abgeschlossen und in die Historie verschoben.',

    'success'

   );

  }

 }catch(e){

  if(stillCurrent()){

   message(

    'Auftragsbearbeitung fehlgeschlagen: '+

    (e.message||'Unbekannter Fehler'),

    'error'

   );

  }

 }finally{

  if(stillCurrent()){

   busyActions.delete(order.id);

   historyGeneration++;

   historyFlight=null;

   await refreshAllJobs();

  }

 }

}


// OFFENE AUFTRÄGE

async function renderJobs(response){

 if(jobsBusy)return;

 jobsBusy=true;

 try{

  if(

   !partner||

   partner.status!=='approved'||

   !partner.online

  ){

   $('jobs').innerHTML=
   '<div class="empty">Du bist offline oder noch nicht freigeschaltet.</div>';

   return;

  }

  const {data,error}=response;

  if(error)throw error;

  if(!data||!data.length){

   $('jobs').innerHTML=
   '<div class="empty">Aktuell keine passenden offenen Anfragen.</div>';

   return;

  }

  $('jobs').innerHTML='';

  data.forEach(job=>{

   const el=document.createElement('article');

   el.className='job';

   const heading=document.createElement('h3');

   heading.textContent=

   (job.gewerk||'Auftrag')+

   ' · '+

   (job.plz||'–');

   el.appendChild(heading);

   detail(el,'Problem',job.beschreibung);

   const created=new Date(job.created_at);

   if(!Number.isNaN(created.getTime())){

    detail(
     el,
     'Eingegangen',
     created.toLocaleString('de-DE')
    );

   }

   const button=document.createElement('button');

   button.className='btn';

   button.type='button';

   button.textContent='Auftrag annehmen';

   el.appendChild(button);

   button.addEventListener('click',()=>{

    acceptJob(job.id,button);

   });

   $('jobs').appendChild(el);

  });

 }catch(e){

  $('jobs').innerHTML=

  '<div class="empty">Fehler beim Laden: '+

  esc(e.message)+'</div>';

 }finally{

  jobsBusy=false;

 }

}

// AUFTRAGSANNAHME

async function acceptJob(jobId,button){
 if(staleAction('jobs'))return;

 if(
  accountDeleteBusy||
  accountStateUncertain||
  partner?.status==='deleted'
 )return;

 button.disabled=true;

 const {data,error}=await client.rpc(

  'accept_job',

  {p_job_id:jobId}

 );

 if(error){

  message(

   'Auftrag konnte nicht angenommen werden: '+

   error.message,

   'error'

  );

  button.disabled=false;

  return;

 }

 if(data===true){

  message(
   'Der Auftrag wurde deinem Betrieb zugeordnet.',
   'success'
  );

 }else{

  message(
   'Dieser Auftrag wurde inzwischen von einem anderen Betrieb angenommen.',
   'error'
  );

 }

 await refreshAllJobs();

}


// ONLINE- UND OFFLINE-FUNKTION

async function setOnline(isOnline){

 if(accountDeleteBusy||accountStateUncertain)return;

 if(!partner||partner.status!=='approved'){

  $('online').checked=false;

  message(
   'Dein Betrieb muss zuerst freigeschaltet werden.',
   'error'
  );

  return;

 }

 const {error}=await client.rpc(

  'set_partner_online',

  {p_online:isOnline}

 );

 if(error){

  $('online').checked=!!partner.online;

  message(

   'Verfügbarkeit konnte nicht geändert werden: '+

   error.message,

   'error'

  );

  return;

 }

 partner.online=isOnline;

 message(

  isOnline

  ?'Du bist jetzt als verfügbar markiert.'

  :'Du bist jetzt offline.',

  'success'

 );

 await refreshAllJobs();

}


// PASSWORTWIEDERHERSTELLUNG
function showResetMessage(id,text,type=''){
 const el=$(id);
 el.textContent=text;
 el.className='status'+(type?' '+type:'');
 el.hidden=!text;
}

$('forgotPasswordBtn').addEventListener('click',()=>{
 if(recoveryMode)return;
 $('resetEmail').value=$('email').value.trim();
 $('password').value='';
 showResetMessage('resetRequestMessage','');
 message('');
 showView('resetRequest');
 $('resetEmail').focus();
});

$('resetBackBtn').addEventListener('click',()=>{
 if(resetRequestBusy)return;
 showView('auth');
 message('Bitte melde dich mit deinem Partnerzugang an.');
 $('email').focus();
});

$('resetRequestForm').addEventListener('submit',async event=>{
 event.preventDefault();
 if(recoveryMode||resetRequestBusy)return;
 const email=$('resetEmail').value.trim();
 if(!email||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)){
  showResetMessage('resetRequestMessage','Bitte gib eine gültige E-Mail-Adresse ein.','error');
  $('resetEmail').focus();
  return;
 }
 if(lastResetRequestAt && Date.now()-lastResetRequestAt<60000){
  showResetMessage('resetRequestMessage','Bitte warte mindestens 60 Sekunden, bevor du einen weiteren Link anforderst.');
  return;
 }
 resetRequestBusy=true;
 $('resetRequestBtn').disabled=true;
 $('resetBackBtn').disabled=true;
 try{
  const {error}=await client.auth.resetPasswordForEmail(email,{
   redirectTo:window.location.origin+window.location.pathname+'?reset=1'
  });
  // Neutrale Rückmeldung, keine Bestätigung, dass ein Konto existiert.
  if(error && (error.status===429 || error.code==='over_email_send_rate_limit' || error.code==='over_request_rate_limit')){
   lastResetRequestAt=Date.now();
   showResetMessage('resetRequestMessage','Bitte warte etwas, bevor du erneut einen Link anforderst.');
  }else if(error && (error.status>=500 || !error.status)){
   showResetMessage('resetRequestMessage','Die Anfrage konnte gerade nicht verarbeitet werden. Bitte versuche es später erneut.','error');
  }else{
   lastResetRequestAt=Date.now();
   showResetMessage('resetRequestMessage','Falls zu dieser E-Mail-Adresse ein Konto besteht, erhältst du einen Rücksetzlink. Prüfe auch deinen Spam-Ordner.','success');
  }
 }catch{
  showResetMessage('resetRequestMessage','Die Anfrage konnte gerade nicht verarbeitet werden. Bitte versuche es später erneut.','error');
 }finally{
  resetRequestBusy=false;
  $('resetRequestBtn').disabled=false;
  $('resetBackBtn').disabled=false;
 }
});

function paintRecoveryForm(ready){
 $('recoveryForm').hidden=!ready;
 $('recoveryPassword').disabled=!ready||recoveryBusy;
 $('recoveryRepeat').disabled=!ready||recoveryBusy;
 $('recoverySaveBtn').disabled=!ready||recoveryBusy;
}

function recoveryInvalid(){
 recoveryReady=false;
 recoveryUserId=null;
 paintRecoveryForm(false);
 showResetMessage('recoveryMessage','Dieser Rücksetzlink ist ungültig oder abgelaufen. Kehre zur Anmeldung zurück und fordere einen neuen Link an.','error');
}

function openRecoveryView(){
 recoveryMode=true;
 stopJobsRefresh();
 currentUser=null;
 resetPasskeyPanel();
 partner=null;
 showView('recovery');
 message('');
}

async function prepareRecovery(session){
 if(!recoveryMode||recoveryComplete||recoveryChecking||recoveryReady)return;
 if(initialRecoveryError||!session?.user?.id||!(initialRecoveryType||recoveryEventSeen)){
  recoveryInvalid();
  return;
 }
 recoveryChecking=true;
 try{
  const {data,error}=await client.auth.getUser();
  if(error||data?.user?.id!==session.user.id){recoveryInvalid();return;}
  recoveryUserId=session.user.id;
  recoveryReady=true;
  paintRecoveryForm(true);
  showResetMessage('recoveryMessage','Rücksetzlink bestätigt. Du kannst jetzt ein neues Passwort festlegen.');
  $('recoveryPassword').focus();
 }catch{recoveryInvalid();}
 finally{recoveryChecking=false;}
}

$('recoveryForm').addEventListener('submit',async event=>{
 event.preventDefault();
 if(!recoveryMode||!recoveryReady||recoveryBusy||recoveryComplete||!recoveryUserId)return;
 const password=$('recoveryPassword').value;
 if(password.length<8){
  showResetMessage('recoveryMessage','Dein Passwort muss mindestens 8 Zeichen haben.','error');
  $('recoveryPassword').focus();return;
 }
 if(password!==$('recoveryRepeat').value){
  showResetMessage('recoveryMessage','Die beiden Passwörter stimmen nicht überein.','error');
  $('recoveryRepeat').focus();return;
 }
 recoveryBusy=true;
 paintRecoveryForm(true);
 try{
  const verified=await client.auth.getUser();
  if(verified.error||verified.data?.user?.id!==recoveryUserId){recoveryInvalid();return;}
  const {error}=await client.auth.updateUser({password});
  if(error){
   if(error.code==='session_not_found'||error.code==='refresh_token_not_found'||error.status===401){recoveryInvalid();return;}
   showResetMessage('recoveryMessage','Das Passwort konnte nicht gespeichert werden. Wähle ein anderes, sicheres Passwort oder fordere einen neuen Rücksetzlink an.','error');return;
  }
  recoveryComplete=true;
  recoveryReady=false;
  recoveryUserId=null;
  $('recoveryPassword').value='';
  $('recoveryRepeat').value='';
  paintRecoveryForm(false);
  // Refresh-Tokens anderer Sitzungen desselben Auth-Kontos widerrufen.
  // Die URL-Sitzung selbst wird nicht dauerhaft auf diesem Gerät gespeichert.
  let logoutFailed=false;
  try{const result=await client.auth.signOut({scope:'global'});logoutFailed=!!result.error;}catch{logoutFailed=true;}
  showResetMessage('recoveryMessage',logoutFailed
   ?'Dein Passwort wurde geändert. Die Abmeldung anderer Sitzungen konnte nicht bestätigt werden. Kehre zur Anmeldung zurück.'
   :'Dein Passwort wurde erfolgreich geändert. Kehre zur Partner-Anmeldung zurück und verwende dein neues Passwort.','success');
 }catch{
  showResetMessage('recoveryMessage','Die Änderung konnte nicht bestätigt werden. Bitte überprüfe dein neues Passwort bei der Anmeldung oder fordere einen neuen Link an.','error');
 }finally{
  recoveryBusy=false;
  paintRecoveryForm(recoveryReady&&!recoveryComplete);
 }
});


// Passkey-Test nur auf der konfigurierten Testdomain.
let pkBusy=false;
let resetPasskeyPanel=()=>{};
function setupPasskeyPanel(){
 const box=$('pkAddBox'),list=$('pkList'),info=$('pkListInfo'),refresh=$('pkRefresh'),add=$('pkAdd');
 if(!list||!refresh||!box||!add)return;
 const api=client.auth.passkey;
 let version=0,working=false;
 const owner=()=>!recoveryMode&&partner?.status==='approved'&&partner.user_id===currentUser?.id?currentUser?.id:null;
 resetPasskeyPanel=()=>{
  version++;box.open=false;box.hidden=!owner();list.replaceChildren();
  info.textContent='';$('pkAddInfo').textContent=add.dataset.problem||'';refresh.disabled=false;working=false;
 };
 const date=value=>{
  const d=new Date(value);
  return value&&Number.isFinite(d.getTime())?d.toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}):'–';
 };
 async function load(action='',key=null){
  const uid=owner();
  if(!uid||working||sessionAction||accountDeleteBusy||!box.open||pkBusy)return;
  if(!api?.list){info.textContent='Passkey-Verwaltung nicht verfügbar. Bitte lade die Seite neu.';return;}
  let name='';
  if(action==='rename'){
   const input=window.prompt('Name für diesen Passkey (max. 120 Zeichen)',key.friendly_name||'');
   if(input===null)return;
   name=input.trim();
   if(!name||name.length>120||/[\x00-\x1f\x7f]/.test(name)){info.textContent='Bitte gib einen Namen mit 1 bis 120 Zeichen ein.';return;}
  }
  if(action==='remove'){
   const last=list.children.length===1;
   if(!window.confirm('Passkey „'+(key.friendly_name||'Ohne Namen')+'“ (Kennung '+key.id.slice(0,8)+') entfernen?\n\n'+
    (last?'Das ist der letzte angezeigte Passkey. Prüfe zuerst, ob du dich mit deinem Passwort anmelden kannst.\n\n':'')+
    'Dieser Passkey funktioniert danach auf keinem synchronisierten Gerät mehr für Notdienst 24. Bestehende Sitzungen bleiben davon unberührt.'))return;
  }
  const v=++version,valid=()=>v===version&&uid===owner();
  working=true;refresh.disabled=true;list.replaceChildren();
  info.textContent=action?'Änderung wird gespeichert …':'Passkeys werden geladen …';
  let saved='';
  try{
   if(action){
    const args={passkeyId:key.id};
    const result=action==='remove'?await api.delete(args):await api.update({...args,friendlyName:name});
    if(!valid())return;
    if(!result||result.error)throw Error();
    saved=action==='remove'?'Passkey entfernt. ':'Name gespeichert. ';
   }
   const {data,error}=await api.list();
   if(!valid())return;
   if(error||!Array.isArray(data)||data.some(k=>!k||typeof k.id!=='string'||!k.id))throw Error();
   info.textContent=saved+(data.length===0?'Keine Passkeys registriert.':data.length===1?'1 Passkey registriert.':data.length+' Passkeys registriert.');
   for(const k of data){
    const row=document.createElement('div'),label=document.createElement('strong'),meta=document.createElement('p'),controls=document.createElement('div');
    row.style.cssText='padding:14px 0;border-top:1px solid #d5deea;overflow-wrap:anywhere';
    label.textContent=(k.friendly_name||'Passkey')+' · '+k.id.slice(0,8);
    meta.style.cssText='font-size:14px;margin:6px 0 12px;white-space:pre-line';
    meta.textContent='Erstellt am '+date(k.created_at)+'\nZuletzt genutzt: '+date(k.last_used_at);
    controls.style.cssText='display:flex;flex-wrap:wrap;gap:8px';
    for(const [op,title] of [['rename','Umbenennen'],['remove','Entfernen']]){
     const btn=document.createElement('button');
     btn.type='button';btn.className='btn secondary';btn.textContent=title;
     if(op==='remove'){
      btn.className='btn';
      btn.style.cssText='color:#fff;background:#b42318;border:1px solid #b42318;min-height:44px';
     }
     btn.setAttribute('aria-label',label.textContent+' – '+title);
     btn.addEventListener('click',()=>valid()&&load(op,k));
     controls.append(btn);
    }
    row.append(label,meta,controls);list.append(row);
   }
  }catch{
   if(valid())info.textContent=saved||!action?saved+'Liste konnte nicht geladen werden. Bitte aktualisieren.':'Änderung nicht bestätigt. Bitte aktualisiere die Liste und prüfe den Eintrag.';
  }finally{if(v===version){working=false;refresh.disabled=false;}}
 }
 box.addEventListener('toggle',()=>box.open&&load());
 refresh.addEventListener('click',()=>load());
 return {busy:()=>working,reload:()=>load()};
}
const pkPanel=setupPasskeyPanel();

function setupPasskeys(){
 const login=$('pkLogin'),add=$('pkAdd');
 if(!login||!add||recoveryMode)return;
 let problem='';
 if(!window.isSecureContext||window.location.origin!=='https://hajdarovacdennis.github.io'){
  problem='Bitte öffne die Testseite auf hajdarovacdennis.github.io über HTTPS.';
 }else if(!window.PublicKeyCredential||!navigator.credentials){
  problem='Dieser Browser bietet hier keine Passkeys an. Verwende die Passwortanmeldung.';
 }else if(typeof client.auth.registerPasskey!=='function'||typeof client.auth.signInWithPasskey!=='function'){
  problem='Die geladene Supabase-Version unterstützt hier keine Passkeys. Die Passwortanmeldung bleibt verfügbar.';
 }
 for(const id of ['pkLoginBox','pkAddBox'])$(id).hidden=false;
 if(problem){
  login.disabled=add.disabled=true;
  add.dataset.problem=problem;
  $('pkLoginInfo').textContent=$('pkAddInfo').textContent=problem;
  return;
 }
 async function run(create){
  if(sessionAction||pkBusy||pkPanel?.busy()||authBusy||recoveryMode||accountDeleteBusy)return;
  const note=$(create?'pkAddInfo':'pkLoginInfo');
  if(create&&(!currentUser||partner?.user_id!==currentUser.id||partner?.status!=='approved')){
   note.textContent='Bitte zuerst mit einem freigeschalteten Testbetrieb anmelden.';return;
  }
  if(!create&&($('loginBtn').disabled||$('signupBtn').disabled))return;
  const locks=(create?['logoutBtn','deleteAccountBtn']:['loginBtn','signupBtn','forgotPasswordBtn']).map(id=>[$(id),$(id).disabled]);
  pkBusy=true;
  for(const [el] of locks)el.disabled=true;
  login.disabled=add.disabled=true;
  note.textContent='Bitte bestätige die Anfrage auf deinem Gerät.';
  let registered=false;
  try{
   if(create){
    const {data,error}=await client.auth.registerPasskey();
    if(error||!data?.id)throw error||Error();
    registered=true;
    note.textContent='Passkey eingerichtet. Du kannst ihn jetzt umbenennen.';
   }else{
    const {data,error}=await client.auth.signInWithPasskey();
    if(error||!data?.user?.id||!data.session)throw error||Error();
    $('password').value='';
    note.textContent='Anmeldung bestätigt.';
    if(currentUser?.id!==data.user.id)await enterAuthenticatedArea(data.user);
   }
  }catch(e){
   const code=String(e?.code||'');
   const name=e?.name||'';
   note.textContent=name==='NotAllowedError'||code.includes('cancel')
    ?'Abgebrochen oder Zeit abgelaufen. Du kannst es erneut versuchen.'
    :name==='InvalidStateError'?'Passkey möglicherweise schon vorhanden. Probiere die Passkey-Anmeldung.'
    :name==='SecurityError'?'Prüfe die Domain und die Passkey-Einstellungen in Supabase.'
    :(create?'Passkey konnte nicht eingerichtet werden.':'Passkey-Anmeldung fehlgeschlagen. Du kannst das Passwort verwenden.')+
      (/^[a-z0-9_]{2,64}$/i.test(code)?' ('+code+')':'');
  }finally{
   pkBusy=false;
   for(const [el,disabled] of locks)el.disabled=disabled;
   login.disabled=false;
   add.disabled=false;
   if(registered)await pkPanel?.reload();
  }
 }
 login.addEventListener('click',()=>run(false));
 add.addEventListener('click',()=>run(true));
}
setupPasskeys();
let sessionAction=false;
function setupSessionControls(){
 const box=$('sessionBox'),button=$('endOthers'),info=$('sessionInfo');
 if(!box||!button||!info)return;
 const owner=()=>!recoveryMode&&partner?.status==='approved'&&partner.user_id===currentUser?.id?currentUser?.id:null;
 const reset=resetPasskeyPanel;
 let generation=0;
 resetPasskeyPanel=()=>{
  reset();
  generation++;
  box.hidden=!owner();
  box.open=false;
  info.textContent='';
 };
 button.addEventListener('click',async()=>{
  const uid=owner(),v=generation;
  if(!uid||sessionAction)return;
  if(authBusy||accountDeleteBusy||pkBusy||pkPanel?.busy()){
   info.textContent='Bitte warte, bis die laufende Aktion abgeschlossen ist.';return;
  }
  if(!window.confirm('Alle anderen Sitzungen dieses Kontos abmelden? Auch andere Browser und Tabs mit eigener Sitzung sind betroffen. Diese Sitzung bleibt aktiv. Passkeys und Push-Abos bleiben erhalten.'))return;
  sessionAction=true;
  button.disabled=true;
  info.textContent='Andere Sitzungen werden abgemeldet …';
  const valid=()=>uid===owner()&&v===generation;
  try{
   const {data,error}=await client.auth.getUser();
   if(!valid())return;
   if(error||data?.user?.id!==uid)throw Error();
   const result=await client.auth.signOut({scope:'others'});
   if(!valid())return;
   if(!result||result.error)throw Error();
   info.textContent='Andere Sitzungen können ihren Zugang nicht mehr verlängern. Mit aktivem Sitzungsschutz blockiert die Daten-API neue Zugriffe widerrufener Sitzungen. Du bleibst hier angemeldet.';
  }catch{
   if(valid())info.textContent='Abmeldung nicht bestätigt. Prüfe deine Verbindung und melde dich bei Bedarf erneut an.';
  }finally{sessionAction=false;button.disabled=false;}
 });
}
setupSessionControls();


// PARTNER ANMELDEN

$('loginBtn').addEventListener('click',async()=>{

 const email=$('email').value.trim();

 const password=$('password').value;

 if(!email||!password){

  message(
   'Bitte E-Mail und Passwort eingeben.',
   'error'
  );

  return;

 }

 $('loginBtn').disabled=true;

 const {data,error}=await client.auth.signInWithPassword({

  email,

  password

 });

 $('loginBtn').disabled=false;

 if(error){

  message(
   'Anmeldung fehlgeschlagen: '+error.message,
   'error'
  );

  return;

 }

 message(
  'Erfolgreich angemeldet.',
  'success'
 );

 await enterAuthenticatedArea(data.user);

});


// NEUEN BETRIEB REGISTRIEREN

$('signupBtn').addEventListener('click',async()=>{

 const email=$('email').value.trim();

 const password=$('password').value;

 if(!email||password.length<8){

  message(
   'Bitte E-Mail und ein Passwort mit mindestens 8 Zeichen eingeben.',
   'error'
  );

  return;

 }

 $('signupBtn').disabled=true;

 const {data,error}=await client.auth.signUp({

  email,

  password,

  options:{

   emailRedirectTo:

   window.location.origin+

   window.location.pathname

  }

 });

 $('signupBtn').disabled=false;

 if(error){

  message(
   'Registrierung fehlgeschlagen: '+error.message,
   'error'
  );

  return;

 }

 if(!data.session){

  message(
   'Registrierung angelegt. Bitte bestätige zuerst den Link in deiner E-Mail. Danach kannst du dich anmelden.',
   'success'
  );

 }else{

  message(
   'Registrierung erfolgreich. Bitte vervollständige deine Betriebsdaten.',
   'success'
  );

  await enterAuthenticatedArea(data.user);

 }

});


// BETRIEBSDATEN SPEICHERN

$('saveProfileBtn').addEventListener(
 'click',
 saveProfile
);


// ONLINE-SCHALTER

$('online').addEventListener(

 'change',

 e=>setOnline(e.target.checked)

);


// PARTNERKONTO LÖSCHEN

function accountDeleteMessage(text,type=''){

 const e=$('accountDeleteMessage');

 e.textContent=text;

 e.className='status'+(type?' '+type:'');

 e.hidden=!text;

}

function renderAccountControls(){

 const deleted=partner?.status==='deleted';

 const locked=

 accountDeleteBusy||

 accountStateUncertain||

 deleted;

 $('partnerOperations').classList.toggle(
  'hidden',
  locked
 );

 if(locked){

  selectWorkspaceTab('orders');

  setSettingsPanel(null);

 }

 $('accountDeleteDescription').hidden=

 !deleted&&!accountStateUncertain;

 $('deleteAccountBtn').disabled=accountDeleteBusy;

 $('logoutBtn').disabled=accountDeleteBusy;

 $('online').disabled=

 locked||partner?.status!=='approved';

 renderPostcodes();

 $('deleteAccountBtn').textContent=

 accountDeleteBusy

 ?'Kontolöschung wird verarbeitet …'

 :deleted

 ?'Kontolöschung erneut versuchen'

 :'Konto löschen';

 $('accountDeleteDescription').textContent=

 deleted

 ?'Dein Betrieb wurde bereits deaktiviert. Die Löschung deines Benutzerkontos kann erneut versucht werden.'

 :accountStateUncertain

 ?'Der aktuelle Kontostatus konnte nicht sicher geprüft werden. Bitte lade die Seite neu oder versuche die bestätigte Löschung erneut.'

 :'Wenn du dein Partnerkonto löschst, endet der Zugriff auf den Partnerbereich. Bereits abgeschlossene Aufträge und Angebote bleiben in der Historie erhalten. Bei laufenden verbindlichen Aufträgen ist die Löschung nicht möglich.';

}

async function deletionError(error){

 try{

  if(
   error?.context&&
   typeof error.context.json==='function'
  ){

   const body=await error.context.json();

   if(body&&typeof body.error==='string'){

    return {

     text:body.error,

     pending:body.pending===true

    };

   }

  }

 }catch(_){}

 return {

  text:'Die Kontolöschung konnte nicht sicher bestätigt werden. Bitte überprüfe den Kontostatus und versuche es gegebenenfalls erneut.',

  pending:false

 };

}

async function deletePartnerAccount(){

 if(
  !currentUser||
  !partner||
  accountDeleteBusy||
  authBusy
 )return;

 const confirmed=window.confirm(

  'Möchtest du dein Partnerkonto endgültig löschen?\n\n'+

  'Du verlierst den Zugang, offene Angebote werden zurückgezogen und es werden keine neuen Aufträge vermittelt. '+

  'Abgeschlossene Aufträge und Angebote bleiben in der Historie erhalten. '+

  'Bei laufenden verbindlichen Aufträgen wird die Löschung abgelehnt.\n\n'+

  'Diese Aktion kann nicht rückgängig gemacht werden.'

 );

 if(!confirmed)return;

 const userId=currentUser.id;

 accountDeleteBusy=true;

 stopJobsRefresh();

 resetPostcodes();

 clearAssignedJobs();

 resetOffers();

 resetPrices();

 renderAccountControls();

 accountDeleteMessage(
  'Kontostatus wird geprüft und die Löschung vorbereitet …'
 );

 let confirmedDeleted=false;

 let failure=null;

 try{

  const {data,error}=await client.functions.invoke(

   'nd24-delete-partner-account',

   {body:{confirm:true}}

  );

  if(error){

   failure=await deletionError(error);

   if(failure.pending&&partner?.user_id===userId){

    partner.status='deleted';

    partner.online=false;

   }

  }else if(data?.success===true){

   confirmedDeleted=true;

  }else{

   failure={

    text:typeof data?.error==='string'

    ?data.error

    :'Die Löschung wurde nicht bestätigt.',

    pending:data?.pending===true

   };

  }

 }catch(e){

  failure=await deletionError(e);

 }

 if(confirmedDeleted){

  currentUser=null;
  resetPasskeyPanel();

  partner=null;

  accountStateUncertain=false;

  stopJobsRefresh();

  $('password').value='';

  showView('auth');

  try{

   const {error}=await client.auth.signOut(
    {scope:'local'}
   );

   if(error)throw error;

   message(
    'Dein Partnerkonto wurde erfolgreich gelöscht.',
    'success'
   );

  }catch(_){

   message(
    'Dein Partnerkonto wurde gelöscht. Die lokale Abmeldung konnte nicht bestätigt werden. Bitte schließe die Seite.',
    'success'
   );

  }finally{

   accountDeleteBusy=false;

   renderAccountControls();

  }

  return;

 }

 let canRefresh=false;

 try{

  const {data,error}=await client.auth.getUser();

  if(
   !error&&
   data?.user?.id===userId&&
   currentUser?.id===userId
  ){

   canRefresh=true;

  }

 }catch(_){}

 accountDeleteBusy=false;

 accountStateUncertain=!canRefresh;

 if(canRefresh){

  try{

   await loadPartnerOnce();

  }catch(_){

   accountStateUncertain=true;

  }

 }

 if(currentUser?.id===userId&&partner){

  if(failure?.pending&&accountStateUncertain){

   partner.status='deleted';

   partner.online=false;

  }

  renderAccountControls();

  accountDeleteMessage(

   (failure?.text||'Kontolöschung nicht bestätigt.')+

   (

    accountStateUncertain

    ?' Bitte lade die Seite neu, bevor du andere Kontoaktionen ausführst.'

    :''

   ),

   'error'

  );

  message(
   failure?.text||'Kontolöschung nicht bestätigt.',
   'error'
  );

  if(accountStateUncertain)stopJobsRefresh();

 }else{

  stopJobsRefresh();

  showView('auth');

  message(
   failure?.text||'Kontolöschung nicht bestätigt. Bitte melde dich erneut an.',
   'error'
  );

 }

}

$('deleteAccountBtn').addEventListener(

 'click',

 deletePartnerAccount

);


// ABMELDEN

$('logoutBtn').addEventListener('click',async()=>{

 if(accountDeleteBusy)return;

 stopJobsRefresh();

 clearAssignedJobs();

 currentUser=null;
 resetPasskeyPanel();

 partner=null;

 showView('auth');

 const {error}=await client.auth.signOut({scope:'local'});

 if(error){

  message(

   'Abmeldung konnte nicht bestätigt werden. Bitte schließe die Seite. '+

   error.message,

   'error'

  );

  return;

 }

 window.location.replace('./index.html');

});

// ND24 – PUSH-BENACHRICHTIGUNGEN

if (!document.getElementById('pushPanel')) {

 document.head.insertAdjacentHTML('beforeend', `


  <meta name="theme-color" content="#17212b">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="ND24 Partner">

  
 `);

 document.querySelector('.settings-nav')
 .insertAdjacentHTML('beforeend', `

  <button
    class="settings-toggle"
    id="pushToggle"
    type="button"
    aria-expanded="false"
    aria-controls="pushPanel">

    <span>
      <strong>Benachrichtigungen</strong>
      <small id="pushSummary">Status prüfen</small>
    </span>

  </button>

 `);

 $('postcodePanel').insertAdjacentHTML('beforebegin', `

 <section
   id="pushPanel"
   class="panel settings-panel"
   aria-labelledby="pushHeading"
   hidden>

  <div class="settings-title">

   <h2 id="pushHeading">Benachrichtigungen</h2>

   <button
     class="settings-close"
     id="pushClose"
     type="button">

     Schließen

   </button>

  </div>

  <p class="muted">

   Erhalte passende neue Notdienstanfragen direkt
   auf diesem Gerät, auch wenn der Partnerbereich
   nicht geöffnet ist.

  </p>

  <div id="pushStatus" class="status" role="status">

   Status wird geprüft …

  </div>

  <div id="pushInstallHelp" hidden>

   <strong>
    Partner-App auf dem iPhone installieren
   </strong>

   <ol>

    <li>Partnerbereich in Safari öffnen.</li>

    <li>
     Teilen antippen und „Zum Home-Bildschirm“ auswählen.
    </li>

    <li>
     Die App vom Home-Bildschirm öffnen, anmelden
     und Benachrichtigungen aktivieren.
    </li>

   </ol>

  </div>

  <div class="push-actions">

   <button
     class="btn"
     id="pushEnable"
     type="button"
     hidden
     disabled>

     Benachrichtigungen aktivieren

   </button>

   <button
     class="btn danger-outline"
     id="pushDisable"
     type="button"
     hidden>

     Auf diesem Gerät deaktivieren

   </button>

   <button
     class="btn secondary"
     id="pushRefresh"
     type="button">

     Status prüfen

   </button>

  </div>

  <p class="muted">

   <small>

    Neue Anfragen werden nur an freigeschaltete,
    verfügbare Betriebe mit passendem Einsatzgebiet
    und Gewerk verschickt.

    Beim Abmelden kannst du Push auf deinem persönlichen Gerät behalten. Auf gemeinsam genutzten Geräten bitte ausschalten.

   </small>

  </p>

 </section>

 `);


// PUSH-KONFIGURATION

const PUSH_PUBLIC_KEY =
'BPL8h8HV8mOsUPlY5YI9jFKqxVvQLk2OU-fPndPBF0UhJaJE12kOGLoEp0drwP4Tz_wcJJHqiVwgWIIZ1y24_S0';

const PUSH_RPC_TIMEOUT = 9000;

let pushGeneration = 0;
let pushBusy = false;
let pushRegistration = null;
let pushMode = 'idle';
let pushDetail = 'Status wird geprüft …';
let pushHasSubscription = false;


// BROWSER-KOMPATIBILITÄT

function pushSupported() {

 return typeof navigator !== 'undefined' &&
 window.isSecureContext === true &&
 'serviceWorker' in navigator &&
 'PushManager' in window &&
 'Notification' in window;

}


function pushNeedsInstall() {

 if(typeof navigator === 'undefined') return false;

 const ios =
 /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
 (
  navigator.platform === 'MacIntel' &&
  navigator.maxTouchPoints > 1
 );

 const standalone =
 navigator.standalone === true ||
 (
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(display-mode: standalone)').matches
 );

 return ios && !standalone;

}


function pushEligible() {

 return !!currentUser &&
 !!partner &&
 partner.status === 'approved' &&
 !accountDeleteBusy &&
 !accountStateUncertain;

}


// ZEITLIMIT FÜR ANFRAGEN

function pushTimed(promise, ms = PUSH_RPC_TIMEOUT) {

 let timer;

 const deadline = new Promise((_, reject) => {

  timer = setTimeout(
   () => reject(new Error('PUSH_TIMEOUT')),
   ms
  );

 });

 return Promise.race([
  promise,
  deadline
 ]).finally(() => clearTimeout(timer));

}


// STATUSANZEIGE

function setPushMode(mode, detail) {

 pushMode = mode;
 pushDetail = detail;

 paintPush();

}


function paintPush() {

 const labels = {

  idle: 'Status prüfen',

  loading: 'Wird geprüft …',

  active: 'Auf diesem Gerät aktiv',

  ready: 'Nicht aktiviert',

  repair: 'Erneut aktivieren',

  blocked: 'Berechtigung fehlt',

  unsupported: 'Nicht verfügbar',

  install: 'Zum Home-Bildschirm hinzufügen',

  ineligible: 'Freischaltung erforderlich',

  error: 'Status nicht bestätigt'

 };

 $('pushSummary').textContent =
 pushBusy
 ? 'Wird verarbeitet …'
 : labels[pushMode] || 'Status prüfen';

 $('pushStatus').textContent = pushDetail;

 $('pushStatus').className =
 'status' +
 (
  pushMode === 'active'
  ? ' success'
  : pushMode === 'error'
  ? ' error'
  : ''
 );

 $('pushInstallHelp').hidden =
 pushMode !== 'install';

 $('pushEnable').hidden =
 !['ready', 'repair'].includes(pushMode);

 $('pushEnable').disabled =
 pushBusy ||
 !pushEligible() ||
 !pushRegistration;

 $('pushDisable').hidden =
 !pushHasSubscription &&
 pushMode !== 'active';

 $('pushDisable').disabled =
 pushBusy ||
 accountDeleteBusy ||
 !currentUser;

 $('pushRefresh').disabled =
 pushBusy ||
 accountDeleteBusy;

}


function resetPushView() {

 pushGeneration++;

 pushHasSubscription = false;

 pushMode = 'idle';

 pushDetail = 'Status wird geprüft …';

 paintPush();

}


// SERVICE WORKER

function matchingWorker(reg) {

 if(!reg || typeof location.href !== 'string') {
  return false;
 }

 const script =
 new URL('./nd24-test-sw.js', location.href).href;

 const scope =
 new URL('./Partner-Sicherheit.html', location.href).href;

 return reg.scope === scope &&
 [
  reg.active,
  reg.waiting,
  reg.installing
 ].some(w => w?.scriptURL === script);

}


async function getPushWorker(install) {

 if(!pushSupported()) return null;

 const scope =
 new URL('./Partner-Sicherheit.html', location.href).href;

 let reg = await pushTimed(
  navigator.serviceWorker.getRegistration(scope)
 );

 // Bestehende fremde Service Worker nicht ersetzen.

 if(
  reg &&
  reg.scope === scope &&
  !matchingWorker(reg)
 ) {

  throw new Error('OTHER_SERVICE_WORKER');

 }

 if(!install) {
  return matchingWorker(reg) ? reg : null;
 }

 if(!matchingWorker(reg)) {

  reg = await pushTimed(

   navigator.serviceWorker.register(
    './nd24-test-sw.js',
    {scope:'./Partner-Sicherheit.html'}
   )

  );

 }

 if(
  !reg.active ||
  reg.active.state !== 'activated'
 ) {

  // Auf genau diese Registrierung warten, auch bei vorhandener Standard-App.
  await pushTimed(new Promise((resolve,reject)=>{
   const w=reg.installing||reg.waiting||reg.active;
   if(!w)return reject(Error('PUSH_WORKER_MISSING'));
   function check(){
    if(w.state==='activated'||w.state==='redundant'){
     w.removeEventListener('statechange',check);
     if(w.state==='activated')resolve();else reject(Error('PUSH_WORKER_FAILED'));
    }
   }
   w.addEventListener('statechange',check);
   check();
  }));

 }

 if(
  !matchingWorker(reg) ||
  !reg.active ||
  reg.active.scriptURL !==
  new URL('./nd24-test-sw.js', location.href).href
 ) {

  throw new Error('PUSH_WORKER_NOT_READY');

 }

 pushRegistration = reg;

 return reg;

}


// SUPABASE-VERBINDUNG

async function pushRpc(name, args) {

 const {data, error} =
 await pushTimed(client.rpc(name, args));

 if(error) {
  throw new Error('PUSH_RPC_FAILED');
 }

 return data;

}


// VAPID-SCHLÜSSEL

function pushKeyBytes() {

 const b64 = PUSH_PUBLIC_KEY
 .replace(/-/g, '+')
 .replace(/_/g, '/');

 const raw = atob(
  b64 + '='.repeat((4 - b64.length % 4) % 4)
 );

 return Uint8Array.from(
  raw,
  c => c.charCodeAt(0)
 );

}


function pushKey(sub, name) {

 const value = sub.getKey(name);

 if(!value) {
  throw new Error('PUSH_KEY_MISSING');
 }

 return btoa(
  String.fromCharCode(...new Uint8Array(value))
 )
 .replace(/\+/g, '-')
 .replace(/\//g, '_')
 .replace(/=+$/g, '');

}


function canUsePushResult(gen, userId, partnerId) {

 return gen === pushGeneration &&
 currentUser?.id === userId &&
 partner?.id === partnerId;

}


// GERÄTESTATUS PRÜFEN

async function refreshPushState() {

 if(pushBusy) return;

 const gen = ++pushGeneration;

 const uid = currentUser?.id;

 const pid = partner?.id;

 const current = () =>
 canUsePushResult(gen, uid, pid);

 pushHasSubscription = false;

 if(!currentUser || !partner) {

  return resetPushView();

 }

 if(pushNeedsInstall()) {

  return setPushMode(
   'install',
   'Installiere den Partnerbereich auf deinem Home-Bildschirm und öffne ihn dort.'
  );

 }

 if(!pushSupported()) {

  return setPushMode(
   'unsupported',
   'Dieser Browser unterstützt die Web-Push-Funktion nicht. Verwende einen unterstützten Browser oder ein geeignetes Smartphone.'
  );

 }

 if(!pushEligible()) {

  return setPushMode(
   'ineligible',
   'Die Aktivierung ist nach Freischaltung deines Betriebs möglich.'
  );

 }

 if(Notification.permission === 'denied') {

  return setPushMode(
   'blocked',
   'Benachrichtigungen sind in den Browser- oder Geräteeinstellungen blockiert. Erlaube sie dort und prüfe den Status erneut.'
  );

 }

 setPushMode(
  'loading',
  'Dieses Gerät wird geprüft …'
 );

 try {

  const reg = await getPushWorker(true);

  if(!current()) return;

  const sub = await pushTimed(
   reg.pushManager.getSubscription()
  );

  if(!current()) return;

  pushHasSubscription = !!sub;

  if(!sub) {

   return setPushMode(
    'ready',
    'Aktiviere Push-Mitteilungen, um passende neue Notdienstanfragen auf diesem Gerät zu empfangen.'
   );

  }

  const state = await pushRpc(
   'nd24_push_get_device',
   {
    p_endpoint: sub.endpoint
   }
  );

  if(!current()) return;

  if(
   state?.registered === true &&
   state?.enabled === true &&
   state?.notify_new_requests === true &&
   Notification.permission === 'granted'
  ) {

   setPushMode(
    'active',
    'Dieses Gerät ist für neue passende Notdienstanfragen angemeldet. Dein Betrieb muss dafür verfügbar sein.'
   );

  } else {

   setPushMode(
    'repair',
    'Die bisherige Anmeldung ist nicht aktiv. Aktiviere die Benachrichtigungen erneut.'
   );

  }

 } catch {

  if(current()) {

   setPushMode(
    'error',
    'Der Gerätestatus konnte nicht geprüft werden. Prüfe deine Verbindung und versuche es erneut.'
   );

  }

 }

}


// BENACHRICHTIGUNGEN AKTIVIEREN

async function activatePush() {

 if(
  pushBusy ||
  !pushEligible() ||
  !pushRegistration ||
  !['ready','repair'].includes(pushMode)
 ) return;

 const reg = pushRegistration;

 const uid = currentUser.id;

 const pid = partner.id;

 const gen = ++pushGeneration;

 const current = () =>
 canUsePushResult(gen, uid, pid) &&
 pushEligible();

 let sub = null;

 let created = false;

 pushBusy = true;

 paintPush();

 try {

  const permission =
  Notification.permission === 'granted'
  ? 'granted'
  : await Notification.requestPermission();

  if(!current()) return;

  if(permission !== 'granted') {

   setPushMode(

    permission === 'denied'
    ? 'blocked'
    : 'ready',

    permission === 'denied'
    ? 'Bitte erlaube Mitteilungen in den Browser- oder Geräteeinstellungen.'
    : 'Es wurde keine Berechtigung erteilt.'

   );

   return;

  }

  sub = await pushTimed(
   reg.pushManager.getSubscription()
  );

  if(sub) {

   const state = await pushRpc(
    'nd24_push_get_device',
    {p_endpoint: sub.endpoint}
   );

   if(!current()) return;

   // Alte oder fremde Anmeldung nicht übernehmen.

   if(
    state?.registered !== true ||
    state?.enabled !== true
   ) {

    await pushTimed(sub.unsubscribe());

    const remaining = await pushTimed(
     reg.pushManager.getSubscription()
    );

    if(remaining) {

     throw new Error('OLD_SUBSCRIPTION_REMAINS');

    }

    sub = null;

   }

  }

  if(!current()) return;

  if(!sub) {

   sub = await reg.pushManager.subscribe({

    userVisibleOnly: true,

    applicationServerKey: pushKeyBytes()

   });

   created = true;

  }

  if(!current()) {

   throw new Error('PUSH_ACCOUNT_CHANGED');

  }

  const state = await pushRpc(

   'nd24_push_register_device',

   {

    p_endpoint: sub.endpoint,

    p_p256dh: pushKey(sub,'p256dh'),

    p_auth_key: pushKey(sub,'auth')

   }

  );

  if(!current()) {

   throw new Error('PUSH_ACCOUNT_CHANGED');

  }

  if(
   state?.registered !== true ||
   state?.enabled !== true
  ) {

   throw new Error('PUSH_REGISTER_UNCONFIRMED');

  }

  if(state?.notify_new_requests !== true) {

   const prefs = await pushRpc(

    'nd24_push_set_preferences',

    {

     p_endpoint: sub.endpoint,

     p_new_requests: true,

     p_selected: state.notify_selected !== false,

     p_not_selected:
     state.notify_not_selected !== false

    }

   );

   if(
    !current() ||
    prefs?.notify_new_requests !== true
   ) {

    throw new Error('PUSH_PREFERENCES_UNCONFIRMED');

   }

  }

  pushHasSubscription = true;

  setPushMode(
   'active',
   'Push-Mitteilungen für neue passende Notdienstanfragen sind auf diesem Gerät aktiviert.'
  );

 } catch {

  if(created && sub) {

   try {

    await pushTimed(sub.unsubscribe());

   } catch {}

  }

  if(current()) {

   setPushMode(
    'error',
    'Die Anmeldung des Geräts konnte nicht bestätigt werden. Prüfe den Status erneut.'
   );

  }

 } finally {

  pushBusy = false;

  paintPush();

 }

}


// GERÄT VOM PUSH-SYSTEM TRENNEN

async function disconnectPush(allowServer = true) {

 if(!pushSupported()) return true;

 try {

  const reg = await getPushWorker(false);

  if(!reg) return true;

  // Bereits angezeigte Notdienst-Mitteilungen schließen.

  if(typeof reg.getNotifications === 'function') {

   try {

    const notifications = await pushTimed(
     reg.getNotifications()
    );

    for(const notification of notifications) {

     if(
      String(notification.tag || '')
      .startsWith('nd24-')
     ) {

      notification.close();

     }

    }

   } catch {}

  }

  const sub = await pushTimed(
   reg.pushManager.getSubscription()
  );

  if(!sub) return true;

  let removed = false;

  if(allowServer && currentUser) {

   try {

    await pushRpc(
     'nd24_push_remove_device',
     {p_endpoint: sub.endpoint}
    );

    const state = await pushRpc(
     'nd24_push_get_device',
     {p_endpoint: sub.endpoint}
    );

    removed =
    state?.registered === false ||
    state?.enabled === false;

   } catch {}

  }

  try {

   await pushTimed(sub.unsubscribe());

   const remaining = await pushTimed(
    reg.pushManager.getSubscription()
   );

   if(!remaining) return true;

  } catch {}

  return removed;

 } catch {

  return false;

 }

}


// BENACHRICHTIGUNGEN DEAKTIVIEREN

async function deactivatePush() {

 if(
  pushBusy ||
  accountDeleteBusy ||
  !currentUser
 ) return;

 pushGeneration++;

 pushBusy = true;

 paintPush();

 try {

  const removed = await disconnectPush(true);

  if(removed) {

   pushHasSubscription = false;

   setPushMode(

    Notification.permission === 'denied'
    ? 'blocked'
    : 'ready',

    'Benachrichtigungen auf diesem Gerät wurden deaktiviert.'

   );

  } else {

   setPushMode(
    'error',
    'Die Deaktivierung konnte nicht bestätigt werden. Versuche es erneut oder deaktiviere die Mitteilungen in deinen Geräteeinstellungen.'
   );

  }

 } finally {

  pushBusy = false;

  paintPush();

 }

}


// BUTTON-FUNKTIONEN

$('pushToggle').addEventListener('click', () => {

 toggleSettingsPanel('push');

 if(openSettings === 'push') {

  return refreshPushState();

 }

});


$('pushClose').addEventListener('click', () => {

 setSettingsPanel(null);

 $('pushToggle').focus();

});


$('pushEnable').addEventListener(
 'click',
 activatePush
);


$('pushDisable').addEventListener(
 'click',
 deactivatePush
);


$('pushRefresh').addEventListener(
 'click',
 refreshPushState
);


// PARTNERBEREICH ÜBER PUSH ÖFFNEN

function openPushOrder() {

 try {

  const url = new URL(location.href);

  const jobId = url.searchParams.get('nd24_job');

  const kind =
  url.searchParams.get('nd24_notification');

  if(
   !jobId ||
   ![
    'new_request',
    'offer_selected',
    'offer_not_selected'
   ].includes(kind)
  ) return;

  if(
   !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(jobId)
  ) return;

  selectWorkspaceTab('orders');

  setSettingsPanel(null);

  const area = $(

   kind === 'new_request'
   ? 'offerJobs'
   : kind === 'offer_selected'
   ? 'history'
   : 'offerSent'

  );

  if(
   area &&
   typeof area.scrollIntoView === 'function'
  ) {

   area.scrollIntoView({block:'start'});

  }

  url.searchParams.delete('nd24_job');

  url.searchParams.delete('nd24_notification');

  window.history.replaceState(
   null,
   '',
   url.href
  );

 } catch {}

}


// EINSTELLUNGEN ERWEITERN

const originalSettings = setSettingsPanel;

setSettingsPanel = function(name) {

 originalSettings(
  name === 'push'
  ? null
  : name
 );

 const opened = name === 'push';

 if(opened) {

  openSettings = 'push';

 }

 $('pushPanel').hidden = !opened;

 $('pushToggle').setAttribute(
  'aria-expanded',
  String(opened)
 );

};


// PARTNERDATEN UND PUSH-STATUS LADEN

const originalLoadPartner = loadPartnerOnce;

loadPartnerOnce = async function() {

 await originalLoadPartner();

 if(
  currentUser &&
  partner &&
  !$('dashboardView').classList.contains('hidden')
 ) {

  openPushOrder();

  void refreshPushState();

 }

};


// ANSICHTEN UND KONTOSTATUS

const originalShowView = showView;

showView = function(view) {

 originalShowView(view);
 if(view!=='dashboard'){
  if(logoutDialog?.open)logoutDialog.close('cancel');
  resetPushView();
  if(accountDeleteBusy&&!currentUser)void disconnectPush(false);
 }
};

// Beim Abmelden getrennt über die Erreichbarkeit dieses Geräts entscheiden.
let logoutDialog=null;
function choosePushLogout(){
 if(!pushHasSubscription && !['active','loading','idle','error'].includes(pushMode))return 'keep';
 const dialog=document.createElement('dialog');
 if(typeof dialog.showModal!=='function'){
  return window.confirm('Beim Abmelden aktive Benachrichtigungen auf diesem Gerät behalten? Nur auf deinem eigenen Gerät bestätigen. Mit „Abbrechen“ bleibst du angemeldet und kannst Push zuerst unter Benachrichtigungen deaktivieren.')?'keep':'cancel';
 }
 dialog.style.cssText='width:min(92vw,420px);box-sizing:border-box;padding:22px;border:1px solid #d5deea;border-radius:16px;color:#17212b;background:white;max-height:90vh;overflow:auto;box-shadow:0 12px 48px #17212b45';
 dialog.setAttribute('aria-labelledby','pushLogoutTitle');
 dialog.innerHTML=`
 <h2 id="pushLogoutTitle" style="font-size:21px;margin:0">Nach dem Abmelden erreichbar bleiben?</h2>
 <p>Die Verfügbarkeit deines Betriebs bleibt unverändert. Behalte Push nur auf deinem eigenen Gerät. Meldungen können auf dem Sperrbildschirm erscheinen.</p>
 <p id="pushLogoutHint" style="font-size:14px"></p>
 <div style="display:grid;gap:10px">
 <button class="btn secondary" type="button" id="pushStay">Abmelden und Push behalten</button>
 <button class="btn" type="button" id="pushLeave">Abmelden und Push ausschalten</button>
 <button type="button" id="pushCancel" style="background:white;color:#17212b;border:1px solid #cad4e0;border-radius:8px;min-height:44px" autofocus>Abbrechen</button>
 </div>`;
 document.body.append(dialog);
 logoutDialog=dialog;
 dialog.querySelector('#pushLogoutHint').textContent=pushMode==='active'
 ?'Zum Bearbeiten neuer Anfragen meldest du dich wieder an.'
 :'Push ist nicht bestätigt. „Behalten“ lässt vorhandene Einstellungen unverändert. Prüfe für den Empfang zuerst den Gerätestatus.';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   logoutDialog=null;
   dialog.remove();
   resolve(dialog.returnValue||'cancel');
  },{once:true});
  for(const [id,value] of [['pushStay','keep'],['pushLeave','off'],['pushCancel','cancel']]){
   dialog.querySelector('#'+id).addEventListener('click',()=>dialog.close(value));
  }
  dialog.showModal();
 });
}

let replayLogout=false;
$('logoutBtn').addEventListener('click',async event=>{
 if(replayLogout)return;
 event.preventDefault();
 event.stopImmediatePropagation();
 if(accountDeleteBusy||logoutDialog)return;
 if(pushBusy){message('Bitte warte, bis die Benachrichtigungseinstellung verarbeitet wurde.');return;}
 const uid=currentUser?.id;
 const decision=await choosePushLogout();
 if(!['keep','off'].includes(decision)||uid!==currentUser?.id||accountDeleteBusy||pushBusy)return;
 pushGeneration++;
 if(decision==='off'){
  pushBusy=true;
  $('logoutBtn').disabled=true;
  paintPush();
  const disconnected=await disconnectPush(true);
  pushBusy=false;
  $('logoutBtn').disabled=accountDeleteBusy;
  paintPush();
  if(!disconnected)window.alert('Die Push-Abmeldung konnte nicht bestätigt werden. Bitte deaktiviere Mitteilungen in den Geräteeinstellungen.');
 }
 if(uid!==currentUser?.id||accountDeleteBusy)return;
 replayLogout=true;
 try{$('logoutBtn').click();}finally{replayLogout=false;}
},true);

// KONTOLÖSCHUNG WÄHREND PUSH-AKTIVIERUNG VERHINDERN

$('deleteAccountBtn').addEventListener(

 'click',

 event => {

  if(!pushBusy) return;

  event.preventDefault();

  event.stopImmediatePropagation();

  message(
   'Bitte warte, bis die Benachrichtigungseinstellung verarbeitet wurde.'
  );

 },

 true

);

}

// ENDE ND24 – PUSH-BENACHRICHTIGUNGEN
 
 
 // AUTH-EREIGNISSE (vor der Sitzungsprüfung registrieren)
client.auth.onAuthStateChange((event,session)=>{
 if(event==='PASSWORD_RECOVERY'){
  recoveryEventSeen=true;
  openRecoveryView();
  setTimeout(()=>prepareRecovery(session),0);
  return;
 }
 if(recoveryMode){
  if(event==='SIGNED_OUT'&&!recoveryComplete&&!recoveryBusy){
   recoveryInvalid();
  }
  // SIGNED_IN darf in dieser Ansicht niemals ein Dashboard öffnen.
  return;
 }
 if(event==='SIGNED_IN'&&session?.user&&session.user.id!==currentUser?.id){
  setTimeout(()=>enterAuthenticatedArea(session.user),0);
 }
 if(event==='SIGNED_OUT'){
  if(currentUser&&!accountDeleteBusy){closeRevokedSession();return;}
  resetPostcodes();
  resetOffers();
  resetPrices();
  clearAssignedJobs();
  setTimeout(()=>enterAuthenticatedArea(null),0);
 }
});

// SITZUNG PRÜFEN
if(recoveryMode)openRecoveryView();
(async()=>{
 try{
  const {data,error}=await client.auth.getSession();
  if(recoveryMode){
   if(error){recoveryInvalid();return;}
   // Das Recovery-Event kann vom SDK noch unmittelbar nach getSession eintreffen.
   await prepareRecovery(data?.session);
   return;
  }
  if(error){
   message('Anmeldestatus konnte nicht geprüft werden: '+error.message,'error');
   return;
  }
  await enterAuthenticatedArea(data.session?.user||null);
 }catch{
  if(recoveryMode)recoveryInvalid();
  else message('Anmeldestatus konnte nicht geprüft werden. Bitte lade die Seite erneut.','error');
 }
})();

})();

