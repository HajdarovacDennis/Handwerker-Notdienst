
'use strict';
const SUPABASE_URL='https://hrrerupphqqtmcnhazud.supabase.co';
const SUPABASE_KEY='sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';
const GUEST_KEY='nd24_customer_demo_token_v2';
const CHECKOUT_KEY='nd24_checkout_intent_v1';
const checkoutReturnRequested=new URLSearchParams(window.location.search).get('checkout')==='1';
function checkoutIntent(){
 if(!checkoutReturnRequested||!guestToken())return null;
 try{
  const x=JSON.parse(sessionStorage.getItem(CHECKOUT_KEY)||'null');
  return x&&uuid.test(x.jobId||'')&&uuid.test(x.offerId||'')?x:null;
 }catch{return null}
}
function renderCheckoutIntro(){
 const intent=checkoutIntent();
 $('checkoutLoginHint').hidden=!intent||!!activeUser;
 const finished=completedCheckoutInHistory();
 $('checkoutPanel').hidden=!intent||!activeUser||finished;
 $('checkoutFinished').hidden=!finished;
 if(intent&&activeUser&&!profile){
  $('checkoutHeading').textContent='Dein ausgewähltes Angebot';
  $('checkoutMessage').textContent='Bitte vervollständige zuerst deine Kontaktdaten unten. Das Angebot wird anschließend hier geöffnet.';
  $('checkoutOrder').hidden=true;$('checkoutDetails').replaceChildren();
 }
}
const $=id=>document.getElementById(id);
let client,currentEmail='',activeUser=null,profile=null,requestBusy=false,accountBusy=false,epoch=0,resendAt=0,tick=null,claimAllowed=false,claimCheck=0;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function message(target,text,type=''){let e=$(target);e.textContent=text;e.className='info'+(type?' '+type:'');e.hidden=!text}
function setMode(mode){for(const id of ['loading','login','account'])$(id).hidden=id!==mode;$('logout').hidden=mode!=='account'}
function authError(err){
  if(err?.status===429 || /rate.limit|over_email/i.test(err?.code||''))return 'Zu viele Anfragen. Bitte warte etwas, bevor du es erneut versuchst.';
  return 'Der Vorgang konnte nicht abgeschlossen werden. Bitte prüfe deine Eingaben und versuche es erneut.';
}
function setAuthBusy(v){requestBusy=v;for(const id of ['send','verify','changeEmail','ckLogin'])if($(id))$(id).disabled=v;cooldown()}
function cooldown(){
  const seconds=Math.max(0,Math.ceil((resendAt-Date.now())/1000));
  $('resend').disabled=requestBusy||seconds>0;
  $('resend').textContent=seconds?'Erneut senden ('+seconds+' s)':'Code erneut senden';
}
function guestToken(){try{const t=sessionStorage.getItem(GUEST_KEY);return typeof t==='string'&&uuid.test(t)?t:null}catch{return null}}
function loginScreen(){
  clearKeys();
  resetCheckoutRuntime();
  epoch++;claimCheck++;claimAllowed=false;activeUser=null;profile=null;accountBusy=false;
  $('profileForm').reset();$('jobs').replaceChildren();$('pastJobs').replaceChildren();$('accountEmail').textContent='';
  $('claimPanel').hidden=true;$('claim').disabled=true;$('accountMsg').hidden=true;
  $('accountRequest').hidden=true;$('accountRequestHint').hidden=false;
  $('emailForm').hidden=false;$('codeForm').hidden=true;$('otp').value='';$('sentTo').textContent='';$('email').value='';currentEmail='';
  for(const id of ['refresh','saveProfile','logout'])$(id).disabled=false;
  setMode('login');setAuthBusy(false);renderCheckoutIntro();
}
async function rpc(name,args){const run=epoch;const {data,error}=await client.rpc(name,args||{});if(error?.code==='PT403'&&error.message==='ND24_SESSION_REVOKED'&&activeUser&&run===epoch){
 loginScreen();message('authMsg','Diese Sitzung wurde beendet. Bitte melde dich erneut an.','error');
}if(error)throw error;return data}
async function sendCode(email){
  if(requestBusy)return;
  email=email.trim().toLowerCase();
  if(!email||email.length>254||!$('email').checkValidity())return;
  setAuthBusy(true);message('authMsg','Code wird angefordert …');
  try{
    const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:true}});
    if(error)throw error;
    currentEmail=email;$('sentTo').textContent=email;$('emailForm').hidden=true;$('codeForm').hidden=false;$('otp').value='';
    resendAt=Date.now()+60000;message('authMsg','Falls der Versand erfolgreich war, findest du den Code in deinem Postfach.','ok');$('otp').focus();
  }catch(err){message('authMsg',authError(err),'error')}
  finally{setAuthBusy(false)}
}
async function enterAccount(user){
  clearKeys();resetCheckoutRuntime();const run=++epoch;activeUser=user.id;profile=null;setMode('loading');$('jobs').replaceChildren();$('pastJobs').replaceChildren();
  try{
    const result=await rpc('nd24_get_customer_profile');
    if(run!==epoch)return;
    $('accountEmail').textContent=result.email;
    fillProfile(result.profile);showCustomerSecurity();setMode('account');await Promise.all([loadJobs(run),updateClaimPanel(run)]);if(run===epoch)await syncCheckout(true);
  }catch(err){
    if(run!==epoch)return;
    setMode('account');$('accountEmail').textContent='Angemeldet';$('profileForm').hidden=true;
    message('accountMsg','Kundenprofil konnte nicht geladen werden. Bitte aktualisieren oder abmelden.','error');
  }
}
function fillProfile(p){
  const wasMissing=!profile;
  profile=p||null;$('profileForm').hidden=false;
  if(!profile)$('contactSettings').open=true;
  else if(wasMissing&&checkoutIntent())$('contactSettings').open=false;
  for(const [id,key] of [['name','kunde_name'],['phone','kunde_telefon'],['address','adresse'],['plz','plz']])$(id).value=p?.[key]||'';
  $('claimPanel').hidden=!claimAllowed;$('claim').disabled=!profile||accountBusy||!claimAllowed;
  $('accountRequest').hidden=!profile;
  $('accountRequestHint').hidden=!!profile;
  renderCheckoutIntro();
}
async function updateClaimPanel(run=epoch){
 const seq=++claimCheck;
 claimAllowed=false;
 $('claimPanel').hidden=true;
 $('claim').disabled=true;
 const token=guestToken();
 if(!activeUser||!token||checkoutIntent())return;
 try{
  const status=await rpc('nd24_customer_job_completion',{p_token:token});
  if(run!==epoch||seq!==claimCheck||token!==guestToken())return;
  // A linked job must never be treated as an unclaimed guest request.
  claimAllowed=status?.linked_to_account===false;
  $('claimPanel').hidden=!claimAllowed;
  $('claim').disabled=!profile||accountBusy||!claimAllowed;
 }catch{
  // Fail closed; the status cannot be verified. Refresh is available.
  if(run===epoch&&seq===claimCheck){
   claimAllowed=false;$('claimPanel').hidden=true;$('claim').disabled=true;
  }
 }
}
const el=(tag,text,className)=>{const a=document.createElement(tag);if(text!=null)a.textContent=String(text);if(className)a.className=className;return a};
function date(value){if(!value)return '';const d=new Date(value);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}).format(d)}
// Ein einheitlicher, serverbasierter Auftragsstatus für den ausgewählten
// Demo-Auftrag sowie sämtliche zugeordneten Aufträge im Kundenkonto.
const WORK_STAGES=[
 {value:'not_started',label:'Bestätigt',pill:'confirmed',text:'Der Demo-Auftrag wurde dem Partner zugeordnet.'},
 {value:'in_progress',label:'In Bearbeitung',pill:'working',text:'Der Partner hat mit der Bearbeitung begonnen.'},
 {value:'completed',label:'Abgeschlossen',pill:'complete',text:'Der Partner hat den Auftrag abgeschlossen.'}
];
function workStage(j){
 return j?.status==='confirmed'?WORK_STAGES.findIndex(s=>s.value===j.bearbeitungsstatus):-1;
}
function applyWorkSteps(steps,stage){
 for(const [i,n] of steps.entries()){
  n.className=stage>=0?(i<stage?'done':i===stage?'current':''):'';
  if(i===stage)n.setAttribute('aria-current','step');else n.removeAttribute('aria-current');
 }
}
function jobProgress(j){
 const stage=workStage(j),box=el('section',null,'order-progress job-progress');
 box.append(el('h3','Dein Auftragsstatus'));
 const list=el('ol',null,'order-steps');
 list.setAttribute('aria-label','Auftragsfortschritt');
 const steps=WORK_STAGES.map(s=>el('li',s.label));
 applyWorkSteps(steps,stage);list.append(...steps);box.append(list);
 const msg=stage>=0?WORK_STAGES[stage].text+' '+(stage===2?'Die Bewertung findest du unten.':''):
 'Der Auftrag ist bestätigt. Der Bearbeitungsstatus ist derzeit nicht verfügbar.';
 box.append(el('p',msg,'job-progress-text'));
 return box;
}
function jobStatus(j){
  if(j.status==='confirmed'){
   const stage=workStage(j);
   if(stage===0)return ['Vom Kunden bestätigt','confirmed'];
   if(stage>=0)return [WORK_STAGES[stage].label,WORK_STAGES[stage].pill];
   return ['Bearbeitungsstatus prüfen','waiting'];
  }
  return [{pending:'Anfrage läuft',accepted:'Angenommen',timeout:'Keine Beauftragung',cancelled:'Storniert',canceled:'Storniert',rejected:'Abgelehnt'}[j.status]||'Anfragestatus',['pending','accepted'].includes(j.status)?'waiting':''];
}
function reviewForm(j){
 const form=el('form',null,'review'),ratingGroup=el('fieldset'),solveGroup=el('fieldset');
 const ratingRow=el('div',null,'rating-stars'),solveRow=el('div',null,'solve-options');
 const ratingValue=el('p','Tippe auf die Sterne','rating-value');
 ratingValue.setAttribute('aria-live','polite');
 const feedback=el('p','','review-error');feedback.hidden=true;feedback.setAttribute('role','status');
 const ratings=[],solutions=[];
 const words=['Sehr unzufrieden','Unzufrieden','Teils, teils','Zufrieden','Sehr zufrieden'];
 form.noValidate=true;
 form.append(el('h3','Wie zufrieden bist du mit Notdienst24?'),el('p','Bewerte unsere Vermittlung: die Anfrage, den Ablauf und die Organisation.','review-intro'));
 ratingGroup.append(el('legend','Deine Bewertung für Notdienst24'),ratingRow,ratingValue);
 for(let n=1;n<=5;n++){
  const label=el('label',null,'rating-option'),radio=el('input'),star=el('span','☆','rating-star');
  radio.type='radio';radio.name='rating';radio.value=String(n);radio.required=true;radio.className='rating-radio';
  radio.setAttribute('aria-label',n+' '+(n===1?'Stern':'Sterne')+' – '+words[n-1]);
  star.setAttribute('aria-hidden','true');label.append(radio,star);ratingRow.append(label);
  ratings.push({radio,label,star,n});
 }
 function refreshRating(){
  const score=Number(ratings.find(x=>x.radio.checked)?.radio.value||0);
  for(const x of ratings){
   x.label.className='rating-option'+(x.n<=score?' is-selected':'');
   x.star.textContent=x.n<=score?'★':'☆';
  }
  ratingValue.textContent=score?score+' von 5 · '+words[score-1]:'Tippe auf die Sterne';
  ratingValue.className='rating-value'+(score?' has-value':'');
  feedback.hidden=true;
 }
 for(const x of ratings)x.radio.addEventListener('change',refreshRating);
 solveGroup.append(el('legend','Wurde dein Problem gelöst?'),solveRow);
 for(const [value,title,mark] of [['true','Ja','✓'],['false','Nein','×']]){
  const label=el('label',null,'solve-option'),radio=el('input'),icon=el('span',mark,'solve-mark');
  radio.type='radio';radio.name='solved';radio.value=value;radio.required=true;radio.className='rating-radio';
  icon.setAttribute('aria-hidden','true');label.append(radio,icon,el('span',title));solveRow.append(label);
  solutions.push({radio,label});
 }
 for(const x of solutions)x.radio.addEventListener('change',()=>{
  for(const q of solutions)q.label.className='solve-option'+(q.radio.checked?' is-selected':'');
  feedback.hidden=true;
 });
 const comment=el('textarea'),label=el('label','Kommentar ','review-comment');
 label.append(el('small','(optional)'),comment);
 comment.maxLength=2000;comment.placeholder='Wie war die Vermittlung durch Notdienst24? Bitte keine persönlichen Daten.';
 const publishNote=el('p','Bei einer öffentlichen Bewertung erscheinen Sterne, Problemlösung und Kommentar ohne Kontonamen auf der Demo-Startseite. Bitte keine persönlichen oder vertraulichen Angaben. Du kannst die Veröffentlichung jederzeit zurücknehmen.','publish-choice');
 const publicButton=el('button','Öffentlich bewerten','full review-submit');publicButton.type='button';
 const privateButton=el('button','Privates Feedback senden','full secondary review-submit');privateButton.type='button';
 const actions=el('div',null,'review-actions');actions.append(publicButton,privateButton);
 form.append(ratingGroup,solveGroup,label,publishNote,feedback,actions);
 form.addEventListener('submit',e=>e.preventDefault());
 async function submitReview(publish,button){
  if(accountBusy||!activeUser||!uuid.test(j.id))return;
  const rating=ratings.find(x=>x.radio.checked)?.radio.value;
  const solved=solutions.find(x=>x.radio.checked)?.radio.value;
  if(!/^[1-5]$/.test(rating||'')||!['true','false'].includes(solved)){
   feedback.textContent=!rating?'Bitte wähle eine Sternebewertung.':'Bitte gib an, ob dein Problem gelöst wurde.';
   feedback.hidden=false;(!rating?ratings[0].radio:solutions[0].radio).focus();return;
  }
  if(comment.value.length>2000){feedback.textContent='Der Kommentar darf höchstens 2000 Zeichen enthalten.';feedback.hidden=false;comment.focus();return;}
  feedback.hidden=true;
  publicButton.disabled=privateButton.disabled=true;
  try{
   await accountAction(async run=>{
    const ok=await rpc('nd24_submit_platform_review',{p_job_id:j.id,p_rating:Number(rating),p_problem_geloest:solved==='true',p_kommentar:comment.value.trim(),p_publish:publish});
    if(ok!==true)throw Error('review');if(run!==epoch)return;
    message('accountMsg','Deine Notdienst24-Bewertung wurde gespeichert. Vielen Dank!','ok');await loadJobs(run);
   },button);
  }finally{publicButton.disabled=privateButton.disabled=false;}
 }
 publicButton.addEventListener('click',()=>submitReview(true,publicButton));
 privateButton.addEventListener('click',()=>submitReview(false,privateButton));
 return form;
}
function reviewReceipt(j,publication){
 const box=el('div',null,'review-receipt'),stars=el('div',null,'review-receipt-stars');
 box.append(el('div','✓  Notdienst24-Bewertung gespeichert','review-receipt-head'));
 const score=publication.rating;
 const display=el('span','★'.repeat(score)+'☆'.repeat(5-score),'star-display');
 display.setAttribute('aria-hidden','true');stars.append(display,el('strong',score+' von 5 Sternen'));box.append(stars);
 box.append(el('p',publication.problem_geloest?'Problem gelöst':'Problem nicht gelöst','review-receipt-note'));
 const publicationBox=el('div',null,'review-publication');
 if(!publication||typeof publication.is_public!=='boolean'||typeof publication.kommentar!=='string'){
  publicationBox.append(el('p','Freigabestatus derzeit nicht verfügbar. Bitte aktualisieren.'));box.append(publicationBox);return box;
 }
 if(publication.kommentar.trim())box.append(el('p',publication.kommentar,'review-receipt-comment'));
 const isPublic=publication.is_public;
 publicationBox.append(el('span',isPublic?'Öffentlich freigegeben':'Privat','publication-badge'+(isPublic?' is-public':'')));
 publicationBox.append(el('p',isPublic?'Sterne, Problemlösung und Kommentar sind für Besucher der Demo-Startseite freigegeben.':'Du kannst diese Bewertung freiwillig auf der Demo-Startseite anzeigen lassen.'));
 const toggle=el('button',isPublic?'Veröffentlichung zurücknehmen':'Bewertung veröffentlichen','secondary');toggle.type='button';
 toggle.addEventListener('click',async()=>{
  if(accountBusy||!activeUser||!uuid.test(j.id))return;
  if(!isPublic&&!window.confirm('Sterne, Problemlösung und dein gespeicherter Kommentar werden ohne Kontonamen öffentlich angezeigt. Prüfe, dass der Kommentar keine persönlichen oder vertraulichen Angaben enthält. Bewertung jetzt veröffentlichen?'))return;
  await accountAction(async run=>{
   const ok=await rpc('nd24_set_platform_review_publication',{p_job_id:j.id,p_publish:!isPublic});
   if(ok!==true)throw Error('publication');if(run!==epoch)return;
   message('accountMsg',isPublic?'Die Veröffentlichung wurde zurückgenommen.':'Deine Bewertung wurde für die Demo-Startseite freigegeben.','ok');await loadJobs(run);
  },toggle);
 });
 publicationBox.append(toggle);box.append(publicationBox);
 return box;
}
function liveCustomerJob(j){
 return j.status==='pending'||j.status==='accepted'||(j.status==='confirmed'&&j.bearbeitungsstatus!=='completed');
}
function renderJobs(rows,publicationRows){
 if(!Array.isArray(rows)||rows.some(j=>!j||!uuid.test(j.id||''))||new Set(rows.map(j=>j.id)).size!==rows.length)throw Error('INVALID_JOB_LIST');
 const reviewsAvailable=Array.isArray(publicationRows)&&publicationRows.every(r=>r&&uuid.test(r.job_id)&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&typeof r.problem_geloest==='boolean'&&typeof r.is_public==='boolean'&&typeof r.kommentar==='string');
 const publications=new Map((reviewsAvailable?publicationRows:[]).map(r=>[r.job_id,r]));
 const nextCache=new Map();
 // Only exclude the detailed checkout from the ACTIVE list. Terminal jobs
 // always belong to history, independent of selection, payment panel or token.
 const detailedId=checkoutIsBound()&&checkoutData?checkoutData.id:null;
 const detailedActive=rows.some(j=>j.id===detailedId&&liveCustomerJob(j));
 const active=rows.filter(j=>liveCustomerJob(j)&&j.id!==detailedId);
 const past=rows.filter(j=>!liveCustomerJob(j));
 function line(card,label,value){
  if(!value)return;
  const p=el('p');p.append(el('strong',label+' '),el('span',String(value)));card.append(p);
 }
 function prepareGroup(id,list,emptyText){
  const box=$(id),existing=Array.from(box.children),cards=[];
  if(!list.length)return {box,cards:[el('div',emptyText,'empty')]};
  for(const j of list){
   const sig=JSON.stringify([j,reviewsAvailable,publications.get(j.id)||null]);
   const old=renderedJobCards.get(j.id);
   // Reuse a card only while it is actually mounted in its correct list.
   // A card moved, detached or removed by a prior render is recreated.
   if(old?.sig===sig&&old.card.dataset.jobId===j.id&&existing.includes(old.card)){
    cards.push(old.card);nextCache.set(j.id,old);continue;
   }
   const card=el('article',null,'job'),head=el('div',null,'job-head'),status=jobStatus(j);
   card.dataset.jobId=j.id;
   head.append(el('span',status[0],'pill '+status[1]),el('h3',[j.gewerk||'Anfrage',j.plz?'PLZ '+j.plz:''].filter(Boolean).join(' · ')));
   card.append(head);
   line(card,'Problem:',j.beschreibung);
   line(card,'Eingegangen:',date(j.created_at));
   line(card,'Einsatzadresse:',[j.adresse,j.plz].filter(Boolean).join(', '));
   line(card,'Partner:',j.partner_name);
   if(j.abgeschlossen_am)line(card,'Abgeschlossen:',date(j.abgeschlossen_am));
   if(j.status==='confirmed')card.append(jobProgress(j));
   if(Number.isInteger(j.bewertung))card.append(el('p','Frühere Handwerkerbewertung: '+j.bewertung+' von 5 Sternen (privat)','muted'));
   let reviewRenderOK=true;
   // A rating failure must never remove the underlying completed job.
   try{
    if(publications.has(j.id))card.append(reviewReceipt(j,publications.get(j.id)));
    else if(j.status==='confirmed'&&j.bearbeitungsstatus==='completed'){
     if(reviewsAvailable)card.append(reviewForm(j));
     else card.append(el('p','Notdienst24-Bewertungen konnten nicht geladen werden. Bitte aktualisieren.','muted'));
    }
   }catch{
    reviewRenderOK=false;
    card.append(el('p','Die Bewertungsanzeige konnte nicht geladen werden. Der Auftrag bleibt in deiner Historie.','muted'));
   }
   cards.push(card);if(reviewRenderOK)nextCache.set(j.id,{sig,card});
  }
  return {box,cards};
 }
 // Assemble both lists completely before committing the UI.
 const groups=[
  prepareGroup('jobs',active,detailedActive?'Keine weiteren laufenden Aufträge.':'Aktuell keine laufenden Aufträge.'),
  prepareGroup('pastJobs',past,'Noch keine abgeschlossenen oder beendeten Anfragen.')
 ];
 for(const {box,cards} of groups){
  const previous=Array.from(box.children);
  if(previous.length!==cards.length||previous.some((node,i)=>node!==cards[i]))box.replaceChildren(...cards);
 }
 renderedJobCards=nextCache;
 orderText('pastJobsHeading','Meine Auftragshistorie ('+past.length+')');
}
let lastJobs=[],historySignature='',historyPollBusy=false,historyLoadSeq=0,historyReadFailed=false;
let renderedJobCards=new Map();
function jobSignature(rows){return JSON.stringify(rows)}
function setHistory(rows){
 lastJobs=rows;historySignature=jobSignature(rows);
 updateCheckoutProgress();
}
function completedCheckoutInHistory(){
 const intent=checkoutIntent();
 return !!intent&&!!activeUser&&!!lastJobs.find(j=>j.id===intent.jobId&&j.status==='confirmed'&&j.bearbeitungsstatus==='completed')&&
  Array.from($('pastJobs').children).some(card=>card.dataset.jobId===intent.jobId);
}
async function refreshLiveHistory(){
 if(!activeUser||accountBusy||checkoutBusy||checkoutWrite||historyPollBusy||document.visibilityState==='hidden')return;
 if(!historyReadFailed&&!lastJobs.some(liveCustomerJob))return;
 const run=epoch;historyPollBusy=true;
 try{
  const rows=await rpc('nd24_get_my_customer_jobs');
  if(run===epoch){
   if(historyReadFailed||jobSignature(rows)!==historySignature)await loadJobs(run,rows);
   else message('historyStatus','');
  }
 }catch{
  if(run===epoch){historyReadFailed=true;message('historyStatus','Aktueller Auftragsstatus vorübergehend nicht verfügbar. Die letzte Anzeige bleibt erhalten.','error')}
 }finally{if(run===epoch)historyPollBusy=false;}
}
async function loadJobs(run=epoch,prefetchedRows=null){
 const seq=++historyLoadSeq;
 try{
  const [rows,publications]=await Promise.all([
   prefetchedRows===null?rpc('nd24_get_my_customer_jobs'):Promise.resolve(prefetchedRows),
   rpc('nd24_get_my_platform_reviews').catch(()=>null)
  ]);
  if(run!==epoch||seq!==historyLoadSeq)return false;
  // Commit the lists before publishing the new status. Never mark progress
  // completed while the matching history card has failed to render.
  renderJobs(rows,publications);
  setHistory(rows);historyReadFailed=false;message('historyStatus','');return true;
 }catch{
  if(run===epoch&&seq===historyLoadSeq){
   historyReadFailed=true;
   message('historyStatus','Auftragshistorie konnte nicht aktualisiert werden. Die letzte bestätigte Anzeige bleibt erhalten. Bitte erneut versuchen.','error');
  }
  return false;
 }
}
async function accountAction(action,button){
  if(accountBusy||checkoutWrite||!activeUser)return;const run=epoch;accountBusy=true;
  button.disabled=true;for(const id of ['refresh','claim','saveProfile','logout'])$(id).disabled=true;
  message('accountMsg','');
  try{await action(run)}catch{if(run===epoch)message('accountMsg','Vorgang nicht möglich. Prüfe die Eingaben, deine Anmeldung und gegebenenfalls die E-Mail-Adresse der Gastanfrage.','error')}
  finally{if(run===epoch){accountBusy=false;button.disabled=false;for(const id of ['refresh','saveProfile','logout'])$(id).disabled=false;$('claim').disabled=!profile||!claimAllowed}}
}
$('emailForm').addEventListener('submit',e=>{e.preventDefault();if($('emailForm').reportValidity())sendCode($('email').value)});
$('resend').addEventListener('click',()=>{if(currentEmail&&Date.now()>=resendAt)sendCode(currentEmail)});
$('changeEmail').addEventListener('click',()=>{if(requestBusy)return;currentEmail='';$('otp').value='';$('codeForm').hidden=true;$('emailForm').hidden=false;message('authMsg','');$('email').focus()});
$('otp').addEventListener('input',()=>{$('otp').value=$('otp').value.replace(/[^0-9]/g,'').slice(0,6)});
$('codeForm').addEventListener('submit',async e=>{
  e.preventDefault();const token=$('otp').value;
  if(requestBusy||!currentEmail||!/^\d{6}$/.test(token))return;
  setAuthBusy(true);message('authMsg','Code wird überprüft …');
  try{
    const {data,error}=await client.auth.verifyOtp({email:currentEmail,token,type:'email'});
    if(error||!data?.user||!data?.session)throw error||Error('session');
    $('otp').value='';message('authMsg','');await enterAccount(data.user);
  }catch(err){message('authMsg',err?.status===429?authError(err):'Der Code ist ungültig oder abgelaufen. Bitte prüfe ihn oder fordere einen neuen an.','error')}
  finally{setAuthBusy(false)}
});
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

