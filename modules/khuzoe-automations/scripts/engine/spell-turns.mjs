import {standardRule} from "./standard.mjs";
import {registerCommands} from "./spell-actions.mjs";
import {state,live,context,doc,affect,hp,list,resolveRoll,throwDice,save,tell,advance,discard,logFailure,each} from "./spell-tools.mjs";
import {combatTurnKey,isCombatExecutor} from "../combat-events.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {condition,writeSpellDocument} from "./effect-adapter.mjs";
import {recipients} from "./dispatch.mjs";
import {heal,spendDice} from "./spell-health.mjs";

let allowed=()=>false,create,action;
const seen=new WeakMap(),finished=new WeakSet();
const directions=["N","NE","E","SE","S","SO","O","NO"];
const start=new Set(["confusion","reality","vines","regenerate"]);
const end=new Set(["blink","stone","weird","disease","immolation","charge"]);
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
 const tick=state(e)?.tick;
 if(!(phase==="start"?start:end).has(tick))return;
 return withDocumentLock(e,"turn",async()=>{
   const i=await rebuild(e);
   if(!i||!once(e,phase))return;
   const t=doc(token)?.actor===e.parent?doc(token):target(e),st=state(e);
   i.targets=[t];
   const roll=(n,faces,type,stat)=>resolveRoll(i,{damage:[[n,faces,type]],save:stat,half:!!stat});
   const short=status=>affect(i,t,{suffix:"-round",seconds:6,statuses:[status],expiry:["turnEnd"]});
   switch(tick){
   case "charge":return advance(e,{elapsed:(st.elapsed??0)+1});
   case "regenerate":return heal(i,t,1);
   case "vines":return roll(Math.max(1,i.level),6,"piercing");
   case "blink":{
     const value=await throwDice(i,"1d20","Intermittenza");
     if(value>=11)return affect(i,t,{suffix:"-ethereal",seconds:6,label:"Piano etereo",expiry:["turnStart"]});
     return;
   }
   case "confusion":{
     const r=await throwDice(i,"1d10","Confusione");
     return tell(i,r===1?"Movimento verso "+directions[await throwDice(i,"1d8","Direzione")-1]:r<=6?"Fermo, nessuna azione":r<=8?"Attacco in mischia casuale":"Turno normale");
   }
   case "reality":{
     const r=await throwDice(i,"1d10","Frattura");
     if(r<=2){await roll(6,12,"psychic");return short("stunned");}
     if(r<=5)return roll(8,12,"force","dex");
     if(r<=8){await roll(10,12,"force");await condition(t.actor,"prone");return tell(i,"Scegli una destinazione per il teletrasporto.");}
     await roll(10,12,"cold");return short("blinded");
   }
   case "weird":case "immolation":{
     const fire=tick==="immolation",ok=await save(i,t,fire?"dex":"wis");
     if(ok)return discard(e);
     if(ok===false)return roll(4,fire?6:10,fire?"fire":"psychic");
     return;
   }
   case "stone":case "disease":{
     const ok=await save(i,t,"con");
     if(ok==null)return;
     const key=ok?"success":"failure",count=(st[key]??0)+1;
     if(count<3)return advance(e,{[key]:count});
     if(!ok){
       if(tick==="stone")await affect(i,t,{suffix:"-stone",statuses:["petrified"],seconds:0,concentration:true,label:"Pietrificato · verifica permanenza alla scadenza"});
       else await affect(i,t,{suffix:"-disease",label:e.name,seconds:604800,statuses:["poisoned"]});
     }
     return discard(e);
   }
   }
 });
}
export async function onSpellHit(e,w){
 const st=state(e);
 if(!st?.retaliate||w.aborted||w.activity?.attack?.type?.value!=="melee"||!once(e,"retaliate",w))return;
 const i=await rebuild(e);
 if(i&&w.token)await resolveRoll(i,{damage:[[2,4,"necrotic",1]]},[w.token]);
}
export async function onLinkedLoss(e,amount){
 const st=state(e);
 if(!(amount>0)||!st?.other||!live(e))return;
 const t=await fromUuid(st.other);
 if(!t?.actor||t.actor===e.parent)return;
 if(t.actor.isOwner)await t.actor.applyDamage(amount,{ignore:true});
 else await tell({item:await fromUuid(e.origin)},"Riporta "+amount+" PF di danno anche sul bersaglio collegato.",true);
}
export function spellEvent(w){
 if(finished.has(w)||!w.actor?.effects)return;
 finished.add(w);
 const cast=w.item.type==="spell"&&Number(w.castData?.castLevel??w.item.system.level)>0;
 const weapon=w.activity?.attack?.type?.classification==="weapon"&&w.hitTargets?.size;
 if(!cast&&!weapon)return;
 for(const e of list(w.actor.effects)){
   const st=state(e);
   if(!st?.library||e.origin===w.item.uuid||!(cast&&st.onSpell||weapon&&st.next))continue;
   void withDocumentLock(e,"followup",async()=>{
     const i=await rebuild(e);
     if(!i)return;
     if(st.onSpell)return spendDice(i,target(e),Number(w.castData?.castLevel??w.item.system.level));
     i.targets=recipients(w.hitTargets).slice(0,1);
     if(!i.targets.length)return;
     const result=await action(i,i.rule.spell.commands[0]);
     if(result!==false){
       await discard(e);
       const controls=list(w.actor.effects).find(x=>x.origin===e.origin&&state(x)?.controls);
       await discard(controls);
     }
   }).catch(logFailure);
 }
}
export function registerTurns(isActive,fn,execute){
 allowed=isActive;create=fn;action=execute;
 registerCommands(allowed,create,action);
 globalThis.Hooks?.on?.("updateActor",(a,patch)=>{
   if(patch.system?.attributes?.hp?.temp!==0||!isCombatExecutor())return;
   for(const e of list(a.effects))if(state(e)?.tempBound&&live(e))void discard(e).catch(logFailure);
 });
 globalThis.Hooks?.on?.("dnd5e.restCompleted",(a,result)=>{
   if(!result?.longRest||!isCombatExecutor())return;
   for(const e of list(a.effects)){
     const n=state(e)?.recovery;
     if(!(n>0)||!live(e))continue;
     if(n===1)void discard(e).catch(logFailure);
     else void writeSpellDocument(e,{"flags.khuzoe-automations.expandedSpell.recovery":n-1,
       "system.changes":list(e.system.changes).map(c=>({...c.toObject?.()??c,value:String(1-n)}))}).catch(logFailure);
   }
 });
}
