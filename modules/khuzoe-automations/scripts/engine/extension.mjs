import {aidClaim,aidVariant,setAidEligibility,hasMacro} from "../runtime/variants.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {talent,knownTalent,talentRule,talentRules,ownBonus,legacyAffinity} from "./talent-model.mjs";
import {activeTalents} from "./talent-passives.mjs";
import {registerTalents,talentFinished} from "./talent-events.mjs";
import {runTalent} from "./talent-actions.mjs";
import {registerSubclass,subclassFinished} from "./subclass-events.mjs";
import {knownSubclassRule,subRule,subclassRules} from "./subclass-model.mjs";
import {runSubclass} from "./subclass-actions.mjs";
import {registerClassEvents,classFinished,classCareful} from "./class-events.mjs";
import {runClass,renderClassCard} from "./class-actions.mjs";
import {definition,values} from "./class-model.mjs";
import {registerReactions} from "./reactions.mjs";
import {registerTraits,healingRules,healCaster} from "./traits.mjs";
import {resolveSummon} from "./companions.mjs";
import {beginZone,registerZones} from "./zones.mjs";
import {runOperation} from "./operations.mjs";
import {personalRecipients} from "./selection.mjs";
import {restoreGroup} from "./restoration.mjs";
import {prepareFormula} from "./formulas.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {registerBindings,bound,bindingFor,resolveBinding,synthetic,hasDamage,followupOptions} from "./bindings.mjs";
import {createDispatcher,perRecipient,recipients} from "./dispatch.mjs";
import {standardRule,standards,keyFor} from "./standard.mjs";
import {independent} from "./targets.mjs";
import {attachedEffect} from "./effect-adapter.mjs";
import {createEffect} from "../expanded-spells-2014.mjs";
import {applyAid} from "../spells-2014.mjs";
import {executionId,trace} from "../automation-runtime.mjs";

import {resolveSpell,registerSpellEvents,spellEvent} from "./spell-runtime.mjs";
import {library} from "./spell-library.mjs";
const scope="khuzoe-automations";
let master=()=>false, active=false, excluded=new Set();
export function registerExtensions(enabled) {
  master=enabled;
  setAidEligibility((item,a)=>{
    if(!master()||!active||bound(item,a)||a.flags?.[scope]?.payment||a.flags?.[scope]?.saveOnly)return;
    const rule=standardRule(item);
    return rule?.aid&&isSelected(rule)?rule:undefined;
  });
  registerBindings();
  registerReactions((item,activity,rule)=>master()&&active&&(!item||(isSelected(rule)&&
   !otherHandler(item,activity)&&!bindingFor(item,activity))));
  registerTraits((item,id)=>master()&&active&&(!item||(isSelected({type:"feat",id,edition:2014})&&
    !otherHandler(item)&&!Array.from(item.system.activities?.values?.()??[]).some(a=>otherHandler(item,a)))),classCareful);
  const allowed=id=>master()&&active&&isSelected({type:"spell",id,edition:library[id]?.edition??2014});
  registerZones(allowed);
  registerSpellEvents(allowed,createEffect);
  const classActive=(item,s)=>master()&&active&&(!item||(isSelected({type:"feat",id:s.id,edition:s.edition})&&
    !otherHandler(item)&&!values(item.system.activities).some(a=>otherHandler(item,a)||bindingFor(item,a))));
  registerSubclass((item,s)=>master()&&active&&(!item||(isSelected(subRule(s))&&
    !otherHandler(item)&&!values(item.system.activities).some(a=>otherHandler(item,a)||bindingFor(item,a)))));
  registerTalents((item,d)=>master()&&active&&(!item||(isSelected(talentRule(d))&&
    !otherHandler(item)&&!values(item.system.activities).some(a=>otherHandler(item,a)||bindingFor(item,a)))));
  registerClassEvents(classActive);
  globalThis.Hooks?.on?.("renderChatMessageHTML",(message,html)=>renderClassCard(message,html,classActive));
  const toggle=v=>{ active=v===true; };
  game.settings.register(scope,"extendActivities",{
    name:"Estendi le attività D&D5e",hint:"Completa le attività riconosciute prive di effetti e macro concorrenti. Ogni lancio usa una sola gestione.",
    type:Boolean,default:true,scope:"world",config:true,restricted:true,onChange:toggle
  });
  const mask=v=>{excluded=new Set(Array.isArray(v)?v:[]);};
  game.settings.register(scope,"excludedExtensions",{type:Array,default:[],scope:"world",config:false,restricted:true,onChange:mask});
  toggle(game.settings.get(scope,"extendActivities"));
  mask(game.settings.get(scope,"excludedExtensions"));
}

