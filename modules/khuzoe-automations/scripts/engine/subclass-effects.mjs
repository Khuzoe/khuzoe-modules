import {values} from "./class-model.mjs";
import {expression,types} from "./subclass-model.mjs";
import {affect,live,state,discard,each,caster,throwDice} from "./spell-tools.mjs";
const conditions=new Set("blinded charmed deafened frightened grappled incapacitated invisible paralyzed petrified poisoned restrained stunned unconscious".split(" "));
const expiration={nextattack:["1Attack"],nextcheck:["isCheck","isSkill"],nextsave:["isSave"],nexttest:["isSave","isCheck","isSkill","1Attack"],nexthit:["isHit"],damaged:["isDamaged"],break:["1Attack","1Spell"],nextinit:["isInitiative"]};
const aliases={checks:"allChecks",saves:"allSaves",weapondamage:"weaponDamage",melee:"meleeDamage",exposed:"grantAdvantage",attackadv:"attackAdvantage",deathadv:"deathSave",magicadv:"magicSaves",ac:"ac",speed:"speed",attacks:"attacks",initiative:"initiative",hover:"hover"};
const stat=["str","dex","con","int","wis","cha"];
const physical=["bludgeoning","piercing","slashing"];
export function tagged(a,k,owner){
 return values(a?.effects).find(e=>live(e)&&state(e)?.subTags?.includes(k)&&(!owner||state(e).creator===owner.uuid));
}
export function subEffect(i,seconds,tokens){
 const changes=[],statuses=[],expiry=[],subTags=[];
 const extra={subKey:i.spec.n,creator:i.owner.uuid,element:i.element,dice:i.number,subTags};
 const def={seconds:Number(expression(i,seconds)),changes,statuses,expiry,label:i.caption};
 const add=(...s)=>changes.push(s),midi=k=>add("mode",k);
 for(const raw of tokens.split(",")){
   const [key,x,y]=raw.split(":"),arg=x==="element"?i.element:x;
   const val=x&&expression(i,arg),num=Number(val);
   subTags.push(key);
   if(conditions.has(key))statuses.push(key);
   else if(Object.hasOwn(expiration,key))expiry.push(...expiration[key]);
   else if(Object.hasOwn(aliases,key))add(aliases[key],val);
   else switch(key){
    case "repeat":def.repeat=arg;break;
    case "repeatDamage":def.damageSave=arg;break;
    case "checkpen":add("penalty","ability.check.all");break;
    case "allpen":add("penalty","all");break;
    case "halfspeed":add("speedFactor",0.5);break;
    case "savedex":case "savestr":case "savewis":add("saveAdvantage",key.slice(4));break;
    case "concentrationPenalty":add("penalty","concentration");break;
    case "defence":add("defence");break;
    case "night":for(const type of types)if(!["radiant","psychic"].includes(type))add("trait","dr",type);break;
    case "diswis":add("penalty","ability.save.wis");break;
    case "regen":extra.regen=num;break;
    case "mentaldie":case "avenger":extra.bardDie=i.stats.J;break;
    case "maximize":extra.maxTypes=arg.split("+");break;
    case "light":add("light",arg,y);break;
    case "max":add("maximum",arg==="2*X"?2*i.number:num);break;
    case "size":add("field","system.traits.size",[arg,"override"]);break;
    case "sense":extra.sense=arg;break;
    case "dark":case "truesight":add("sense",key==="dark"?"darkvision":key,num);break;
    case "stop":add("cap",0);break;
    case "fly":case "swim":case "climb":add(arg?"speedMin":"speedMatch",key,num);break;
    case "di":case "dr":case "ci":if(arg)add("trait",key,arg);break;
    case "piercing":add("trait","dv","piercing");break;
    case "bear":for(const type of types)if(type!=="psychic")add("trait","dr",type);break;
    case "resistall":case "physical":for(const type of key==="physical"?physical:types)add("trait","dr",type);break;
    case "spellresist":add("trait","dr","spell");break;
    case "skill":add("skill",arg,expression(i,y));break;
    case "save":add("saveBonus",arg,expression(i,y));break;
    case "advskill":midi("advantage.skill."+arg);break;
    case "saveprof":add("field","system.abilities."+arg+".proficient",[1,"upgrade"]);break;
    case "proficiency":add("field","system.skills."+arg+".value",[1,"upgrade"]);break;
    case "saveadv":case "mental":for(const s of key==="mental"?stat.slice(3):stat)add("saveAdvantage",s);break;
    case "curse":subTags.push("curse"+arg);break;
    case "savepen":midi("disadvantage.ability.save.all");break;
    case "checkadv":midi("advantage.ability.check.all");break;
    case "initadv":add("field","system.attributes.init.roll.mode",[1,"upgrade"]);break;
    case "stradv":add("saveAdvantage","str");add("checkAdvantage","str");break;
    case "strpen":add("penalty","ability.save.str");add("penalty","ability.check.str");break;
    case "advcon":case "advwis":case "advcha":add("saveAdvantage",key.slice(3));break;
    case "disadv":add("penalty","attack.all");break;
    case "alladv":midi("advantage.all");break;
    case "nocrit":midi("grants.noCritical.all");break;
    case "autocrit":midi("critical.all");break;
    case "weapon":for(const k of ["mwak","rwak"])add("field","system.bonuses."+k+".attack",[val]);add("weaponDamage",val);break;
    case "rangedextra":add("field","system.bonuses.rwak.damage",[val]);break;
    case "vulnerable":for(const type of types)add("trait","dv",type);break;
    case "walkmin":case "climbmin":add("speedMin",key.slice(0,-3),num);break;
    case "doublefly":add("speedMin","fly",2*Number(i.owner.system.attributes.movement.walk));break;
    case "water":add("respiration","water");break;
    case "advantage":add("attackAdvantage");break;
    case "symbiotic":add("field","system.bonuses.mwak.damage",["1d6[necrotic]"]);break;
   }
 }

 if(!Number.isFinite(def.seconds)||def.seconds<=0)throw Error("Durata non valida");
 return {def,extra};
}
export async function buff(i,duration,raw,self=false){
 if(raw.includes("ac:1d8"))raw=raw.replace("ac:1d8","ac:"+await throwDice(i,"1d8"));
 const {def,extra}=subEffect(i,duration,raw);
 if(i.linkConcentration)def.concentration=true;
 if(i.spec.row){def.suffix="-"+raw.split(/[,:]/)[0];extra.talentRow=i.spec.row;Object.assign(extra,i.effectState??{});}
 return each(self?{...i,targets:[caster(i)]}:i,async t=>{
   const old=values(t.actor.effects).filter(e=>live(e)&&state(e)?.subKey===i.spec.n&&(!i.spec.row||state(e)?.identifier===i.rule.id+def.suffix)&&state(e)?.creator===i.owner.uuid);
   const created=await affect(i,t,def,extra);
   if(created?.length)for(const e of old)if(!created.includes(e))await discard(e);
 });
}
