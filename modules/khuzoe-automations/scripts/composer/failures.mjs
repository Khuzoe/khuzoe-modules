import {scope,values,actorToken,doc} from "../runtime/provider.mjs";
import {combat} from "../runtime/combat-provider.mjs";
import {serialize} from "../runtime/combat-core.mjs";
import {decide} from "../runtime/decision.mjs";
import {elements} from "./khuzoe-rules.mjs";
import {khuzoeLog} from "../diagnostics.mjs";

const resolved=new WeakMap(),missed=new WeakSet();
const warn=e=>khuzoeLog.warn("Evento · "+e.message);
const enabled=e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&!e.transfer;
const canReact=a=>values(a?.effects).some(e=>enabled(e)&&e.flags?.[scope]?.failure);
export async function punish(a,token,apply){
  for(const e of values(a.effects)){
    const p=e.flags?.[scope]?.failure;
    if(!p||!enabled(e)||!Object.hasOwn(elements,p.kind)||typeof p.dice!=="string"||
      !/^(?:[1-9]\d{0,2}|(?:[1-9]|[1-3]\d|40)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?)$/.test(p.dice))continue;
    if(apply){await apply(a,p,e);continue;}
    const t=doc(token)?.actor===a?doc(token):actorToken(a)??{actor:a};
    const roll=await new Roll(p.dice).evaluate();
    await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:a,token:t.id?t:undefined}),flavor:foundry.utils.escapeHTML(e.name)});
    if(!enabled(e)||!a.effects.has(e.id)||!(roll.total>0))continue;
    const source=e.origin?await fromUuid(e.origin).catch(()=>null):null;
    const item=source?.documentName==="Item"?source:undefined;
    await combat().applyTokenDamage([{value:roll.total,type:p.kind,properties:new Set()}],roll.total,new Set([t.object??t]),item);
  }
}
// Final AC (including Shield) is known before waiting for a damage roll.
// Several missed targets from the same roll still constitute one failure.
export function onMiss(w,apply){
  const r=w?.attackRoll;
  if(!r||w.aborted||w.done||missed.has(r)||!w.targets?.size||!canReact(w.actor)||
    !values(w.targets).some(t=>!w.hitTargets.has(t)))return;
  missed.add(r);
  return punish(w.actor,w.token,apply).catch(warn);
}
function pool(a,item){
  const res=a.system?.resources?.legres;
  const native=Number(res?.max)>0;
  const uses=native?res:item?.system?.uses;
  const max=Number(uses?.max),spent=Number(uses?.spent??0);
  if(!Number.isSafeInteger(max)||!Number.isSafeInteger(spent)||spent<0||max<=spent||uses?.value===0)return;
  return {owner:native?a:item,path:native?"system.resources.legres.spent":"system.uses.spent",left:max-spent,spent};
}
export function saveResolved(roll,dc){
  return roll?.khuzoeResisted===true||roll?.total>=dc;
}
export function finishSave(actor,roll,dc,item,{choose=decide,apply,message,token}={}){
  if(!roll||!Number.isFinite(dc)||dc<=0||!Number.isFinite(roll.total)||saveResolved(roll,dc))return;
  if(resolved.has(roll))return resolved.get(roll);
  if(!item&&!canReact(actor))return;
  const task=(async()=>{
    if(item)try{
      const offer=pool(actor,item);
      if(message?.flags?.dnd5e?.roll?.forceSuccess){roll.khuzoeResisted=true;return;}
      const accepted=offer&&await choose({heading:"Resistenza leggendaria · "+actor.name,
        text:"TS "+roll.total+" contro CD "+dc+". Vuoi superarlo spendendo un uso? Disponibili "+offer.left+".",accept:"Usa resistenza"});
      // No document lock while an owner has the dialog open.
      const used=message?.flags?.dnd5e?.roll?.forceSuccess||accepted&&await serialize("legendary:"+actor.uuid,async()=>{
        if(message?.flags?.dnd5e?.roll?.forceSuccess)return true;
        const fresh=pool(actor,item);
        if(!fresh||fresh.owner!==offer.owner||item.system?.equipped===false||item.areEffectsSuppressed||actor.items?.get(item.id)!==item||!actor.isOwner)return false;
        const updated=await fresh.owner.update({[fresh.path]:fresh.spent+1});
        if(updated===false||updated===null||pool(actor,item)?.spent===fresh.spent)return false;
        if(message?.setFlag)try{await message.setFlag("dnd5e","roll.forceSuccess",true);}catch(e){warn(e);}
        return true;
      });
      if(used){roll.khuzoeResisted=true;return;}
    }catch(e){warn(e);}
    await punish(actor,token,apply);
  })().catch(warn);
  resolved.set(roll,task);return task;
}
export function installFailures(defense=()=>undefined,options={}){
  // Standalone saves with a known DC. Managed saves finish in the local roll
  // immediately, before this deferred fallback. Never guess a DC from chat.
  Hooks.on("dnd5e.rollSavingThrow",(rolls,{subject}={})=>{
    if(!subject?.isOwner||(!canReact(subject)&&!defense(subject)))return;
    for(const roll of rolls??[]){
      const dc=roll.options?.targetValue??roll.options?.target;
      // D&D5e attaches the originating chat document to the evaluated roll.
      // A bridge save may still be awaiting a replacement roll. Its own
      // resolver must decide which result is final before charging anything.
      const message=roll.parent;
      if(message?.flags?.[scope]?.saveKey||message?.isAuthor===false||
        message?.flags?.dnd5e?.roll?.type&&message.flags.dnd5e.roll.type!=="save")continue;
      if(Number.isFinite(dc)&&dc>0)setTimeout(()=>{
        if(resolved.has(roll)||!subject.isOwner)return;
        const item=message?.setFlag?defense(subject):undefined;
        void finishSave(subject,roll,dc,item,{...options,message});
      },0);
    }
  });
}