$('profileForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!$('profileForm').reportValidity())return;
  const name=$('name').value.trim(),phone=nd24NormalizePhone($('phone').value),address=$('address').value.trim(),plz=$('plz').value.trim();
  if(!name||Boolean(address)!==Boolean(plz)){message('accountMsg','Bitte Name und entweder die vollständige Standardadresse oder keine Standardadresse angeben.','error');return}
  if(!phone){message('accountMsg','Bitte eine plausible Telefonnummer mit Vorwahl eingeben.','error');return}
  if(address){const error=nd24AddressError(address,plz);if(error){message('accountMsg',error,'error');return}}
  await accountAction(async run=>{const result=await rpc('nd24_save_customer_profile',{p_name:name,p_telefon:phone,p_adresse:address||null,p_plz:plz||null});if(run!==epoch)return;fillProfile(result.profile);showCustomerSecurity();message('accountMsg','Dein Kundenprofil wurde gespeichert.','ok');await updateClaimPanel(run)},$('saveProfile'));
  await syncCheckout(true);
});
$('claim').addEventListener('click',async()=>{
  const token=guestToken();if(!profile||!token||!claimAllowed)return;
  await accountAction(async run=>{await rpc('nd24_claim_customer_job',{p_token:token});if(run!==epoch)return;claimAllowed=false;$('claimPanel').hidden=true;message('accountMsg','Die Anfrage wurde deinem Kundenkonto hinzugefügt.','ok');await Promise.all([loadJobs(run),updateClaimPanel(run)])},$('claim'));
});
$('refresh').addEventListener('click',async()=>{
 await accountAction(async run=>{
  if(!profile||$('profileForm').hidden){
   const result=await rpc('nd24_get_customer_profile');if(run!==epoch)return;
   fillProfile(result.profile);showCustomerSecurity();
  }
  await loadJobs(run);if(run!==epoch)return;
  await updateClaimPanel(run);
 },$('refresh'));
 if(!completedCheckoutInHistory())await syncCheckout(true);
});
$('logout').addEventListener('click',async()=>{
  if(accountBusy||checkoutWrite)return;
  if(guestToken()&&!confirm('Kundenkonto abmelden? Eine vorhandene Gastanfrage bleibt in diesem Tab erreichbar. Auf gemeinsam genutzten Geräten solltest du nach dem Abmelden auch den Tab schließen.'))return;
  accountBusy=true;
  $('logout').disabled=true;
  try{
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw error;
    loginScreen();
    // Erst nach bestätigter Abmeldung zur Hauptseite wechseln.
    // Replace ersetzt den aktuellen Konto-Eintrag im Browserverlauf.
    if(!checkoutIntent())window.location.replace('./index.html');
  }catch{
    message(activeUser?'accountMsg':'authMsg','Abmelden fehlgeschlagen. Bitte erneut versuchen.','error');
  }finally{accountBusy=false;$('logout').disabled=false}
});
// Kundenkonto – freiwilliger Passkey, E-Mail-Code bleibt verfügbar.
let customerKeysEnabled=false;
function showCustomerSecurity(){
 if(!$('ckPanel'))return;
 $('ckPanel').hidden=false;
 $('ckFallback').hidden=true;
}
function clearKeys(){
 if(!$('ckPanel'))return;
 $('ckFallback').hidden=true;$('ckList').replaceChildren();$('ckPanel').open=false;$('ckPanel').hidden=true;
 message('ckMsg','');$('ckAdd').disabled=false;$('ckReload').disabled=false;$('ckOthers').disabled=false;
}
function setupCustomerKeys(){
 if(!$('ckPanel'))return;
 const auth=client.auth;
 const supported=!!(window.isSecureContext&&window.PublicKeyCredential&&window.navigator?.credentials&&
   typeof auth.signInWithPasskey==='function'&&typeof auth.registerPasskey==='function');
 customerKeysEnabled=!!(auth.passkey?.list&&auth.passkey?.update&&auth.passkey?.delete);
 $('ckLoginBox').hidden=!supported;
 $('ckAdd').hidden=!supported||!customerKeysEnabled;
 $('ckReload').hidden=!customerKeysEnabled;
 $('ckSupport').hidden=supported&&customerKeysEnabled;
 if(!customerKeysEnabled)$('ckSupport').textContent='Die Passkey-Verwaltung ist nicht verfügbar. Bitte lade die Seite neu. Die Anmeldung per E-Mail bleibt möglich.';
 $('ckLogin').addEventListener('click',async()=>{
  if(!supported||requestBusy||activeUser)return;
  setAuthBusy(true);message('authMsg','Bestätige die Anmeldung auf deinem Gerät.');
  try{
   const {data,error}=await auth.signInWithPasskey();
   if(error||!data?.session||!data.user?.id)throw error||Error();
   message('authMsg','');await enterAccount(data.user);
  }catch{
   message('authMsg','Passkey-Anmeldung nicht abgeschlossen. Versuche es erneut oder nutze den E-Mail-Code.','error');
  }finally{setAuthBusy(false)}
 });
 $('ckPanel').addEventListener('toggle',()=>{if($('ckPanel').open)return manageKeys('list')});
 $('ckReload').addEventListener('click',()=>manageKeys('list'));
 $('ckAdd').addEventListener('click',()=>manageKeys('add'));
 $('ckOthers').addEventListener('click',()=>manageKeys('others'));
}
async function manageKeys(op,key,version){
 if(!activeUser||accountBusy||(!customerKeysEnabled&&op!=="others")||!$('ckPanel').open||version!=null&&version!==epoch)return;
 const uid=activeUser,run=epoch,valid=()=>run===epoch&&activeUser===uid;
 const list=$('ckList'),auth=client.auth;
 let label;
 if(op==='rename'){
  const value=window.prompt('Name des Passkeys (maximal 120 Zeichen)',key.friendly_name||'');
  if(value===null)return;
  label=value.trim();
  if(!label||label.length>120||/[\x00-\x1f\x7f]/.test(label)){message('ckMsg','Bitte gib einen Namen mit 1 bis 120 Zeichen ein.','error');return}
 }
 if(op==='delete'&&!window.confirm('Passkey „'+(key.friendly_name||'Ohne Namen')+'“ · '+key.id.slice(0,8)+' wirklich entfernen?\n'+
  (list.children.length===1?'Dies ist der letzte angezeigte Passkey. Prüfe zuerst deinen E-Mail-Zugang.\n':'')+
  'Das gilt für alle synchronisierten Geräte und alle Bereiche dieses Kontos. Offene Sitzungen bleiben bestehen.'))return;
 if(op==='others'&&!window.confirm('Alle anderen Sitzungen dieses Kontos abmelden? Auch andere Bereiche desselben Kontos sind betroffen. Hier bleibst du angemeldet. Passkeys und Push-Abos bleiben bestehen.'))return;
 if(!valid())return;
 accountBusy=true;
 const locks=['ckAdd','ckReload','ckOthers','logout','refresh','saveProfile','claim'];
 for(const id of locks)$(id).disabled=true;
 let saved='';
 message('ckMsg',op==='add'?'Bestätige den neuen Passkey auf deinem Gerät.':op==='list'?'Passkeys werden geladen …':'Änderung wird bestätigt …');
 try{
  if(op==='others'){
   const res=await auth.getUser();
   if(!valid())return;
   if(res.error||res.data?.user?.id!==uid)throw Error();
   const done=await auth.signOut({scope:'others'});
   if(!done||done.error)throw Error();
   if(valid())message('ckMsg','Andere Sitzungen können ihren Zugang nicht mehr verlängern. Bereits angezeigte Daten können noch sichtbar sein.','ok');
   return;
  }
  list.replaceChildren();
  if(op==='add'){
   const {data,error}=await auth.registerPasskey();
   if(error||!data?.id)throw error||Error();
   saved='Passkey eingerichtet. ';
  }else if(op==='delete'||op==='rename'){
   const args={passkeyId:key.id};
   const result=op==='delete'?await auth.passkey.delete(args):await auth.passkey.update({...args,friendlyName:label});
   if(!result||result.error)throw Error();
   saved=op==='delete'?'Passkey entfernt. ':'Name gespeichert. ';
  }
  if(!valid())return;
  const {data,error}=await auth.passkey.list();
  if(!valid())return;
  if(error||!Array.isArray(data)||data.some(k=>!k||typeof k.id!=='string'||!k.id))throw Error();
  message('ckMsg',saved+(data.length===0?'Noch kein Passkey eingerichtet.':data.length===1?'1 Passkey registriert.':data.length+' Passkeys registriert.'),saved?'ok':'');
  for(const item of data){
   const row=el('div',null,'ck-row'),title=(item.friendly_name||'Passkey')+' · '+item.id.slice(0,8);
   const actions=el('div',null,'actions');
   for(const [type,text] of [['rename','Umbenennen'],['delete','Entfernen']]){
    const button=el('button',text,type==='delete'?'ck-remove':'secondary');
    button.type='button';button.setAttribute('aria-label',text+' – '+title);
    button.addEventListener('click',()=>{if(valid()&&list.children.length)return manageKeys(type,item,run)});
    actions.append(button);
   }
   row.append(el('strong',title),el('p','Erstellt am '+(date(item.created_at)||'–')+' · Zuletzt genutzt '+(date(item.last_used_at)||'–'),'muted'),actions);
   list.append(row);
  }
 }catch{
  if(valid())message('ckMsg',saved||op==='list'?saved+'Liste konnte nicht geladen werden. Bitte aktualisieren.':op==='add'?'Einrichtung nicht bestätigt. Prüfe die Liste oder versuche es mit einem anderen Passwortmanager.':'Änderung nicht bestätigt. Bitte prüfe die Verbindung und versuche es erneut.','error');
 }finally{
  if(valid()){
   accountBusy=false;
   for(const id of locks)$(id).disabled=false;
   $('claim').disabled=!profile||!claimAllowed;
  }
 }
}

