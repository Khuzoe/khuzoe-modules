import {bound,sharedKey,hasDamage,linkable,setBinding} from "./bindings.mjs";
import {describe} from "./book.mjs";
import {otherHandler} from "./extension.mjs";
import {standardRule} from "./standard.mjs";

// A binding is intentionally explicit, including the activity and resolution
// group. An incidental reference to a condition isn't sufficient to inflict it.
export function linkMenu(source,matched,ops,report,ui) {
  const {element,select,action,column}=ui;
  const details=element("details");
  const eligible=ops.filter(linkable);
  if(!source)return details;
  const all=[...new Set([...matched,...source.items.values()])];
  const refs=[];
  for(const item of all){
    for(const activity of item.system?.activities?.values?.()??[]){
      if(activity.midiProperties?.automationOnly||activity.flags?.["khuzoe-automations"]?.payment||activity.flags?.["khuzoe-automations"]?.saveOnly)continue;
      refs.push({item,activity});
    }
  }
  if(!refs.length)return details;
  const header=element("summary","Collega all’attività di "+source.name,"cursor:pointer;font-weight:bold");
  const pick=select("Attività da collegare",[["Scegli l’attività",""],...refs.map(({item,activity},i)=>[
    item.name+" · "+(activity.name||activity.type)+" · "+activity.id,i
  ])]);
  const body=element("section",null,column);
  details.append(header,pick,body);
  function draw(){
    body.replaceChildren();
    if(!pick.value)return;
    const {item,activity}=refs[+pick.value];
    const pane=element("section",null,column);
    if(sharedKey(item,activity)){
      const mode=select("Ambito del collegamento",[["Solo questa scheda","local"],["Copie dalla stessa fonte nel mondo","shared"]]);
      if(!bound(item,activity,"local")&&bound(item,activity,"shared"))mode.value="shared";
      mode.onchange=()=>configure(item,activity,pane,mode.value);
      body.append(mode,element("small","La regola sulla singola scheda ha la precedenza. Per le copie devono coincidere origine di compendio, edizione, oggetto e attività."),pane);
      mode.onchange();
    }else{
      body.append(pane);
      configure(item,activity,pane,"local");
    }
  }
  function configure(item,activity,body,mode){
    body.replaceChildren();
    const current=bound(item,activity,mode);
    if(mode==="shared"&&bound(item,activity,"local"))body.append(element("small","La scheda selezionata ha un collegamento locale che prevale su quello condiviso."));
    if(current){
      body.append(element("small","In uso · "+current.ops.map(describe).join(", ")),
        action("Scollega",async()=>{await setBinding(item,activity,"targets",[],mode);draw();report("Collegamento rimosso.");},report));
    }
    if(otherHandler(item,activity)){
      body.append(element("small","Attività con effetti o macro propri. Puoi usare i comandi assistiti."));return;
    }
    const choices=eligible.filter(op=>!hasDamage(activity)||!["damage","healSpell"].includes(op[0]));
    if(!choices.length){body.append(element("small","Nessun passaggio aggiuntivo compatibile."));return;}
    const group=select("Destinatari",[
      ["Tutti i bersagli","targets"],["Solo TS falliti","failedSaves"],["Solo colpiti","hitTargets"],["Chi usa l’attività","self"]
    ]);
    group.value=current?.group??({save:"failedSaves",attack:"hitTargets"})[activity.type]??"targets";
    const note=standardRule(item)?" Questa scelta ha precedenza sulla regola integrata.":"";
    body.append(element("small","Scegli i passaggi da eseguire dopo ogni uso. Le condizioni restano fino alla rimozione. Il salvataggio sostituisce il collegamento di questa attività nell’ambito scelto."+note),group);
    const selectOps=choices.map(op=>{
      const check=element("input");check.type="checkbox";
      check.checked=current?.ops.some(entry=>JSON.stringify(entry)===JSON.stringify(op))??false;
      const label=element("label");label.append(check,document.createTextNode(describe(op)));body.append(label);
      return {op,check};
    });
    body.append(action("Salva collegamento",async()=>{
      const selected=selectOps.filter(({check})=>check.checked).map(({op})=>op);
      if(!selected.length)throw Error("Scegli almeno un passaggio");
      await setBinding(item,activity,group.value,selected,mode);configure(item,activity,body,mode);
      report("Regola salvata per "+item.name+".");
    },report));
  }
  pick.onchange=draw;
  if(matched.length===1&&refs[0]?.item===matched[0]){pick.value="0";draw();}
  return details;
}
