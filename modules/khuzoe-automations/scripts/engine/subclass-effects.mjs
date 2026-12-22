import {values} from "./class-model.mjs";
import {expression} from "./subclass-model.mjs";
import {plans} from "../blocks/effect-events.mjs";
import {affect,live,state,discard,each,caster,throwDice} from "./spell-tools.mjs";

const expiry={attack:"1Attack",check:"isCheck",skill:"isSkill",save:"isSave",hit:"isHit",damaged:"isDamaged",spell:"1Spell",initiative:"isInitiative"};
// Translate the portable changes to the field vocabulary of effectChanges.
function change([op,a,b]){
 switch(op){
  case "size":return ["field","system.traits.size",[a,b]];
  case "saveProficiency":return ["field","system.abilities."+a+".proficient",[b,"upgrade"]];
  case "skillProficiency":return ["field","system.skills."+a+".value",[b,"upgrade"]];
  case "initiativeMode":return ["field","system.attributes.init.roll.mode",[a,"upgrade"]];
  case "skillAdvantage":return ["mode","advantage.skill."+a];
  case "meleeWeaponHit":return ["field","system.bonuses.mwak.attack",[a]];
  case "rangedWeaponHit":return ["field","system.bonuses.rwak.attack",[a]];
  case "rangedWeaponDamage":return ["field","system.bonuses.rwak.damage",[a]];
  case "meleeWeaponDamage":return ["field","system.bonuses.mwak.damage",[a+"["+b+"]"]];
  default:return b!==undefined?[op,a,b]:a!==undefined?[op,a??undefined]:[op];
 }
}
export function tagged(a,k,owner){
 return values(a?.effects).find(e=>live(e)&&state(e)?.subTags?.includes(k)&&(!owner||state(e).creator===owner.uuid));
}
function prepare(i,raw,rolled){
 const [key,x,y]=raw.split(":");
 return {key,secondary:y??null,...plans.evaluate("effects.prepare",{key,argument:x??null,element:i.element??null,rolled})};
}
function build(i,seconds,tokens){
 const changes=[],statuses=[],special=[],subTags=[];
 const extra={subKey:i.spec.n,creator:i.owner.uuid,element:i.element,dice:i.number,subTags};
 const def={seconds:Number(expression(i,seconds)),changes,statuses,expiry:special,label:i.caption};
 if(!Number.isFinite(def.seconds)||def.seconds<=0)throw Error("Durata non valida");
 for(const {key,argument,secondary} of tokens){
   const value=argument?expression(i,argument):argument;
   const decoded=plans.evaluate("effects.decode",{
     key,argument,secondary,value,numeric:Number.isFinite(Number(value))?Number(value):null,
     secondaryValue:secondary?expression(i,secondary):null,terms:argument?.split("+")??[],
     count:Number(i.number)||0,walk:Number(i.owner.system?.attributes?.movement?.walk)||0,bardDie:i.stats?.J??null
   });
   subTags.push(key);
   if(decoded.marker)subTags.push(decoded.marker.join(""));
   if(decoded.status)statuses.push(decoded.status);
   if(decoded.expiry)special.push(...decoded.expiry.map(t=>expiry[t]));
   if(decoded.changes)changes.push(...decoded.changes.map(change));
   if(decoded.extra)Object.assign(extra,structuredClone(decoded.extra));
   if(decoded.repeat)def.repeat=decoded.repeat;
   if(decoded.damageSave)def.damageSave=decoded.damageSave;
 }
 return {def,extra};
}
export function subEffect(i,seconds,tokens){
 return build(i,seconds,tokens.split(",").map(token=>prepare(i,token,false)));
}
export async function buff(i,duration,raw,self=false){
 const tokens=[];
 let rolled=false;
 for(const part of raw.split(",")){
   const token=prepare(i,part,rolled);
   if(token.roll){token.argument=String(await throwDice(i,token.roll));rolled=true;}
   tokens.push(token);
 }
 const {def,extra}=build(i,duration,tokens);
 if(i.linkConcentration)def.concentration=true;
 if(i.spec.row){def.suffix="-"+tokens[0].key;extra.talentRow=i.spec.row;Object.assign(extra,i.effectState??{});}
 return each(self?{...i,targets:[caster(i)]}:i,async t=>{
   const old=values(t.actor.effects).filter(e=>{
     const prior=state(e);
     return prior&&live(e)&&plans.evaluate("effects.replace",{
       creator:i.owner.uuid,row:i.spec.n,talent:!!i.spec.row,identifier:i.rule.id+(def.suffix??""),
       previous:{row:prior.subKey??null,creator:prior.creator??null,identifier:prior.identifier??null}
     });
   });
   const created=await affect(i,t,def,extra);
   if(created?.length)for(const e of old)if(!created.includes(e))await discard(e);
 });
}
