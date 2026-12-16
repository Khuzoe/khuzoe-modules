import {khuzoeLog} from "./diagnostics.mjs";
// The native sheet is the only persistence boundary. Controls mirror its
// inputs. No document.update(), write on search, global listener or polling.
import {editorMode,flagValue,buildCatalog,ns,prefix,legacy,categories,damageTypes,eventLabels,operations,parseTick,hint,describe} from "./effect-catalog.mjs";
import {events,passiveEvents} from "./runtime/effect-policy.mjs";
import {scales,scaleStat,stats,statField,expandStats,displayStats,statExpression} from "./effect-stats.mjs";
import {nativeEffects} from "./runtime/effects.mjs";

let catalog,serial=0;
const installed=new WeakMap();
const make=(tag,cls="",text="")=>{
 const el=document.createElement(tag);if(cls)el.className=cls;
 if(text!=="")el.textContent=text;
 return el;
};
const icon=name=>{const el=make("i","fa-solid fa-"+name);el.setAttribute("aria-hidden","true");return el};
const label=(el,title)=>{el.title=title;el.setAttribute("aria-label",title);return el};
function button(name,glyph,click,cls="",show=false){
 const el=label(make("button",cls),name);el.type="button";
 if(glyph)el.append(icon(glyph));if(show||!glyph)el.append(document.createTextNode(name));
 el.onclick=click;return el;
}
function input(name,value="",placeholder=""){
 const el=label(make("input"),name);el.type="text";el.autocomplete="off";
 el.value=value;el.placeholder=placeholder;return el;
}
function select(name,choices,value){
 const el=label(make("select"),name);
 for(const [v,s]of Object.entries(choices))el.add(new Option(s,v));
 if(!Array.from(el.options).some(o=>o.value===value))el.add(new Option(value,value));
 el.value=value;return el;
}
const insert=(parent,cls,...kids)=>{const el=make("div",cls);el.append(...kids);parent.append(el);return el};
const indexKey="khuzoe";
const attr=(li,key)=>li.querySelector('[name$=".'+key+'"]');
const read=li=>Object.fromEntries(["key","value","type","priority"].map(k=>[k,attr(li,k)?.value??""]));
function put(li,key,v){
 const target=attr(li,key);if(target)target.value=v;
}
function renumber(ol){
 Array.from(ol.children).forEach((li,i)=>{
   li.dataset.index=String(i);
   for(const el of li.querySelectorAll("[name]"))el.name=el.name.replace(/^system\.changes\.\d+\./,"system.changes."+i+".");
 });
}
async function newRow(app,ol,data){
 const fields=app.document.system.schema.fields.changes.element;
 const change={...fields.getInitialValue(),...data};
 const types=Object.fromEntries(Object.entries(foundry.documents.ActiveEffect.CHANGE_TYPES).map(([v,d])=>[v,game.i18n.localize(d.label)]));
 const html=await app._renderChange({change,index:ol.children.length,fields:fields.fields,
   defaultPriority:foundry.documents.ActiveEffect.CHANGE_TYPES[change.type]?.defaultPriority??0,changeTypes:types});
 // Only the Foundry renderer produces markup. User strings are assigned to fields.
 const template=make("template");template.innerHTML=String(html);
 const li=template.content.firstElementChild;
 if(!li||!attr(li,"key")||!attr(li,"type")||!attr(li,"value"))throw Error("Riga di Foundry non disponibile");
 return li;
}
function enableCss(doc){
 if(doc.getElementById("khz-effect-css"))return;
 const link=doc.createElement("link");link.id="khz-effect-css";link.rel="stylesheet";
 link.href=new URL("../styles/effect-editor.css",import.meta.url).href;doc.head.append(link);
}
const isKey=s=>/^[a-zA-Z][\w-]*(?:\.[\w-]+)+$/.test(s)&&!/(?:^|\.)(?:constructor|__proto__|prototype)(?:\.|$)/.test(s);
const field=(box,text,ctrl)=>{const el=make("label");el.append(make("span","",text),ctrl);box.append(el);return el};

