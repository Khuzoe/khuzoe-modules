import {talentEntry,talentDocument,talent} from "./talent-model.mjs";
import {sheetInfo,completeExisting} from "./sheet.mjs";
import {linkMenu} from "./link-menu.mjs";
import {normalize,standardRule} from "./standard.mjs";
import {selectExtension,isSelected} from "./extension.mjs";
import {library,categories,matching,describe} from "./book.mjs";
import {catalogueRule,subclassDocument,subclass} from "./subclass-model.mjs";
import {classDocumentData} from "./class-model.mjs";
import {execute} from "./book-host.mjs";

function element(tag,text,css){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(css)el.style.cssText=css;
  return el;
}
function select(label,values=[]){
  const el=element("select");
  el.setAttribute("aria-label",label);
  for(const [text,value] of values)el.add(new Option(text,value));
  return el;
}
const rowStyle="display:flex;align-items:center;gap:8px;flex-wrap:wrap";
const column="display:flex;flex-direction:column;gap:7px;min-height:0;";
function field(label,n,min,max){
  const el=element("input");
  el.type="number";el.title=label;el.setAttribute("aria-label",label);
  el.min=min;el.max=max;el.value=n;el.style.width="4.3em";
  return el;
}
function action(text,run,report){
  const b=element("button",text,"height:auto;min-height:30px;white-space:normal;text-align:left;padding:5px 8px");
  b.type="button";
  b.onclick=async()=>{
    if(b.disabled)return;
    b.disabled=true;
    try{await run();}
    catch(error){report(error.message);console.warn("Khuzoe | Catalogo",error);}
    finally{b.disabled=false;}
  };
  return b;
}

