
'use strict';

const SUPABASE_URL =
'https://hrrerupphqqtmcnhazud.supabase.co';

const SUPABASE_KEY =
'sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';

const $ = id => document.getElementById(id);

let client;
let admin = false;
let busy = false;
let generation = 0;
let partners = [];
let jobs = [];
let timer = null;
let dataReady = false;

const expandedIds = new Set();

const dateFormat = new Intl.DateTimeFormat(
 'de-DE',
 {dateStyle:'short',timeStyle:'short'}
);

const moneyFormat = new Intl.NumberFormat(
 'de-DE',
 {style:'currency',currency:'EUR'}
);

function val(v){
 return v == null || v === '' ? '–' : String(v);
}

function date(v){
 if(!v)return '–';
 const d=new Date(v);
 return Number.isNaN(d.getTime())?'–':dateFormat.format(d);
}

function msg(id,text='',type=''){
 const e=$(id);
 e.textContent=text;
 e.className='message'+(type?' '+type:'');
 e.hidden=!text;
}

function cell(row,text){
 const c=document.createElement('td');
 if(text!==undefined)c.textContent=val(text);
 row.append(c);
 return c;
}

function line(parent,text,tag='div'){
 const el=document.createElement(tag);
 el.textContent=val(text);
 parent.append(el);
 return el;
}

function badge(parent,text,style=''){
 const el=line(parent,text,'span');
 el.className='badge'+(style?' '+style:'');
}

function empty(body,cols,text){
 const row=document.createElement('tr');
 const c=cell(row,text);
 c.colSpan=cols;
 c.className='empty';
 body.append(row);
}

function effectivePartnerStatus(p){
 if(p.archived_at)return 'archived';
 if(p.auth_konto_vorhanden===false||p.status==='deleted')return 'deleted';
 if(p.auth_konto_vorhanden!==true)return 'unknown';
 return ['pending','approved','suspended'].includes(p.status)?p.status:'other';
}

function partnerStatus(p){
 const state=effectivePartnerStatus(p);
 if(state==='deleted'){
  if(p.auth_konto_vorhanden===true)return 'Löschung ausstehend';
  if(p.auth_konto_vorhanden===false)
   return p.status==='deleted'?'Gelöscht':'Konto fehlt';
  return 'Kontostatus ungeklärt';
 }
 return ({
  pending:'Wartend',
  approved:'Freigeschaltet',
  suspended:'Gesperrt',
  archived:'Archiviert',
  unknown:'Kontostatus ungeklärt',
  other:val(p.status)
 })[state];
}

function partnerMode(p){
 const state=effectivePartnerStatus(p);
 if(state==='archived')return null;
 if(state==='deleted')
  return p.auth_konto_vorhanden===false?'remove':null;
 return ({pending:'approve',approved:'suspend',suspended:'restore'})[state]||null;
}

function jobState(j){
 if(j.status==='confirmed'){
  if(j.bearbeitungsstatus==='in_progress')
   return 'in_progress';

  if(j.bearbeitungsstatus==='completed')
   return 'completed';

  return 'confirmed';
 }

 return ['pending','accepted','timeout'].includes(j.status)
 ?j.status:'other';
}

function jobLabel(j){
 return ({
  pending:'Offen',
  accepted:'Wartet auf Bestätigung',
  confirmed:'Bestätigt',
  in_progress:'In Bearbeitung',
  completed:'Abgeschlossen',
  timeout:'Abgelaufen',
  other:val(j.status)
 })[jobState(j)];
}

function jobStyle(j){
 return ({
  pending:'pending',
  accepted:'pending',
  confirmed:'approved',
  in_progress:'progress',
  completed:'completed',
  timeout:'',
  other:''
 })[jobState(j)];
}

function hasActiveOrders(p){
 return jobs.some(j=>
  j.partner_id===p.id &&
  (
   j.status==='accepted' ||
   (
    j.status==='confirmed' &&
    j.bearbeitungsstatus!=='completed'
   )
  )
 );
}

function feeCents(j){
 const v=j.Vermittlungsgebuehr;

 return j.status==='confirmed' &&
 v!=null &&
 v!=='' &&
 Number.isFinite(Number(v))
 ?Math.round(Number(v)*100):0;
}

const statsIds=[
 'totalPartners',
 'pendingPartners',
 'onlinePartners',
 'suspendedPartners',
 'totalJobs',
 'openJobs',
 'acceptedJobs',
 'confirmedJobs',
 'progressJobs',
 'completedJobs',
 'timeoutJobs',
 'feeTotal'
];

