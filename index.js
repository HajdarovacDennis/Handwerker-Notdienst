
'use strict';
(() => {
 const SUPABASE_URL='https://hrrerupphqqtmcnhazud.supabase.co';
 const SUPABASE_KEY='sb_publishable_5n8zeKWNW6FDHGoekFrk5g_c0GEJz5N';
 const $=id=>document.getElementById(id);
 const number=new Intl.NumberFormat('de-DE');
 const decimal=new Intl.NumberFormat('de-DE',{minimumFractionDigits:1,maximumFractionDigits:1});
 let client=null,busy=false,lastFetch=0;
 function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=String(text);
  if(cls)node.className=cls;
  return node;
 }
 function showStatus(text){
  $('reviewStatus').textContent=text;
  $('reviewStatus').hidden=false;
  $('reviewContent').hidden=true;
  $('publicReviewList').replaceChildren();
 }
 function reviewCard(review){
  const card=el('article',null,'public-review'),head=el('div',null,'public-review-top');
  const score=review.rating;
  const stars=el('span','★'.repeat(score),'public-review-stars');
  stars.append(el('span','☆'.repeat(5-score),'empty-stars'));
  stars.setAttribute('aria-hidden','true');
  head.append(stars,el('span',score+' / 5 Sterne','public-review-score'));card.append(head);
  card.append(el('span',review.problem_geloest?'✓  Problem gelöst':'–  Problem nicht gelöst','public-review-result'+(review.problem_geloest?'':' unresolved')));
  const comment=review.kommentar.trim();
  if(comment.length>220){
   const details=el('details');
   details.append(el('summary',comment.slice(0,180).trim()+' … weiterlesen'),el('p',comment,'public-review-comment'));card.append(details);
  }else if(comment)card.append(el('p',comment,'public-review-comment'));
  card.append(el('p','Notdienst24 · Abgeschlossener Demo-Auftrag','public-review-source'));
  return card;
 }
 function render(data){
  const count=Number(data?.review_count),solved=Number(data?.solved_count),average=Number(data?.average_rating);
  if(!data||data.review_count==null||data.solved_count==null||
     !Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(solved)||solved<0||solved>count||
     !Array.isArray(data.reviews))throw Error('Unerwartete Antwort');
  if(!count){showStatus('Noch keine veröffentlichten Notdienst24-Bewertungen.');return;}
  if(data.average_rating==null||!Number.isFinite(average)||average<1||average>5)throw Error('Ungültiger Durchschnitt');
  const reviews=data.reviews;
  if(reviews.length!==Math.min(count,12)||!reviews.every(r=>Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&typeof r.problem_geloest==='boolean'&&typeof r.kommentar==='string'&&r.kommentar.length<=4000))throw Error('Ungültige Bewertungsliste');
  $('reviewAverage').textContent=decimal.format(average);
  $('reviewStarsFill').style.width=(average/5*100)+'%';
  $('reviewCount').textContent=number.format(count)+(count===1?' veröffentlichte Bewertung':' veröffentlichte Bewertungen');
  $('reviewSolvedPercent').textContent=number.format(Math.round(solved/count*100))+' %';
  $('reviewSolvedCount').textContent=number.format(solved)+' von '+number.format(count)+' Bewertungen';
  const list=$('publicReviewList');list.replaceChildren();
  for(const review of reviews)list.append(reviewCard(review));
  $('publicReviewListNote').hidden=count<=reviews.length;
  $('publicReviewListNote').textContent=count>reviews.length?'Die 12 zuletzt freigegebenen Bewertungen.':'';
  $('reviewStatus').hidden=true;
  $('reviewContent').hidden=false;
 }
 async function loadReviews(force=false){
  if(busy||(!force&&Date.now()-lastFetch<5000))return;
  busy=true;
  try{
   if(!client){
    if(!window.supabase)throw Error('Verbindung nicht verfügbar');
    // Die Startseite verwendet nie die Anmeldesitzung eines Kunden oder Partners.
    client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
     auth:{storageKey:'nd24-public-reviews',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
    });
   }
   const result=await client.rpc('nd24_get_public_platform_reviews');
   if(result.error)throw result.error;
   render(result.data);
  }catch(e){showStatus('Bewertungen sind momentan nicht verfügbar.')}
  finally{lastFetch=Date.now();busy=false;}
 }
 loadReviews(true);
 window.addEventListener('pageshow',event=>{if(event.persisted)loadReviews(true)});
 window.addEventListener('focus',()=>loadReviews());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadReviews()});
})();
