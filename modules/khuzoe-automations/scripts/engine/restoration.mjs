import {effectiveMaximum,writeBalances,executionId} from "../automation-runtime.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {perRecipient} from "./dispatch.mjs";
import {independent} from "./targets.mjs";

// A generated roll never produces a second clickable Midi damage card. Use
// the system's healing calculation, leaving native item activities untouched.
export async function restoreActor(actor,part,instance) {
  return withDocumentLock(actor,"restore",async()=>{
    if(instance.aborted)return;
    const hp=actor.system?.attributes?.hp;
    if(!hp)throw Error("PF assenti");
    if (actor.isOwner||game.user?.isGM) return actor.applyDamage([part]);
    // The existing CAT channel permits only the same document update used
    // by Aid. Never dispatch a supplied formula, command or callback to a GM.
    const options={};
    const calculated=actor.calculateDamage([part],options);
    if(!calculated)return;
    const {amount,temp,tempMax}=calculated;
    if(Number.isFinite(amount)&&amount>0&&part.type==="healing"&&!tempMax){
      // A healing spell may become damage before HP are capped. Re-enter the standard
      // remote damage path with the original part, never with an already converted total.
      const {nativeCombat,combat}=await import("../runtime/combat-provider.mjs");
      if(nativeCombat()){
        const token=actor.token??actor.getActiveTokens?.(false,true)?.[0]??{actor};
        return combat().applyTokenDamage([part],part.value,new Set([token]),instance.item);
      }
    }
    if(!Number.isFinite(amount)||amount>0||tempMax)throw Error("Cura remota non risolvibile");
    const field=part.type==="temphp"?"temp":"value";
    const current=Number(hp[field]??0);
    const value=field==="temp"?Math.max(current,Number(temp??0)):Math.min(effectiveMaximum(hp),current-amount);
    if(!(value>current))return;
    const path="system.attributes.hp."+field;
    const update={[path]:value};
    if(Hooks.call("dnd5e.preApplyDamage",actor,amount,update,options)===false)return;
    if(Hooks.call("modifyTokenAttribute",{attribute:"attributes.hp",value:amount,isDelta:false,isBar:true},update)===false)return;
    if(instance.aborted)return;
    if(update[path]!==value||Object.keys(update).length!==1||Number(hp[field]??0)!==current)
      throw Error("Cura remota da verificare");
    if(!await writeBalances(actor,update,{key:executionId(instance),event:"Cura"}))throw Error("Cura non confermata");
    Hooks.callAll("dnd5e.applyDamage",actor,amount,options);
  });
}

export async function restoreGroup(input,formula,type,rules={}){
  if(!["healing","temphp"].includes(type))throw Error("Tipo di cura non valido");
  const roll=await new Roll(formula).evaluate(rules.max?{maximize:true}:{});
  if(input.cancelled())return;
  const value=Math.max(0,Number(roll.total));
  if(!Number.isFinite(value))throw Error("Tiro non valido");
  await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:input.item.actor}),
    flavor:foundry.utils.escapeHTML(input.item.name)+(type==="temphp"?" · PF temporanei":" · Cura")});
  let maximum;
  return perRecipient(input,async token=>{
    const actor=token.actor;
    const maxFlag=actor.flags?.["midi-qol"]?.grants?.max?.damage?.heal;
    const beacon=type==="healing"&&([true,1,"1"].includes(maxFlag)||Array.from(actor.effects?.values?.()??[]).some(e=>
      !e.disabled&&!e.isSuppressed&&!e.duration?.expired&&e.flags?.["khuzoe-automations"]?.expandedSpell?.identifier==="beacon-of-hope"));
    const full=beacon||rules.zero&&actor.system?.attributes?.hp?.value===0;
    if(full&&!rules.max)maximum??=new Roll(formula).evaluate({maximize:true}).then(r=>Math.max(0,Number(r.total)));
    const amount=full&&!rules.max?await maximum:value;
    if(!Number.isFinite(amount))throw Error("Cura non valida");
    if(amount>0){
      const before=actor.system?.attributes?.hp?.value;
      await restoreActor(actor,{value:amount,type},input.instance);
      if(actor.uuid!==input.item.actor.uuid&&actor.system?.attributes?.hp?.value>before)await rules.onPatient?.();
    }
  },independent);
}