// The form owns transfer, disabled and showIcon. Keep Auto distinct from
// Always/Never and never add a transfer field to effects already on actors.
function applicationOptions(doc,form,root,refresh){
 const transfer=form.elements.namedItem("transfer"),disabled=form.elements.namedItem("disabled");
 const show=form.elements.namedItem("showIcon");
 const panel=insert(root,"ke-application");
 const head=insert(panel,"ke-heading",icon("wand-magic-sparkles"),make("strong","","Applicazione"),make("span","ke-rule"));
 const columns=insert(panel,"ke-columns");
 const typeBox=insert(columns,"ke-choice"),iconBox=insert(columns,"ke-choice");
 const typeNote=make("small","ke-explain"),iconNote=make("small","ke-explain");
 let power,powerLabel;
 if(disabled){
   power=button("Abilita effetto","",()=>{disabled.checked=!disabled.checked;refresh()},"ke-toggle ke-power");
   powerLabel=make("span");power.replaceChildren(powerLabel,make("span","ke-track"));
   power.setAttribute("role","switch");power.disabled=disabled.disabled;
   head.append(power);
 }
 function segments(box,title,choices,changed,locked){
   box.append(make("span","ke-caption",title));
   const group=insert(box,"ke-segments");
   group.setAttribute("role","group");group.setAttribute("aria-label",title);
   for(const [key,name,glyph,tip]of choices){
     const b=button(name,glyph,()=>{changed(key);refresh()},"ke-choice-"+key,true);
     b.dataset.choice=key;b.disabled=!!locked;b.title=tip;group.append(b);
   }
   return v=>{for(const b of group.children)b.setAttribute("aria-pressed",String(b.dataset.choice===String(v)))};
 }
 let pickType,pickIcon;
 if(transfer){
   pickType=segments(typeBox,"Tipo di effetto",[
     ["active","Attivo","bolt","Un’attività dell’oggetto può applicarlo ai bersagli."],
     ["passive","Passivo","shield-halved","Il beneficio segue il portatore dell’oggetto."]
   ],v=>{transfer.checked=v==="passive"},transfer.disabled);
 }else{
   typeBox.append(make("span","ke-caption","Destinatario"),
     make("strong","ke-owner",doc.parent?.documentName==="Actor"?"Personaggio":"Effetto indipendente"));
 }
 typeBox.append(typeNote);
 const codes=globalThis.CONST?.ACTIVE_EFFECT_SHOW_ICON??{ALWAYS:2,NEVER:0,CONDITIONAL:1};
 if(show){
   const choices=[[codes.ALWAYS,"Mostra","eye","Mostra l’icona dell’effetto sul token."],
     [codes.NEVER,"Nascondi","eye-slash","Nascondi l’icona senza cambiare i bonus."],
     [codes.CONDITIONAL,"Auto","clock","Solo per gli effetti che Foundry considera temporanei."]]
     .filter(([v])=>Array.from(show.options??[]).some(opt=>opt.value===String(v)));
   if(choices.length){
     pickIcon=segments(iconBox,"Icona sul token",choices,v=>{show.value=String(v)},show.disabled);
     iconBox.append(iconNote);
   }else iconBox.hidden=true;
 }else iconBox.hidden=true;
 return ()=>{
   const passive=!!transfer?.checked;
   pickType?.(passive?"passive":"active");
   if(power){
     const enabled=!disabled.checked;
     power.setAttribute("aria-checked",String(enabled));
     powerLabel.textContent=enabled?"Abilitato":"Disabilitato";
     power.title=enabled?"Disattiva l’effetto senza cancellarlo.":"Riabilita l’effetto con le impostazioni salvate.";
   }
   if(!transfer)typeNote.textContent=doc.parent?.documentName==="Actor"?"L’effetto è già sulla scheda.":"Il tipo si sceglie sull’oggetto.";
   else if(passive)typeNote.textContent="Vale per il portatore, se l’oggetto è equipaggiato e in sintonia quando richiesto.";
   else{
     const activities=doc.parent?.system?.activities;
     const linked=doc.id&&Array.from(activities?.values?.()??[]).some(a=>Array.from(a.effects?.values?.()??[]).some(x=>x._id===doc.id||x.id===doc.id||x.effect?.id===doc.id));
     typeNote.textContent=linked?"L’attività collegata applica una copia al bersaglio.":"Collegalo a un’attività per applicarne una copia ai bersagli.";
   }
   if(pickIcon){
     pickIcon(show.value);
     iconNote.textContent=Number(show.value)===codes.NEVER?"Nasconde solo l’icona. I bonus restano invariati.":
       Number(show.value)===codes.ALWAYS?"L’icona è visibile quando l’effetto si applica.":
       "Visibile solo se Foundry lo considera temporaneo.";
   }
   return passive;
 };
}

