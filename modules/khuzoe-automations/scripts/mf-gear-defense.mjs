import {actorToken,doc,primary,scope,values,toolkit} from "./runtime/provider.mjs";
import {combat} from "./runtime/combat-provider.mjs";
import {reactionReady} from "./runtime/variants.mjs";
import {offer} from "./mf-offer.mjs";
import {swap,validSwap} from "./mf-swap.mjs";
import {reserveResources,refundResources,commitResources,spellPools} from "./resource-transactions.mjs";
import {named,worn,spent,canonical} from "./mf-gear-resources.mjs";
import {within} from "./mf-gear-passive.mjs";
import {adjustAppliedDamage,appliedDamageAmount} from "./damage-adjustment.mjs";
import {plans} from "./blocks/gear.mjs";
import {decide} from "./blocks/form-events.mjs";

const seen=new WeakSet(),last=new WeakSet();
const alive=a=>reactionReady(a)&&!combat()?.hasUsedReaction?.(a);
const visible=(s,t)=>s===t||!t.hidden&&combat()?.canSee?.(s.object??s,t.object??t)!==false;
const reaction=(w,a,heading,title)=>offer(w,a,{heading,entries:[{title}],accept:"Conferma"});

export async function flashOfGenius(ctx,group,roll){
 const target=doc(ctx.token)??actorToken(ctx.actor);
 if(!target||target.parent!==globalThis.canvas?.scene||typeof group!=="string"||
    !Number.isFinite(roll?.total)||seen.has(roll))return;
 seen.add(roll);
 const dc=Number(ctx.config?.target??roll.options?.target);
 if(!plans.runSync("gear.flashTrigger",{kind:group,total:roll.total,dc:Number.isFinite(dc)?dc:0}))return;
 for(const t of values(target.parent?.tokens)){
   const a=t.actor;
   if(!a||t.hidden&&!game.user.isGM)continue;
   const it=named(a,"Flash of Genius");
   const mod=Number(a.system?.abilities?.int?.mod);
   const eligible=()=>decide("gear.flash",{ally:t.disposition===target.disposition,ready:!!alive(a),visible:!!visible(t,target)});
   if(!it||!Number.isFinite(mod)||!eligible())continue;
   const uses=Number(it.system?.uses?.value??(Number(it.system?.uses?.max)-Number(it.system?.uses?.spent??0)));
   if(!Number.isFinite(uses))continue;
   let pay,updated;
   try{
     const ok=await plans.run("gear.flash",{kind:group,modifier:mod,uses},{
       "token.within":({feet})=>within(t,target,feet),
       "reaction.offer":({label,bonus})=>reaction(ctx.workflow,a,label+" · "+a.name,
         "Reazione · +"+bonus+" al tiro di "+target.name).then(Boolean),
       "resource.reserve":async({item,reaction})=>{
         if(ctx.workflow?.aborted||!eligible()||named(a,"Flash of Genius")!==it||
            Number(a.system?.abilities?.int?.mod)!==mod||target.parent!==globalThis.canvas?.scene)return false;
         pay=await reserveResources(a,{item:item?it:null,reaction,workflow:ctx.workflow});
         return !!pay;
       },
       "roll.add":async({value:amount})=>{
         if(ctx.workflow?.aborted)return false;
         updated=await toolkit().utils.rollUtils.addToRoll(roll,String(amount),{rollData:a.getRollData()});
         return !!updated;
       }
     });
     if(!pay)continue;
     if(!ok){await refundResources(pay);return;}
     await commitResources(pay);
     return updated;
   }catch(e){if(pay)await refundResources(pay);throw e;}
 }
}
async function astral(w,t,d){
 const source=doc(w.token), a=t.actor;
 if(!source||!d.damageDetail?.length)return;
 const inspect=()=>decide("gear.astral",{source:Number(source.disposition)||0,target:Number(t.disposition)||0,
   area:!!(w.template||w.templateUuid||w.activity?.target?.template?.type),targets:w.targets?.size??0,
   parts:d.damageDetail.map(p=>({type:p.type??null,value:Number.isFinite(Number(p.value))?Number(p.value):0}))});
 const {mixed,area,radiant,hostile}=inspect();
 if(!hostile||!radiant)return;
 for(const guard of values(t.parent?.tokens)){
   if(!guard.actor||guard.hidden&&!game.user.isGM)continue;
   const item=named(guard.actor,"Astral Aegis");
   const eligible=()=>decide("gear.defender",{self:guard===t,ally:guard.disposition===t.disposition,
     ready:!!alive(guard.actor),worn:!!worn(item)});
   if(!item||!eligible()||!validSwap(guard,t,item))continue;
   const facts={hostile,area,amount:appliedDamageAmount(d),radiant};
   let payment,undo,committed=false;
   try{
     const result=await plans.run("gear.astral",facts,{
       "reaction.offer":async({label})=>!!await reaction(w,guard.actor,label+" · "+t.name,"Scambia posizione con "+t.name+" usando la reazione"),
       "target.consent":async({label})=>!w.aborted&&!!await reaction(w,a,label+" · "+guard.name,"Accetto lo scambio di posizione"),
       "area.contains":async()=>w.aborted?null:(await offer(w,guard.actor,{heading:"Area di effetto dopo lo scambio",
         entries:[{title:"L'alleato resta nell'area",keep:true},{title:"L'alleato esce dall'area",keep:false}],accept:"Scambia"}))?.keep??null,
       "state.current":()=>eligible()&&!w.aborted&&validSwap(guard,t,item)&&
         facts.amount===appliedDamageAmount(d)&&facts.radiant===inspect().radiant,
       "reaction.reserve":async()=>!!(payment=await reserveResources(guard.actor,{reaction:true,workflow:w})),
       "token.swap":async()=>{
         if(w.aborted)return false;
         undo=await swap(guard,t,{item,workflow:w});
         return !!undo&&!w.aborted;
       },
       "damage.prevent":({amount})=>{
         adjustAppliedDamage(d,-amount);
         if(mixed)globalThis.ui?.notifications?.info?.("Astral Defender · componente radiante assorbita. Verifica eventuali altri danni.");
       }
     });
     if(result===undefined)continue;
     if(result){await commitResources(payment);committed=true;}
     return;
   }finally{
     if(!committed&&payment)try{await undo?.();}finally{await refundResources(payment);}
   }
 }
}
export function fateEligible(s,t,ready,visible,spent){
 return plans.runSync("gear.fateEligible",{ready:!!ready,visible:!!visible,spent:!!spent},{"token.within":({feet})=>within(s,t,feet)});
}

