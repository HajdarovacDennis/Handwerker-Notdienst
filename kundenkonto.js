
'use strict';
const SUPABASE_URL='https://hrrerupphqqtmcnhazud.supabase.co';
const SUPABASE_KEY='sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';
const GUEST_KEY='nd24_customer_demo_token_v2';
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
  epoch++;claimCheck++;claimAllowed=false;activeUser=null;profile=null;accountBusy=false;
  $('profileForm').reset();$('jobs').replaceChildren();$('accountEmail').textContent='';
  $('claimPanel').hidden=true;$('claim').disabled=true;$('accountMsg').hidden=true;
  $('accountRequest').hidden=true;$('accountRequestHint').hidden=false;
  $('emailForm').hidden=false;$('codeForm').hidden=true;$('otp').value='';$('sentTo').textContent='';$('email').value='';currentEmail='';
  for(const id of ['refresh','saveProfile','logout'])$(id).disabled=false;
  setMode('login');setAuthBusy(false);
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
  clearKeys();const run=++epoch;activeUser=user.id;profile=null;setMode('loading');$('jobs').replaceChildren();
  try{
    const result=await rpc('nd24_get_customer_profile');
    if(run!==epoch)return;
    $('accountEmail').textContent=result.email;
    fillProfile(result.profile);showCustomerSecurity();setMode('account');await Promise.all([loadJobs(run),updateClaimPanel(run)]);
  }catch(err){
    if(run!==epoch)return;
    setMode('account');$('accountEmail').textContent='Angemeldet';$('profileForm').hidden=true;
    message('accountMsg','Kundenprofil konnte nicht geladen werden. Bitte aktualisieren oder abmelden.','error');
  }
}
function fillProfile(p){
  profile=p||null;$('profileForm').hidden=false;
  for(const [id,key] of [['name','kunde_name'],['phone','kunde_telefon'],['address','adresse'],['plz','plz']])$(id).value=p?.[key]||'';
  $('claimPanel').hidden=!claimAllowed;$('claim').disabled=!profile||accountBusy||!claimAllowed;
  $('accountRequest').hidden=!profile;
  $('accountRequestHint').hidden=!!profile;
}
async function updateClaimPanel(run=epoch){
 const seq=++claimCheck;
 claimAllowed=false;
 $('claimPanel').hidden=true;
 $('claim').disabled=true;
 const token=guestToken();
 if(!activeUser||!token)return;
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
function jobStatus(j){
  if(j.status==='confirmed'){if(j.bearbeitungsstatus==='completed')return ['Abgeschlossen','complete'];if(j.bearbeitungsstatus==='in_progress')return ['In Bearbeitung','live'];return ['Beauftragt','live']}
  return [{pending:'Anfrage läuft',accepted:'Angenommen',timeout:'Keine Beauftragung',cancelled:'Storniert',canceled:'Storniert',rejected:'Abgelehnt'}[j.status]||'Anfragestatus',''];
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
function renderJobs(rows,publicationRows){
  const reviewsAvailable=Array.isArray(publicationRows)&&publicationRows.every(r=>r&&uuid.test(r.job_id)&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&typeof r.problem_geloest==='boolean'&&typeof r.is_public==='boolean'&&typeof r.kommentar==='string');
  const publications=new Map((reviewsAvailable?publicationRows:[]).map(r=>[r.job_id,r]));
  const box=$('jobs');box.replaceChildren();
  if(!Array.isArray(rows)||!rows.length){box.append(el('div','Noch keine zugeordneten Anfragen. Neue Gastanfragen kannst du in diesem Browser-Tab deinem Konto hinzufügen.','empty'));return}
  for(const j of rows){
    const card=el('article',null,'job'),head=el('div',null,'job-head'),status=jobStatus(j);head.append(el('h3',j.gewerk||'Anfrage'),el('span',status[0],'pill '+status[1]));card.append(head);
    if(date(j.created_at))card.append(el('p',date(j.created_at),'muted'));
    card.append(el('p',[j.adresse,j.plz].filter(Boolean).join(', ')));
    if(j.beschreibung)card.append(el('p',j.beschreibung));
    if(j.partner_name)card.append(el('p','Partner: '+j.partner_name));
    if(j.abgeschlossen_am)card.append(el('p','Abgeschlossen: '+date(j.abgeschlossen_am),'muted'));
    if(Number.isInteger(j.bewertung))card.append(el('p','Frühere Handwerkerbewertung: '+j.bewertung+' von 5 Sternen (privat)','muted'));
    if(publications.has(j.id))card.append(reviewReceipt(j,publications.get(j.id)));
    else if(j.status==='confirmed'&&j.bearbeitungsstatus==='completed'){
     if(reviewsAvailable)card.append(reviewForm(j));
     else card.append(el('p','Notdienst24-Bewertungen konnten nicht geladen werden. Bitte aktualisieren.','muted'));
    }
    box.append(card);
  }
}
async function loadJobs(run=epoch){
 try{
  const [rows,publications]=await Promise.all([
   rpc('nd24_get_my_customer_jobs'),
   rpc('nd24_get_my_platform_reviews').catch(()=>null)
  ]);
  if(run===epoch)renderJobs(rows,publications);
 }catch{if(run===epoch)$('jobs').replaceChildren(el('div','Auftragshistorie konnte nicht geladen werden. Bitte aktualisieren.','empty'));}
}
async function accountAction(action,button){
  if(accountBusy||!activeUser)return;const run=epoch;accountBusy=true;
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
  await accountAction(async run=>{const result=await rpc('nd24_save_customer_profile',{p_name:name,p_telefon:phone,p_adresse:address||null,p_plz:plz||null});if(run!==epoch)return;fillProfile(result.profile);showCustomerSecurity();message('accountMsg','Dein Kundenprofil wurde gespeichert.','ok');await updateClaimPanel(run)},$('saveProfile'))
});
$('claim').addEventListener('click',async()=>{
  const token=guestToken();if(!profile||!token||!claimAllowed)return;
  await accountAction(async run=>{await rpc('nd24_claim_customer_job',{p_token:token});if(run!==epoch)return;claimAllowed=false;$('claimPanel').hidden=true;message('accountMsg','Die Anfrage wurde deinem Kundenkonto hinzugefügt.','ok');await Promise.all([loadJobs(run),updateClaimPanel(run)])},$('claim'));
});
$('refresh').addEventListener('click',async()=>accountAction(async run=>{const result=await rpc('nd24_get_customer_profile');if(run!==epoch)return;fillProfile(result.profile);showCustomerSecurity();await Promise.all([loadJobs(run),updateClaimPanel(run)])},$('refresh')));
$('logout').addEventListener('click',async()=>{
  if(accountBusy)return;
  if(guestToken()&&!confirm('Kundenkonto abmelden? Eine vorhandene Gastanfrage bleibt in diesem Tab erreichbar. Auf gemeinsam genutzten Geräten solltest du nach dem Abmelden auch den Tab schließen.'))return;
  accountBusy=true;
  $('logout').disabled=true;
  try{
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw error;
    loginScreen();
    // Erst nach bestätigter Abmeldung zur Hauptseite wechseln.
    // Replace ersetzt den aktuellen Konto-Eintrag im Browserverlauf.
    window.location.replace('./index.html');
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

async function initialize(){
  if(!window.supabase){$('loading').textContent='Die Anmeldung konnte nicht geladen werden. Bitte lade die Seite erneut.';return}
  try{
    client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{experimental:{passkey:true},storageKey:'nd24-customer-auth-v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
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
  }catch{loginScreen();message('authMsg','Die Verbindung zur Anmeldung konnte nicht hergestellt werden. Bitte versuche es später erneut.','error');$('send').disabled=!client}
}
initialize();
