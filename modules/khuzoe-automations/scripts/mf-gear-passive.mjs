import {values,scope,doc,actorToken} from "./runtime/provider.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {available,canonical,named,worn} from "./mf-gear-resources.mjs";
import {plans} from "./blocks/gear.mjs";
import {decide} from "./blocks/form-events.mjs";
// Project each active item once, retaining named()'s first-match semantics.
export function gearFacts(actor){
 const items=[],equipped=[],seen=new Set();
 for(const i of values(actor?.items)){
   if(!available(i))continue;
   const key=canonical(i.name);
   if(seen.has(key))continue;
   seen.add(key);
   items.push(key);
   if(worn(i))equipped.push(key);
 }
 return {items,worn:equipped};
}
export const gearEffect=(a,key)=>values(a?.effects).find(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&e.flags?.[scope]?.mfGear===key);
export const within=(a,b,feet)=>!!(a&&b&&a.parent&&a.parent===b.parent&&a.level===b.level&&tokenDistanceFeet(a,b)<=feet+.001);
export function gearSave(w,a){
 const item=w.item;
 const magic=!!(item?.type==="spell"||item?.system?.properties?.has?.("mgc")||w.activity?.midiProperties?.magicDamage);
 return magic&&plans.runSync("gear.save",{magic,items:gearFacts(a).items});
}
// Check only on an attack or saving throw. Never poll, repaint auras or write a
// bonus onto actors when a player moves a cannon or temporarily leaves a scene.
export function halfCover(t){
 return coverFor(t,"ac",null);
}
function coverFor(t,kind,ability){
 const target=doc(t),a=target?.actor,scene=target?.parent;
 if(!a||!scene?.tokens||target.disposition==null||!decide("gear.cover",{kind,ability,
    covered:Number(a.system?.attributes?.ac?.cover)>0,statuses:values(a.statuses)}))return 0;
 for(const token of values(scene.tokens)){
   const s=token.actor?.flags?.[scope]?.campaignSummon;
   if(!s?.owner||!decide("gear.cannon",{self:token===target,ally:token.disposition===target.disposition,
      summon:s.key??null,disabled:!!s.disabledAtZero,hp:Number(token.actor?.system?.attributes?.hp?.value)||0}))continue;
   const owner=globalThis.fromUuidSync?.(s.owner,{strict:false});
   const ability=named(owner,"Fortified Position")??named(owner,"Posizione Fortificata");
   if(!ability)continue;
   const covered=values(a.effects).some(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&
     (e.origin===ability.uuid||["fortifiedposition","posizionefortificata"].includes(canonical(e.name))));
   const bonus=plans.runSync("gear.cover",{summon:s.key,items:[canonical(ability.name)],covered,
     active:true,ally:token.disposition===target.disposition},
     {"token.within":({feet})=>within(token,target,feet)});
   if(bonus)return bonus;
 }
 return 0;
}

const rolls=new WeakSet();
export function modifyGearRoll(kind,c){
 const r=c?.rolls?.[0],act=c?.subject,item=act?.item,a=item?.actor??act,w=c?.workflow;
 if(!a?.system||!r||rolls.has(c)||w?.aborted)return;
 rolls.add(c);
 const o=r.options??={};
 if(kind==="save"){
    if(gearSave(w??c,a))o.advantage=true;
    const cover=coverFor(c.token??actorToken(a),"save",c.ability??c.abilityId??null);
    if(cover)(r.parts??=[]).push(String(cover));
    return;
 }
 if(kind==="attack"){
   const effects=a=>values(a?.effects).filter(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired)
     .map(e=>e.flags?.[scope]?.mfGear).filter(k=>typeof k==="string");
   plans.runSync("gear.attack",{effects:effects(a)},{"roll.advantage":()=>{o.advantage=true;}});
   const code=act?.getActionType?.(w?.attackMode)??act?.actionType;
   if(["rwak","rsak"].includes(code)||act?.attack?.type?.value==="ranged"){
     const source=doc(w?.token)??actorToken(a);
     for(const t of values(source?.parent?.tokens)){
       if(o.disadvantage)break;
       if(!(t.disposition*source.disposition<0))continue;
       const active=effects(t.actor);
       if(!active.length)continue;
       plans.runSync("gear.ranged",{ranged:true,hostile:true,effects:active},{
         "token.within":({feet})=>within(t,source,feet),"roll.disadvantage":()=>{o.disadvantage=true;}
       });
     }
   }
   return;
 }
 if(kind!=="damage"||!item||!availableWeapon(item)||!Array.isArray(c.rolls))return;
 const critical=!!(w?.isCritical||c.isCritical||o.isCritical);
 const append=({type,critical:allowed,magical,ifMissing},formula)=>{
     if(ifMissing){
       const has=c.rolls.some(roll=>roll.options?.type===type&&
         (roll.parts??[]).join(" ").split(/\W+/).includes(formula));
       // D&D5e appends the weapon's critical bonus after the pre-roll hook.
       const configured=o.critical?.bonusDamage??act.damage?.critical?.bonus;
       if(has||!allowed&&String(configured??"").trim().replace(/^\+\s*/,"")===formula)return;
     }
     c.rolls.push({parts:[formula],data:{},options:{type,types:[type],properties:magical?["mgc"]:[],
       critical:{allow:allowed},isCritical:allowed&&critical}});
 };
 plans.runSync("gear.damage",{item:canonical(item.name),worn:worn(item),critical},{
   "damage.addDice":args=>append(args,args.count+"d"+args.sides),
   "damage.addFlat":args=>append(args,String(args.value))
 });
}
// These two imported blades can carry the paladin's permanent d8 in their
// own attack. Leave other sources of radiant damage and other weapons alone.
export function includesDivineSmite(activity,rolls){
 if(!activity?.damage||!activity.item)return false;
 const part=values(activity.damage.parts).some(p=>{
   const types=values(p.types);
   return !p.base&&types.length===1&&types[0]==="radiant"&&p.number===1&&p.denomination===8&&
     !p.custom?.enabled&&!String(p.bonus??"").trim();
 });
 return plans.runSync("gear.damageIncluded",{item:canonical(activity.item.name),weapon:activity.item.type==="weapon",
   attack:activity.type==="attack",includeBase:!!activity.damage.includeBase,radiantDie:part,
   rolled:part&&rolls.some(r=>r.options?.type==="radiant"&&/^1d8\b/i.test(String(r.parts?.[0]??"").trim()))});
}
function availableWeapon(item){
 return item.type==="weapon"&&!item.flags?.[scope]?.manualOnly&&!(item.flags?.cat?.automation?.source&&item.flags.cat.automation.source!==scope);
}
// Prepared traits are sets. Existing sheet effects and the gear reading are
// naturally idempotent and do not write new data to the sheet.
export function prepareGear(a){
 const traits=a.system?.traits;
 if(!traits)return;
 const slots=a.system.attributes?.attunement;
 const facts=gearFacts(a);
 if(!facts.items.length)return;
 plans.runSync("gear.traits",facts,{
   "attunement.raiseTo":({minimum})=>{if(slots)slots.max=Math.max(Number(slots.max)||0,minimum);},
   "trait.add":({trait,types})=>{
     const set={resistance:traits.dr,immunity:traits.di,conditionImmunity:traits.ci}[trait]?.value;
     for(const id of types)set?.add?.(id);
   }
 });
}
