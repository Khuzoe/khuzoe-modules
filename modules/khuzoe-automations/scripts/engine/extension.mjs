import {definitionOf,start} from "../blocks/activation.mjs";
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
import {runOperation,diceExpression} from "./operations.mjs";
import {personalRecipients} from "./selection.mjs";
import {restoreGroup} from "./restoration.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {registerBindings,bound,bindingFor,resolveBinding,synthetic,hasDamage,followupOptions} from "./bindings.mjs";
import {createDispatcher,recipients} from "./dispatch.mjs";
import {standardRule,standards,keyFor} from "./standard.mjs";
import {attachedEffect} from "./effect-adapter.mjs";
import {createEffect} from "../expanded-spells-2014.mjs";
import {applyAid} from "../spells-2014.mjs";
import {executionId,trace} from "../automation-runtime.mjs";

import {resolveSpell,registerSpellEvents,spellEvent} from "./spell-runtime.mjs";
import {library} from "./spell-library.mjs";
const scope="khuzoe-automations";
let master=()=>false, active=false, excluded=new Set();
export const extensionsActive=()=>master()&&active;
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
  const action=start("basic",{id:id??null});
  if(!action)return false;
  const names = game.i18n.lang === "it"
    ? {dodge:"Schivare", dash:"Scatto", disengage:"Disimpegno"}
    : {dodge:"Dodge", dash:"Dash", disengage:"Disengage"};
  const item = {type:"feat", actor, uuid:actor.uuid, name:names[id],
    img:id === "dodge" ? "icons/svg/shield.svg" : "icons/svg/wingfoot.svg",
    system:{identifier:id, source:{rules:actor.system?.source?.rules || "2014"}}};
  const rule=action.standard?standardRule(item):{id,type:"feat",edition:item.system.source.rules,...action};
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
  if(!master()||!active||!item?.system)return;
  const linked=bindingFor(item,activity),rule=linked??standardRule(item);
  if(!rule)return;
  const flags=activity?.flags?.[scope];
  if(start("eligible",{
    definition:definitionOf(rule),disabled:!!item.flags?.[scope]?.manualOnly,
    handled:otherHandler(item,activity),internal:!!(flags?.saveOnly||flags?.payment),
    selectedRule:isSelected(rule),utilityAid:!!rule.aid&&aidVariant(item,activity)==="utility",
    stamped:!!rule.talent&&flags?.talentAction===rule.talent.row,
    single:singleAction(item),subtype:item.system.type?.value??null,activity:activity?.type??null,
    damage:!!hasDamage(activity),formula:!!activity?.roll?.formula
  }))return rule;
}

async function rollDirect(input,spec){
  const {item,targets,instance,dc}=input;
  const formula=diceExpression(spec);
  if(!spec.save){
    const rules=spec.type==="healing"?healingRules(item,input.level,targets):{};
    const expression=rules.bonus?formula+"+"+rules.bonus:formula;
    const onPatient=rules.blessed?()=>healCaster(instance,item.actor,input.level):null;
    return restoreGroup(input,expression,spec.type,{...rules,onPatient});
  }
  const part={custom:{enabled:true,formula},number:null,denomination:0,types:[spec.type],bonus:"",scaling:{mode:"",number:null}};
  if(!(dc>0))throw Error("CD non disponibile");
  const data=synthetic(item,[part]);
  data.type="save";
  data.save={ability:[spec.save],dc:{calculation:"",formula:String(dc)}};
  data.damage.onSave=spec.half?"half":"none";
  if(input.cancelled())return;
  const result=await runSyntheticActivityData(data,item,recipients(targets),followupOptions());
  if(!result)throw Error("Attività aggiuntiva non risolta");
}
const adapters={
 talent:input=>runTalent(input,createEffect),
 subclass:input=>runSubclass(input,createEffect),
 class:input=>runClass(input,createEffect),
 summon:resolveSummon,
 form:async input=>(await import("../shapechange.mjs")).resolveForms(input),
 zone:beginZone,
 library:resolveSpell,
 binding:resolveBinding,
 aid:input=>applyAid({workflow:input.instance,item:input.item}),
 operation:input=>runOperation(input,createEffect),
 effect:input=>runOperation(input,createEffect),
 formula:input=>{
   const {item,rule}=input;
   const casterLevel=rule.formula.base?0:Number(item.actor.system?.cantripLevel?.(item)??item.actor.system?.details?.level??item.actor.system?.details?.cr??0);
   const talents=rule.formula.mod?[...activeTalents(item.actor).keys()]:[];
   return runOperation(input,createEffect,rollDirect,{casterLevel,talents,abilityMod:input.abilityMod??0,dc:input.dc??null});
 }
};
const resolve=input=>adapters[input.route](input);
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
  const claimed=aidClaim(workflow),rule=claimed??eligible(item,activity);
  if(!rule)return;
  const group=workflow[rule.group],selected=workflow.targets;
  const plan=start("finish",{definition:definitionOf(rule),claimed:!!claimed,
    rolledDamage:!!(workflow.damageRolls?.length||workflow.damageList?.length),
    rolledSave:!!workflow.saveRolls?.length,selected:!!(selected?.size??selected?.length),
    groupPresent:!!(group?.size??group?.length)});
  if(!plan)return;
  const tokens=({selected:()=>recipients(selected),personal:()=>personalRecipients(workflow),
    source:()=>[workflow.token],group:()=>group})[plan.recipients]();
  if(!plan.allowEmpty&&(!tokens||!(tokens.size??tokens.length)))return;
  const dc=Number(workflow.castData?.saveDC||activity.save?.dc?.value||item.actor.system?.attributes?.spell?.dc);
  const input={instance:workflow,owner:item.actor,key:item.uuid??rule.id,phase:"finish",activityId:activity.id,
    card:workflow.itemCardUuid||(workflow.itemCardId?"ChatMessage."+workflow.itemCardId:null),
    item,rule,route:plan.route,targets:tokens,cancelled:()=>Boolean(workflow.aborted),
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