function lifetime(app,root,form){
 const doc=app.document,data=doc._source.flags??{},own=data[ns]?.lifetime,old=data.dae;
 const source=own?.until??old?.specialDuration??[];
 const until=new Set((Array.isArray(source)?source:[]).filter(k=>typeof k==="string").map(k=>Object.hasOwn(events,k)?events[k]:k));
 const saved=data[ns]?.passiveUntil;
 const passiveUntil=new Set((Array.isArray(saved)?saved:[]).filter(k=>passiveEvents.includes(k)));
 const stack=own?.stack??({noneNameOnly:"unique",noneName:"origin",multi:"multi"}[old?.stackable])??"multi";
 const originalUnits=form.elements.namedItem("duration.units"),originalTime=form.elements.namedItem("duration.value");
 let passive=false;
 const refreshApplication=applicationOptions(doc,form,root,reflectTiming);
 const part=insert(root,"ke-lifetime");
 const head=insert(part,"ke-heading",icon("hourglass-half"),make("strong","","Durata e scadenza"),make("span","ke-rule"));
 const body=insert(part,"ke-timing");
 const timeBox=insert(body,"ke-time"),policies=insert(body,"ke-policy");
 let refreshTime;
 if(originalTime&&originalUnits){
   const units=select("Unità di durata",Object.fromEntries(Array.from(originalUnits.options,o=>[o.value,({seconds:"Secondi",minutes:"Minuti",hours:"Ore",days:"Giorni",turns:"Turni",rounds:"Round"})[o.value]??o.text])),originalUnits.value);
   const count=originalTime.cloneNode(false);count.removeAttribute("id");count.removeAttribute("name");count.removeAttribute("required");
   count.value=originalTime.value;count.placeholder="∞";label(count,"Durata · vuoto per nessun limite");
   insert(timeBox,"ke-pair",count,units);
   const sync=()=>{originalTime.value=count.value;originalUnits.value=units.value;syncPresets()};
   count.oninput=units.onchange=sync;
   timeBox.prepend(make("span","ke-caption","Durata"));
   const presets=insert(timeBox,"ke-presets");
   for(const [title,n,u] of [["1 round","1","rounds"],["1 min","1","minutes"],["1 ora","1","hours"],["∞","","seconds"]]){
     if(!Array.from(units.options).some(o=>o.value===u))continue;
     const b=button(title,"",()=>{count.value=n;units.value=u;sync()});if(!n)label(b,"Senza limite di tempo");
     b.dataset.amount=n;b.dataset.unit=u;presets.append(b);
   }
   function syncPresets(){
     for(const b of presets.children)b.setAttribute("aria-pressed",String(count.value===b.dataset.amount&&(!count.value||units.value===b.dataset.unit)));
   }
   syncPresets();refreshTime=()=>{count.value=originalTime.value;units.value=originalUnits.value;syncPresets()};
 }else timeBox.append(make("span","","Usa la scheda Durata di Foundry."));

 const external=data["dfreds-convenient-effects"]||!nativeEffects();
 const mode=select("Cumulo",{multi:"Cumulabile",unique:"Sostituisci per nome",origin:"Stessa fonte e nome"},stack);
 field(policies,"Cumulo",mode);
 const expiration=make("input");expiration.type="checkbox";expiration.checked=own?.remove??(old?.expiryMode==="delete");
 const check=make("label","ke-check");check.append(expiration,document.createTextNode("Elimina alla scadenza"));policies.append(check);
 const list=insert(part,"ke-events"),chips=insert(part,"ke-chips");
 const picker=select("Evento di fine",{"":"Aggiungi evento…",...eventLabels},"");
 const eventTitle=make("span");list.append(eventTitle,picker);
 const help=make("small","ke-explain");part.append(help);
 const nativeTime=make("small","ke-note");part.append(nativeTime);
 const dae=make("small","","Da DAE");head.append(dae);
 function store(){
   const key=passive?"passiveUntil":"lifetime";
   let h=form.querySelector('input[data-khz-life="'+key+'"]');
   if(!h){
     h=make("input");h.type="hidden";h.name="flags."+ns+"."+key;
     h.dataset.dtype="JSON";h.dataset.khzLife=key;root.append(h);
   }
   h.value=JSON.stringify(passive?[...passiveUntil]:{...own,stack:mode.value,until:[...until],remove:expiration.checked});
 }
 const eventName=k=>passive&&k==="start"?"Inizio turno del portatore":passive&&k==="end"?"Fine turno del portatore":eventLabels[k]??String(k);
 function draw(){
   const selected=passive?passiveUntil:until;
   chips.replaceChildren();
   for(const k of selected){
     const chip=button(eventName(k),"xmark",()=>{selected.delete(k);draw();store()},"ke-chip",true);
     label(chip,"Togli evento · "+eventName(k));chips.append(chip);
   }
   for(const opt of picker.options){
     const k=opt.value;
     if(!k)continue;
     opt.hidden=passive&&!passiveEvents.includes(k);
     opt.disabled=opt.hidden||selected.has(k);opt.text=eventName(k);
   }
   if(external)help.textContent="Le scadenze speciali sono gestite dal modulo esterno.";
   else if(passive)help.textContent=selected.size?
     "L’effetto resta sull’oggetto. Riabilitalo qui con l’interruttore quando vuoi.":
     "Lascia vuoto per tenerlo abilitato finché non lo disattivi tu.";
   else help.textContent=(selected.size?"Il primo evento rimuove l’effetto dal bersaglio. ":"")+
     (expiration.checked?"A fine durata l’effetto viene eliminato.":"A fine durata l’effetto scade e rimane sulla scheda.");
 }
 picker.onchange=()=>{
   if(!picker.value||picker.selectedOptions[0]?.disabled)return;
   (passive?passiveUntil:until).add(picker.value);picker.value="";draw();store();
 };
 mode.onchange=expiration.onchange=()=>{draw();store()};
 function reflectTiming(){
   passive=refreshApplication();
   head.querySelector("strong").textContent=passive?"Disattivazione":"Durata e scadenza";
   body.hidden=passive;policies.hidden=!!external||passive;
   dae.hidden=passive||!old?.specialDuration?.length||!!own;
   mode.disabled=expiration.disabled=passive||!!external;
   list.hidden=chips.hidden=!!external;picker.disabled=!!external;
   eventTitle.textContent=passive?"Disattiva al primo evento":"Rimuovi al primo evento";
   const timed=!!originalTime?.value||!!form.elements.namedItem("duration.expiry")?.value;
   nativeTime.textContent=passive&&timed?"Hai anche una durata in Duration. Foundry la calcola solo con un inizio registrato.":"";
   if(passive&&Array.from(form.querySelectorAll('ol[data-changes] [name$=".key"]')).some(el=>dbTick(el.value))){
     nativeTime.textContent+=" Il danno periodico richiede un effetto attivo applicato al bersaglio.";
   }
   refreshTime?.();draw();
 }
 const dbTick=k=>k===prefix+"OverTime"||k===legacy+"OverTime";
 reflectTiming();return reflectTiming;
}

