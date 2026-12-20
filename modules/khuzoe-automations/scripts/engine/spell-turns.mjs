import {standardRule} from "./standard.mjs";
import {registerCommands} from "./spell-actions.mjs";
import {state,live,context,doc,affect,list,resolveRoll,throwDice,save,tell,advance,discard,logFailure} from "./spell-tools.mjs";
import {combatTurnKey,isCombatExecutor} from "../combat-events.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {condition,writeSpellDocument} from "./effect-adapter.mjs";
import {recipients} from "./dispatch.mjs";
import {heal,spendDice} from "./spell-health.mjs";
import {plans,tickId} from "../blocks/spells.mjs";

let allowed=()=>false,create,action;
const seen=new WeakMap(),finished=new WeakSet();
const target=e=>e.parent.getActiveTokens?.(false,true)?.[0]??{actor:e.parent};
const once=(e,phase,w)=>{
 const key=combatTurnKey({})??w;
 if(!key)return true;
 let table=seen.get(e);
 if(!table)seen.set(e,table=new Map());
 if(table.get(phase)===key)return false;
 table.set(phase,key);return true;
};
async function rebuild(e){
 const st=state(e);
 if(!st?.library||!live(e)||!allowed(st.spellId))return;
 const item=await fromUuid(e.origin);
 const rule=standardRule(item);
 if(!rule?.spell||rule.id!==st.spellId||!item?.actor)return;
 const i=context(item,rule,e,create);
 i.targets=[target(e)];
 return i;
}
export async function spellTurn(e,phase,token){
 const program=tickId(state(e)?.tick,phase);
 if(!program)return;
 return withDocumentLock(e,"turn",async()=>{
   const i=await rebuild(e);
   if(!i||!once(e,phase))return;
   const t=doc(token)?.actor===e.parent?doc(token):target(e),st=state(e);
   i.targets=[t];
   return plans.run(program,{
     level:Number(i.level??0),dc:i.dc??null,name:e.name??null,
     success:st.success??0,failure:st.failure??0,elapsed:st.elapsed??0
   },{
     "effect.update":args=>advance(e,args.values??args),
     "effect.apply":spec=>affect(i,t,spec),
     "effect.remove":()=>discard(e),
     "condition.apply":({status})=>condition(t.actor,status),
     "healing.grant":({amount})=>heal(i,t,amount),
     "dice.roll":({formula,label})=>throwDice(i,formula,label),
     "notice.show":({text})=>tell(i,text),
     "roll.resolve":spec=>resolveRoll(i,spec),
     "save.roll":({ability,dc})=>save(i,t,ability,dc)
   });
 });
}
export async function onSpellHit(e,w){
 if(!state(e)?.retaliate)return;
 return plans.run("spell.retaliate",{aborted:!!w.aborted,range:w.activity?.attack?.type?.value??null},{
   "turn.claim":()=>once(e,"retaliate",w),
   "roll.resolve":async spec=>{
     const i=await rebuild(e);
     if(i&&w.token)await resolveRoll(i,spec,[w.token]);
   }
 });
}
export async function onLinkedLoss(e,amount){
 const st=state(e);
 if(!st?.other||!live(e))return;
 const t=await fromUuid(st.other);
 if(!t?.actor)return;
 return plans.run("spell.linked",{loss:amount??0,same:t.actor===e.parent,owner:!!t.actor.isOwner},{
   "damage.pure":({amount})=>t.actor.applyDamage(amount,{ignore:true}),
   "notice.show":async ({text,amount,private:whisper})=>tell({item:await fromUuid(e.origin)},text.replace("{amount}",amount),whisper)
 });
}
export function spellEvent(w){
 if(finished.has(w)||!w.actor?.effects)return;
 finished.add(w);
 for(const e of list(w.actor.effects)){
   const st=state(e);
   if(!st?.library||!(st.onSpell||st.next))continue;
   const trigger=plans.runSync("spell.after-cast",{
     level:Number(w.castData?.castLevel??w.item.system?.level??0)||0,
     same:e.origin===w.item.uuid,onSpell:!!st.onSpell,next:!!st.next,cast:w.item.type==="spell",
     weapon:w.activity?.attack?.type?.classification==="weapon",hits:w.hitTargets?.size??0
   });
   if(!trigger)continue;
   void withDocumentLock(e,"followup",async()=>{
     const i=await rebuild(e);
     if(!i)return;
     if(trigger.spend)return spendDice(i,target(e),trigger.spend);
     i.targets=recipients(w.hitTargets).slice(0,trigger.targets);
     if(!i.targets.length)return;
     const result=await action(i,i.rule.spell.commands[trigger.index]);
     await plans.run("spell.discharge",{completed:result!==false},{
       "effect.remove":({group})=>discard(group==="actions"?
         list(w.actor.effects).find(x=>x.origin===e.origin&&state(x)?.controls):e)
     });
   }).catch(logFailure);
 }
}
export function registerTurns(isActive,fn,execute){
 allowed=isActive;create=fn;action=execute;
 registerCommands(allowed,create,action);
 globalThis.Hooks?.on?.("updateActor",(a,patch)=>{
   const temporary=patch.system?.attributes?.hp?.temp;
   if(temporary===undefined||!isCombatExecutor())return;
   for(const e of list(a.effects))if(state(e)?.tempBound&&live(e)){
     void plans.run("spell.temp-bound",{temporary},{"effect.remove":()=>discard(e)}).catch(logFailure);
   }
 });
 globalThis.Hooks?.on?.("dnd5e.restCompleted",(a,result)=>{
   if(!isCombatExecutor())return;
   for(const e of list(a.effects)){
     const recovery=state(e)?.recovery;
     if(recovery==null||!live(e))continue;
     void plans.run("spell.recovery",{recovery,longRest:!!result?.longRest},{
       "effect.remove":()=>discard(e),
       "effect.update":({recovery,penalty})=>writeSpellDocument(e,{
         "flags.khuzoe-automations.expandedSpell.recovery":recovery,
         "system.changes":list(e.system.changes).map(c=>({...c.toObject?.()??c,value:String(penalty)}))
       })
     }).catch(logFailure);
   }
 });
}
