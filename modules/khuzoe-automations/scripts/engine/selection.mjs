import {start} from "../blocks/activation.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {talent} from "./talent-model.mjs";
import {subclass} from "./subclass-model.mjs";
import {definition} from "./class-model.mjs";
import {recipients} from "./dispatch.mjs";

// A selected spell recipient is distinct from the caster, slot owner and
// concentration owner. Never retain a global "last target" across two casts.
const personal=new WeakSet();
export function selectedTokens(workflow,usage) {
  const given=usage?.midiOptions?.targetsToUse;
  if(start("preselected",{explicit:!!given,spell:workflow.item?.type==="spell",id:workflow.item?.system?.identifier??null,manual:!!workflow.workflowOptions?.khuzoeManualTarget}))
    return Array.from(workflow.targets??[]);
  if(given?.size)return Array.from(given);
  const ids=usage?.midiOptions?.workflowOptions?.preSelectedTargetUuids??workflow.workflowOptions?.preSelectedTargetUuids;
  const selected=Array.from(globalThis.game?.user?.targets??[]);
  if(Array.isArray(ids)){
    const index=new Map(selected.map(t=>[(t.document??t).uuid,t]));
    return ids.map(id=>index.get(id)??globalThis.fromUuidSync?.(id)?.object).filter(t=>t?.actor);
  }
  return selected.length?selected:Array.from(workflow.targets??[]);
}
export function overrideSelf(workflow,usage,activity,stored){
  if(personal.has(workflow))return true;
  const cls=definition(activity.item);
  const options=workflow.workflowOptions??{};
  if(!start("transfer",{spell:activity.item?.type==="spell",recipe:!!(talent(activity.item)?.recipe||subclass(activity.item)?.recipe),
    action:cls?.op??null,template:!!activity.target?.template?.type,automatic:!!activity.midiProperties?.automationOnly,
    reaction:!!options.isReaction,periodic:!!options.isOverTime,internal:!!options.khuzoeInternalActivity,
    opportunity:!!options.isOpportunityAttack,ignore:!!options.ignoreUserTargets}))return false;
  const affects=activity.target?.affects;
  if(!affects||affects===stored?.target?.affects)return false;
  const chosen=selectedTokens(workflow,usage);
  if(!chosen.some(t=>t?.actor && t.actor!==activity.item.actor && (!t.actor.uuid||t.actor.uuid!==activity.item.actor?.uuid)))return false;
  // This is the clone from MidiActivityMixin.use. Its setupTargets reads
  // targetsToUse before falling back to self, even on a manual sheet click.
  usage.midiOptions.targetsToUse=new Set(chosen);
  personal.add(workflow);
  return true;
}
export function redirected(workflow) {
  if(!workflow||!personal.has(workflow)||workflow.aborted)return;
  return recipients(workflow.targets);
}
export function personalRecipients(workflow) {
  return redirected(workflow)??recipients([workflow.token??{actor:workflow.actor??workflow.item?.actor}]);
}
// Reuse legacy functions without altering a class instance or cloning an
// entire Midi workflow. The item and all its consumption stay on the caster.
export async function eachPersonal(workflow,apply) {
  const recipients=redirected(workflow);
  if(!recipients)return apply(workflow);
  const results=[];
  for(const token of recipients){
    if(workflow.aborted)break;
    const view=new Proxy(workflow,{get(source,key){
      if(key==="actor")return token.actor;
      if(key==="token")return token.object??token;
      if(key==="targets")return new Set([token.object??token]);
      const value=Reflect.get(source,key,source);
      return typeof value==="function"?value.bind(source):value;
    }});
    try{ results.push(await apply(view)); }
    catch(error){
      console.warn("Khuzoe | Incantesimo personale",error);
      khuzoeLog.warn("Khuzoe · Verifica l’effetto su "+token.name+". Gli altri bersagli proseguono.");
    }
  }
  return results;
}
