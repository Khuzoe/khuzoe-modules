import {emptyPlan,rule,validatePlan,normalizeRule,choicesFor,CATALOG,requiredCatalog,zone,motion,staged,eligibleOnce,saveParts,abilities,onTurn,elements,statuses,variables,recipients,charge,timed,amountUsed,kinds,describe,templates,MAX_RULES} from "./khuzoe-rules.mjs";
export {attackOptions} from "./khuzoe-rules.mjs";
const style=`<style>
:host{all:initial;color-scheme:dark;font:14px/1.45 "Signika","Segoe UI",sans-serif;--fg:#f2eade;--low:#c6bbca;--edge:#514450;--gold:#eabf82;--ink:#131119;--tone:#211d27}
*{box-sizing:border-box}dialog{width:min(720px,96vw);max-width:96vw;height:auto;max-height:92dvh;background:var(--ink);border:1px solid #806346;border-radius:14px;color:var(--fg);padding:0;box-shadow:0 20px 65px #000b;font:inherit;overflow:hidden}
dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#09080eb8;backdrop-filter:blur(3px)}
header,footer,.row{display:flex;align-items:center;gap:8px}header{background:linear-gradient(112deg,#302331,#211c27 75%);padding:18px 22px;border-bottom:1px solid var(--edge)}
.icon{display:grid;place-items:center;width:40px;height:40px;border:1px solid #886843;border-radius:12px;background:#1a141c;color:var(--gold);font:28px Georgia}
.eyebrow{font:bold 10px/1.5 "Segoe UI",sans-serif;text-transform:uppercase;letter-spacing:1.75px;color:var(--gold)}
h2{font:23px/1.22 Georgia,serif;margin:3px 0 0;overflow-wrap:anywhere}h3{margin:0;font:18px Georgia;color:var(--gold)}p{margin:0}
main{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:18px 22px;scrollbar-color:#66515d transparent}main>*+*{margin-top:16px}
.between{justify-content:space-between}.grow{flex:1;min-width:0}.wrap{flex-wrap:wrap}
small,.hint{color:var(--low);font-size:12px}.hint{margin-top:7px}.hline{height:1px;background:var(--edge);flex:1}
button,input,select{font:inherit;color:var(--fg);border:1px solid var(--edge);background:#14121a;border-radius:7px;min-height:36px;padding:6px 10px;margin:0}
button{cursor:pointer;background:#2c2632;line-height:1.2;font-size:13px;font-weight:600;transition:background .12s,border-color .12s}
button:hover:not(:disabled){background:#403446;border-color:#c49c71}button:disabled{opacity:.34;cursor:default}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #ffd69b;outline-offset:2px}
.primary{border-color:#e5b675;background:#dfb06f;color:#231610;padding-inline:16px}.primary:hover:not(:disabled){background:#ffcf8d}
.mini{font-size:16px;min-width:30px;min-height:30px;padding:2px 6px;background:transparent;border-color:transparent}.remove{color:#ffb6ad}
.add{color:var(--gold);border:1px dashed #846846;width:auto;min-height:32px;background:#251f24}
.filter{width:min(52%,245px);min-height:32px;font-size:13px;border-radius:20px;padding:5px 12px}
.toggles{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px}
.toggles label{flex:0 1 auto;flex-direction:row;align-items:center;padding:5px 9px;border-radius:8px;color:var(--low);background:#18151e;cursor:pointer;border:1px solid #49414c}
.toggles label:has(input:checked){color:var(--gold);border-color:#986e43;background:#362a24}
.toggles input{width:15px;height:15px;min-height:auto;margin:0 4px 0 0;accent-color:var(--gold)}
.templates{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.templates button{min-height:32px;font-size:12px;color:#ebd3b9;background:#241f29}
label{display:flex;flex-direction:column;gap:4px;color:var(--low);min-width:0;font-size:12px;flex:1}
input,select{width:100%;font-size:14px;padding:5px 8px}input[readonly]{color:var(--low)}
#search{margin-bottom:8px}button[hidden]{display:none}select{min-width:0;text-overflow:ellipsis}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
article{border:1px solid var(--edge);border-radius:10px;padding:13px 15px;background:linear-gradient(125deg,#28222e,#201c26)}
article+article{margin-top:12px}.num{font:bold 12px/1.2 "Segoe UI";color:var(--gold);border-radius:6px;padding:4px 6px;background:#433239}
article .row{margin-bottom:10px}article .row strong{font-size:14px}.summary{color:#e6c6a7;margin-top:12px;padding-top:10px;border-top:1px solid #493c4b;font-size:13px;overflow-wrap:anywhere}
.empty{border:1px dashed var(--edge);padding:20px;text-align:center;border-radius:10px;background:#1c1922;color:var(--low)}
.empty strong{color:var(--fg);display:block;margin-bottom:4px}
footer{padding:14px 22px;border-top:1px solid var(--edge);background:#211c26;flex-wrap:wrap}
output{flex:1;min-width:135px;color:var(--low);font-size:12px;overflow-wrap:anywhere}output.error{color:#ffbdb2}output.ok{color:#b6deb9}
[data-undo]{color:#e4c194;background:transparent;border:0}
@media(max-width:520px){header,main,footer{padding:12px}.grid{grid-template-columns:1fr}article{padding:12px}h2{font-size:20px}.icon{display:none}footer output{flex-basis:100%}.row{gap:4px}footer{justify-content:flex-end}}
</style>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const options=(list,current)=>Object.entries(list).map(([v,label])=>'<option value="'+esc(v)+'"'+(current===v?' selected':'')+'>'+esc(label)+'</option>').join("");
const mini=(key,glyph,label,off=false)=>'<button class="mini '+key+'" data-do="'+key+'" title="'+label+'" aria-label="'+label+'" '+(off?"disabled":"")+'>'+glyph+'</button>';
function card(r,i,n,activities,attacks,catalog,activityTypes){
 const {events,actions,conditions}=choicesFor(r,catalog);
 const turn=onTurn(r),strike=r.action==="strike";
 if((catalog>=3||!Object.keys(attacks).length)&&!strike)delete actions.strike;
 const [ability,dc,dice]=saveParts(r.amount),area=zone(r),curse=r.action==="curse";
 const attackList={"":"Scegli un attacco",...attacks};
 if(strike&&r.kind&&!Object.hasOwn(attackList,r.kind))attackList[r.kind]="Attacco rimosso · scegli di nuovo";
 const save=()=>'<label>'+(r.event==="pulse"?"Tiro salvezza":"TS a fine turno")+'<select data-key="saveAbility">'+options(abilities,ability)+'</select></label><label>CD<input data-key="dc" type="number" min="1" max="40" value="'+esc(dc)+'"></label>';
 const trial=()=>save()+'<label>'+(curse?"Danno a ogni fallimento":"Danno prima del TS")+'<input data-key="dice" maxlength="12" placeholder="1d6" value="'+esc(dice)+'"></label>';
 const custom=({saveEnd:save,curse:trial,hazard:trial,leech:trial,
   echo:()=>field("amount","Dividi i PF recuperati per"),push:()=>field("amount","Spinta in piedi"),pull:()=>field("amount","Trazione in piedi"),
   strike:()=>select("kind","Attacco della scheda",attackList)+select("amount","Numero di attacchi",Object.fromEntries([1,2,3,4,5,6].map(n=>[n,String(n)]))),
   adjust:()=>'<label>Variazione (anche negativa)<input type="number" min="-99" max="99" data-key="amount" value="'+esc(r.amount)+'"></label>',
   tick:()=>'<label>Danno per turno<input data-key="amount" maxlength="12" placeholder="1d6+2" value="'+esc(r.amount)+'"></label>'
 })[r.action];
 const select=(key,label,list)=>'<label>'+label+'<select data-key="'+key+'">'+options(list,r[key])+'</select></label>';
 const field=(key,label,type="number")=>'<label>'+label+'<input autocomplete="off" type="'+type+'" '+(type==="number"?'min="1" max="'+(key==="rounds"||r.when==="below"&&key==="compare"?100:999)+'"':'list="formula" maxlength="80"')+' data-key="'+key+'" value="'+esc(r[key])+'"></label>';
 const passive=r.event==="incoming";
 const steps=staged(r);
 const list=steps?{"":"Scegli il tiro salvezza",...Object.fromEntries(Object.entries(activities).filter(([id])=>!activityTypes[id]||activityTypes[id]==="save"))}:{"":"Tutte le principali",...activities};
 if(r.activity&&!Object.hasOwn(list,r.activity))list[r.activity]="Attività rimossa · scegli di nuovo";
 return '<article data-i="'+i+'"><div class="row"><span class="num">'+String(i+1).padStart(2,"0")+'</span><strong class="grow">'+
   (steps?"Trasformazione del bersaglio":area?"Aura del portatore":curse?"Maledizione":r.action==="echo"?"Cura differita":strike?"Attacco collegato":turn?"Turno del portatore":passive?"Passivo sul portatore":charge(r)?"Cariche":timed(r)?"Effetto a tempo":"Effetto immediato")+'</strong>'+
   mini("up","↑","Sposta prima",i===0)+mini("down","↓","Sposta dopo",i===n-1)+mini("duplicate","⧉","Duplica",n>=MAX_RULES)+mini("remove","×","Elimina regola")+'</div><div class="grid">'+
   select("event","Quando",events)+(!turn&&!passive&&!area&&(steps||Object.keys(list).length>1)?select("activity","Attività",list):"")+
   (area?field("cap","Raggio in piedi"):"")+(passive||steps?"":select("when",area?"Creature interessate":"Se",conditions))+
   (r.when==="element"?select("compare","Tipo di danno",elements):["status","without"].includes(r.when)?select("compare","Condizione",statuses):
   ["below","stacks"].includes(r.when)?field("compare",r.when==="below"?"Soglia PF (%)":"Cariche richieste"):"")+
   select("action","Azione",actions)+
   (steps||turn||strike||passive||area||motion(r)||r.action==="echo"||charge(r)?"":select("target","Su chi",recipients))+
   (kinds(r)?select("kind",steps?"Primo TS fallito":r.action==="regenerate"?"Interrompi per":r.action==="echo"?"Chi riceve la seconda cura":["condition","saveEnd"].includes(r.action)?"Condizione":r.action==="adjust"?"Statistica":r.action==="absorb"?"Danno assorbito":"Tipo di danno",kinds(r)):"")+
    (steps?select("amount","Secondo TS fallito",statuses):"")+
   (custom?custom():"")+(amountUsed(r)?field("amount","Valore o formula","text"):"")+(timed(r)&&r.event!=="aura"?field("rounds","Durata in round"):"")+
   (catalog>=3&&eligibleOnce(r)?'<div class="toggles"><label><input type="checkbox" data-key="once" '+(r.once?"checked":"")+'>Una volta per turno</label><label><input type="checkbox" data-key="ask" '+(r.ask?"checked":"")+'>Chiedi a chi usa la capacità</label></div>':"")+
   (r.action==="add"?field("cap","Massimo cariche"):"")+'</div>'+
   (area?'<p class="hint">L’aura segue il portatore e non lo include. Il raggio parte dal suo bordo. I muri che bloccano la vista la interrompono. '+(r.event==="aura"?"L’effetto termina all’uscita.":r.event==="pulse"?"Un TS per creatura e turno. Un successo dimezza i danni.":"Si attiva al passaggio del confine.")+'</p>':"")+
    (steps?'<p class="hint">Il secondo fallimento sostituisce solo la condizione di questa capacità. Un successo lascia lo stadio invariato. L’icona resta sul token fino alla rimozione.'+(r.action==="progressCurse"?" Rimuovi maledizione funziona solo al primo stadio.":"")+'</p>':"")+
   (r.once?'<p class="hint">Durante il combattimento vale il primo bersaglio valido per turno. Fuori combattimento vale ogni uso.</p>':"")+
   (motion(r)?'<p class="hint">Il bersaglio si muove in linea retta fino al primo ostacolo. Puoi sempre riposizionarlo a mano.</p>':"")+
   (r.action==="legendary"?'<p class="hint">Al TS fallito il proprietario può spendere una Resistenza leggendaria della scheda. Se il massimo è zero si usano le cariche native della capacità. Senza usi il TS resta fallito.</p>':"")+
   (r.action==="echo"?'<p class="hint">Richiede un’attività o un blocco di cura iniziale. Il motore ricorda i PF effettivamente recuperati da ciascuna creatura e li divide per il numero scelto, arrotondando per difetto. La seconda cura scatta una volta, al suo prossimo inizio turno.</p>':"")+
   (r.action==="leech"?'<p class="hint">Al fallimento, la perdita di PF massimi equivale ai danni subiti. Si tiene la riduzione maggiore fino al riposo lungo o a Ristorare superiore. Il portatore recupera metà dei danni anche se il TS riesce.</p>':"")+
   (curse?'<p class="hint">Dopo l’applicazione, ogni attacco mancato o TS fallito infligge il danno. La creatura non recupera PF. Il TS a fine turno termina l’effetto se riesce.</p>':"")+
   (r.action==="regenerate"?'<p class="hint">Funziona tra 1 PF e il massimo. Il danno scelto fa saltare il prossimo inizio turno. Per il vampiro usa regioni o effetti chiamati “Luce solare” o “Acqua corrente” e l’oggetto “Acqua santa”.</p>':"")+
   (strike?'<p class="hint">Un tiro per attacco, alternando i bersagli selezionati. Senza bersagli la sequenza viene saltata. Aggiungi un blocco per ogni attacco diverso.</p>':"")+
   (turn&&r.action!=="regenerate"?'<p class="hint">A ogni turno del portatore, anche senza usare questa capacità. Equipaggia gli oggetti che lo richiedono. Per una rigenerazione scegli “Ferito e con almeno 1 PF”.</p>':"")+
   (r.action==="blockHeal"?'<p class="hint">I PF temporanei e il massimo restano invariati. Per una scadenza con tiro salvezza scegli “Condizione con TS a fine turno”.</p>':"")+
   (r.action==="saveEnd"?'<p class="hint">Il bersaglio ripete il tiro a fine turno. Il primo successo rimuove questa condizione.</p>':"")+
   (passive&&r.action!=="legendary"?'<p class="hint">Sempre sul portatore. Per un oggetto servono equipaggiamento e sintonia, se richiesti. Vale la prima trasformazione applicabile.</p>':"")+
   (r.action==="invert"?'<p class="hint">I danni diventano cure. Le cure diventano danni del tipo scelto. I PF temporanei restano separati.</p>':"")+
   '<p class="summary">'+esc(describe(r,attacks))+'</p></article>';
}
export function openEditor({name,activities={},activityTypes={},attacks={},catalog=CATALOG,charges,plan=emptyPlan(),save,submit="Salva regole",success="Regole salvate",items=null}){
 const host=document.createElement("div");
 const root=host.attachShadow({mode:"open"});
 root.innerHTML=style+'<dialog aria-labelledby="heading"><header><span class="icon" aria-hidden="true">✦</span><div class="grow"><div class="eyebrow">Khuzoe · Automazioni</div><h2 id="heading">'+esc(name)+'</h2></div>'+mini("close","×","Chiudi")+
 '</header><main><div id="pick"></div><div><div class="row"><h3>Modelli</h3><span class="hline"></span>'+(catalog>=3?'<input type="search" class="filter" placeholder="Cerca modello…" aria-label="Cerca modello">':'<small>Aggiungi alle regole</small>')+'</div><div class="templates">'+
 Object.entries(templates).filter(([,t])=>t.rules.every(r=>requiredCatalog(r)<=catalog)).map(([k,t])=>'<button data-template="'+k+'">'+esc(t.name)+'</button>').join("")+
 '<button data-do="sequence" hidden>Multiattacco</button></div></div><div class="row"><h3 id="count"></h3><span class="hline"></span><small id="state"></small><button class="add" data-do="add" aria-label="Aggiungi regola">＋ Regola</button></div><div id="rules"></div>'+
 '<details><summary>Formule e ordine di esecuzione</summary><p class="hint">Le regole si attivano dall’alto in basso. Una regola sull’utilizzatore si attiva una volta e somma i valori dei bersagli validi. Le cariche restano sull’elemento fino al consumo o all’azzeramento. Per ogni quota di danno o cura vale la prima trasformazione applicabile. Gli effetti temporanei hanno precedenza sui passivi.</p>'+
 '<p class="hint">Esempi · 1d6 + @prof, @damage / 2. Usa + - * / e dividi per un intero positivo. Arrotondamento per difetto.</p><p class="hint">'+
 Object.entries(variables).map(([k,v])=>esc("@"+k+" "+v)).join(" · ")+'</p></details><datalist id="formula">'+options(Object.fromEntries(Object.entries(variables).map(([k,v])=>["@"+k,v])))+'</datalist></main>'+
 '<footer><output aria-live="polite"></output><button data-undo data-do="undo">Annulla</button><button data-do="cancel">Chiudi</button><button class="primary" data-do="save">'+esc(submit)+'</button></footer></dialog>';
 const $=s=>root.querySelector(s),dialog=$("dialog"),out=$("output"),panel=$("#rules");
 let index=0,original,working,history=[],busy=false,discard=false;
 const notice=(message,mode="")=>{out.textContent=message;out.className=mode;};
 if($(".filter")){
   const filter=$(".filter"),choices=Array.from(root.querySelectorAll("[data-template]"));
   const terms=choices.map(b=>{
     const k=b.dataset.template,t=templates[k];
     const alias={vampire:"Karla",ezzat:"Ezzat",vitality:"Pozione Sanguigna",blood:"Pozione Sanguigna",decay:"Fioritura del Falso Patto"};
     const detail=t.rules.map(r=>describe(r)).join(" · ");
     b.title=detail;
     return [t.name,alias[k],detail].join(" ").toLocaleLowerCase("it");
   });
   const empty=document.createElement("small");
   empty.hidden=true;empty.textContent="Nessun modello trovato. Puoi creare una regola.";
   $(".templates").append(empty);
   filter.oninput=()=>{
     const term=filter.value.trim().toLocaleLowerCase("it");
     choices.forEach((b,i)=>b.hidden=!terms[i].includes(term));
     empty.hidden=choices.some(b=>!b.hidden);
   };
 }
 const dirty=()=>JSON.stringify(working)!==JSON.stringify(original);
 function load(i){
   index=i;const item=items?.[i];
   original=structuredClone(item?.plan??plan);
   validatePlan(original,undefined,{catalog});
   working=structuredClone(original);history=[];discard=false;
   if(item){activities=item.activities;activityTypes=item.activityTypes??{};charges=item.charges;attacks=item.attacks?.()??{};}
   notice("Le regole si eseguono in ordine.");
   render();
 }
 function render(){
   const n=working.rules.length;
   $('[data-do="sequence"]').hidden=catalog!==2||!Object.keys(attacks).length;
   panel.innerHTML=n?working.rules.map((r,i)=>card(r,i,n,activities,attacks,catalog,activityTypes)).join(""):'<div class="empty"><strong>Nessuna regola aggiuntiva</strong>Scegli un modello o crea la prima regola. Le automazioni esistenti restano attive.</div>';
   $("#count").textContent="Regole · "+n;
   $("#state").textContent=charges!=null?"Cariche attuali · "+charges:"";
   $(".add").disabled=n>=MAX_RULES;
   update();
 }
 function update(){
   discard=false;
   $('[data-do="cancel"]').textContent="Chiudi";
   $("[data-undo]").disabled=!history.length;
   $('[data-do="save"]').disabled=!dirty();
   if($("#item"))$("#item").disabled=dirty();
   if($("#search"))$("#search").disabled=dirty();
 }
 function remember(){
   history.push(structuredClone(working));if(history.length>40)history.shift();
   notice("Modifiche da salvare");
 }
 function close(){
   if(busy)return;
   if(dirty()&&!discard){discard=true;notice("Chiudi di nuovo per scartare le modifiche.","error");$('[data-do="cancel"]').textContent="Scarta";return;}
   dialog.close();
 }
 if(items){
   if(!items.length)throw Error("La scheda non contiene elementi modificabili.");
   $("#pick").innerHTML='<label>Incantesimo, capacità o oggetto<select id="item">'+options(Object.fromEntries(items.map((x,i)=>[String(i),x.name])),"0")+'</select></label>';
   $("#item").onchange=e=>load(Number(e.target.value));
   if(items.length>12){
     const search=document.createElement("input");search.type="search";search.id="search";search.placeholder="Filtra gli elementi della scheda…";
     search.setAttribute("aria-label","Filtra gli elementi");$("#pick").prepend(search);
     search.oninput=()=>{
       const term=search.value.trim().toLocaleLowerCase("it");
       const options=Array.from($("#item").options);
       for(const opt of options)opt.hidden=!opt.text.toLocaleLowerCase("it").includes(term);
       const match=options.find(opt=>!opt.hidden);
       if(match){$("#item").value=match.value;load(Number(match.value));}
       else{options[index].hidden=false;notice("Nessuna corrispondenza. Resta selezionato l’elemento precedente.","error");}
     };
   }
 }else $("#pick").remove();
 panel.addEventListener("input",e=>{
   const ctrl=e.target,key=ctrl.dataset.key;
   if(!key||busy)return;
   const el=ctrl.closest("article"),i=Number(el.dataset.i),r=working.rules[i];
   remember();
   if(["saveAbility","dc","dice"].includes(key)){
     const parts=saveParts(r.amount);
     parts[["saveAbility","dc","dice"].indexOf(key)]=ctrl.value;
     r.amount=parts[0]+":"+parts[1]+(r.action==="curse"||r.event==="pulse"?"/"+parts[2]:"");
   }else if(key==="once"||key==="ask"){if(ctrl.checked)r[key]=true;else delete r[key];}
   else r[key]=["rounds","cap"].includes(key)?Number(ctrl.value):ctrl.value;
   if(ctrl.tagName==="SELECT"||ctrl.type==="checkbox"){
     if(key==="event"){
       r.cap=0;
       const allowed=choicesFor(r,catalog);
       if(!Object.hasOwn(allowed.actions,r.action)){r.action=r.event==="incoming"?"invert":r.event==="aura"?"resist":r.event==="pulse"?"hazard":"heal";r.amount="";r.kind="";}
       if(!Object.hasOwn(allowed.conditions,r.when))r.when="always";
     }
     if(key==="action"){r.amount="";r.kind="";if(!zone(r))r.cap=0;if(!Object.hasOwn(choicesFor(r,catalog).conditions,r.when))r.when="always";}
     if(key==="when")r.compare="";
     if(key==="action"&&staged(r)&&activityTypes[r.activity]!=="save"){
       const saves=Object.keys(activities).filter(id=>activityTypes[id]==="save");
       r.activity=saves.length===1?saves[0]:"";
     }
     working.rules[i]=normalizeRule(r);
     render();
     panel.querySelector('[data-i="'+i+'"] [data-key="'+key+'"]')?.focus({preventScroll:true});
   }else{el.querySelector(".summary").textContent=describe(r,attacks);update();}
 });
 root.addEventListener("click",async e=>{
   const btn=e.target.closest("button");if(!btn||busy)return;
   const cmd=btn.dataset.do,rules=working.rules,i=Number(btn.closest("article")?.dataset.i);
   if(cmd==="close"||cmd==="cancel")return close();
   if(cmd==="save"){
     try{
       validatePlan(working,activities,{attacks,catalog});busy=true;dialog.inert=true;notice("Salvataggio…");
       await save(structuredClone(working),index);
       original=structuredClone(working);history=[];if(items)items[index].plan=structuredClone(working);
       if(charges!=null&&!working.rules.some(charge)){
         charges=0;$("#state").textContent="Cariche attuali · 0";
       }
       update();notice(success,"ok");
     }catch(error){notice(error.message,"error");}
     finally{busy=false;dialog.inert=false;}
     return;
   }
   if(cmd==="undo"){if(history.length)working=history.pop();notice(dirty()?"Modifiche da salvare":"Modifiche annullate");render();return;}
   const add=cmd==="sequence"?[rule({action:"strike",kind:Object.keys(attacks)[0]??"",amount:"2"})]:templates[btn.dataset.template]?.rules;
   if(rules.length+(add?.length??(["add","duplicate"].includes(cmd)?1:0))>MAX_RULES)return notice("Massimo 12 regole per elemento.","error");
   remember();
   if(add){
     const rows=structuredClone(add);
     if(catalog>=3){
       for(const row of rows){
         const type=row.event==="failedSave"?"save":row.action==="echo"&&rows.length===1?"heal":null;
         if(!type)continue;
         const ids=Object.keys(activities).filter(k=>activityTypes[k]===type);
         if(ids.length===1)row.activity=ids[0];
         else notice(ids.length?"Scegli l’attività da collegare.":type==="save"?"Verifica che il tiro salvezza sia già previsto nell’attività.":"Per la cura iniziale scegli la pozione completa oppure collega un’attività di cura.");
       }
       if(btn.dataset.template==="vitality")notice("Include la cura iniziale. Usala solo se la capacità non cura già.");
       const filter=$(".filter");if(filter?.value){filter.value="";filter.oninput();}
     }
     rules.push(...rows);
   }
   else if(cmd==="add")rules.push(rule());
   else if(cmd==="remove")rules.splice(i,1);
   else if(cmd==="duplicate")rules.splice(i,0,structuredClone(rules[i]));
   else if(cmd==="up"||cmd==="down"){const j=i+(cmd==="up"?-1:1);[rules[i],rules[j]]=[rules[j],rules[i]];}
   render();
   if(add||cmd==="add")panel.lastElementChild?.scrollIntoView({block:"start"});
 });
 dialog.oncancel=e=>{e.preventDefault();close();};
 dialog.onclose=()=>host.remove();
 load(0);document.body.append(host);dialog.showModal();
 return host;
}