export function registerBook(scope){
  const Base=globalThis.foundry?.applications?.api?.ApplicationV2;
  if(!Base||!game.settings.registerMenu)return;
  class Book extends Base {
    static DEFAULT_OPTIONS={id:"khuzoe-book",position:{width:930,height:660},
      window:{title:"Khuzoe · Catalogo e risoluzione",resizable:true}};
    async _renderHTML(){
      const root=element("section",null,column+"height:100%;padding:6px");
      const bar=element("div",null,"display:grid;grid-template-columns:1fr .75fr 1.1fr 1.6fr;gap:8px");
      const search=element("input");search.type="search";search.placeholder="Cerca per nome, gruppo o fonte";
      search.style.flex="1";search.setAttribute("aria-label",search.placeholder);
      const cat=select("Categoria",categories.map(c=>[c,c]));
      const edition=select("Regole",[["2014, poi 2024","preferred"],["Entrambe",""],["2014","2014"],["2024","2024"]]);
      const mode=select("Copertura",[["Tutte le voci",""],["Regole integrate","auto"],["Comandi assistiti","manual"],["Da configurare","other"]]);
      const body=element("div",null,"display:grid;grid-template-columns:38% 1fr;gap:15px;flex:1;min-height:0");
      const left=element("div",null,column),list=element("select",null,"flex:1;width:100%;height:auto;min-height:170px;padding:4px");
      list.size=18;list.setAttribute("aria-label","Voci");
      const details=element("section",null,column+"overflow:auto;padding-right:8px;display:grid;grid-auto-rows:max-content;align-content:start;grid-template-columns:minmax(0,1fr)");
      const result=element("div","", "min-height:24px;padding-top:4px;border-top:1px solid var(--color-border-light-2,#999)");
      result.setAttribute("role","status");
      const report=t=>{result.textContent=t;};
      const summary=element("strong");
      let records=[],shown=[],page=0,request=0;
      const size=120;
      const prev=action("Indietro",()=>{if(page>0)page--;display();},report);
      const next=action("Avanti",()=>{if((page+1)*size<shown.length)page++;display();},report);
      const nav=element("div",null,rowStyle);nav.append(prev,next);
      function display(){
        const start=page*size;
        const rows=shown.slice(start,start+size);
        list.replaceChildren(...rows.map((r,i)=>{
          const opt=new Option(r.edition+" · "+r.name+" · "+r.group,i);
          opt.title=opt.text;
          opt.style.cssText="padding:5px 6px;overflow:hidden;text-overflow:ellipsis";
          return opt;
        }));
        summary.textContent=shown.length+" voci"+(shown.length?" · "+(start+1)+"–"+(start+rows.length):"");
        prev.hidden=!page;next.hidden=start+size>=shown.length;
        if(rows.length)list.selectedIndex=0;
        draw();
      }
      function filter(){
        const q=normalize(search.value);
        shown=records.filter(r=>(!edition.value||(edition.value==="preferred"?r.preferred:r.edition===Number(edition.value)))&&(!q||r.search.includes(q))
          &&(!mode.value||({auto:r.rule||r.auto.length,manual:r.actions,other:!r.rule&&!r.auto.length&&!r.actions})[mode.value]));
        if(q)shown.sort((a,b)=>Number(normalize(b.name)===q)-Number(normalize(a.name)===q));
        page=0;display();
      }
      async function load(){
        const id=++request,category=cat.value;
        records=[];filter();report("Caricamento…");
        try{
          const data=await library(category);
          if(request!==id)return;
          const type=category==="Incantesimi"?"spell":category==="Oggetti"?"consumable":["Classi","Sottoclassi","Azioni","Opzioni"].includes(category)?"feat":"";
          records=data.map(row=>({...row,category,rule:category==="Talenti"?talentEntry(row):(category==="Sottoclassi"&&catalogueRule(row))||type&&standardRule({type,system:{identifier:row.name,source:{rules:row.edition}}})}));
          filter();report("Seleziona i bersagli sulla scena prima di usare un comando.");
        }catch(e){if(id===request)report(e.message);}
      }
      function draw(){
        details.replaceChildren();
        details.scrollTop=0;
        const r=shown[page*size+list.selectedIndex];
        if(list.selectedIndex<0||!r)return;
        details.append(element("h3",r.name+" · "+r.edition,"margin:0"),element("span",r.group+" · "+r.sources.join(", ")));
        if(r.auto.length)details.append(element("strong","Completamento all’aggiunta in scheda · "+r.auto.join(", ")),element("small","I passaggi nativi già configurati hanno la precedenza. Verifica risorse e bonus sulla scheda."));
        if(r.rule){
          const check=element("input");check.type="checkbox";check.checked=isSelected(r.rule);
          const label=element("label",null,rowStyle);
          label.append(check,element("strong",r.rule.feature||r.rule.sub||r.rule.talent?"Abilita le azioni e gli eventi del privilegio":"Completa l’attività priva di effetti e macro"));
          check.onchange=async()=>{
            check.disabled=true;
            try{await selectExtension(r.rule,check.checked);report("Scelta salvata per il mondo");}
            catch(e){check.checked=isSelected(r.rule);report(e.message);}
            finally{check.disabled=false;}
          };
          details.append(label,element("small","L’identificatore, il tipo e l’edizione della scheda devono coincidere. La voce può coprire solo parte della regola."));
        }
        const tokens=globalThis.canvas?.tokens?.controlled??[];
        const source=tokens.length===1?tokens[0].actor:null;
        const refresh=action("Rileggi pedina",draw,report);
        const header=element("div",null,rowStyle);header.append(element("strong",source?.name??"Controlla una sola pedina"),refresh);details.append(header);
        const relevant=d=>r.rule?.talent?talent(d)?.row===r.rule.talent.row:!r.rule?.sub||!d.flags?.["khuzoe-automations"]?.subOrigin||subclass(d)?.n===r.rule.sub.n;
        const docs=matching(source,r.name,r.edition,r.category==="Incantesimi"?"spell":r.category==="Talenti"?"feat":null).filter(relevant);
        const feat=r.category==="Talenti"?talentDocument(r):r.category==="Sottoclassi"?subclassDocument(r):r.category==="Classi"&&classDocumentData(r);
        if(feat){
          const spec=r.rule.feature??r.rule.sub??r.rule.talent??r.rule;
          if(spec.hint)details.append(element("small",spec.hint));
          const means={event:"Interviene durante tiri o recuperi",choice:"Scelta facoltativa dalla scheda",passive:"Bonus di scheda",pool:"Riserva di classe",action:"Azione dalla scheda"};
          details.append(element("small",(means[spec.type]??means[spec.recipe||spec.operation?"action":spec.event?"event":spec.pass||spec.select||r.rule.talent?"passive":"pool"])+" · "+spec.id));
          const repeatable=[25,140].includes(r.rule.talent?.row);
          if(source?.isOwner&&game.user.isGM&&(!docs.length||repeatable)){
            details.append(action((docs.length?"Aggiungi un’altra copia a ":"Aggiungi il privilegio a ")+source.name,async()=>{
              if(!await foundry.applications.api.DialogV2.confirm({window:{title:"Aggiungi il privilegio"},
                content:"<p>"+foundry.utils.escapeHTML(r.name+" · "+r.group+" · "+r.edition+" → "+source.name)+"</p><p>Verifica le scelte e i bonus già assegnati dagli avanzamenti.</p>",rejectClose:false}))return;
              const selected=globalThis.canvas?.tokens?.controlled;
              if(selected?.length!==1||selected[0].actor!==source||!source.isOwner||!game.user.isGM||matching(source,r.name,r.edition,"feat").filter(relevant).length!==docs.length)throw Error("Rileggi la scheda prima di aggiungere il privilegio.");
              const [created]=await source.createEmbeddedDocuments("Item",[feat],{renderSheet:false});
              if(created){report("Aggiunto · "+created.name);draw();}
            },report));
          }
        }
        const item=select("Oggetto della scheda",docs.map((d,i)=>[d.name+" · "+d.type+" · "+d.id,i]));
        if(docs.length){
          const native=action("Usa dalla scheda",()=>{
            const doc=docs[Number(item.value)];
            const cmd=Array.from(doc.system.activities?.values?.()??[]).find(a=>a.flags?.["khuzoe-automations"]?.talentAction);
            return cmd?cmd.use():doc.use();
          },report);
          details.append(item,native);
          if(game.user?.isGM&&(r.auto.length||feat)){
            const preview=element("section",null,column);
            details.append(preview);
            item.onchange=()=>{
              preview.replaceChildren();
              const doc=docs[Number(item.value)];
              const choices=sheetInfo.featOptions(doc);
              if(choices){
                const attributes=select("Caratteristica del talento",[["Scegli una caratteristica",""],...choices.values]);
                attributes.value=choices.current??"";
                preview.append(element("small","+1 alla caratteristica"+(choices.save?" e competenza nel tiro salvezza":"")+
                 ". Limite suggerito "+choices.limit+". Controlla se è già presente sulla scheda."),attributes,
                 action(choices.current?"Cambia la scelta del talento":"Assegna il bonus del talento",async()=>{
                   const selected=globalThis.canvas?.tokens?.controlled;
                   if(selected?.length!==1||selected[0].actor!==source||docs[Number(item.value)]!==doc)
                     throw Error("Rileggi la pedina selezionata.");
                   await sheetInfo.chooseFeat(doc,attributes.value);
                   report("Talento aggiornato · "+doc.name);draw();
                 },report));
              }
              const patch=sheetInfo.preview(doc);
              const keys=Object.keys(patch).filter(k=>!k.startsWith("flags."));
              if(!keys.length)return;
              const info=element("details");
              info.append(element("summary","Anteprima delle aggiunte alla scheda","cursor:pointer;font-weight:bold"));
              const show=(k,v)=>{
                if(k.startsWith("system.activities."))return "Attività · "+v.name+" ("+v.type+")";
                if(k==="system.uses")return "Usi · "+v.max+" · "+v.recovery.map(x=>x.period).join(", ");
                if(k==="effects")return "Effetti · "+v.flatMap(e=>e.system.changes.map(c=>c.key+" "+c.value)).join(", ");
                return k+" · "+JSON.stringify(v);
              };
              for(const key of keys)info.append(element("div",show(key,patch[key]),"overflow-wrap:anywhere"));
              info.append(element("small","La modifica viene salvata solo su questa voce di "+source.name+"."),
                action("Applica alla voce selezionata",async()=>{
                 const controlled=globalThis.canvas?.tokens?.controlled;
                 if(controlled?.length!==1||controlled[0].actor!==source||docs[Number(item.value)]!==doc)
                   throw Error("Rileggi la pedina selezionata.");
                 await completeExisting(doc,patch);
                 report("Scheda aggiornata · "+doc.name);draw();
                },report));
              preview.append(info);
            };
            item.onchange();
          }
        }
        const variants=select("Variante");
        const options=r.variants.flatMap(([,refs],i)=>refs.map(name=>[name,i]));
        for(const [ref,id] of options)variants.add(new Option(ref.replace("|"," · "),id));
        if(options.length>1||r.category==="Mostri")details.append(element("small","Creatura o fonte"),variants);
        const controls=element("div",null,column);details.append(controls);
        function commands(){
          controls.replaceChildren();
          const ops=r.variants[Number(variants.value)][0];
          if(source)controls.append(linkMenu(source,docs,ops,report,{element,select,action,column}));
          if(!ops.length){
            controls.append(element("p",r.rule?"Usa l’attività dalla scheda per provare la regola integrata.":"Nessun comando specifico. Usa la scheda o risolvi manualmente."));
            return;
          }
          controls.append(element("strong","Comandi assistiti"),element("small","Esegui solo i passaggi pertinenti. I comandi agiscono subito e separatamente, anche se hai già usato la scheda. Le condizioni e i bonus manuali restano fino alla rimozione. Le formule possono richiedere modificatori aggiuntivi."));
          const dc=field("CD",source?.system?.attributes?.spell?.dc??"",1,100);
          const slot=field("Slot",ops.find(o=>o[0]==="healSpell")?.[3]??1,1,9),mod=field("Modificatore",source?.system?.attributes?.spell?.mod??0,-100,100);
          const params=element("div",null,rowStyle);
          const saves=ops.filter(op=>op[0]==="save");
          const check=select("TS collegato",[["Nessun TS collegato",""],...saves.map((op,i)=>[describe(op),String(i)])]);
          const pass=select("Successo",[["Successo · nessun effetto","none"],["Successo · metà danni","half"]]);
          if(saves.some(v=>!v[2]))params.append("CD",dc);
          if(ops.some(v=>v[0]==="healSpell"))params.append("Slot",slot,"Mod.",mod);
          if(params.childNodes.length)controls.append(params);
          if(saves.length&&ops.some(v=>["condition","damage"].includes(v[0])))controls.append(check,pass);
          for(const op of ops)controls.append(action(describe(op),async()=>{
            const linked=check.value!==""&&["condition","damage"].includes(op[0])&&!["healing","temphp"].includes(op[2]);
            const output=await execute(r,op,{source,item:docs[Number(item.value)],slot:Number(slot.value),mod:Number(mod.value),
              dc:Number(dc.value),save:linked?saves[+check.value]:null,success:pass.value});
            const outcomes=Array.isArray(output)&&output.every(t=>typeof t==="string")?output:null;
            report(describe(op)+(outcomes?" · "+outcomes.join(", "):" · Controlla la scheda o la chat."));
          },report));
        }
        variants.onchange=commands;commands();
      }
      edition.onchange=mode.onchange=search.oninput=filter;cat.onchange=load;list.onchange=draw;
      bar.append(cat,edition,mode,search);left.append(summary,list,nav);
      body.append(left,details);root.append(bar,body,result);await load();return root;
    }
    _replaceHTML(result,content){content.replaceChildren(result);}
  }
  game.settings.registerMenu(scope,"book",{
    name:"Catalogo D&D 5e",label:"Apri catalogo",icon:"fa-solid fa-book-open",restricted:true,type:Book,
    hint:"Consulta le voci 2014 e 2024, usa la scheda o esegui singoli passaggi come GM."
  });
}
