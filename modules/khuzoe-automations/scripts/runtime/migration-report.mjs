import {activity,buildReport,exportText,labels,readReference,saveDetailed,scanStats,supplement} from "./migration-audit.mjs";
import {displayValues} from "./migration-values.mjs";
import {requireGM} from "./migration-world.mjs";

function node(tag,text,cls){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
function button(text,cls){
 const el=node("button",text,cls);
 el.type="button";return el;
}
function filter(title,options){
 const el=node("select");el.setAttribute("aria-label",title);
 for(const [id,label]of Object.entries(options))el.add(new Option(label,id));
 return el;
}
function details(card,rows){
 const box=node("details",null,"kma-card"),summary=node("summary");
 const title=node("span");
 title.append(node("strong",card.name),node("small",rows.map(r=>r.group).join(" · ")));
 const tag=node("span",labels[rows[0].state],"kma-tag");
 tag.dataset.state=rows[0].state;
 summary.append(node("span",card.type,"kma-type"),title,tag);
 box.append(summary);
 box.ontoggle=()=>{
  if(!box.open||box.children.length>1)return;
  box.append(node("small",card.key+" · "+activity(card),"kma-id"));
  for(const row of rows){
   const part=node("section",null,"kma-section");
   part.append(node("b",row.group),node("small",row.origin));
   for(const line of row.lines)part.append(node("div",line,"kma-delta"));
   if(row.note)part.append(node("div",row.note,"kma-notice"));
   if(row.current){
    const show=node("details",null,"kma-values"),lines=displayValues(row.current);
    show.open=!!row.missing;
    show.append(node("summary","Valori attuali"));
    show.append(node("div",lines.join("   ·   ")||"Nessuna voce standard."));
    part.append(show);
   }
   part.append(node("p",row.impact));box.append(part);
  }
 };
 return box;
}

export function reportPanel(report,signal){
 const {before,now,cards,changed,states,missing,verified,unreadable}=report;
 const root=node("section",null,"km-integrity");
 const heading=node("div",null,"kma-overview");
 const summary=node("div");
 summary.append(node("strong",before?changed+" schede con differenze":"Primo controllo"),
  node("small",now.actors.length+" schede · "+unreadable+" illeggibili"+(before?" · "+states+" variazioni di stato e risorse":"")));
 const save=button("Esporta TXT","kma-primary");
 save.title="Esporta tutte le differenze, anche quelle fuori dal filtro. Il riferimento resta invariato.";
 if(before)heading.append(summary,save);
 else heading.append(summary);
 root.append(heading);
 if(before){
  root.append(node("small","Riferimento del "+new Date(before.at).toLocaleString("it-IT")+" · "+report.linked+
    " schede con differenze hanno profili Khuzoe. Un collegamento da solo non identifica la causa."));
  if(missing||verified||before.partial)root.append(node("div",(before.partial?"Dettagli locali illeggibili. ":"")+
   "Riferimento precedente · "+verified+" gruppi verificati tramite impronta, "+missing+
   " senza valori storici. Esporta il TXT prima di sostituirlo.","kma-notice"));
 }else root.append(node("div","Nessun riferimento per questo mondo, browser e account GM. Salvalo prima di cambiare i moduli. Per completare un TXT già esportato usa la copia precedente.","kma-notice"));
 const names=node("input");names.type="checkbox";
 const options=node("div",null,"kma-options");
 if(before){
  const include=node("label");
  include.append(names,document.createTextNode("Includi nomi di schede, oggetti ed effetti"));
  options.append(include);
 }
 const file=node("input");file.type="file";file.accept=".txt,text/plain";file.hidden=true;
 const complete=button("Completa TXT da copia");
 complete.title="Solo su una copia isolata con le regole precedenti. Seleziona il TXT ottenuto dopo il collegamento.";
 const copy=button("Copia TXT","kma-copy");
 copy.hidden=true;
 options.append(copy,complete,file);root.append(options);
 const feedback=node("small",before?"Il TXT contiene tutte le differenze, le versioni dei moduli e i dati tecnici di gioco. Rimane sul tuo computer.":
  "Il riferimento dettagliato resta in questo browser. L’operazione non modifica le schede.","kma-status");
 feedback.setAttribute("role","status");root.append(feedback);
 const initial=feedback.textContent;
 let prepared;
 function resetText(){
  prepared=undefined;copy.hidden=true;
  root.querySelector(".kma-manual")?.remove();
  feedback.textContent=initial;
 }
 names.onchange=resetText;
 function download(text,tag,description){
  requireGM();
  prepared=text;copy.hidden=false;
  copy.textContent=tag==="completo"?"Copia TXT completo":"Copia TXT";
  const filename="khuzoe-integrita-"+tag+"-"+new Date().toISOString().slice(0,19).replaceAll(":","-")+".txt";
  // Game._onClickHyperlink opens document links in a new window, including
  // blob URLs. Foundry's own exporter dispatches on a detached anchor.
  try{
   foundry.utils.saveDataToFile("\uFEFF"+text,"text/plain;charset=utf-8",filename);
   feedback.textContent=description+" Se il file non compare, usa «"+copy.textContent+"».";
  }catch{
   feedback.textContent="Salvataggio non disponibile. Usa «"+copy.textContent+"» e incolla il testo in un file .txt.";
  }
 }
 copy.onclick=async()=>{
  if(!prepared||signal.aborted||!game.user?.isGM)return;
  const text=prepared;
  try{
   await navigator.clipboard.writeText(text);
   if(text!==prepared||!root.isConnected)return;
   root.querySelector(".kma-manual")?.remove();
   feedback.textContent="Testo copiato. Incollalo in Blocco note e salvalo come file .txt. Riferimento invariato.";
  }catch{
   if(text!==prepared||!root.isConnected||!game.user?.isGM)return;
   const area=root.querySelector(".kma-manual")??node("textarea",null,"kma-manual");
   area.readOnly=true;area.setAttribute("aria-label","Testo del report da copiare");
   area.spellcheck=false;area.value=text;feedback.after(area);area.focus();area.select();
   feedback.textContent="Testo selezionato. Premi Ctrl+C o ⌘C, poi incollalo in un file .txt.";
  }
 };
 let busy=false;
 const run=async fn=>{
  if(busy||signal.aborted)return;
  resetText();
  busy=true;save.disabled=complete.disabled=names.disabled=true;
  feedback.textContent="Preparazione TXT…";
  try{await fn();}catch(e){feedback.textContent=e.message||"Esportazione non riuscita.";}
  finally{save.disabled=complete.disabled=names.disabled=false;busy=false;}
 };
 save.onclick=()=>run(async()=>{
  const text=await exportText(report,names.checked,signal);
  if(!root.isConnected)return;
  download(text,"confronto","Salvataggio richiesto. Riferimento invariato.");
 });
 complete.onclick=()=>file.click();
 file.onchange=()=>{
  const selected=file.files[0];file.value="";
  if(selected)run(async()=>{
   if(selected.size>64*1024*1024)throw Error("Il TXT supera 64 MB.");
   const extra=await supplement(await selected.text(),now,signal);
   if(!root.isConnected)return;
   download(extra.text,"completo","TXT completo · "+extra.verified+" gruppi verificati, "+extra.missing+" non verificati.");
  });
 };
 if(!cards.length){
  if(before)root.append(node("p","Nessuna differenza rilevata nei gruppi controllati."));
  return root;
 }
 const bar=node("div",null,"kma-bar"),query=node("input");
 query.type="search";query.placeholder="Cerca scheda, codice o valore…";query.setAttribute("aria-label",query.placeholder);
 query.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();e.stopPropagation();}};
 const type=filter("Schede",{"":"PG e PNG",PG:"Solo PG",PNG:"Solo PNG"});
 const focus=filter("Esito",{"":"Tutti gli esiti",...labels});
 const group=filter("Gruppo",{"":"Tutti i gruppi",...Object.fromEntries(report.totals.map(([k,n])=>[k,k+" ("+n+")"]))});
 bar.append(query,type,focus,group);
 const list=node("div",null,"kma-list"),pages=node("div",null,"kma-pages");
 const prev=button("Indietro"),next=button("Avanti"),count=node("small");
 pages.append(prev,count,next);root.append(bar,list,pages);
 let page=0;
 const draw=()=>{
  const q=query.value.toLocaleLowerCase().trim(),size=24,visible=[];
  for(const c of cards){
   if(type.value&&type.value!==c.type)continue;
   const rows=c.rows.filter(r=>(!group.value||group.value===r.group)&&(!focus.value||focus.value===r.state)&&
    (!q||[c.name,c.key,r.group,...r.lines].join(" ").toLocaleLowerCase().includes(q)));
   if(rows.length)visible.push([c,rows]);
  }
  const total=Math.max(1,Math.ceil(visible.length/size));
  page=Math.max(0,Math.min(page,total-1));
  count.textContent=visible.length+(visible.length===1?" scheda":" schede")+" · Pagina "+(page+1)+" di "+total;
  prev.disabled=!page;next.disabled=page+1>=total;
  list.replaceChildren(...visible.slice(page*size,(page+1)*size).map(([c,rows])=>details(c,rows)));
  if(!visible.length)list.append(node("p","Nessuna scheda per questi filtri."));
  list.scrollTop=0;
 };
 query.oninput=type.onchange=focus.onchange=group.onchange=()=>{page=0;draw();};
 prev.onclick=()=>{page--;draw();};next.onclick=()=>{page++;draw();};
 draw();
 return root;
}