export async function selectExtension(rule,on) {
  if(!game.user?.isGM)throw Error("Solo GM");
  const key=keyFor(rule.edition,rule.type,rule.id);
  if(!knownTalent(rule)&&!knownSubclassRule(rule)&&!standards().some(r=>keyFor(r.edition,r.type,r.id)===key))throw Error("Regola sconosciuta");
  const next=new Set(excluded);
  if(on)next.delete(key);else next.add(key);
  await game.settings.set(scope,"excludedExtensions",[...next]);
}
export const isSelected=rule=>!excluded.has(keyFor(rule.edition,rule.type,rule.id));

// The standard actions are available even on actors without an embedded
// feature. Reuse the engine's effects, expiry and document lock in that case.
export async function useBasicAction(token, id) {
  const actor = token?.actor;
  if (!actor?.isOwner || !master() || !active || !toolkit()?.utils?.effectUtils) return false;
  if (!["dodge", "dash", "disengage"].includes(id)) return false;
  const names = game.i18n.lang === "it"
    ? {dodge:"Schivare", dash:"Scatto", disengage:"Disimpegno"}
    : {dodge:"Dodge", dash:"Dash", disengage:"Disengage"};
  const item = {type:"feat", actor, uuid:actor.uuid, name:names[id],
    img:id === "dodge" ? "icons/svg/shield.svg" : "icons/svg/wingfoot.svg",
    system:{identifier:id, source:{rules:actor.system?.source?.rules || "2014"}}};
  const rule = id === "dodge" ? standardRule(item) : {
    id, type:"feat", edition:item.system.source.rules, seconds:6, expiry:["turnEnd"],
    changes:id === "dash" ? [["speedFactor",2]] : []
  };
  if (!rule || !isSelected(rule)) return false;
  await attachedEffect(token, {item, level:0, cancelled:()=>false}, rule, null, createEffect);
  return true;
}
// Empty Foundry embedded collections have enumerable metadata (including
// their parent). A zero-size collection must not look like a second handler.
const hasData=x=>!!(x?.size??x?.length??(x&&typeof x==="object"&&Object.keys(x).length));
const macros=x=>x&&Object.values(x).some(hasData);
export function otherHandler(item,activity) {
  const f=item.flags??{}, g=activity?.flags??{};
  return !!(hasMacro(item)||hasMacro(activity)||f.dae?.macro ||
    macros(f.cat?.macros) || macros(g.cat?.macros) || activity?.midiProperties?.automationOnly ||
    g["midi-qol"]?.onUseMacroName || hasData(activity?.effects) || (hasData(item.effects)&&(talent(item)?values(item.effects).some(e=>!ownBonus(e)&&!legacyAffinity(item,e)):!definition(item)||values(item.effects).some(e=>!e?.flags?.[scope]?.classTransfer&&!e?.flags?.[scope]?.classChoice))));
}
function singleAction(item){
 const activities=item.system.activities;
 if((activities?.size??1)===1)return true;
 return !!activities?.values&&Array.from(activities.values()).filter(a=>!a.flags?.[scope]?.willing&&!a.flags?.[scope]?.saveOnly&&!a.flags?.[scope]?.payment).length===1;
}
export function eligible(item,activity) {
  if(!master()||!active||!item?.system || item.flags?.[scope]?.manualOnly||activity?.flags?.[scope]?.saveOnly||activity?.flags?.[scope]?.payment)return;
  const rule=standardRule(item);
  const linked=bindingFor(item,activity);
  if((!linked&&(!rule||!isSelected(rule)))||otherHandler(item,activity))return;
  // A native healing activity requires a claim before HP or effects are written.
  // Never add a second heal on an external/Midi completion callback.
  if(!linked&&rule.aid&&aidVariant(item,activity)!=="utility")return;
  if(!linked&&rule.talent){
    const stamped=activity?.flags?.[scope]?.talentAction===rule.talent.row;
    if(rule.talent.recipe&&activity?.type==="utility"&&!hasDamage(activity)&&(stamped||singleAction(item))&&!activity.roll?.formula)return rule;
    return;
  }
  if(!linked&&rule.sub)return rule.sub.recipe&&activity?.type==="utility"&&!hasDamage(activity)&&singleAction(item)&&!activity.roll?.formula?rule:undefined;
  if(!linked&&rule.feature){
    const s=rule.feature;
    if((!s.op&&!["unarmored-defense","soul-of-artifice"].includes(s.id))||activity?.type!=="utility"||hasDamage(activity)||!singleAction(item)||activity.roll?.formula)return;
    return rule;
  }
  if(!linked&&rule.event)return;
  if(!linked&&rule.spell&&(!singleAction(item)||["summon","enchant","transform"].includes(activity?.type)))return;
  if(!linked&&rule.scene==="form"&&(!["save","utility"].includes(activity?.type)||hasDamage(activity)||!singleAction(item)))return;
  if(!linked&&(rule.operation||rule.scene==="zone"||rule.scene==="summon")&&(activity?.type!=="utility"||hasDamage(activity)||!singleAction(item)))return;
  if(!linked&&rule.potion&&item.system.type?.value&&item.system.type.value!=="potion")return;
  if(!linked&&(rule.formula||rule.potion)&&(activity?.type!=="utility"||hasDamage(activity)||
    !singleAction(item)))return;
  return linked??rule;
}