// Authenticated checkout. Routing IDs are untrusted; ownership, offer and
// deadline are revalidated on the server. No real payment is made here.
let checkoutData=null,checkoutOwner=null,checkoutBusy=false,checkoutWrite=false,
 checkoutBlocked=false,checkoutFresh=false,checkoutOffset=0,checkoutNote='',checkoutShown='';
const orderMoney=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
function resetCheckoutRuntime(){
 checkoutData=null;checkoutOwner=null;checkoutBusy=false;checkoutWrite=false;
 checkoutBlocked=false;checkoutFresh=false;checkoutOffset=0;checkoutNote='';checkoutShown='';
 lastJobs=[];historySignature='';historyPollBusy=false;historyReadFailed=false;historyLoadSeq++;renderedJobCards.clear();
 $('checkoutFinished').hidden=true;orderText('pastJobsHeading','Meine Auftragshistorie');
 $('contactSettings').open=false;
 $('checkoutConsent').checked=false;
 $('checkoutDetails').replaceChildren();$('checkoutOfferChoice').replaceChildren();
 $('checkoutAlternatives').hidden=true;$('checkoutOrder').hidden=true;
 $('checkoutProgress').hidden=true;$('checkoutClock').hidden=true;
 $('checkoutCancel').hidden=true;$('checkoutRetry').hidden=true;
}
function orderPrice(o){
 const a=['anfahrt','notdienstzuschlag','arbeitspreis','materialpauschale','mwst','vermittlungsgebuehr']
  .map(k=>o?.[k]!=null&&o[k]!==''&&Number.isFinite(Number(o[k]))&&Number(o[k])>=0?Number(o[k]):null);
 if(a.some(x=>x===null)||a[4]>100)return null;
 const [travel,extra,hour,material,tax,fee]=a,cents=n=>Math.round((n+Number.EPSILON)*100);
 const net=cents(travel)+cents(extra)+cents(hour)+cents(material),vat=Math.round(net*tax/100);
 return {travel,extra,hour,material,tax,fee,net:net/100,vat:vat/100,gross:(net+vat)/100,total:(net+vat+cents(fee))/100};
}
function orderArrival(o){
 const start=Date.parse(o?.angebot_erstellt_am),mins=Number(o?.ankunft_minuten);
 if(!Number.isFinite(start)||!Number.isInteger(mins)||mins<1||mins>1440)return 'Geplante Ankunft nicht verfügbar';
 const d=new Date(start+mins*60000);
 return 'Geplante Ankunft: '+d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})+' · '+
  d.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' Uhr';
}
function checkoutNow(){return Date.now()+checkoutOffset}
function checkoutPending(){
 return checkoutFresh&&checkoutData?.status==='pending'&&
  Number.isFinite(Date.parse(checkoutData.deadline))&&Date.parse(checkoutData.deadline)>checkoutNow();
}
function availableCheckoutOffers(){
 if(!checkoutPending())return [];
 return (Array.isArray(checkoutData.offers)?checkoutData.offers:[]).filter(o=>
  uuid.test(o.id||'')&&o.status==='offered'&&orderPrice(o)&&Date.parse(o.expires_at)>checkoutNow());
}
function currentCheckoutOffer(){
 const intent=checkoutIntent();
 if(checkoutData?.status==='confirmed')return checkoutData.offers?.find(o=>o.status==='selected')||null;
 return availableCheckoutOffers().find(o=>o.id===intent?.offerId)||null;
}
function checkoutContext(){
 const intent=checkoutIntent(),token=guestToken();
 if(!intent||!token||!activeUser||!profile)return null;
 return {jobId:intent.jobId,offerId:intent.offerId,token,userId:activeUser,run:epoch};
}
function orderContextValid(s,checkSelection=false){
 const now=checkoutContext();
 return !!s&&!!now&&s.run===now.run&&s.userId===now.userId&&s.token===now.token&&
  s.jobId===now.jobId&&(!checkSelection||s.offerId===now.offerId);
}
function checkoutIsBound(){
 const ctx=checkoutContext();
 return !!ctx&&checkoutOwner?.jobId===ctx.jobId&&checkoutOwner?.userId===ctx.userId&&checkoutOwner?.token===ctx.token;
}
function orderText(id,value){if($(id).textContent!==value)$(id).textContent=value}
function renderOrderOffer(o){
 const card=el('div',null,'order-detail'),c=orderPrice(o);
 card.append(el('h3',o.partner_name||'Partnerbetrieb'),el('p',orderArrival(o),'order-eta'));
 if(c){
  const t=el('table',null,'order-prices');t.setAttribute('aria-label','Preisübersicht für eine Arbeitsstunde');
  for(const [label,amount,total] of [
   ['Anfahrt netto',c.travel],['Notdienstzuschlag netto',c.extra],['Arbeitspreis pro Stunde netto',c.hour],
   ['Materialpauschale netto',c.material],['Zwischensumme netto',c.net],['MwSt. ('+c.tax+' %)',c.vat],
   ['Handwerkerkosten brutto (1 Std.)',c.gross],['Vermittlungsgebühr (Demo)',c.fee],['Beispiel-Gesamtpreis',c.total,true]
  ]){
   const row=el('tr',null,total?'order-total':''),th=el('th',label);th.scope='row';
   row.append(th,el('td',orderMoney.format(amount)));t.append(row);
  }
  card.append(t,el('p','Weitere Arbeitszeit oder zusätzlicher Materialbedarf werden separat mit dem Fachbetrieb abgestimmt.','small muted'));
 }
 if(checkoutData?.status==='confirmed'&&o.status==='selected'&&o.partner_phone)card.append(el('p','Telefon: '+o.partner_phone));
 return card;
}
function updateCheckoutProgress(){
 const finished=completedCheckoutInHistory();
 $('checkoutFinished').hidden=!finished;
 if(finished){$('checkoutPanel').hidden=true;$('checkoutProgress').hidden=true;return}
 if(!checkoutData||checkoutData.status!=='confirmed'||!checkoutIsBound()){$('checkoutProgress').hidden=true;return}
 $('checkoutPanel').hidden=false;
 $('checkoutProgress').hidden=false;
 const row=lastJobs.find(j=>j.id===checkoutData.id);
 const stage=workStage(row);
 applyWorkSteps(['orderConfirmed','orderWorking','orderComplete'].map($),stage);
 orderText('checkoutProgressText',stage===2?'Der Partner hat den Auftrag abgeschlossen. Die Bewertung ist in deiner Auftragshistorie verfügbar.':
  stage===1?WORK_STAGES[1].text:stage===0?'Der Demo-Auftrag wurde dem Partner zugeordnet. Die geplante Ankunft findest du oben.':
  'Der Auftrag ist bestätigt. Der Bearbeitungsstatus wird geprüft.');
}
function updateOrderControls(){
 const ctx=checkoutContext(),bound=checkoutIsBound(),o=currentCheckoutOffer(),
  pending=bound&&checkoutPending(),ready=pending&&!!o;
 const locked=checkoutBusy||accountBusy||checkoutWrite;
 $('checkoutOrder').hidden=!ready;
 $('checkoutConsent').disabled=!ready||locked;
 $('checkoutConfirm').disabled=!ready||locked||!$('checkoutConsent').checked;
 $('checkoutCancel').hidden=!(bound&&checkoutData?.status==='pending');
 $('checkoutCancel').disabled=!pending||locked||!Number.isInteger(checkoutData?.search_round);
 $('checkoutRetry').disabled=locked;
 $('checkoutOfferChoice').disabled=locked||!pending;
 $('checkoutClock').hidden=!bound||checkoutData?.status!=='pending';
 if(!$('checkoutClock').hidden){
  const end=Date.parse(checkoutData.deadline),sec=Number.isFinite(end)?Math.max(0,Math.ceil((end-checkoutNow())/1000)):0;
  orderText('checkoutClock','Suchzeit '+String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0'));
  if(sec===0){$('checkoutConsent').checked=false;$('checkoutOrder').hidden=true;$('checkoutConfirm').disabled=true}
 }
 if(ctx&&bound&&checkoutData?.status==='pending'&&!checkoutPending()&&checkoutFresh){
  orderText('checkoutMessage','Die Suchzeit ist abgelaufen. Der endgültige Status wird geprüft.');
 }
}
function renderCheckoutData(){
 renderCheckoutIntro();
 if(!checkoutIsBound()||!checkoutData)return;
 const data=checkoutData,offer=currentCheckoutOffer(),offers=availableCheckoutOffers();
 const fingerprint=JSON.stringify([data.status,offer,offers.map(o=>[o.id,o.partner_name,orderPrice(o)?.total,orderArrival(o)])]);
 if(checkoutShown!==fingerprint){
  checkoutShown=fingerprint;
  $('checkoutConsent').checked=false;
  $('checkoutDetails').replaceChildren(...(offer?[renderOrderOffer(offer)]:[]));
  const select=$('checkoutOfferChoice');select.replaceChildren();
  if(!offer){const placeholder=el('option','Bitte ein verfügbares Angebot wählen');placeholder.value='';placeholder.disabled=true;select.append(placeholder)}
  for(const o of offers){const item=el('option',(o.partner_name||'Partnerbetrieb')+' · '+orderMoney.format(orderPrice(o).total));item.value=o.id;select.append(item)}
  select.value=offer?.id||'';
 }
 $('checkoutAlternatives').hidden=!(data.status==='pending'&&offers.length&&(offers.length>1||!offer));
 $('checkoutRetry').hidden=checkoutFresh||data.status==='confirmed';
 if(data.status==='confirmed'){
  orderText('checkoutHeading','Dein bestätigter Demo-Auftrag');
  orderText('checkoutMessage','Demo-Auftrag erfolgreich bestätigt. Es wurde kein Geld abgebucht.');
 }else if(data.status==='timeout'){
  orderText('checkoutHeading',data.search_closed===true?'Suche beendet':'Suche wird beendet');
  orderText('checkoutMessage',data.search_closed===true?'Die Anfrage wurde nicht beauftragt. Es entstehen keine Kosten.':'Die Angebotszeit ist abgelaufen. Der endgültige Abschluss wird geprüft.');
 }else {
  orderText('checkoutHeading','Dein ausgewähltes Angebot');
  orderText('checkoutMessage',checkoutNote||(!checkoutFresh?'Angebotsstatus momentan nicht verfügbar. Bitte erneut prüfen.':
   !offer?'Das ausgewählte Angebot ist nicht mehr verfügbar. Wähle bei Bedarf ein anderes Angebot.':
    'Die Anfrage ist deinem Kundenkonto zugeordnet. Prüfe die Konditionen und bestätige anschließend ausdrücklich.'));
 }
 updateCheckoutProgress();updateOrderControls();
}
function acceptCheckoutData(data,ctx){
 if(!orderContextValid(ctx)||data?.id!==ctx.jobId||!['pending','confirmed','timeout'].includes(data.status))throw Error('CHECKOUT_STATUS');
 const server=Date.parse(data.server_now);
 if(Number.isFinite(server))checkoutOffset=server-Date.now();
 const changed=checkoutData?.status!==data.status;
 checkoutData=data;checkoutFresh=true;checkoutNote='';
 renderCheckoutData();return changed;
}
async function syncCheckout(force=false){
 const ctx=checkoutContext();
 if(!ctx){renderCheckoutIntro();return}
 if(accountBusy||checkoutBusy||checkoutWrite||(!force&&(checkoutBlocked||checkoutData?.status==='confirmed'||(checkoutData?.status==='timeout'&&checkoutData.search_closed===true))))return;
 checkoutBusy=true;checkoutNote='';checkoutBlocked=false;updateOrderControls();
 try{
  if(!checkoutIsBound()){
   orderText('checkoutMessage','Anmeldung und Zuordnung werden geprüft …');
   const {data,error}=await client.auth.getUser();
   if(error||data?.user?.id!==ctx.userId)throw Error('AUTH');
   if(!orderContextValid(ctx))return;
   const linked=await rpc('nd24_claim_customer_job',{p_token:ctx.token});
   if(!orderContextValid(ctx))return;
   if(linked!==ctx.jobId)throw Error('OWNERSHIP');
   checkoutOwner={jobId:ctx.jobId,userId:ctx.userId,token:ctx.token};
  }
  const status=await rpc('nd24_customer_offers_status',{p_token:ctx.token});
  if(!orderContextValid(ctx))return;
  const changed=acceptCheckoutData(status,ctx);
  if(changed)await loadJobs(ctx.run);
 }catch{
  if(!orderContextValid(ctx))return;
  checkoutFresh=false;$('checkoutConsent').checked=false;
  if(!checkoutIsBound()){
   checkoutBlocked=true;checkoutData=null;checkoutShown='';$('checkoutDetails').replaceChildren();
   orderText('checkoutMessage','Die Anfrage konnte nicht diesem Kundenkonto zugeordnet werden. Bitte prüfe die E-Mail-Adresse oder melde dich mit dem richtigen Konto an.');
  }else{
   checkoutNote='Der Angebotsstatus konnte nicht geprüft werden. Keine Bestätigung möglich, bis die Verbindung wiederhergestellt ist.';
   orderText('checkoutMessage',checkoutNote);
  }
  $('checkoutRetry').hidden=false;
 }finally{if(ctx.run===epoch){checkoutBusy=false;updateOrderControls()}}
}
function changeCheckoutOffer(id){
 if(checkoutBusy||checkoutWrite||accountBusy||!checkoutIsBound()||!availableCheckoutOffers().some(o=>o.id===id))return;
 const intent=checkoutIntent();
 try{sessionStorage.setItem(CHECKOUT_KEY,JSON.stringify({...intent,offerId:id}))}
 catch{checkoutFresh=false;orderText('checkoutMessage','Auswahl konnte nicht gespeichert werden. Bitte erneut prüfen.');updateOrderControls();return}
 checkoutShown='';checkoutNote='';renderCheckoutData();
}
async function confirmCheckout(){
 const ctx=checkoutContext(),offer=currentCheckoutOffer();
 if(!ctx||!offer||!checkoutPending()||!checkoutIsBound()||!$('checkoutConsent').checked||checkoutBusy||accountBusy||checkoutWrite)return;
 checkoutWrite=true;checkoutBusy=true;checkoutNote='';updateOrderControls();
 orderText('checkoutMessage','Bestellung wird abschließend geprüft …');
 try{
  const verified=await client.auth.getUser();
  if(verified.error||verified.data?.user?.id!==ctx.userId||!orderContextValid(ctx,true)||!checkoutPending()||!$('checkoutConsent').checked)throw Error('AUTH_OR_OFFER');
  const data=await rpc('nd24_confirm_customer_offer',{p_token:ctx.token,p_offer_id:ctx.offerId,p_demo_payment_confirmed:true});
  if(!orderContextValid(ctx,true))return;
  if(data?.id!==ctx.jobId||data.status!=='confirmed'||!data.offers?.some(o=>o.status==='selected'&&o.id===ctx.offerId))throw Error('CONFIRM_NOT_VERIFIED');
  acceptCheckoutData(data,ctx);
  await loadJobs(ctx.run);
 }catch{
  if(!orderContextValid(ctx))return;
  checkoutFresh=false;$('checkoutConsent').checked=false;
  orderText('checkoutMessage','Die Bestätigung konnte nicht sicher festgestellt werden. Der Status wird erneut geprüft. Bitte nicht erneut bestellen, bevor der Status feststeht.');
  $('checkoutRetry').hidden=false;
 }finally{
  if(ctx.run===epoch){checkoutWrite=false;checkoutBusy=false;updateOrderControls();if(!checkoutFresh)syncCheckout(true)}
 }
}
async function cancelCheckout(){
 const ctx=checkoutContext(),round=checkoutData?.search_round;
 if(!ctx||!checkoutIsBound()||!checkoutPending()||!Number.isInteger(round)||checkoutBusy||accountBusy||checkoutWrite)return;
 if(!window.confirm('Anfrage wirklich abbrechen? Alle Angebote verfallen. Es entstehen keine Kosten.'))return;
 checkoutWrite=true;checkoutBusy=true;updateOrderControls();
 try{
  const data=await rpc('nd24_cancel_open_search',{p_token:ctx.token,p_expected_round:round});
  if(!orderContextValid(ctx))return;
  acceptCheckoutData(data,ctx);
  if(data.status!=='timeout'||data.search_closed!==true)orderText('checkoutMessage','Die Beendigung wurde noch nicht bestätigt. Bitte Status erneut prüfen.');
  await loadJobs(ctx.run);
 }catch{
  if(!orderContextValid(ctx))return;
  checkoutFresh=false;$('checkoutConsent').checked=false;
  orderText('checkoutMessage','Abbruch nicht bestätigt. Der aktuelle Status wird erneut geprüft.');$('checkoutRetry').hidden=false;
 }finally{if(ctx.run===epoch){checkoutWrite=false;checkoutBusy=false;updateOrderControls();if(!checkoutFresh)syncCheckout(true)}}
}
$('checkoutConsent').addEventListener('change',updateOrderControls);
$('checkoutConfirm').addEventListener('click',confirmCheckout);
$('checkoutCancel').addEventListener('click',cancelCheckout);
$('checkoutRetry').addEventListener('click',()=>syncCheckout(true));
$('checkoutOfferChoice').addEventListener('change',()=>changeCheckoutOffer($('checkoutOfferChoice').value));

async function initialize(){
  if(!window.supabase){$('loading').textContent='Die Anmeldung konnte nicht geladen werden. Bitte lade die Seite erneut.';return}
  try{
    try{window.localStorage.removeItem('nd24-customer-auth-v1')}catch{}
    client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{experimental:{passkey:true},storage:window.sessionStorage,storageKey:'nd24-customer-auth-v2-tab',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    renderCheckoutIntro();
    try{setupCustomerKeys()}catch{
      if($('ckPanel')){
       $('ckLoginBox').hidden=true;$('ckAdd').hidden=true;$('ckReload').hidden=true;$('ckOthers').hidden=true;
       $('ckSupport').hidden=false;$('ckSupport').textContent='Die Sicherheitsfunktionen konnten nicht geladen werden. Bitte aktualisiere die Seite.';
      }
    }
    client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'&&activeUser)loginScreen();else if(event==='SIGNED_IN'&&activeUser&&session?.user?.id!==activeUser)window.location.reload()});
    const {data,error}=await client.auth.getSession();if(error)throw error;
    if(data?.session){
      const res=await client.auth.getUser();if(res.error||!res.data?.user){loginScreen();message('authMsg','Bitte melde dich erneut an.','error');return}
      await enterAccount(res.data.user)
    }else loginScreen();
    tick=setInterval(cooldown,1000);
    setInterval(updateOrderControls,1000);
    setInterval(()=>{if(document.visibilityState!=='hidden')syncCheckout(false)},5000);
    setInterval(refreshLiveHistory,10000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){syncCheckout(false);refreshLiveHistory()}});
  }catch{loginScreen();message('authMsg','Die Verbindung zur Anmeldung konnte nicht hergestellt werden. Bitte versuche es später erneut.','error');$('send').disabled=!client}
}
initialize();
