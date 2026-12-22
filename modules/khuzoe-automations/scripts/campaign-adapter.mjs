import {mechanics} from "./runtime/mechanics.mjs";
import {listen} from "./runtime/combat-provider.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {installDispatch,mfUse} from "./mf-dispatch.mjs";
import {registerVa,useVa,vaDamage,validReplacement,ringSave,afterDamage,receiveVa} from "./mf-va.mjs";
import {registerNpc,useNpc,receiveNpc} from "./mf-npc.mjs";
import {registerMfGear,interceptMfGear,gearDamage,gearLast,flashOfGenius,receiveGear} from "./mf-gear.mjs";
import {registerLila,useLila,lilaDamage,receiveLila} from "./mf-lila.mjs";
import {resolveLila} from "./mf-lila-damage.mjs";
import {receiveSwap} from "./mf-swap.mjs";
import {halfCover,gearSave} from "./mf-gear-passive.mjs";
import {nanissHealing} from "./mf-npc-healing.mjs";
import {resolveQueuedNpcDamageTransfers} from "./homebrew-npcs.mjs";
import {decide} from "./blocks/form-events.mjs";

let installed=false;
export function installCampaign() {
  if(installed)return;
  installed=true;
  installDispatch(useNpc,useVa,useLila,interceptMfGear);
  mechanics.bind("activity.use",mfUse);
  mechanics.bind("ac.bonus",halfCover);
  mechanics.bind("save.advantage",gearSave);
  mechanics.bind("cost.validate",validReplacement);
  mechanics.bind("save.around",ringSave);
  mechanics.bind("roll.after",(roll,ctx,group)=>flashOfGenius(ctx,group,roll));
  mechanics.bind("damage.parts",(parts,a,rolls)=>parts.some(p=>p.type==="healing")?nanissHealing(a,parts,rolls):parts);
  mechanics.bind("damage.settle",w=>w.khuzoeSpiritualProtectorTransfers?.some(e=>e.status==="pending")
    ?resolveQueuedNpcDamageTransfers({workflow:w}):undefined);
  mechanics.bind("damage.direct",resolveLila);
  mechanics.bind("damage.direct",w=>w.damageList.some(d=>d.mfRing)?afterDamage(w):undefined);
  for(const [id,fn] of Object.entries({mfSwap:receiveSwap,mfNpc:receiveNpc,mfGear:receiveGear,mfLila:receiveLila,mfVa:receiveVa}))
    mechanics.command(id,fn);
  for(const fn of [registerVa,registerNpc,registerMfGear,registerLila])fn();
  const defenses={bond:vaDamage,equipment:gearDamage,share:lilaDamage,survival:gearLast};
  listen("midi-qol.preTargetDamageApplication",async(token,{workflow:w,damageItem:d}={})=>{
    const t=token?.document??token;
    if(!w||!t?.actor||!d)return;
    const queue=decide("defense.queue",{aborted:!!w.aborted,unreducible:!!w.workflowOptions?.khuzoeUnreducible,
      transfer:!!w.workflowOptions?.khuzoeDamageTransfer});
    for(const key of queue){
      if(!decide("defense.next",{aborted:!!w.aborted,remaining:Number.isFinite(d.totalDamage)?d.totalDamage:null}))break;
      try{await defenses[key](w,t,d);}catch(e){console.error("Khuzoe | Difesa",e);khuzoeLog.warn("Verifica la difesa sulla scheda.");}
    }
  });
}
