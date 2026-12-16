import {HOST,key,modes,ruleKey,webmCapable,sanitize,expand,clamp} from "./catalog.mjs";
import {myModels,storeModel,removeModel,updateRule,checkConfig} from "./studio-data.mjs";
import {content} from "./studio-view.mjs";
import {mediaPanel} from "./studio-media.mjs";
import {anchorEditor} from "./studio-anchors.mjs";

const status={mapped:"Catalogo",adapted:"Adattata",substitute:"Alternativa",missing:"Da configurare",custom:"Personalizzata",default:"Di base",disabled:"Disattivata",mine:"Personale",rule:"Regola del mondo"};
const categories={range:"A distanza",melee:"In mischia",ontoken:"Sul token",aefx:"Stato",templatefx:"Area",preset:"Sequenza",aura:"Aura"};
const icons={range:"arrow-right-long",melee:"hand-fist",target:"crosshairs",source:"user",travel:"person-walking",area:"burst",effect:"shield-halved",none:"ban"};
const types={spell:"Incantesimo",feat:"Capacità",weapon:"Arma",equipment:"Equipaggiamento",consumable:"Consumabile",tool:"Strumento"};
const options=(el,rows)=>el.replaceChildren(...Object.entries(rows).map(([v,s])=>new Option(s,v)));

