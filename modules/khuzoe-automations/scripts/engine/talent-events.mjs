import {khuzoeLog} from "../diagnostics.mjs";
import {plans} from "../blocks/rolls.mjs";
import {response} from "../blocks/response-events.mjs";
import {values,scope,turnKey} from "./class-model.mjs";
import {talent,configOf,talentSpellId,elements,selectedElements} from "./talent-model.mjs";
import {activeTalents,setTalentPolicy,enabled} from "./talent-passives.mjs";
import {talentRoll,calculate,natural,applies,pendingHealing,recordHealing} from "./talent-rolls.mjs";
import {activeCast} from "./talent-spells.mjs";
import {recover,exchange,pay} from "./class-resources.mjs";
import {tagged} from "./subclass-effects.mjs";
import {live,state,discard,throwDice,tell} from "./spell-tools.mjs";
import {restoreActor} from "./restoration.mjs";
export {prepareTalents} from "./talent-passives.mjs";

const seen=new WeakSet(),turns=new WeakMap(),pending=new WeakMap();
const report=e=>console.warn("Khuzoe | Talenti",e);
const gm=()=>enabled()&&game.user?.isGM&&(!game.users.activeGM||game.user===game.users.activeGM);
import {plans as progression} from "../blocks/progression.mjs";
const same=(d,s)=>d?.spells?.some(k=>talentSpellId({name:k})===talentSpellId(s));
export function protectedByTalent(a){
 const spells=values(a?.concentration?.items);
 if(!spells.length||!enabled())return false;
 const f=activeTalents(a),sun=f.get(267);
 return spells.every(s=>progression.runSync("progress.concentration",{
   always:f.has(224)&&!!same(talent(f.get(224)),s),known:!!sun&&!!same(talent(sun),s),
   granted:activeCast(a,s)===267,recorded:!!sun&&configOf(sun).protected===s.id}));
}
async function afterUse(act,usage,result){
 const item=act?.item,a=item?.actor;
 if(!a?.isOwner||!enabled()||!result||result.aborted||result.workflow?.aborted)return;
 if(item.type==="spell"){
    const sun=activeTalents(a).get(267);
    if(sun&&progression.runSync("progress.used",{spell:true,granted:activeCast(a,item)===267,recorded:configOf(sun).protected===item.id}).clear)
      await sun.unsetFlag(scope,"talentChoice.protected");
 }
 for(const e of values(a.effects)){
   const s=state(e);
   if(s?.talentRow&&live(e)&&progression.runSync("progress.used",{row:s.talentRow,activation:act.activation?.type??null,
      invisible:!!s.subTags?.includes("invisible")}).reveal)await discard(e);
 }
}
// Capture only a real, single-slot debit. No slot is ever inferred from the
// spell level, so a free cast cannot refund an unrelated earlier expenditure.
function debit(act,usage,msg,changes){
 const item=act?.item,a=item?.actor;
 if(!enabled()||!a?.isOwner||!changes?.actor)return;
 const f=activeTalents(a).get(136);if(!f)return;
 const facts={spell:item.type==="spell",slot:!!act.consumption?.spellSlot,
   consume:usage?.consume===true||!!usage?.consume?.spellSlot,free:!!activeCast(a,item),known:!!f};
 const debits=[];
 for(const [key,data] of Object.entries(a.system.spells??{})){
    const rank=Number(key==="pact"?data?.level:key.match(/^spell(\d+)$/)?.[1]);
    const value=changes.actor.system?.spells?.[key]?.value??changes.actor["system.spells."+key+".value"];
    if(!Number.isFinite(rank)||!Number.isFinite(value)||!Number.isFinite(Number(data?.value)))continue;
    if(response("debit",{...facts,rank,before:Number(data.value),after:value}))debits.push({key,rank,value});
 }
 if(response("receipt",{debits:debits.length}))pending.set(changes,{a,f,slot:debits[0]});
}
async function recall(act,usage,msg,changes){
 const row=pending.get(changes);if(!row)return;
 pending.delete(changes);
 const {a,f,slot}=row;
 if(!enabled()||a.system.spells[slot.key]?.value!==slot.value)return;
 const i={owner:a,item:f,rule:{id:"feat-136"},cancelled:()=>!enabled()||!a.items.has(f.id)};
 await plans.run("talentRoll.recall",{debited:true,current:true,rank:slot.rank},{
    "dice.roll":({count,sides,rank})=>throwDice(i,count+"d"+sides,"Slot di "+rank+"°"),
    "slot.restore":async({amount})=>!!await exchange(i,null,slot,amount,0),
    "slot.report":({restored})=>tell(i,restored?"Slot recuperato.":"Saldo cambiato, verifica lo slot sulla scheda.",true)
 });
}
export async function talentFinished(w){
 if(!enabled()||!w?.item?.actor||w.aborted||seen.has(w))return;
 const a=w.item.actor;
 if(!a.isOwner||!(w.attackRoll||w.attackRolls?.length||w.damageRolls?.length))return;
 seen.add(w);
 for(const e of values(a.effects)){
   const s=state(e);
   if(!s?.talentRow||!live(e))continue;
   const maximized=!!s.maxTypes?.length&&!!w.damageRolls?.some(r=>s.maxTypes.includes(r.options?.type));
   const attack=!!(w.attackRoll||w.attackRolls?.length);
   if(!response("expire",{maximized,attack,applies:attack&&!!s.subTags?.some(tag=>applies(tag,w.item,w.activity))}))continue;
   if(maximized){await discard(e);continue;}
   const hit=values(w.hitTargets).length>0;
   if(progression.runSync("progress.precision",{row:s.talentRow,hit,prepaid:!!s.prepaid})){
      const owner=a.uuid===s.creator?a:await fromUuid(s.creator);
      const item=owner?.items?.get(s.talentItem);
      if(owner?.isOwner&&talent(item)?.row===104){
        await pay({owner,item,instance:{},cancelled:()=>!live(e)},"self",1);
      }else khuzoeLog.warn("Khuzoe · Segna l’uso di Colpo preciso sulla scheda di origine.");
   }
   await discard(e);
 }
}
async function rest(a,result={}){
 if(!enabled()||!a?.isOwner)return;
 const long=result.longRest||result.type==="long",updates=[];
 for(const [n,it] of activeTalents(a)){
   const f=it.flags?.[scope],c=configOf(it),prefix="flags."+scope+".";
   const patch={_id:it.id};
   for(const [k,v] of Object.entries(f?.talentCharges??{})){
     const next=progression.runSync("progress.charge",{spent:Number(v?.count)||0,period:v?.period??null,long});
     if(next!==null)patch[prefix+"talentCharges."+k+".count"]=next;
   }
   const reset=progression.runSync("progress.rest",{row:n,long});
   if(reset.spells)for(const act of values(it.system.activities)){
     if(act.type!=="cast"||!act.id.startsWith("KhzCast"))continue;
     const next=progression.runSync("progress.charge",{spent:Number(act.uses?.spent)||0,period:"sr",long});
     if(next!==null)patch["system.activities."+act.id+".uses.spent"]=next;
   }
   if(reset.expertise&&c.expertise?.length)patch[prefix+"talentChoice.expertise"]=[];
   if(reset.card&&c.card)patch[prefix+"talentChoice.card"]=null;
   if(reset.protected&&c.protected)patch[prefix+"talentChoice.protected"]=null;
   if(Object.keys(patch).length>1)updates.push(patch);
 }
 if(updates.length)await a.updateEmbeddedDocuments("Item",updates);
}
async function turn(c){
 if(!gm()||!c?.started)return;
 const key=turnKey(c),a=c.combatant?.actor;
 if(!key||!a||turns.get(c)===key)return;
 turns.set(c,key);
 const light=tagged(a,"daylight",a);
 if(!light||state(light).talentRow!==227)return;
 await progression.run("progress.daylight",{enabled:activeTalents(a).has(227),statuses:values(a.statuses)},{
   "effect.remove":()=>discard(light),
   "hp.restore":async({type,amount,self})=>{
     const ids=new Set(state(light).party??[]),allies=new Set(self?[a]:[]);
     for(const t of values((c.scene??c.combatant?.token?.parent)?.tokens)){
       if(t.actor&&ids.has(t.actor.uuid))allies.add(t.actor);
     }
     for(const ally of allies){
       try{if(live(light))await restoreActor(ally,{type,value:amount},{});}catch(e){report(e);}
     }
   }
 });
}
async function start(c){
 if(!gm())return;
 for(const a of new Set(values(c.combatants).map(it=>it.actor).filter(Boolean))){
   const f=activeTalents(a);
   if(f.has(98)||f.has(134))await progression.run("progress.start",{features:[...f.keys()]},{
     "resource.restore":({row,amount})=>recover(a,f.get(row),amount)
   });
 }
 await turn(c);
}
export function elementalControl(app,controls) {
  const item=app.document??app.item;
  if(!item?.isOwner||item.pack||talent(item)?.row!==25||!Array.isArray(controls)||controls.some(c=>c.action==="khuzoeElement"))return;
  const current=selectedElements(item)[0];
  controls.unshift({action:"khuzoeElement",icon:"fa-solid fa-fire",visible:true,
    label:current?"Elemento · "+elements[current]:"Scegli elemento",
    onClick:async()=>{
      const rows=Object.entries(elements).map(([id,name])=>'<option value="'+id+'"'+(id===current?' selected':'')+'>'+name+'</option>').join("");
      const value=await foundry.applications.api.DialogV2.prompt({
        window:{title:"Elemental Adept"},
        content:'<p>Gli incantesimi ignorano la resistenza al tipo scelto. Ogni 1 sui relativi dadi di danno vale 2.</p><label>Tipo di danno <select name="element">'+rows+'</select></label>',
        ok:{label:"Salva",callback:(_,button)=>button.form.elements.element.value},rejectClose:false});
      if(Object.hasOwn(elements,value)&&item.isOwner)await item.setFlag(scope,"talentChoice.affinity",[value]);
    }});
}
export function registerTalents(check){
 setTalentPolicy(check);
 if(!globalThis.Hooks?.on)return;
 const hook=(event,fn)=>Hooks.on(event,(...args)=>{
   try{const task=fn(...args);if(task?.catch)void task.catch(report);}catch(e){report(e);}
 });
 hook("getHeaderControlsApplicationV2",elementalControl);
 for(const kind of ["Skill","Tool","Attack","Damage","AbilityCheck","SavingThrow","Concentration","HitDie","DeathSave"]){
   hook("dnd5e.preRoll"+kind+"V2",c=>talentRoll(kind,c));
   if(kind!=="Damage"&&kind!=="HitDie")hook("dnd5e.roll"+kind+"V2",(rolls,data)=>natural(kind,rolls,data));
 }
 hook("dnd5e.preCalculateDamage",calculate);
 hook("dnd5e.preApplyDamage",pendingHealing);
 hook("dnd5e.applyDamage",recordHealing);
 hook("dnd5e.activityConsumption",debit);
 hook("dnd5e.postActivityConsumption",recall);
 hook("dnd5e.postUseActivity",afterUse);
 hook("dnd5e.restCompleted",rest);
 hook("combatStart",start);
 hook("combatTurnChange",turn);
 hook("updateCombat",(c,d)=>{if("round" in d||"turn" in d)return turn(c);});
}