function controls(){
 $('refresh').disabled=busy;
 $('export').disabled=busy||!dataReady;

 document.querySelectorAll('#partnerRows button')
 .forEach(b=>{
  b.disabled=busy||b.dataset.blocked==='true';
 });
}

function clearData(){
 dataReady=false;
 partners=[];
 jobs=[];
 expandedIds.clear();

 $('partnerRows').replaceChildren();
 $('jobRows').replaceChildren();

 for(const id of statsIds){
  $(id).textContent='–';
 }

 $('updated').textContent='';
 $('export').disabled=true;

 msg('dashboardMessage');
}

// Systemüberwachung nur im geöffneten Adminbereich abrufen.
function setupMonitoring(){
 const panel=document.createElement('details');
 panel.className='panel';
 panel.innerHTML=`
 <summary style="cursor:pointer;font-size:19px;font-weight:700">Systemüberwachung</summary>
 <div class="topline" style="margin-top:16px">
  <p class="muted" role="status" id="monitorStatus"></p>
  <button type="button" id="monitorRefresh">Messwerte aktualisieren</button>
 </div>
 <div class="stats" id="monitorStats"></div>
 <p class="muted" style="margin:14px 0">Dashboard-Meldungen der letzten 12 Minuten. Eine unterbrochene Verbindung kann Meldungen verzögern. Mehrere Tabs eines Partners können getrennt zählen.</p>
 <h2>Störungen und Wiederherstellungen</h2>
 <p class="muted">Bis zu 100 Meldungen aus den letzten 24 Stunden · Berliner Zeit</p>
 <div style="overflow:auto;max-height:380px"><table>
  <thead><tr><th>Ereignis</th><th>Empfangen</th><th>Zustand</th><th>Grund</th><th>Fehlaufrufe</th></tr></thead>
  <tbody id="monitorEvents"></tbody>
 </table></div>`;
 $('dashboardMessage').after(panel);
 const button=$('monitorRefresh'),status=$('monitorStatus'),stats=$('monitorStats'),events=$('monitorEvents');
 let flight=null;
 const fmt=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'medium'});
 const stamp=v=>v?fmt.format(new Date(v)):'–';
 const states={degraded:'Störung',open:'Schutzschalter offen',half_open:'Testabruf',recovered:'Wiederhergestellt',ok:'Normalbetrieb'};
 const reasons={none:'–',network:'Verbindung',timeout:'Zeitüberschreitung',auth:'Zugriff',server:'Server',rate_limit:'Anfragelimit',other:'Sonstiges'};
 function clear(){stats.replaceChildren();events.replaceChildren();status.textContent='';}
 function reset(){
  panel.open=false;flight?.abort();flight=null;button.disabled=false;clear();
 }
 async function load(){
  if(!admin||!panel.open||document.hidden||flight)return;
  const gen=generation,ctrl=new AbortController();
  flight=ctrl;button.disabled=true;status.textContent='Messwerte werden geladen …';
  const timer=setTimeout(()=>ctrl.abort(),12000);
  try{
   const {data:d,error}=await client.rpc('nd24_monitor_summary').abortSignal(ctrl.signal);
   if(gen!==generation||!admin||flight!==ctrl)return;
   if(error||!Array.isArray(d?.events))throw Error();
   clear();
   for(const [label,n,unit] of [
    ['Zuletzt aktive Dashboards',d.active],['Mit Störung',d.degraded],['Schutzschalter offen / Test',d.open],
    ['Wiederherstellungen · 24 h',d.recoveries_24h],['Leseaufrufe · 24 h',d.calls_24h],
    ['Fehlaufrufe · 24 h',d.failures_24h],['Fehlerquote · 24 h',d.error_percent,' %'],
    ['Ø Dauer pro Aufruf · 24 h',d.avg_ms,' ms']]){
    const card=document.createElement('div'),num=document.createElement('strong'),title=document.createElement('span');
    card.className='stat';num.textContent=n==null?'–':Number(n).toLocaleString('de-DE')+(unit||'');
    title.textContent=label;card.append(num,title);stats.append(card);
   }
   for(const e of d.events){
    const tr=document.createElement('tr');
    for(const text of [stamp(e.observed_at),stamp(e.received_at),states[e.state]||'–',reasons[e.reason]||'–',e.failures]){
     const td=document.createElement('td');td.textContent=String(text);tr.append(td);
    }
    events.append(tr);
   }
   status.textContent=d.calls_24h?'Stand '+stamp(Date.now())+' · Letzter Fehler '+stamp(d.last_error_24h):'Noch keine Messwerte in den letzten 24 Stunden.';
  }catch{
   if(gen===generation&&flight===ctrl){clear();status.textContent='Messwerte derzeit nicht abrufbar. Bitte erneut versuchen.';}
  }finally{
   clearTimeout(timer);
   if(flight===ctrl){flight=null;button.disabled=false;}
  }
 }
 panel.addEventListener('toggle',()=>{if(panel.open)void load();});
 button.addEventListener('click',load);
 return {reset,load};
}
const monitoring=setupMonitoring();

