import {withDocumentLock} from "../operation-locks.mjs";
import {scope,values} from "../runtime/provider.mjs";

// An ability-specific effect shares its artwork. Fall back to the condition
// when the source has only Foundry’s default icon.
export function abilityIcon(item,status){
  const img=item?.img;
  if(img&&!/(?:^|\/)icons\/svg\/(?:aura|mystery-man|item-bag|book|upgrade|daze|dice-target)\.svg(?:[?#]|$)/i.test(img))return img;
  return status?.img||status?.icon||img||"icons/svg/aura.svg";
}
const marker=e=>e.flags?.[scope]?.progression;
const live=e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&!e.transfer;
export const initialCurse=e=>marker(e)?.stage===1&&marker(e).curse===true;
export function canRestore(e,curse){
  if(!marker(e))return undefined; // Other effects use the existing spell filters.
  return initialCurse(e)||!curse&&values(e.statuses).some(s=>s==="petrified"||s==="charmed");
}

export function restorableStage(effect,identifier){
  if(!effect||!live(effect)||!marker(effect))return false;
  if(identifier==="remove-curse")return initialCurse(effect);
  if(identifier==="greater-restoration")return canRestore(effect,false);
  return identifier==="wish"&&(initialCurse(effect)||values(effect.statuses).some(s=>["blinded","deafened","poisoned","paralyzed","stunned","petrified","charmed","diseased"].includes(s)));
}
export async function restoreStage(actor,effectId,identifier,useId){
  const e=actor.effects.get(effectId),prior=e&&marker(e);
  if(!prior||!useId||prior.useId!==useId)return false;
  return withDocumentLock(actor,"progress:"+e.origin+":"+prior.activity,async()=>{
    if(actor.effects.get(effectId)!==e||marker(e)?.useId!==useId||!restorableStage(e,identifier))return false;
    await e.delete();
    return true;
  });
}

// The effect itself stores the stage. Removing it also clears the history.
// Never infer a previous hit from actor.statuses or from a translated name.
export async function advanceStage(actor,item,r,useId){
  if(!item?.uuid||!r?.activity||!actor||!useId)throw Error("Mancano origine o tiro salvezza della trasformazione");
  return withDocumentLock(actor,"progress:"+item.uuid+":"+r.activity,async()=>{
    let current;
    for(const e of values(actor.effects)){
      const p=marker(e);
      if(!p||e.origin!==item.uuid||p.activity!==r.activity||p.first!==r.kind||p.second!==r.amount||!live(e))continue;
      if(p.useId===useId||p.stage===2)return false;
      if(p.stage===1&&values(e.statuses).includes(r.kind))current=e;
    }
    const id=current?r.amount:r.kind;
    const def=values(globalThis.CONFIG?.statusEffects).find(s=>s.id===id);
    if(!def)throw Error("Condizione non disponibile nel sistema · "+id);
    const progression={activity:r.activity,first:r.kind,second:r.amount,stage:current?2:1,curse:r.action==="progressCurse",useId};
    const changes=structuredClone(def.system?.changes??def.changes??[]);
    const fields={name:item.name+" · "+(globalThis.game?.i18n?.localize?.(def.name)??id),
      img:abilityIcon(item,def),showIcon:2,statuses:[id]};
    if(current){
      await current.update({...fields,"system.changes":changes,["flags."+scope+".progression"]:progression});
    }else{
      await actor.createEmbeddedDocuments("ActiveEffect",[{...fields,type:"base",origin:item.uuid,
        disabled:false,transfer:false,duration:{value:null,units:"seconds",expiry:null},
        system:{changes},flags:{[scope]:{progression}}}]);
    }
    return true;
  });
}
