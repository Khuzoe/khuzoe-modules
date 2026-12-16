import {snapshot,saveSnapshot,previous,compare} from "./migration-stats.mjs";
import {categories} from "./compatibility.mjs";
import {oldModules,setModelResolver} from "./compat-cast.mjs";
import {decisionKey,findItem,keptDecisions,migrationSummary,requireGM,scanWorld,stamp,trackImports} from "./migration-world.mjs";
import {history,migrate,undo} from "./migration-store.mjs";
import {primary,scope} from "./provider.mjs";

export async function scanCharacters(resolve){
 const {rows}=await scanWorld(resolve,{charactersOnly:true});
 return rows;
}
const labels={native:"Già gestibili",ready:"Collegabili",review:"Da verificare",existing:"Khuzoe",recognized:"Regola rilevata",untouched:"Invariate",kept:"Conservate"};
const kinds={character:"PG",npc:"NPC",world:"Oggetti del mondo",effect:"Effetti",token:"Token",macro:"Macro"};
const states={done:"Collegata",restored:"Ripristinata",check:"Da controllare",prepared:"Da verificare",skipped:"Saltata"};
const short={...labels,ready:"Collegabile",untouched:"Invariata",kept:"Conservata",review:"Verifica"};
const create=(tag,text,cls)=>{
 const n=document.createElement(tag);
 if(text!=null)n.textContent=text;
 if(cls)n.className=cls;
 return n;
};
function button(label,fn,cls,title){
 const b=create("button",label,cls);
 b.type="button";b.onclick=fn;
 if(title){b.title=title;b.setAttribute("aria-label",title);}
 return b;
}
function select(name,choices,fn){
 const s=create("select");s.setAttribute("aria-label",name);
 for(const [key,label]of Object.entries(choices))s.add(new Option(label,key));
 s.onchange=fn;return s;
}
function stylesheet(){
 if(document.getElementById("khuzoe-migration-css"))return;
 const link=document.createElement("link");
 link.id="khuzoe-migration-css";link.rel="stylesheet";
 link.href=new URL("./migration.css",import.meta.url).href;document.head.append(link);
}
const priority=r=>["ready","review","recognized","existing","native","kept","untouched"].indexOf(r.state);
function panel(resolve,signal){
 requireGM();stylesheet();
 const root=create("section",null,"km");
 const title=create("div",null,"km-head"),counts=create("nav"),intro=create("div");
 const head=create("strong","Migrazione assistita");
 const summary=create("small","Lettura delle schede in corso…");
 intro.append(head,summary);
 const refresh=button("Rianalizza",()=>run(()=>scan()),"km-outline");
 const share=button("Esporta riepilogo",()=>{
   const blob=new Blob([JSON.stringify(migrationSummary(rows),null,2)],{type:"application/json"});
   const url=URL.createObjectURL(blob),a=create("a");
   a.download="khuzoe-migrazione.json";a.href=url;a.click();
   setTimeout(()=>URL.revokeObjectURL(url),5000);
 },"km-outline","Scarica i conteggi del mondo senza nomi, UUID o codice");
 const integrity=button("Controlla statistiche",()=>run(stats),"km-outline","Salva un riferimento locale o confronta le schede con il controllo precedente");
 title.append(intro,integrity,share,refresh);
 const filter=create("div",null,"km-tools"),search=create("input");
 search.type="search";search.placeholder="Cerca scheda, oggetto, identificatore o flag…";
 search.setAttribute("aria-label","Cerca nelle voci");
 const kind=select("Origine",{"":"Tutte le origini",...kinds},()=>redraw());
 const status=select("Stato",{"":"Tutti gli stati",...labels},()=>{view="all";redraw();});
 const group=select("Tipo di controllo",{"":"Tutti i controlli",variants:"Configurazioni diverse",old:"Vecchie reazioni",...categories},()=>redraw());
 const pick=button("Seleziona",()=>{const v=current().filter(selectable);if(v.every(r=>selected.has(r)))selected.clear();else v.forEach(r=>selected.add(r));draw();});
 filter.append(search,kind,status,group,pick);
 const list=create("div",null,"km-list"),foot=create("footer"),note=create("div",null,"km-note");
 note.setAttribute("role","status");
 const go=button("Anteprima",()=>run(apply),"km-main");
 foot.append(note,go);
 const hint=create("small",null,"km-hint");
 const guide=create("div",null,"km-guide");
 root.append(title,guide,counts,filter,list,hint,foot);
 const kept=keptDecisions(),selected=new Set();
 let rows=[],logs=[],page=0,view="all",busy=false,feedback="",report=[];
 const size=45;
 const selectable=r=>view==="log"?["prepared","done","check"].includes(r.status):r.state==="ready";
 function current(){
   const q=search.value.toLocaleLowerCase().trim();
   const source=view==="log"?logs:rows;
   const byGroup=r=>!group.value||(group.value==="variants"?r.variants:group.value==="old"?r.old:r.signals?.includes(group.value)||r.category===group.value);
   return source.filter(r=>(view==="all"||view==="log"||(view==="fresh"?r.fresh:r.state===view))&&
     (view==="log"||byGroup(r)&&(!kind.value||kind.value===r.kind)&&(!status.value||status.value===r.state))&&
     (!q||[r.item,r.actor,r.id,r.type,r.edition,r.reason,r.detail,r.structure,r.advice,categories[r.category],...(r.legacy??[])].join(" ").toLocaleLowerCase().includes(q)));
 }
 function redraw(){selected.clear();page=0;feedback="";report=[];list.scrollTop=0;draw();}
 search.oninput=redraw;
 function progress(n,total){note.textContent=n+" / "+total;}
 async function scan(){
   const result=await scanWorld(resolve,{signal,tick:progress});
   if(signal.aborted)return;
   summary.textContent=result.characters+" PG · "+result.npcs+" NPC · "+result.items+" oggetti e capacità";
   const legacy=oldModules();
   guide.replaceChildren(create("b","1   Analisi"),create("span","2   Anteprima e collegamento"),create("span","3   Cronologia e ripristino"));
   guide.append(create("small",legacy.length?"Profili sospesi finché sono attivi "+legacy.join(", ")+". Puoi consultare l’anteprima.":result.variants+" incantesimi con configurazioni diverse. I passivi nativi e la forma selvatica non richiedono riscritture."));
   rows=result.rows;logs=[];page=0;selected.clear();
   for(const r of rows){
     if(!["ready","review"].includes(r.state)||!kept.has(r.uuid))continue;
     const item=findItem(r.uuid);
     if(item&&(r.reviewHash??r.beforeHash)===kept.get(r.uuid)){r.prior=r.state;r.state="kept";}
   }
   for(const log of history()){
     if(log.invalid){logs.push({item:"Registro non accessibile",actor:"Verifica mondo e permessi",state:"review"});continue;}
     for(const e of log.entries)logs.push({...e,item:e.label,batch:log.id,detail:new Date(log.at).toLocaleString("it-IT"),
       state:e.status==="done"?"existing":e.status==="restored"?"untouched":"review"});
   }
   rows.sort((a,b)=>priority(a)-priority(b)||String(a.actor).localeCompare(b.actor)||String(a.item).localeCompare(b.item));
 }
 async function run(fn){
   if(busy||signal.aborted)return;
   busy=true;feedback="";report=[];root.inert=true;note.textContent="Verifica in corso…";
   try{await fn();}catch(e){feedback=e.message||"Errore di verifica";if(!signal.aborted)console.warn("Khuzoe | Migrazione",e);}
   finally{root.inert=false;busy=false;if(!signal.aborted)draw();}
 }
 async function keep(r){
   if(r.state==="kept"){kept.delete(r.uuid);r.state=r.prior;}
   else{
     const item=findItem(r.uuid);
     if(!item)throw Error("Rianalizza le schede.");
     const hash=await stamp(item.toObject());
     if(hash!==r.reviewHash&&hash!==r.beforeHash)throw Error("Scheda cambiata. Rianalizza prima di conservarla.");
     kept.set(r.uuid,hash);r.prior=r.state;r.state="kept";
   }
   localStorage.setItem(decisionKey(),JSON.stringify([...kept]));selected.delete(r);
   feedback=r.state==="kept"?"Esclusa dalle proposte su questo browser finché resta invariata.":"Voce reinserita nelle proposte.";
 }
 function row(r){
   const log=view==="log",el=create("article",null,"km-row");
   const check=create("input");check.type="checkbox";check.checked=selected.has(r);
   check.disabled=!selectable(r)||!primary();check.setAttribute("aria-label","Seleziona "+r.item+" · "+r.actor);
   check.onchange=()=>{if(check.checked)selected.add(r);else selected.delete(r);actions();};
   const desc=create("div"),meta=create("div",null,"km-meta");
   const doc=r.uuid&&findItem(r.uuid);
   const other=["effect","macro"].includes(r.kind)&&r.uuid?globalThis.fromUuidSync?.(r.uuid):null;
   const target=doc??other;
   const name=target?button(r.item,()=>target.sheet.render({force:true}),"km-link","Apri "+r.item):create("strong",r.item);
   desc.append(name,create("small",[r.actor,kinds[r.kind],r.edition].filter(Boolean).join(" · ")));
   const what=create("div",null,"km-why");
   what.append(create("span",r.reason??r.detail??""));
   if(r.detail&&r.reason)what.append(create("small",r.detail));
   if(!log){
     if(r.variants)desc.append(create("small","Variante "+r.variant+" di "+r.variants,"km-variant"));
     const parts=[r.structure,r.advice,r.legacy?.length?"Flag conservati · "+r.legacy.join(" · "):""].filter(Boolean);
     if(parts.length){
       const details=create("details",null,"km-more");
       details.append(create("summary",categories[r.category]??"Dettagli"));
       for(const p of parts)details.append(create("small",p));
       what.append(details);
     }
   }
   meta.append(create("span",log?states[r.status]??"Verifica":short[r.state],"km-tag "+r.state));
   if(!log&&doc&&(r.reviewHash||r.beforeHash))meta.append(button(r.state==="kept"?"Riconsidera":"Conserva",()=>run(()=>keep(r)),"km-link","Esclusione locale, lascia invariata la scheda"));
   el.append(check,desc,what,meta);return el;
 }
 function actions(){
   const log=view==="log",n=selected.size;
   go.textContent=(log?"Ripristina":"Anteprima")+(n?" · "+n:"");
   go.disabled=!n||!primary();
   const eligible=current().filter(selectable);
   pick.disabled=!eligible.length||!primary();
   pick.textContent=eligible.length&&eligible.every(r=>selected.has(r))?"Deseleziona":"Seleziona "+eligible.length;
   pick.title="Tutte le voci idonee nel filtro, incluse le altre pagine";
   note.textContent=feedback||(!primary()?"Solo il GM principale può scrivere.":n?n+" voci selezionate nel filtro":log?"Ripristino solo se la voce è invariata.":"Sola lettura · Seleziona le voci da collegare e apri l’anteprima.");
 }
 function draw(){
   const log=view==="log";
   counts.replaceChildren();
   for(const [id,label,number]of [["all","Tutte",rows.length],["ready","Collegabili",rows.filter(r=>r.state==="ready").length],["review","Da verificare",rows.filter(r=>r.state==="review").length],["fresh","Nuove",rows.filter(r=>r.fresh).length],["log","Cronologia",logs.length]]){
     const tab=button(label,()=>{view=id;status.value="";kind.value="";group.value="";search.value="";redraw();});
     tab.append(create("b",number));tab.setAttribute("aria-pressed",String(view===id));counts.append(tab);
   }
   group.disabled=log;kind.disabled=log;status.disabled=log||["ready","review"].includes(view);
   const filtered=current();
   page=Math.min(page,Math.max(0,Math.ceil(filtered.length/size)-1));
   list.replaceChildren();
   if(report.length){
     const detail=create("details");detail.append(create("summary","Esiti da verificare · "+report.length));
     for(const e of report)detail.append(create("p",e.label+" · "+e.reason));
     list.append(detail);
   }
   if(!filtered.length)list.append(create("p",log?"Nessuna operazione nel registro per questa ricerca.":"Nessuna voce corrisponde al filtro.","km-empty"));
   for(const r of filtered.slice(page*size,(page+1)*size))list.append(row(r));
   if(filtered.length>size){
     const pages=create("div",null,"km-pages");
     const prev=button("Precedente",()=>{page--;draw();list.scrollTop=0;});
     const next=button("Successiva",()=>{page++;draw();list.scrollTop=0;});
     prev.disabled=!page;next.disabled=(page+1)*size>=filtered.length;
     pages.append(prev,create("small",(page+1)+" / "+Math.ceil(filtered.length/size)),next);list.append(pages);
   }
   hint.textContent=log?"Il registro è un diario privato del mondo. Conservalo per poter annullare le conversioni.":view==="fresh"?"Nuove importazioni rilevate in questa sessione GM. Rianalizza dopo ogni importazione.":"«Regola rilevata» richiede una prova in gioco. «Conserva» esclude la voce su questo browser finché resta invariata.";
   actions();
 }
 async function stats(){
   const baseline=previous(),now=await snapshot(undefined,signal);
   if(signal.aborted)return;
   const bad=now.actors.filter(a=>a.error).length;
   const content=create("div");
   content.append(create("p",now.actors.length+" schede di PG e NPC · "+bad+" con dati non leggibili."));
   if(baseline){
     const rows=compare(baseline,now);
     const main=rows.filter(x=>!x.temporary);
     content.append(create("p","Confronto con "+new Date(baseline.at).toLocaleString("it-IT")),
       create("strong",new Set(main.map(x=>x.id)).size+" schede con differenze da controllare · "+(rows.length-main.length)+" variazioni di stato o risorse."));
     const list=create("div");
     list.style.cssText="max-height:34vh;overflow:auto;overflow-wrap:anywhere";
     for(const temp of [false,true]){
       const group=rows.filter(r=>r.temporary===temp);if(!group.length)continue;
       list.append(create("h4",temp?"PF attuali, effetti e risorse spese":"Schede e statistiche"));
       for(const diff of group){
         const row=create("div");
         row.append(create("b",game.actors.get(diff.id)?.name??"Scheda "+diff.id),create("span"," · "+diff.group+(diff.detail?" · "+diff.detail:"")));
         list.append(row);
       }
     }
     if(rows.length)content.append(list);
     content.append(create("p","Anche un effetto temporaneo può modificare i valori calcolati. Controlla la scheda prima di attribuire una variazione alla migrazione."));
   }else content.append(create("p","Salva il riferimento prima di cambiare moduli. Riapri questo controllo dopo la ricarica sullo stesso browser e con lo stesso GM."));
   content.append(create("small","Il riferimento resta in questo browser. Contiene ID delle schede, alcuni valori numerici e impronte di confronto. Non modifica il mondo."));
   if(bad){feedback="Controlla le schede non leggibili. Riferimento invariato.";}
   const ok=await foundry.applications.api.DialogV2.confirm({window:{title:"Khuzoe · Integrità delle schede"},content,
     yes:{label:bad?"Chiudi":baseline?"Sostituisci riferimento":"Salva riferimento"},no:{label:"Esci senza salvare"},defaultYes:false,rejectClose:false});
   if(ok&&!bad&&!signal.aborted){saveSnapshot(now);feedback="Riferimento locale salvato per "+now.actors.length+" schede.";}
 }
 async function apply(){
   const chosen=[...selected],log=view==="log";
   if(!chosen.length)return;
   const content=create("div"),preview=create("ol");
   const warning=oldModules();
   content.append(create("p",log?"Verranno ripristinate solo le voci rimaste invariate dopo l’operazione.":"Viene aggiunto solo il profilo Khuzoe. Attività, effetti, macro, cariche, edizione e flag originali restano sulla scheda."));
   if(!log&&warning.length)content.append(create("p","Il profilo resterà sospeso finché sono attivi "+warning.join(", ")+"."));
   preview.style.cssText="max-height:35vh;overflow:auto;overflow-wrap:anywhere";
   for(const r of chosen){
     const li=create("li");
     li.append(create("strong",r.item+" · "+r.actor),create("div",[r.edition,r.reason,r.structure,r.variants?"Variante "+r.variant+" di "+r.variants:""].filter(Boolean).join(" · ")));
     preview.append(li);
   }
   content.append(preview,create("p","Verifica il backup del mondo e procedi fuori sessione. Il registro privato del GM consente il ripristino."));
   const ok=await foundry.applications.api.DialogV2.confirm({window:{title:(log?"Ripristina":"Anteprima")+" · "+chosen.length+" voci"},
     content,yes:{label:log?"Ripristina":"Collega a Khuzoe"},no:{label:"Annulla"},defaultYes:false,rejectClose:false});
   if(!ok||signal.aborted)return;
   let results=[];
   if(log){
     for(const id of new Set(chosen.map(r=>r.batch)))results.push(...await undo(id,chosen.filter(r=>r.batch===id).map(r=>r.uuid),progress));
   }else results=await migrate(chosen,resolve,progress);
   await scan();
   report=results.filter(e=>e.reason);
   feedback=(log?"Ripristinate ":"Collegate ")+results.filter(e=>e.status===(log?"restored":"done")).length+" su "+chosen.length+(report.length?" · Controlla gli esiti":"");
   list.scrollTop=0;
 }
 queueMicrotask(()=>run(scan));
 return root;
}
export function registerMigration(resolve){
 setModelResolver(resolve);
 const Base=globalThis.foundry?.applications?.api?.ApplicationV2;
 if(!Base||!game.settings?.registerMenu)return;
 trackImports();
 class Migration extends Base {
   static DEFAULT_OPTIONS={id:"khuzoe-migration",position:{width:970,height:710},window:{title:"Khuzoe · Migrazione schede",resizable:true,icon:"fa-solid fa-clipboard-check"}};
   async _renderHTML(){
     this.controller?.abort();this.controller=new AbortController();
     return panel(resolve,this.controller.signal);
   }
   _replaceHTML(result,content){content.replaceChildren(result);}
   async _onClose(options){this.controller?.abort();return super._onClose(options);}
 }
 game.settings.registerMenu(scope,"migrationReport",{name:"Migrazione schede",label:"Analizza mondo",
   icon:"fa-solid fa-clipboard-check",hint:"Controlla PG, NPC, oggetti e dipendenze dai vecchi moduli. Conversione e ripristino su richiesta del GM.",type:Migration,restricted:true});
}
