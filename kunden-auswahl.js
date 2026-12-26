
// Sichtbare Radio-Karten synchronisieren mit den vorhandenen Auswahlfeldern.
// Das bestehende Anfrage- und Sortierscript bleibt unverändert.
(function(){
 const trade = document.getElementById('trade');
 const sort = document.getElementById('sort');
 const tradeChoices = document.getElementById('tradeChoices');
 const sortChoices = document.getElementById('sortChoices');
 function syncTrade(){
  const choice = tradeChoices.querySelector('input:checked');
  trade.value = choice ? choice.value : '';
  refreshRequestError('trade');
 }
 function syncSort(){
  const choice = sortChoices.querySelector('input:checked');
  const value = choice ? choice.value : 'price';
  if(sort.value !== value){
   sort.value = value;
   sort.dispatchEvent(new Event('change', {bubbles:true}));
  }
 }
 tradeChoices.addEventListener('change',syncTrade);
 sortChoices.addEventListener('change',syncSort);
 // Native Radio-Validierung + Synchronisierung vor dem bestehenden Submit-Handler.
 document.getElementById('requestForm').addEventListener('submit',syncTrade,true);
 // Native Formularrücksetzung setzt Radio-Karten und ursprünglichen Select zurück.
 window.addEventListener('pageshow',function(){syncTrade();syncSort()});
 syncTrade();
 syncSort();
})();