function closeView(){
 monitoring.reset();
 generation++;
 admin=false;
 busy=false;

 clearInterval(timer);
 timer=null;

 clearData();

 $('search').value='';
 $('filter').value='';
 $('jobSearch').value='';
 $('jobFilter').value='';
 $('account').textContent='';

 $('dashboard').hidden=true;
 $('logout').hidden=true;
 $('login').hidden=false;
 $('password').value='';
}

async function isAdmin(){

 const {data,error}=await client.rpc('nd24_is_admin');

 if(error)throw error;

 return data===true;
}

async function allRows(table,columns){

 const result=[];
 const size=200;

 for(let offset=0;;offset+=size){

  const query=table==='partner'
   ?client.rpc('nd24_admin_list_partners')
   :client.from(table).select(columns);

  const {data,error}=await query
   .order('created_at',{ascending:false})
   .order('id',{ascending:true})
   .range(offset,offset+size-1);

  if(error)throw error;

  result.push(...(data||[]));

  if(!data||data.length<size)
   return result;
 }
}

function renderPartners(){

 const body=$('partnerRows');
 body.replaceChildren();

 const term=$('search').value
  .trim().toLocaleLowerCase('de-DE');

 const filter=$('filter').value;

 const visible=partners.filter(p=>
  (
   filter==='archived'
    ?effectivePartnerStatus(p)==='archived'
    :effectivePartnerStatus(p)!=='archived'&&
     (!filter||
      (filter==='other'
       ?['other','unknown'].includes(effectivePartnerStatus(p))
       :effectivePartnerStatus(p)===filter))
  )&&
  (
   !term||
   [p.betrieb_name,p.email,p.telefon,p.gewerk,p.plz]
   .some(v=>
    String(v??'')
    .toLocaleLowerCase('de-DE')
    .includes(term)
   )
  )
 );

 if(!visible.length){
  empty(body,7,'Keine passenden Partnerbetriebe.');
  return;
 }

 for(const p of visible){

  const row=document.createElement('tr');
  const contact=cell(row);

  line(contact,p.betrieb_name,'strong');
  line(contact,p.email,'small');
  line(contact,p.telefon,'small');

  cell(row,p.gewerk);
  cell(row,p.plz);
  cell(row,date(p.created_at));

  const state=effectivePartnerStatus(p);
  const stateCell=cell(row);
  badge(stateCell,partnerStatus(p),state);
  const online=state==='approved'&&p.online===true;
  if(p.deleted_at)line(stateCell,'Gelöscht: '+date(p.deleted_at),'small');
  if(p.archived_at)line(stateCell,'Archiviert: '+date(p.archived_at),'small');
  badge(cell(row),online?'Online':'Offline',online?'online':'');

  const action=cell(row);
  const mode=partnerMode(p);

  if(mode){

   const b=document.createElement('button');

   b.type='button';
   b.className=mode==='restore'?'':'primary';

   b.textContent=({
    approve:'Freischalten',
    suspend:'Sperren',
    restore:'Erneut freischalten',
    remove:'Entfernen'
   })[mode];

   const blocked=['suspend','remove'].includes(mode)&&hasActiveOrders(p);

   b.dataset.blocked=String(blocked);
   b.disabled=busy||blocked;

   b.addEventListener('click',()=>{
    partnerAction(p,mode);
   });

   action.append(b);

   if(blocked){
    line(
     action,
     mode==='remove'
      ?'Entfernen erst nach Klärung laufender Aufträge möglich.'
      :'Gesperrt werden kann erst nach Abschluss laufender Aufträge.'
    ).className='action-note';
   }

  }else if(state==='deleted'){
   line(action,p.auth_konto_vorhanden===true
    ?'Das Benutzerkonto muss zuerst gelöscht werden.'
    :'Kontostatus konnte nicht geprüft werden.').className='action-note';
  }else if(state==='archived'){
   line(action,'Historie bleibt erhalten.').className='action-note';
  }else{
   action.textContent='–';
  }

  body.append(row);
 }
}