export async function fateSwap(w,t){
 for(const s of values(t.parent?.tokens)){
   const a=s.actor;
   if(!a||s.hidden&&!game.user.isGM||!alive(a)||spent(a,"fate"))continue;
   if(!values(a.items).some(i=>canonical(i.name).startsWith("chronolometer")&&worn(i)))continue;
   if(!fateEligible(s,t,true,visible(s,t),false))continue;
   if(!await reaction(w,a,"Fate Swap · "+t.name,"Reazione · concedi subito un'azione a "+t.name)||w.aborted)continue;
   const payload={actorUuid:a.uuid,action:"fate",token:s.id,sceneId:t.parent?.id,victim:t.id,source:doc(w.token)?.id};
   const ok=primary()?await (await import("./mf-gear.mjs")).receiveGear(a,payload,game.user):await combat().socket().executeAsGM("mfGear",payload);
   if(ok===true)return;
 }
}
export function aegisReduction(d,level){
 const amount=mitigation(level,appliedDamageAmount(d));
 if(amount)adjustAppliedDamage(d,-amount);
}
const mitigation=(level,damage)=>Number.isInteger(level)&&Number.isFinite(damage)?
  plans.runSync("gear.mitigation",{level,damage}):undefined;
function damageEligible(w,d){
 const damage=appliedDamageAmount(d);
 return Number.isFinite(damage)&&plans.runSync("gear.damageEligible",{damage,quiet:!!w.quiet,
   unreducible:!!w.workflowOptions?.khuzoeUnreducible,transfer:!!w.workflowOptions?.khuzoeDamageTransfer});
}
export async function gearDamage(w,token,d){
 const t=doc(token),a=t?.actor;
 if(!w||!a||!d||seen.has(d)||w.aborted||!damageEligible(w,d))return;
 seen.add(d);
 await astral(w,t,d);
 const amount=appliedDamageAmount(d);
 if(!amount||w.aborted)return;
 const aegis=named(a,"Egida del Mythallar");
 if(!aegis)return;
 const entries=spellPools(a).map(p=>({title:"Slot "+p.level+"° · riduci di "+mitigation(p.level,amount),...p}));
 let receipt,committed=false;
 try{
   const applied=await plans.run("gear.protect",{damage:amount,slots:entries.map(e=>({slot:e.key,level:e.level}))},{
     "reaction.offer":async({label,damage})=>{
       const choice=await offer(w,a,{heading:label+" · "+damage+" danni",entries,accept:"Usa lo slot"});
       return choice&&entries.includes(choice)?choice.key:null;
     },
     "state.current":()=>!w.aborted&&named(a,"Egida del Mythallar")===aegis&&appliedDamageAmount(d)===amount,
     "resource.reserve":async({slot})=>{
       receipt=await reserveResources(a,{slot,workflow:w});
       if(!receipt)globalThis.ui?.notifications?.warn?.("Slot non disponibile.");
       return !!receipt;
     },
     "damage.prevent":({amount})=>{adjustAppliedDamage(d,-amount);}
   });
   if(applied){await commitResources(receipt);committed=true;}
 }finally{if(receipt&&!committed)await refundResources(receipt);}
}
// This effect replaces the result at zero. It is not a reduction of the hit
// and it cannot return any of the temporary hit points just lost.
export function applyWings(d,a){
 const hp=a.system.attributes.hp;
 const maximum=Number(d.before?.effectiveMax??hp.effectiveMax??hp.max)-Number(d.maximum??0);
 if(![maximum,d.oldHP,d.newHP].every(Number.isFinite))return false;
 const next=plans.runSync("gear.survive",{oldHP:d.oldHP,newHP:d.newHP,maximum});
 if(!next)return false;
 d.newHP=next;
 d.hpDamage=d.oldHP-d.newHP;
 d.appliedDamage=d.hpDamage+d.tempDamage;
 return true;
}
export async function gearLast(w,token,d){
 const t=doc(token),a=t?.actor;
 if(!w||!a||!d||last.has(d)||w.aborted||!damageEligible(w,d))return;
 last.add(d);
 if(!Number.isFinite(d.newHP))return;
 const warded=d.newHP===0&&values(a.effects).some(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&
    (e.flags?.cat?.identifier==="khuzoe-death-ward"||e.flags?.[scope]?.expandedSpell?.identifier==="death-ward"));
 const mode=plans.runSync("gear.finalDefense",{newHP:d.newHP,oldHP:Number.isFinite(d.oldHP)?d.oldHP:0,
   loss:Number.isFinite(d.hpDamage)?d.hpDamage:0,equipped:d.newHP===0&&worn(named(a,"Spallacci Angelici")),warded,
   spent:spent(a,"wings")});
 if(mode==="fate")return fateSwap(w,t);
 if(mode!=="wings")return;
 if(!await reaction(w,a,"Spallacci Angelici · 0 PF","Ali del Martire · 30 PF, volo e vantaggio agli attacchi"))return;
 if(!decide("gear.wings",{aborted:!!w.aborted,hp:Number.isFinite(d.newHP)?d.newHP:null}))return;
 const payload={actorUuid:a.uuid,action:"wings",token:t.id,sceneId:t.parent?.id,oldHP:d.oldHP,source:doc(w.token)?.id};
 const ok=primary()?await (await import("./mf-gear.mjs")).receiveGear(a,payload,game.user):await combat().socket().executeAsGM("mfGear",payload);
 if(ok!==true)return;
 if(!applyWings(d,a))globalThis.ui?.notifications?.warn?.("Ali del Martire · verifica il massimo dei PF.");
}
