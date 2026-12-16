import {toolkit} from "../runtime/provider.mjs";
import {restoreGroup} from "./restoration.mjs";
import {validAction,healingFormula} from "./book.mjs";
import {recipients} from "./dispatch.mjs";
import {independent} from "./targets.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";

const bindings=new Map();
const scope="khuzoe-automations", setting="activityBindings";
export const groups=["targets","failedSaves","hitTargets","self"];
export const linkable=op=>validAction(op)&&["damage","healSpell","condition","roll"].includes(op[0]);
const id=(item,activity)=>item.uuid+"#"+activity.id;
// Exact provenance and activity identity only. An NPC's embedded item can
// inherit the compendium of that specific NPC if embedded ids are stable.
export function sharedKey(item,activity) {
  const parent=item.actor?._stats?.compendiumSource;
  let ref=item._stats?.compendiumSource;
  if(!ref && /^Compendium\.[^.]+\.[^.]+\.Actor\.[\w-]+$/.test(parent)&&item.id)ref=parent+".Item."+item.id;
  const rules=item.system?.source?.rules;
  if(!/^Compendium\.[^.]+\.[^.]+\.(?:Actor\.[\w-]+\.)?Item\.[\w-]+$/.test(ref)
    ||!["2014","2024"].includes(String(rules))||!activity?.id||!activity.type||!item.type)return;
  return "source:"+JSON.stringify([ref,String(rules),item.type,item.system.identifier??"",activity.id,activity.type]);
}
function valid(b) {
  return typeof b?.key==="string"&&groups.includes(b.group)&&Array.isArray(b.ops)&&b.ops.length>0&&b.ops.every(linkable);
}
export function registerBindings() {
  const change=list=>{
    bindings.clear();
    for(const entry of Array.isArray(list)?list:[])if(valid(entry))bindings.set(entry.key,structuredClone(entry));
  };
  game.settings.register(scope,setting,{scope:"world",restricted:true,config:false,type:Array,default:[],onChange:change});
  change(game.settings.get(scope,setting));
}
export function bound(item,activity,mode="auto") {
  if(!bindings.size||!item?.uuid||!activity?.id)return;
  if(mode!=="shared"){
    const own=bindings.get(id(item,activity));
    if(own||mode==="local")return own;
  }
  return bindings.get(sharedKey(item,activity));
}
export function hasDamage(activity){
  return !!(activity?.damage?.parts?.length||activity?.damage?.includeBase||activity?.healing?.number||
    activity?.healing?.custom?.enabled||activity?.type==="heal");
}
export function bindingFor(item,activity){
  const b=bound(item,activity);
  if(!b)return;
  const ops=hasDamage(activity)?b.ops.filter(op=>!["damage","healSpell"].includes(op[0])):b.ops;
  if(!ops.length)return;
  return {id:"collegamento",group:b.group,ops};
}
let writing=Promise.resolve();
export function setBinding(item,activity,group,ops,mode="local") {
  // Only a GM can change a binding. Use a world setting instead of trusting
  // executable flags supplied on an imported or player-owned document.
  if(!globalThis.game?.user?.isGM||!item?.actor||!item.uuid||!activity?.id)throw Error("Seleziona un’attività come GM");
  const key=mode==="shared"?sharedKey(item,activity):mode==="local"?id(item,activity):null;
  if(!key)throw Error("Origine o attività non identificabile");
  if(ops.length&&!valid({key,group,ops}))throw Error("Scelta non valida");
  if(hasDamage(activity)&&ops.some(op=>["damage","healSpell"].includes(op[0])))throw Error("Danno o cura già gestiti dall’attività");
  const task=writing.catch(()=>{}).then(async()=>{
    const values=[...bindings.values()].filter(b=>b.key!==key);
    if(ops.length)values.push({key,group,ops:structuredClone(ops)});
    await game.settings.set(scope,setting,values);
  });
  writing=task;
  return task;
}

export function followupOptions() {
  // Midi 14 reads fastForwardDamage, independently of CAT's autoFastDamage.
  // Limit this choice to generated follow-up activities.
  return {dialog:{configure:false},options:{configureDialog:false,workflowOptions:{
    targetConfirmation:"none",autoRollDamage:"always",fastForwardDamage:true,fastForwardHeal:true
  }}};
}

export function synthetic(item,parts) {
  return {_id:"KhzLinkedAction1",name:item.name+" · Danni",type:"damage",
    activation:{type:"special",override:true},consumption:{targets:[],scaling:{allowed:false},spellSlot:false},
    duration:{units:"inst",concentration:false,override:true},range:{units:"any",override:true},
    target:{override:true,prompt:false,affects:{count:"",type:"creature"},template:{type:"",units:"ft"}},
    damage:{critical:{allow:false},parts},
    midiProperties:{automationOnly:true,magicEffect:item.type==="spell",magicDamage:item.type==="spell",confirmTargets:"never"}
  };
}
export async function resolveBinding(input){
  const {item,level,abilityMod,rule,cancelled}=input;
  const tokens=recipients(input.targets);
  const errors=[],damage=[],heals=[],statuses=[];
  if(!tokens.length||cancelled())return;
  for(const op of rule.ops){
    const [kind,a,type]=op;
    if(kind==="condition")statuses.push(a);
    else if(kind==="roll") {
      const result=await new Roll(a).evaluate();
      if(cancelled())return;
      await result.toMessage({speaker:ChatMessage.getSpeaker({actor:item.actor})});
    } else {
      const formula=kind==="healSpell"?healingFormula(op,level,abilityMod):a;
      const label=kind==="healSpell"?"healing":type;
      const parts=["healing","temphp"].includes(label)?heals:damage;
      parts.push({custom:{enabled:true,formula},number:null,denomination:0,types:[label],bonus:"",scaling:{mode:"",number:null}});
    }
  }
  if(damage.length){
    const data=synthetic(item,damage);
    if(cancelled())return;
    const sub=await runSyntheticActivityData(data,item,tokens,followupOptions());
    if(!sub||sub.aborted)return;
  }
  for(const heal of heals) {
    if(cancelled())return;
    const result=await restoreGroup(input,heal.custom.formula,heal.types[0]);
    if(result?.errors?.length)errors.push(...result.errors);
  }
  if(statuses.length)await independent(tokens,async token=>{
    if(cancelled())return;
    const remaining=statuses.filter(s=>!token.actor.statuses?.has(s));
    if(!remaining.length)return;
    try{await toolkit().utils.actorUtils.applyConditions(token.actor,remaining);}
    catch(error){errors.push(error);}
  });
  return {count:tokens.length,errors};
}