function mount(app,form,tab,ol,signal){
 const db=catalog??=buildCatalog(),uid="ke-"+(++serial);
 const root=make("div","ke-box");
 const title=make("div","ke-hero");title.append(icon("sliders"),make("strong","","Modificatori"));
 const badge=make("span","ke-badge"),switcher=button("Chiavi","code",()=>{
   advanced=!advanced;focus=null;switcher.setAttribute("aria-pressed",String(advanced));paint()
 },"ke-keys",true);switcher.setAttribute("aria-pressed","false");
 const rawButton=button("Chiave libera","plus",()=>add({key:"",type:"override",value:"1"}),"ke-raw",true);
 const eye=button("Riepilogo","eye",()=>{
   const open=eye.getAttribute("aria-expanded")!=="true";
   eye.setAttribute("aria-expanded",String(open));preview.hidden=!open;
   if(open)summary();
 },"ke-eye",true);
 eye.setAttribute("aria-expanded","false");
 title.append(badge,make("span","ke-rule"),eye,rawButton,switcher);
 const search=input("Cerca attributo o chiave","","Cerca CA, tiri salvezza, flags…");
 search.setAttribute("role","combobox");search.setAttribute("aria-controls",uid);search.setAttribute("aria-autocomplete","list");search.setAttribute("aria-expanded","false");
 const category=select("Categoria",{"":"Tutte le categorie",...Object.fromEntries(Object.entries(categories).map(([k,v])=>[k,v[0]]))},"");
 const finder=insert(root,"ke-find",icon("magnifying-glass"),search,category);
 const browser=button("Sfoglia il catalogo","book-open",()=>{if(results.hidden){search.focus();show()}else hide()},"ke-open");
 finder.append(browser);
 const results=insert(root,"ke-results");results.hidden=true;results.id=uid;results.setAttribute("role","listbox");
 const quick=insert(root,"ke-quick");
 root.append(title);
 const changes=insert(root,"ke-rows"),undo=insert(root,"ke-undo");
 const preview=insert(root,"ke-preview");preview.setAttribute("aria-live","polite");preview.hidden=true;preview.id=uid+"-summary";eye.setAttribute("aria-controls",preview.id);
 const overlap=make("small","ke-note");root.append(overlap);
 const end=insert(root,"ke-end");
 const fresh=new WeakSet();
 const dataList=make("datalist");dataList.id=uid+"-keys";
 let advanced=false,focus=null,selected=-1,adding=false,removed,options=[],limit=20;
 const blank=make("input");blank.type="hidden";blank.name="system.changes";blank.dataset.dtype="JSON";blank.value="[]";blank.disabled=true;
 root.append(blank,dataList);
 tab.replaceChildren(root);
 function hide(){
   results.hidden=true;search.setAttribute("aria-expanded","false");search.removeAttribute("aria-activedescendant");
   selected=-1;quick.hidden=false;title.hidden=false;changes.hidden=false;end.hidden=false;undo.hidden=false;preview.hidden=eye.getAttribute("aria-expanded")!=="true";overlap.hidden=false;
 }
 function show(append=false){
   root.scrollTop=0;
   if(!append){limit=20;selected=-1;results.scrollTop=0;}
   const q=search.value.trim();
   const filtered=db.search(q,category.value);
   options=filtered.slice(0,limit).map(r=>({...r,key:q.startsWith(legacy)&&r.alias?r.alias:r.key}));
   if(isKey(q)&&!db.index.has(q)&&!filtered.some(r=>r.key.startsWith(q)||r.alias?.startsWith(q)))options.unshift({name:"Usa chiave personalizzata",key:q,type:"override",value:"1",group:"advanced"});
   results.hidden=false;search.setAttribute("aria-expanded","true");
   for(const el of [quick,title,changes,end,undo,preview,overlap])el.hidden=true;
   results.replaceChildren();
   const bar=insert(results,"ke-line",make("span","",filtered.length+" attributi"));
   bar.append(button("Chiudi","xmark",hide,"ke-small",true));
   if(!options.length)results.append(make("p","ke-empty","Nessun risultato. Prova un nome più breve o inserisci una chiave completa."));
   for(const [i,row] of options.entries()){
     const btn=button(row.name,categories[row.group]?.[1]??"code",()=>add(row),"ke-result");
     btn.title=row.key;
     btn.setAttribute("role","option");btn.id=uid+"-"+i;btn.tabIndex=-1;
     insert(btn,"",make("strong","",row.name),make("small","",row.key));btn.append(icon("plus"));
     btn.onmousedown=e=>e.preventDefault();results.append(btn);
   }
   if(filtered.length>limit)results.append(button("Altri risultati","chevron-down",()=>{limit+=30;show(true)},"ke-more",true));
   search.removeAttribute("aria-activedescendant");
 }
 function navigate(event){
   const k=event.key;
   if(k==="Escape"&&!results.hidden){event.preventDefault();event.stopPropagation();hide();return}
   if(!["ArrowUp","ArrowDown","Enter"].includes(k))return;
   event.preventDefault();event.stopPropagation();
   if(results.hidden)show();
   if(!options.length)return;
   if(k==="Enter"){add(options[Math.max(0,selected)]);return}
   const previous=results.querySelector('[aria-selected="true"]');
   previous?.removeAttribute("aria-selected");
   selected=selected<0?(k==="ArrowUp"?options.length-1:0):(selected+(k==="ArrowUp"?-1:1)+options.length)%options.length;
   const el=results.querySelector("#"+uid+"-"+selected);
   el.setAttribute("aria-selected","true");search.setAttribute("aria-activedescendant",el.id);el.scrollIntoView({block:"nearest"});
 }
 search.onclick=search.oninput=()=>show();category.onchange=()=>{search.focus();show()};
 search.onkeydown=navigate;
 for(const [title,key] of [["CA +2","system.attributes.ac.bonus"],["TS +1d4","system.bonuses.abilities.save"],["Vantaggio attacchi",prefix+"advantage.attack.all"],["Resistenza","system.traits.dr.value"]]){
   const row=db.index.get(key);const btn=button(title,categories[row.group][1],()=>add(row),"ke-pick",true);
   label(btn,row.name);quick.append(btn);
 }
 async function add(row){
   if(adding||!row)return;
   adding=true;
   try{
     const li=await newRow(app,ol,{key:row.key,type:row.type,value:row.value});
     if(signal.aborted||!tab.isConnected)return;
     if(!row.key)fresh.add(li);
     ol.append(li);renumber(ol);blank.disabled=true;
     search.value="";category.value="";hide();focus=db.index.has(row.key)?null:li;paint();
     const block=changes.querySelectorAll(".ke-row")[ol.children.length-1];block?.scrollIntoView({block:"nearest"});
     const target=block?.querySelector(row.key?".ke-value":".ke-key");
     target?.focus({preventScroll:true});target?.select?.();
   }catch(error){console.warn("Khuzoe | Editor",error);khuzoeLog.warn("Khuzoe · Usa la scheda Modifiche per aggiungere questa chiave.")}
   finally{adding=false}
 }
 function remove(li){
   if(Array.from(ol.children).some(r=>r.querySelector(".unregistered"))){
     khuzoeLog.warn("Khuzoe · Per conservare le modifiche di altri moduli, rimuovi le righe dalla scheda Modifiche.");return;
   }
   removed={li,after:li.nextElementSibling};li.remove();renumber(ol);blank.disabled=!!ol.children.length;
   undo.replaceChildren(make("span","","Modificatore rimosso"),button("Annulla","rotate-left",()=>{
     if(removed){ol.insertBefore(removed.li,removed.after?.parentElement===ol?removed.after:null);removed=null;}
     blank.disabled=true;undo.replaceChildren();renumber(ol);paint();
   },"ke-small",true));paint();
 }
 function summary(){
   const list=Array.from(ol.children,li=>read(li)).filter(x=>x.key);
   badge.textContent=String(ol.children.length);eye.hidden=!list.length;
   overlap.textContent="";
   if(!list.length){preview.replaceChildren();return;}
   const immune=new Set(list.filter(c=>c.key==="system.traits.di.value"&&c.type==="add").map(c=>c.value));
   const duplicate=list.find(c=>c.key==="system.traits.dr.value"&&c.type==="add"&&immune.has(c.value));
   if(duplicate)overlap.textContent="L’immunità ha la precedenza sulla resistenza per lo stesso danno ("+(damageTypes[duplicate.value]??duplicate.value)+").";
   if(eye.getAttribute("aria-expanded")!=="true")return;
   const texts=list.map(c=>describe(db.index.get(c.key),statField(c.key)?{...c,value:displayStats(c.value)}:c));
   preview.replaceChildren(icon("eye"),make("span","",texts.join("  ·  ")));
 }
 function statPicker(container,controls,value,update){
   let bar;
   const control=button("Usa una statistica del personaggio","at",()=>{
     if(bar){bar.remove();bar=null;control.setAttribute("aria-expanded","false");return}
     control.setAttribute("aria-expanded","true");
     const current=displayStats(value.value);
     const pick=select("Statistica da usare",Object.fromEntries(stats.map(s=>[s.code,s.label])),stats.some(s=>s.code===current)?current:"PROF");
     const scale=select("Quantità della statistica",scales,"one");
     scale.className="ke-scale";
     const note=make("small","ke-explain");
     const guide=()=>{
       const v=scaleStat(pick.value,scale.value);
       note.textContent="Dalla scheda di chi riceve l’effetto · "+v+(
         scale.value==="down"?" · 5 diventa 2":scale.value==="up"?" · 5 diventa 3":
         scale.value==="half"?" · 5 diventa 2,5":scale.value==="twice"?" · 5 diventa 10":
         " · STR è il modificatore, STR.value il punteggio");
     };
     pick.onchange=scale.onchange=guide;guide();
     const apply=add=>{
       const base=value.value.trim();
       const stat=scaleStat(pick.value,scale.value);
       value.value=add&&base?base+(/[+\-*/(]$/.test(base)?"":"+")+stat:stat;
       update(value.value);control.click();value.focus();
     };
     bar=insert(container,"ke-statbar");
     insert(bar,"ke-stattools",pick,scale,button("Usa come valore","check",()=>apply(false),"ke-use",true),
       button("Somma","plus",()=>apply(true),"ke-add",true));
     bar.append(note);
     pick.focus({preventScroll:true});bar.scrollIntoView({block:"nearest"});
   },"ke-mini ke-stat");
   control.setAttribute("aria-expanded","false");controls.append(control);
 }
 function rowHint(spec,state){
   if(spec&&statField(state.key)&&statExpression(state.value,spec.kind==="formula"))return "";
   return hint(spec,state);
 }
 function rowFor(li){
   const data=read(li),row=db.index.get(data.key),typeEl=attr(li,"type");
   const container=insert(changes,"ke-row");
   if(!typeEl||!attr(li,"value")||!attr(li,"key")){
     container.append(make("span","ke-note","Riga di un altro modulo. Puoi consultarla in Modifiche."));return;
   }
   const raw=advanced||focus===li||!row;
   const glyph=icon("code"),heading=make("strong");
   const line=insert(container,"ke-label",glyph,heading);
   const controls=insert(container,"ke-controls");
   const edit=button("Chiave e priorità","code",()=>{
     if(advanced){advanced=false;focus=null;switcher.setAttribute("aria-pressed","false")}
     else focus=focus===li?null:li;
     paint();
   },"ke-mini");
   edit.setAttribute("aria-pressed",String(raw));
   insert(container,"ke-tools",edit,button("Rimuovi modifica","trash-can",()=>remove(li),"ke-mini ke-remove"));
   const warning=make("small","ke-note");
   let priority;
   function refresh(){
     const state=read(li),spec=db.index.get(state.key);
     warning.textContent=rowHint(spec,state);summary();
   }
   function setType(type){
     fresh.delete(li);put(li,"type",type);
     typeEl.dispatchEvent(new Event("change",{bubbles:true}));
     if(priority)priority.placeholder=attr(li,"priority")?.placeholder||"Auto";
   }
   const update=v=>{fresh.delete(li);put(li,"value",v);refresh()};
   function renderControls(){
     const state=read(li),spec=db.index.get(state.key);
     const {kind,options,manual}=editorMode(spec,state);
     container.dataset.kind=kind;
     glyph.className="fa-solid fa-"+(categories[spec?.group]?.[1]??"code");
     heading.textContent=spec?.name??"Chiave personalizzata";
     line.querySelector(".ke-source")?.remove();
     if(state.key.startsWith(legacy))line.append(make("small","ke-source","Midi"));
     controls.className="ke-controls";
     controls.replaceChildren();container.querySelector(".ke-statbar")?.remove();
     const native=Object.fromEntries(Array.from(typeEl.options,o=>[o.value,operations[o.value]??o.text]));
     if(manual){
       const text=make("small","ke-manual","Manuale");
       text.title="Operazione conservata in Modifiche · "+(native[state.type]??state.type);
       const fix=button(kind==="flag"?"Usa interruttore":"Usa modalità standard","rotate-left",()=>{
         setType(spec.type);renderControls();summary();
       },"ke-fix",true);
       label(fix,"Usa la modalità di "+spec.name+" senza cambiare il valore");
       if(raw){
         const value=input("Valore manuale",state.value);
         value.className="ke-value";
         value.oninput=()=>{fresh.delete(li);put(li,"value",value.value);summary()};
         controls.append(value,fix);
       }else controls.append(text,fix);
     }else if(!raw&&kind==="flag"&&["0","1","true","false"].includes(state.value)){
       const toggle=button(spec.name,"",null,"ke-toggle ke-value");
       toggle.replaceChildren();
       toggle.setAttribute("role","switch");
       const words=make("span"),track=make("span","ke-track");
       toggle.append(words,track);
       const drawSwitch=v=>{
         const on=v==="1"||v==="true";
         words.textContent=on?"Attivo":"Disattivo";
         toggle.value=v;toggle.setAttribute("aria-checked",String(on));
       };
       toggle.onclick=()=>{
         const v=flagValue(toggle.value,toggle.getAttribute("aria-checked")!=="true");
         drawSwitch(v);update(v);
       };
       drawSwitch(state.value);controls.append(toggle);
     }else if(!raw&&kind==="trait"&&Object.hasOwn(damageTypes,state.value)){
       if(state.type==="subtract")controls.append(make("span","ke-negative","Rimuovi"));
       const damage=select("Tipo di danno",damageTypes,state.value);
       damage.className="ke-value";damage.onchange=()=>update(damage.value);
       controls.append(damage);
     }else if(!raw&&kind==="tick"&&parseTick(state.value)){
       const tick=parseTick(state.value);
       const phase=select("Quando",{start:"Inizio turno",end:"Fine turno"},tick.turn);
       const amount=input("Danno per turno",tick.damageRoll,"1d6"),dtype=select("Tipo di danno",damageTypes,tick.damageType);
       amount.className="ke-value";controls.classList.add("ke-tick");
       phase.onchange=amount.oninput=dtype.onchange=()=>update("turn="+phase.value+",damageRoll="+amount.value+",damageType="+dtype.value);
       controls.append(phase,amount,dtype);
     }else{
       const allowed=options?Object.fromEntries(Object.entries(options).filter(([k])=>Object.hasOwn(native,k))):native;
       if(Object.keys(allowed).length>1){
         const operation=select(kind==="trait"?"Effetto sul tratto":"Operazione",allowed,state.type);
         operation.onchange=()=>{setType(operation.value);refresh()};
         controls.append(operation);
       }
       const stat=!raw&&!!spec&&statField(state.key);
       const value=input("Valore",stat?displayStats(state.value):state.value,kind==="formula"?"1d4 o PROF":"Valore");
       value.className="ke-value";
       if(kind==="number"&&!stat)value.inputMode="decimal";
       if(kind==="formula")value.title="Formula di D&D5e · 2, 1d4 o @prof";
       const commit=text=>update(stat?expandStats(text):text);
       value.onchange=value.oninput=()=>commit(value.value);controls.append(value);
       if(stat){
         value.title="Valore o statistica di chi riceve l’effetto · STR, STR.value, PROF, LEVEL";
         statPicker(container,controls,value,commit);
       }
       if(!raw&&kind==="formula")controls.append(button("Aggiungi 1d4","dice-d6",()=>{
         value.value=value.value?value.value+"+1d4":"1d4";commit(value.value);
       },"ke-mini"));
     }
     warning.textContent=manual?"":rowHint(spec,state);
   }
   if(raw){
     const code=input("Chiave tecnica",data.key,"system.… oppure flags.…");
     priority=input("Priorità",data.priority,attr(li,"priority")?.placeholder||"Auto");
     code.className="ke-key";priority.type="number";priority.disabled=!attr(li,"priority");
     code.setAttribute("list",dataList.id);
     code.oninput=()=>{
       const key=code.value.trim();
       put(li,"key",key);
       const opts=db.search(key).slice(0,12);
       dataList.replaceChildren(...opts.map(r=>new Option(r.name,key.startsWith(legacy)&&r.alias?r.alias:r.key)));
       renderControls();summary();
     };
     code.onchange=()=>{
       if(read(li).key!==code.value.trim())code.oninput();
       const spec=db.index.get(code.value.trim());
       if(!spec)return;
       if(fresh.has(li)){
         setType(spec.type);put(li,"value",spec.value);renderControls();summary();
       }
       focus=li;
     };
     priority.oninput=()=>put(li,"priority",priority.value);
     const box=insert(container,"ke-code");field(box,"Chiave",code);field(box,"Priorità",priority);
   }
   renderControls();container.append(warning);
 }
 function paint(){
   changes.replaceChildren();
   if(!ol.children.length){
     const area=insert(changes,"ke-empty",icon("sliders"));
     area.append(make("strong","","Scegli un modificatore"),make("span","","Cerca un attributo o usa una scorciatoia qui sopra."));
   }else Array.from(ol.children).forEach(rowFor);
   
   summary();
 }
 // If native fields were changed while on another tab, read those inputs
 // when returning. Do not lose edits to lifetime flags during the switch.
 function reflect(){
   hide();paint();reflectTiming?.();

 }
 root.addEventListener("keydown",event=>{
   if(event.key==="Enter"&&event.target.tagName==="INPUT")event.preventDefault();
   if(event.key==="Escape"&&!results.hidden){event.preventDefault();event.stopPropagation();hide()}
 });
 const reflectTiming=lifetime(app,end,form);paint();
 return reflect;
}

export function attachEditor(app,html,context){
 if(!nativeEffects()||context?.editable===false||app.isEditable===false||!app.document?.isOwner||app.document.type!=="base")return;
 const form=app.form??app.element;
 const ol=form?.querySelector("section[data-tab=changes] ol[data-changes]");
 const base=form?.querySelector(".tabs [data-tab=changes]");
 if(!ol||!base||!app._renderChange)return;
 const existing=installed.get(app);
 if(existing?.ol===ol&&existing.link.isConnected&&existing.tab.isConnected)return;
 existing?.dispose();
 const group=base.dataset.group;
 const link=make("a","ke-link"),tab=make("section","tab ke-tab");
 for(const el of [link,tab])Object.assign(el.dataset,{group,tab:indexKey});
 link.dataset.action="tab";link.tabIndex=0;
 link.append(icon("wand-magic-sparkles"),make("span","","Khuzoe"));
 link.title="Configura modifiche, durata e scadenze";
 link.onkeydown=e=>{if(["Enter"," "].includes(e.key)){e.preventDefault();link.click()}};
 const ctrl=new AbortController(),signal=ctrl.signal;
 const doc=form.ownerDocument;
 enableCss(doc);base.after(link);ol.closest("section").after(tab);
 let reflect;
 function activate(){
   if(!tab.classList.contains("active"))return;
   try{
     if(!reflect)reflect=mount(app,form,tab,ol,signal);else reflect();
     if(!app.options?.window?.resizable)app.setPosition({height:"auto"});
   }catch(error){
     console.warn("Khuzoe | Editor",error);
     tab.replaceChildren(make("p","","Editor non disponibile. Puoi usare la scheda Modifiche."));
   }
 }
 const observer=new MutationObserver(activate);
 observer.observe(tab,{attributes:true,attributeFilter:["class"]});
 const dispose=()=>{observer.disconnect();ctrl.abort();tab.remove();link.remove();installed.delete(app)};
 installed.set(app,{ol,tab,link,dispose});
 if(app.tabGroups?.[group]===indexKey){
   tab.classList.add("active");link.classList.add("active");
 }
}
export function installEditor(){
 if(!nativeEffects())return;
 Hooks.on("renderActiveEffectConfig",attachEditor);
 Hooks.on("closeActiveEffectConfig",app=>installed.get(app)?.dispose());
}