async function rollDirect(input){
  const {item,rule,targets,instance,dc}=input;
  if(instance.damageRolls?.length || instance.damageList?.length || instance.saveRolls?.length)return;
  const spec=rule.formula;
  const casterLevel=spec.base?0:(item.actor.system?.cantripLevel?.(item)??item.actor.system?.details?.level??item.actor.system?.details?.cr??0);
  let formula=prepareFormula(spec,{...input,casterLevel});
  if(rule.id==="cure-wounds"&&activeTalents(item.actor).has(243))formula=formula.replace(/\b\d+d8\b/g,"$&min3");
  if(!spec.ability){
    const rules=spec.damage==="healing"?healingRules(item,input.level,targets):{};
    const expression=rules.bonus?formula+"+"+rules.bonus:formula;
    const onPatient=rules.blessed?()=>healCaster(instance,item.actor,input.level):null;
    return restoreGroup(input,expression,spec.damage,{...rules,onPatient});
  }
  const part={custom:{enabled:true,formula},number:null,denomination:0,types:[spec.damage],bonus:"",scaling:{mode:"",number:null}};
  if(!(dc>0))throw Error("CD non disponibile");
  const data=synthetic(item,[part]);
  data.type="save";
  data.save={ability:[spec.ability],dc:{calculation:"",formula:String(dc)}};
  data.damage.onSave=spec.half?"half":"none";
  if(input.cancelled())return;
  const result=await runSyntheticActivityData(data,item,recipients(targets),followupOptions());
  if(!result)throw Error("Attività aggiuntiva non risolta");
}
async function resolve(input) {
  const {rule}=input;
  if(rule.talent)return runTalent(input,createEffect);
  if(rule.sub)return runSubclass(input,createEffect);
  if(rule.feature)return runClass(input,createEffect);
  if(rule.scene==="summon")return resolveSummon(input);
  if(rule.scene==="form")return (await import("../shapechange.mjs")).resolveForms(input);
  if(rule.scene==="zone")return beginZone(input);
  if(rule.spell)return resolveSpell(input);
  if(rule.operation){
    if(input.instance.damageRolls?.length||input.instance.damageList?.length)return;
    return runOperation(input,createEffect);
  }
  if(rule.formula)return rollDirect(input);
  if(rule.ops)return resolveBinding(input);
  if(rule.aid) return applyAid({workflow:input.instance,item:input.item});
  let choice;
  if(rule.choice) {
    const labels={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma",blinded:"Accecato",deafened:"Assordato",acid:"Acido",cold:"Freddo",lightning:"Fulmine",thunder:"Tuono",fire:"Fuoco"};
    choice=await toolkit().utils.dialogUtils.buttonDialog(input.item.name,"Scegli l’effetto da applicare.",
      rule.choice.map(id=>[labels[id],id]),{displayAsRows:true,userId:game.user.id});
    if(!rule.choice.includes(choice))return;
  }
  return perRecipient(input,token=>attachedEffect(token,input,rule,choice,createEffect),independent);
}
const problems=new WeakMap(),running=new WeakMap();
const calls=createDispatcher({
  enabled:()=>master()&&active,
  resolve:input=>input.rule?resolve:null,
  report(input,errors) {
    problems.set(input.instance,errors.map(error=>String(error?.message??error)).join(" · "));
    trace(executionId(input.instance),"Estensione · "+input.rule.id,"incompleto",{target:errors.length});
    console.warn("Khuzoe | Attività supplementare",input.rule.id,errors);
    khuzoeLog.warn("Khuzoe · Controlla gli effetti su "+errors.length+" destinatari. Il tiro resta valido.");
  }
});

// All Midi-specific field selection lives here. No document scan, no catalogue
// fetch and no network request unless this item matches an active rule.
export function dispatchFinished(workflow) {
  if(!workflow||workflow.aborted||workflow.workflowOptions?.khuzoeReaction||workflow.workflowOptions?.khuzoeInternalActivity||workflow.workflowOptions?.isOverTime)return;
  const {activity,item,actor}=workflow;
  if(!item?.actor || !activity || (actor && actor.uuid!==item.actor.uuid))return;
  if(master()&&active){
    spellEvent(workflow);
    void talentFinished(workflow).catch(e=>console.warn("Khuzoe | Talento",e));
    void subclassFinished(workflow).catch(e=>console.warn("Khuzoe | Sottoclasse",e));
    void classFinished(workflow).catch(e=>console.warn("Khuzoe | Fine attività",e));
  }
  const rule=aidClaim(workflow)??eligible(item,activity);
  if(rule?.aid&&!aidClaim(workflow)&&(workflow.damageList?.length||workflow.damageRolls?.length))return;
  if(!rule)return;
  const group=workflow[rule.group];
  const personal=rule.group==="self"||(rule.potion&&!(group?.size??group?.length));
  const tokens=rule.sub||rule.talent?((workflow.targets?.size??workflow.targets?.length)?recipients(workflow.targets):personalRecipients(workflow)):rule.spell?recipients(workflow.targets):rule.group==="cast"?[workflow.token]:personal?personalRecipients(workflow):group;
  if((rule.feature||rule.sub||rule.talent)&&(workflow.damageRolls?.length||workflow.damageList?.length||workflow.saveRolls?.length))return;
  if(!rule.spell&&(!tokens || (tokens.size??tokens.length)===0))return;
  const dc=Number(workflow.castData?.saveDC||activity.save?.dc?.value||item.actor.system?.attributes?.spell?.dc);
  const input={instance:workflow,owner:item.actor,key:item.uuid??rule.id,phase:"finish",activityId:activity.id,
    card:workflow.itemCardUuid||(workflow.itemCardId?"ChatMessage."+workflow.itemCardId:null),
    item,rule,targets:tokens,cancelled:()=>Boolean(workflow.aborted),
    level:Number(workflow.castData?.castLevel??item.system.level??0),
    dc:Number.isFinite(dc)?dc:null,abilityMod:Number(activity.abilityMod??item.actor.system?.attributes?.spell?.mod??0)};
  const work=calls.dispatch(input);
  if(work)running.set(workflow,work);
  return work;
}
export const extensionApi=Object.freeze({
  talents:()=>talentRules().map(r=>({...r,selected:isSelected(r)})),
  subclasses:()=>subclassRules().map(r=>({...r,selected:isSelected(r)})),
  rules:()=>standards().map(r=>({...r,selected:isSelected(r)})),stats:calls.status,settled:instance=>running.get(instance),problem:instance=>problems.get(instance),select:selectExtension
});