function visibleJobs(){

 const term=$('jobSearch').value
 .trim().toLocaleLowerCase('de-DE');

 const filter=$('jobFilter').value;

 const names=new Map(
  partners.map(p=>[p.id,p.betrieb_name])
 );

 return jobs.filter(j=>
  (!filter||jobState(j)===filter)&&
  (
   !term||
   [
    j.kunde_name,
    j.kunde_email,
    j.kunde_telefon,
    j.gewerk,
    j.plz,
    names.get(j.partner_id),
    j.id,
    j.beschreibung
   ].some(v=>
    String(v??'')
    .toLocaleLowerCase('de-DE')
    .includes(term)
   )
  )
 );
}

function detail(parent,label,value){

 const p=document.createElement('p');
 const b=document.createElement('b');

 b.textContent=label+': ';

 p.append(
  b,
  document.createTextNode(val(value))
 );

 parent.append(p);
}

function renderJobs(){

 const body=$('jobRows');
 body.replaceChildren();

 const names=new Map(
  partners.map(p=>[p.id,p.betrieb_name])
 );

 const visible=visibleJobs();

 for(const j of visible){

  const row=document.createElement('tr');

  cell(row,date(j.created_at));

  const trade=cell(row);

  line(trade,j.gewerk,'strong');
  line(trade,j.plz,'small');

  cell(row,j.kunde_name);

  const desc=cell(row);

  line(desc,j.beschreibung)
  .className='description';

  badge(cell(row),jobLabel(j),jobStyle(j));

  cell(
   row,
   j.partner_id
   ?(names.get(j.partner_id)||j.partner_id)
   :'Nicht zugeordnet'
  );

  cell(
   row,
   j.status==='confirmed'
   ?moneyFormat.format(feeCents(j)/100)
   :'–'
  );

  const extra=cell(row);

  const details=document.createElement('details');
  const summary=document.createElement('summary');

  summary.textContent='Details anzeigen';

  details.append(summary);
  details.open=expandedIds.has(j.id);

  details.addEventListener('toggle',()=>{
   if(details.isConnected){
    if(details.open)
     expandedIds.add(j.id);
    else
     expandedIds.delete(j.id);
   }
  });

  const box=document.createElement('div');

  box.className='order-detail';

  detail(box,'Auftrags-ID',j.id);
  detail(box,'Kunde',j.kunde_name);
  detail(box,'E-Mail',j.kunde_email);
  detail(box,'Telefon',j.kunde_telefon);

  detail(
   box,
   'Einsatzadresse',
   [j.adresse,j.plz].filter(Boolean).join(', ')
  );

  detail(
   box,
   'Begonnen',
   date(j.bearbeitung_begonnen_am)
  );

  detail(
   box,
   'Abgeschlossen',
   date(j.abgeschlossen_am)
  );

  details.append(box);
  extra.append(details);
  body.append(row);
 }

 if(!visible.length){
  empty(body,8,'Keine passenden Kundenanfragen.');
 }
}

function render(){

 $('totalPartners').textContent=
 partners.filter(p=>!p.archived_at).length;

 $('pendingPartners').textContent=
 partners.filter(p=>effectivePartnerStatus(p)==='pending').length;

 $('onlinePartners').textContent=
 partners.filter(p=>
  effectivePartnerStatus(p)==='approved'&&p.online===true
 ).length;

 $('suspendedPartners').textContent=
 partners.filter(p=>effectivePartnerStatus(p)==='suspended').length;

 $('totalJobs').textContent=jobs.length;

 const states=[
  ['openJobs','pending'],
  ['acceptedJobs','accepted'],
  ['confirmedJobs','confirmed'],
  ['progressJobs','in_progress'],
  ['completedJobs','completed'],
  ['timeoutJobs','timeout']
 ];

 for(const [id,state] of states){

  $(id).textContent=
  jobs.filter(j=>jobState(j)===state).length;

 }

 $('feeTotal').textContent=moneyFormat.format(
  jobs.reduce((sum,j)=>sum+feeCents(j),0)/100
 );

 renderPartners();
 renderJobs();
}