export async function inspectStats(signal,logs){
 const before=await readReference(),now=await scanStats(signal);
 const report=await buildReport(before,now,{signal,logs});
 if(signal.aborted)return;
 const root=reportPanel(report,signal),content=node("div");
 content.append(root);
 const buttons=[{action:"cancel",label:"Esci senza salvare",icon:"fa-solid fa-xmark",type:"button",default:true}];
 if(!report.unreadable)buttons.push({action:"save",label:before?"Sostituisci riferimento…":"Salva riferimento",type:"button",icon:"fa-solid fa-bookmark"});
 const Dialog=foundry.applications.api.DialogV2;
 const result=await Dialog.wait({
  window:{title:"Khuzoe · Integrità delle schede"},position:{width:Math.min(860,window.innerWidth-32)},
  content,buttons,rejectClose:false,modal:true,
  // DialogV2 serializes content. Mount the original DOM with its listeners.
  render:(_e,dialog)=>dialog.element.querySelector(".km-integrity")?.replaceWith(root)
 });
 if(signal.aborted)return;
 if(result!=="save")return report.unreadable?"Controlla le schede illeggibili. Riferimento invariato.":"Riferimento invariato.";
 if(before){
  const replace=await Dialog.confirm({window:{title:"Sostituire il riferimento originale?"},modal:true,
   content:"<p>Perderai il confronto con il "+new Date(before.at).toLocaleString("it-IT")+
    ". Se stai verificando la migrazione, conserva il riferimento e usa Esporta TXT.</p>",
   yes:{label:"Sostituisci riferimento"},no:{label:"Conserva originale",default:true},rejectClose:false});
  if(!replace||signal.aborted)return "Riferimento invariato.";
 }
 await saveDetailed(now,before,signal);
 return "Riferimento dettagliato salvato per "+now.actors.length+" schede.";
}