export async function openStudio(api,item){
  const book=api.book,lib=book.lib,writable=item?.isOwner&&!item.pack,gm=game.user.isGM;
  const activities=new Map((item?.system?.activities?.contents??[]).map(a=>[a.id,a]));
  const scopes={default:"Tutte le attività",...Object.fromEntries([...activities].map(([id,a])=>[id,a.name||a.type])),effect:"Effetto persistente"};
  let panel,alignment,locked=false;
  const dialog=new foundry.applications.api.DialogV2({
    window:{title:item?"Animazioni · "+item.name:"Khuzoe · Studio delle animazioni",icon:"fa-solid fa-clapperboard",resizable:true},
    position:{width:930},modal:false,classes:["kza-studio"],form:{closeOnSubmit:false},
    content:'<div class="kza-shell"></div>',
    buttons:[{action:"closeStudio",label:"Chiudi",callback:(_,b,d)=>{queueMicrotask(()=>d.close())}}]
  });
  dialog.addEventListener("close",()=>{alignment?.dispose();panel?.dispose()},{once:true});
  await dialog.render({force:true});
  const shell=dialog.element.querySelector(".kza-shell");
  shell.innerHTML=content;
  const root=shell.firstElementChild,q=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
  const inputs=new Map(all("[name]").map(el=>[el.name,el]));
  const field=n=>inputs.get(n),get=n=>field(n).value.trim(),mode=()=>get("mode"),scope=()=>get("scope");
  const note=s=>{q(".kza-note").textContent=s};
  const busy=value=>{if(value!==undefined)root.inert=locked=value;return locked};
  const flag=()=>["default","effect"].includes(scope())?scope():"activities."+scope();
  const action=(selector,fn)=>q(selector).onclick=async()=>{
    if(locked)return;
    busy(true);
    try{await fn()}catch(err){note(err.message)}finally{busy(false)}
  };
  const queries=new WeakMap();
  function matches(r,query){
    if(!query)return true;
    if(!queries.has(r))queries.set(r,key(r.label+" "+(r.identifier??"")+" "+modes[r.cfg.mode]));
    return queries.get(r).includes(query);
  }
  const chooser=q(".kza-form"),list=q(".kza-results"),body=q(".kza-body");
  let tab="catalog",limit=50,entry,parts,active,dirty,confirm,prior="default",form;
  options(field("scope"),scopes);options(field("mode"),modes);
  options(field("filter"),{"":"Tutte le categorie",...categories,adapted:"Adattate",substitute:"Risorse alternative",missing:"Da configurare"});
  const docs=game.system.documentTypes?.Item??{};
  const allowed=Object.fromEntries((Array.isArray(docs)?docs:Object.keys(docs)).map(t=>[t,types[t]??t]));
  options(field("type"),{...types,...allowed,...(item?{[item.type]:types[item.type]??item.type}:{})});
  q(".kza-for").hidden=!item;q(".kza-save").hidden=q(".kza-reset").hidden=!writable;
  q(".kza-link").hidden=!gm;
  panel=mediaPanel({root,lib,field,phase:()=>parts[active],note,update,busy});
  alignment=anchorEditor({root,panel,note,mode,active:()=>active,parts:()=>parts,
    change:anchors=>{
      parts[active].anchors=anchors;dirty=true;confirm=null;update();
      note(anchors?"Ancore applicate alla fase. Salva per conservarle.":"Allineamento automatico ripristinato. Salva per conservarlo.");
    }});
  function approve(k,message="Modifiche non salvate. Seleziona di nuovo la stessa voce per scartarle."){
    if(confirm===k){confirm=null;return true}
    confirm=k;note(message);return false;
  }
  function browseList(reset=true){
    if(reset){limit=50;list.scrollTop=0}
    const query=key(get("search")),cat=tab==="catalog"?get("filter"):"";
    const source=tab==="catalog"?book.list:tab==="mine"?myModels(lib):[...book.rules.values()];
    const rows=source.filter(r=>(!cat||r.menu===cat||r.status===cat)&&matches(r,query));
    if(!query&&!cat&&entry&&tab==="catalog"&&reset&&rows.includes(entry)){
      rows.splice(rows.indexOf(entry),1);rows.unshift(entry);
    }
    list.replaceChildren();
    for(const [idx,r] of rows.slice(0,limit).entries()){
      const btn=document.createElement("button"),label=document.createElement("span"),sub=document.createElement("small"),i=document.createElement("i");
      btn.type="button";i.className="fa-solid fa-"+(icons[r.cfg.mode]??"film");
      label.textContent=r.label;sub.textContent=r.identifier?(types[r.type]??r.type)+" · "+r.identifier:modes[r.cfg.mode]+(r.status==="missing"?" · Da configurare":r.status==="substitute"?" · Alternativa":"");
      label.append(sub);btn.append(i,label);btn.title=r.label;
      const selected=r===entry||!!r.id&&r.id===entry?.id||!!r.revision&&r.revision===entry?.revision;
      btn.setAttribute("aria-pressed",String(selected));
      btn.onclick=()=>{
        if(dirty&&!approve(tab+idx+r.label))return;
        if(item&&r.cfg.mode!=="none"){
          if(r.cfg.mode==="effect")prior=field("scope").value="effect";
          else if(scope()==="effect")prior=field("scope").value="default";
        }
        load(r);browseList(false);
      };
      list.append(btn);
    }
    if(!rows.length)list.textContent=query?"Nessun risultato.":tab==="mine"?"Scegli una sequenza e usa Salva modello.":tab==="rule"?(gm?"Usa Associa per creare una regola.":"Nessuna regola del mondo."):"Nessuna voce.";
    if(rows.length>limit){
      const more=document.createElement("button");more.type="button";more.textContent="Mostra altri";
      more.onclick=()=>{limit+=50;browseList(false)};list.append(more);
    }
    q(".kza-count").textContent=rows.length+" "+(rows.length===1?"voce":"voci");
  }
  function showTab(t){
    tab=t;field("search").value="";field("filter").hidden=t!=="catalog";
    for(const b of all("[data-tab]"))b.setAttribute("aria-pressed",String(b.dataset.tab===t));
    browseList();
  }
  for(const b of all("[data-tab]"))b.onclick=()=>showTab(b.dataset.tab);
  function update(){
    const m=mode(),effect=m==="effect",off=m==="none";
    q(".kza-title strong").textContent=entry?.label||item?.name||"Nuova animazione";
    q(".kza-title > span").textContent=dirty?"In modifica":status[entry?.status]??"Bozza";
    q(".kza-anchors").hidden=effect||off;
    q(".kza-anchors").classList.toggle("kza-calibrated",!!parts[active].anchors);
    q(".kza-steps").hidden=effect||off;q(".kza-settings").hidden=off;
    q(".kza-audio").hidden=q(".kza-delay").hidden=effect||off;
    const customArea=m==="area"&&parts.impact.file&&parts.impact.scaleFrom==="source";
    q(".kza-reference").hidden=active!=="impact"||m==="source"||off||effect;
    field("scaleFrom").options[0].textContent=m==="area"?"Area":m==="travel"?"Arrivo":"Bersaglio";
    const webm=webmCapable(parts[active].file);
    q(".kza-embedded").hidden=!webm;
    field("webmAudio").checked=webm&&parts[active].webmAudio===true;
    field("sound").placeholder=field("webmAudio").checked?"Suono aggiuntivo facoltativo":"Nessun suono";
    q(".kza-diameter").hidden=m!=="area"||!!customArea;q(".kza-hit").hidden=!["range","melee","target"].includes(m);
    q(".kza-play").disabled=q(".kza-model").disabled=off;q(".kza-link").disabled=off||effect;
    q(".kza-reset").disabled=!item?.getFlag?.(HOST,"animations."+flag());
    field("color").disabled=!field("tint").checked;
    for(const b of all("[data-phase]")){
      const k=b.dataset.phase,p=parts[k];
      b.setAttribute("aria-pressed",String(k===active));
      if(k==="file")b.querySelector("span").firstChild.nodeValue=({source:"Origine",target:"Bersaglio",travel:"Partenza",melee:"Colpo",area:parts.impact.file?"Viaggio":"Area"})[m]??"Viaggio";
      b.querySelector("small").textContent=p.file?(p.delay||0)+" ms":"Vuota";
    }
    q(".kza-hint").textContent=off?(writable?"Salva per disattivare l’animazione in questa scheda.":"Apri Animazioni dal menu della scheda per disattivare una singola animazione."):effect?"Una sola risorsa rimane sul token per la durata dell’effetto.": "I ritardi partono dall’inizio dell’azione. Usa In scena per provare tinta, tempi e suoni solo sul tuo client.";
    if(!chooser.hidden)formState();
  }
  function switchPhase(k){
    active=k;
    const p=parts[k];
    for(const n of ["file","sound","scale","delay"])field(n).value=p[n];
    for(const n of ["opacity","volume"])field(n).value=Math.round(p[n]*100);
    field("scaleFrom").value=parts.impact.scaleFrom==="source"?"source":"target";
    field("tint").checked=!!p.color;field("color").value=p.color||"#ffc456";
    update();if(mode()!=="none")panel.refresh();else panel.disposePreview();
  }
  for(const b of all("[data-phase]"))b.onclick=()=>switchPhase(b.dataset.phase);
  function load(r){
    entry=r;dirty=false;confirm=null;chooser.hidden=true;body.scrollTop=0;
    const cfg=sanitize(r?.cfg??{mode:scope()==="effect"?"effect":"range"},lib);
    parts=expand(cfg);
    if(cfg.mode==="travel"&&!cfg.phases&&!cfg.impact)parts.impact.file=cfg.file;
    if(cfg.mode==="effect"&&!cfg.file)parts.file.file=cfg.impact;
    field("mode").value=cfg.mode;field("diameter").value=cfg.diameter||"";field("hitsOnly").checked=cfg.hitsOnly;
    switchPhase(cfg.mode==="effect"||cfg.file?"file":cfg.start?"start":cfg.impact?"impact":"file");
    note(api.stats().standby?"Automated Animations è attivo. Khuzoe è in attesa.":item&&!writable?"Scheda in sola lettura.":r?.status==="substitute"?"La risorsa di origine manca. Controlla l’alternativa in anteprima.":"");
  }
  const loadScope=()=>load(item?book.lookup(item,activities.get(scope()),scope()==="effect"?{name:item.name}:null):undefined);
  const values=()=>mode()==="none"?{mode:"none"}:checkConfig({mode:mode(),phases:alignment.preview(parts),diameter:get("diameter"),hitsOnly:!q(".kza-hit").hidden&&field("hitsOnly").checked},lib);
  field("scope").onchange=()=>{
    if(dirty&&!approve("scope"+scope())){field("scope").value=prior;return}
    prior=scope();loadScope();browseList(false);
  };
  action(".kza-new",()=>{if(!dirty||approve("new")){load();browseList(false)}});
  action(".kza-save",async()=>{
    if(!writable)return;
    const cfg=values();
    if(cfg.mode!=="none"&&(cfg.mode==="effect")!==(scope()==="effect"))throw Error("Controlla Applica a. Solo gli effetti persistenti usano il movimento Finché dura l’effetto.");
    await item.setFlag(HOST,"animations."+flag(),cfg);
    loadScope();note("Salvata su "+item.name+" · "+scopes[scope()]+".");
  });
  action(".kza-reset",async()=>{
    if(!writable||!approve("reset","Ripristinare la scelta automatica per questa scheda? Premi di nuovo Automatico."))return;
    await item.unsetFlag(HOST,"animations."+flag());loadScope();note("Associazione automatica ripristinata.");
  });
  action(".kza-play",()=>{
    const source=canvas.tokens?.controlled?.[0]??item?.actor?.getActiveTokens?.()[0]??game.user.character?.getActiveTokens?.()[0];
    if(!source)return note("Seleziona un token sulla scena per l’anteprima.");
    panel.stop();
    note(api.preview(values(),source,[...game.user.targets])?"Anteprima visibile solo a te.":"Controlla bersaglio, qualità ed effetti simultanei.");
  });
  const currentRule=()=>book.rules.get(ruleKey(get("type"),get("identifier")));
  function formState(){
    const rule=form==="rule",exists=rule?currentRule():entry?.menu==="mine"&&entry;
    q(".kza-copy").hidden=rule||!exists;
    q(".kza-remove").hidden=!exists;
    q(".kza-remove").textContent=rule?"Rimuovi regola":"Rimuovi modello";
    q(".kza-commit").textContent=exists?"Aggiorna":rule?"Crea regola":"Salva modello";
    q(".kza-form small").textContent=rule?
      (exists?"Regola esistente · "+exists.label+". ":"")+"Vale nel mondo per lo stesso tipo e identificativo. Le scelte sulla scheda hanno precedenza.":
      "Salva una copia nel tuo profilo di questo mondo. Le modifiche al modello lasciano invariate le schede.";
  }
  function showForm(kind){
    const rule=kind==="rule";
    if(rule&&!gm)return;
    confirm=null;form=kind;chooser.hidden=false;
    q(".kza-type").hidden=q(".kza-id").hidden=!rule;
    q(".kza-form b").textContent=rule?"Associazione automatica":"Libreria personale";
    field("label").value=entry?.label||item?.name||"";
    field("type").value=entry?.type||item?.type||"spell";
    field("identifier").value=entry?.identifier||item?.system?.identifier||"";
    formState();note("");body.scrollTop=body.scrollHeight;field("label").focus();field("label").select();
  }
  q(".kza-model").onclick=()=>showForm("mine");
  q(".kza-link").onclick=()=>showForm("rule");
  q(".kza-cancel").onclick=()=>{chooser.hidden=true;confirm=null;note("")};
  async function commit(remove=false,copy=false){
    const rule=form==="rule",old=rule?currentRule():entry?.menu==="mine"&&entry;
    const label=get("label");
    if(remove&&!old)return;
    if(rule&&entry?.menu==="rule"&&ruleKey(entry.type,entry.identifier)===ruleKey(get("type"),get("identifier"))&&old?.revision!==entry.revision)
      throw Error("Regola aggiornata altrove. Riaprila per controllare le modifiche.");
    const cfg=remove?undefined:values();
    if((remove||rule&&old)&&!approve(form+(remove?"delete":"update")+old.revision+old.id,
      (remove?"Rimuovere “":"Aggiornare la regola “")+old.label+"”? Premi di nuovo per confermare."))return;
    if(rule){
      const updated=await updateRule(book,{identifier:get("identifier"),type:get("type"),label,cfg,remove,previous:old?.revision});
      if(!remove)entry=updated;
    }else if(remove)await removeModel(old.id);
    else entry={...await storeModel(lib,{id:copy||!old?undefined:old.id,label,cfg}),menu:"mine",status:"mine"};
    if(remove){if(entry===old||entry?.revision&&entry.revision===old.revision)entry=undefined;dirty=true}
    else dirty=false;
    chooser.hidden=true;confirm=null;body.scrollTop=0;update();showTab(form);
    note(remove?"Voce rimossa. I file restano disponibili.":rule?"Regola salvata nel mondo.":item?"Modello salvato. Usa Salva per applicarlo alla scheda.":"Modello salvato in Le mie.");
  }
  action(".kza-commit",()=>commit());action(".kza-copy",()=>commit(false,true));action(".kza-remove",()=>commit(true));
  for(const name of ["file","sound"]){
    const el=field(name),data=document.createElement("datalist");
    const index=new Map();let previous;
    data.id="kza-"+foundry.utils.randomID();root.append(data);el.setAttribute("list",data.id);
    const suggest=()=>{
      const query=key(el.value),opts=[];
      if(query===previous)return;
      previous=query;
      for(const path of name==="file"?lib.paths:lib.sounds){
        if(query&&!index.has(path))index.set(path,key(path));
        if(!query||index.get(path).includes(query))opts.push(new Option(path,path));
        if(opts.length>=55)break;
      }
      data.replaceChildren(...opts);
    };
    el.onfocus=suggest;el.oninput=suggest;
  }
  root.addEventListener("keydown",e=>{
    if(e.key==="Enter"&&e.target.matches("input"))e.preventDefault();
  });
  root.addEventListener("input",e=>{
    const n=e.target.name;
    if(!n||n==="scope")return;
    if(n==="search"||n==="filter"){confirm=null;browseList();return}
    confirm=null;note("");
    if(chooser.contains(e.target)){formState();return}
    dirty=true;
    if(n==="mode"){
      chooser.hidden=true;
      if(item&&mode()==="effect")prior=field("scope").value="effect";
      else if(item&&scope()==="effect"&&mode()!=="none")prior=field("scope").value="default";
      switchPhase(mode()==="effect"?"file":active);return;
    }
    const p=parts[active];
    if(n==="file"&&get(n)!==p.file)p.anchors=null;
    if(n==="file"||n==="sound")p[n]=get(n);
    if(n==="file"&&!p.file)p.webmAudio=false;
    if(n==="webmAudio")p.webmAudio=field(n).checked;
    if(n==="scaleFrom"&&active==="impact")p.scaleFrom=get(n);
    if(n==="opacity"||n==="volume")p[n]=clamp(get(n),n==="opacity"?5:0,100,n==="opacity"?100:50)/100;
    if(n==="scale")p.scale=clamp(get(n),.1,8,1);
    if(n==="delay")p.delay=clamp(get(n),0,30000,0);
    if(n==="tint"||n==="color")p.color=field("tint").checked?get("color"):"";
    if(n==="file")panel.refresh(true);
    if(n==="sound"||n==="webmAudio")panel.stop();
    panel.style();update();
  });
  loadScope();showTab("catalog");
  dialog.setPosition({height:"auto",top:null,left:null});
  return dialog;
}