function csvCell(value){

 let v=value==null?'':String(value);

 if(/^[\s]*[=+@-]/.test(v)||/^[\t\r\n]/.test(v)){
  v="'"+v;
 }

 return '"'+v.replace(/"/g,'""')+'"';
}

async function exportJobs(){

 if(!admin||busy||!dataReady)return;

 const gen=generation;

 busy=true;
 controls();

 try{

  if(!(await isAdmin())){
   if(gen===generation)
    await endSession('Keine Administratorberechtigung.');
   return;
  }

  if(gen!==generation||!admin)return;

  const names=new Map(
   partners.map(p=>[p.id,p.betrieb_name])
  );

  const rows=[[
   'Auftrags-ID',
   'Erstellt',
   'Gewerk',
   'PLZ',
   'Status',
   'Partner',
   'Demo-Gebühr EUR',
   'Bearbeitung begonnen',
   'Abgeschlossen'
  ]];

  for(const j of visibleJobs()){

   rows.push([
    j.id,
    date(j.created_at),
    j.gewerk,
    j.plz,
    jobLabel(j),
    names.get(j.partner_id)||j.partner_id||'',
    j.status==='confirmed'
     ?(feeCents(j)/100).toFixed(2).replace('.',',')
     :'',
    date(j.bearbeitung_begonnen_am),
    date(j.abgeschlossen_am)
   ]);

  }

  const csv='\uFEFF'+rows
   .map(row=>row.map(csvCell).join(';'))
   .join('\r\n');

  const url=URL.createObjectURL(
   new Blob([csv],{type:'text/csv;charset=utf-8'})
  );

  const a=document.createElement('a');

  a.href=url;
  a.download='notdienst24-auftraege.csv';

  document.body.append(a);
  a.click();
  a.remove();

  setTimeout(()=>URL.revokeObjectURL(url),1000);

  msg(
   'dashboardMessage',
   'CSV mit '+(rows.length-1)+' Auftrag/Aufträgen erstellt.',
   'success'
  );

 }catch(e){

  if(gen===generation){
   msg(
    'dashboardMessage',
    'CSV-Export fehlgeschlagen: '+e.message,
    'error'
   );
  }

 }finally{

  if(gen===generation){
   busy=false;
   controls();
  }

 }
}

const jobColumns=
'id,created_at,kunde_name,kunde_email,kunde_telefon,adresse,plz,gewerk,beschreibung,status,partner_id,Vermittlungsgebuehr,bearbeitungsstatus,bearbeitung_begonnen_am,abgeschlossen_am';

async function endSession(message){

 closeView();

 $('loginButton').disabled=true;

 try{

  const {error}=await client.auth.signOut({
   scope:'local'
  });

  if(error)throw error;

 }catch(e){

  msg(
   'loginMessage',
   'Abmeldung konnte serverseitig nicht bestätigt werden. Bitte schließen Sie die Seite.',
   'error'
  );

  return;

 }finally{

  $('loginButton').disabled=false;

 }

 msg('loginMessage',message,message?'error':'');
}

async function loadData(gen){

 if(!(await isAdmin())){

  if(gen===generation)
   await endSession('Keine Administratorberechtigung.');

  return false;
 }

 const [p,j]=await Promise.all([
  allRows('partner'),
  allRows('jobs',jobColumns)
 ]);

 if(gen!==generation||!admin)return false;

 partners=p;
 jobs=j;
 dataReady=true;

 render();

 $('updated').textContent=
 'Zuletzt aktualisiert: '+
 new Date().toLocaleTimeString('de-DE');

 return true;
}

async function refresh(){

 if(!admin||busy)return;

 const gen=generation;

 busy=true;

 controls();
 msg('dashboardMessage');

 try{

  await loadData(gen);

 }catch(e){

  if(gen===generation){

   clearData();

   msg(
    'dashboardMessage',
    'Daten konnten nicht geladen werden: '+e.message,
    'error'
   );

  }

 }finally{

  if(gen===generation){
   busy=false;
   controls();
  }

 }
}

async function partnerAction(p,mode){

 if(!admin||busy)return;

 if(partnerMode(p)!==mode||
  (['suspend','remove'].includes(mode)&&hasActiveOrders(p))
 )return;

 const label=({
  approve:'freischalten',
  suspend:'sperren',
  restore:'erneut freischalten',
  remove:'entfernen'
 })[mode];

 const prompt='Partnerbetrieb „'+val(p.betrieb_name)+
  '“ wirklich '+label+'?'+
  (mode==='remove'
   ?'\n\nOhne Auftrags- oder Angebotshistorie wird der Betrieb endgültig entfernt. Andernfalls wird er archiviert. Laufende Aufträge blockieren die Entfernung.'
   :'');

 if(!confirm(prompt))return;

 const gen=generation;

 busy=true;

 controls();
 msg('dashboardMessage');

 try{

  if(!(await isAdmin())){

   if(gen===generation)
    await endSession('Keine Administratorberechtigung.');

   return;
  }

  if(gen!==generation||!admin)return;

  const {data,error}=mode==='approve'

   ?await client.rpc(
    'approve_partner',
    {p_partner_id:p.id}
   )

   :await client.rpc(
    'nd24_admin_partner_action',
    {
     p_partner_id:p.id,
     p_action:mode
    }
   );

  if(error)throw error;

  if(mode!=='approve'&&data!==true){

   throw new Error(
    'Der Partnerstatus wurde nicht geändert. Bitte aktualisieren.'
   );

  }

  if(gen!==generation||!admin)return;

  msg(
   'dashboardMessage',
   mode==='remove'
    ?'Partnerbetrieb wurde aus der regulären Liste entfernt.'
    :mode==='suspend'
     ?'Partnerbetrieb wurde gesperrt.'
     :'Partnerbetrieb wurde freigeschaltet.',
   'success'
  );

  try{

   const loaded=await loadData(gen);
   if(loaded&&mode==='remove'&&gen===generation){
    const remaining=partners.find(row=>row.id===p.id);
    msg('dashboardMessage',
     remaining?.archived_at
      ?'Partnerbetrieb wurde archiviert. Auftrags- und Angebotshistorie bleiben erhalten.'
      :remaining
       ?'Partneraktion erfolgreich. Bitte überprüfe den Partnerstatus.'
       :'Partnerbetrieb wurde endgültig entfernt.',
     'success'
    );
   }

  }catch(e){

   if(gen===generation){

    clearData();

    msg(
     'dashboardMessage',
     'Änderung erfolgreich, Übersicht konnte nicht aktualisiert werden: '+e.message,
     'error'
    );

   }

  }

 }catch(e){

  if(gen===generation){

   msg(
    'dashboardMessage',
    'Partneraktion fehlgeschlagen: '+e.message,
    'error'
   );

  }

 }finally{

  if(gen===generation){
   busy=false;
   controls();
  }

 }
}

async function login(e){

 e.preventDefault();

 $('loginButton').disabled=true;

 msg('loginMessage');

 try{

  const {data,error}=
  await client.auth.signInWithPassword({

   email:$('email').value.trim(),
   password:$('password').value

  });

  $('password').value='';

  if(error)throw error;

  if(!(await isAdmin())){

   await endSession(
    'Dieses Benutzerkonto besitzt keine Administratorberechtigung.'
   );

   return;

  }

  generation++;
  admin=true;

  $('account').textContent=
  data.user?.email||'Administrator';

  $('dashboard').hidden=false;
  $('logout').hidden=false;
  $('login').hidden=true;

  await refresh();

  if(admin){

   timer=setInterval(()=>{
    if(!document.hidden){refresh();void monitoring.load();}
   },30000);

  }

 }catch(e){

  await endSession(
   'Anmeldung fehlgeschlagen: '+e.message
  );

 }finally{

  $('password').value='';
  $('loginButton').disabled=false;

 }
}

try{

 if(!window.supabase){

  throw new Error(
   'Supabase-Bibliothek konnte nicht geladen werden.'
  );

 }

 client=window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
   auth:{
    storageKey:'nd24-admin-auth',
    persistSession:false,
    autoRefreshToken:true,
    detectSessionInUrl:false
   }
  }
 );

 $('loginForm').addEventListener('submit',login);

 $('logout').addEventListener('click',async()=>{
  await endSession('');
 });

 $('refresh').addEventListener('click',refresh);

 $('search').addEventListener('input',renderPartners);

 $('filter').addEventListener('change',renderPartners);

 $('jobSearch').addEventListener('input',renderJobs);

 $('jobFilter').addEventListener('change',renderJobs);

 $('export').addEventListener('click',exportJobs);

 client.auth.onAuthStateChange(event=>{

  if(event==='SIGNED_OUT'&&admin){

   closeView();

   msg(
    'loginMessage',
    'Sitzung beendet. Bitte erneut anmelden.',
    'error'
   );

  }

 });

}catch(e){

 msg('loginMessage',e.message,'error');

 $('loginButton').disabled=true;

}
