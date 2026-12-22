// Decode one published effect token into portable changes. Document fields,
// expiry identifiers and the representation of dice are host conventions.
import {calc,ref} from "./core.mjs";
import {types} from "./recipes-language.mjs";

const i=key=>ref("input."+key),eq=(a,b)=>calc("eq",a,b);
const key=i("key"),arg=i("argument"),number=i("numeric"),value=i("value");
const select=(test,a,b)=>calc("if",test,a,b);
const done=(value,when)=>({op:"return",args:{value},...(when?{when}:{})});
const matches=names=>calc("includes",names.split(" "),key);
const conditions="blinded charmed deafened frightened grappled incapacitated invisible paralyzed petrified poisoned restrained stunned unconscious";
const expiry={
 nextattack:["attack"],nextcheck:["check","skill"],nextsave:["save"],nexttest:["save","check","skill","attack"],
 nexthit:["hit"],damaged:["damaged"],break:["attack","spell"],nextinit:["initiative"]
};
const aliases={checks:"allChecks",saves:"allSaves",weapondamage:"weaponDamage",melee:"meleeDamage",exposed:"grantAdvantage",
 attackadv:"attackAdvantage",deathadv:"deathSave",magicadv:"magicSaves",ac:"ac",speed:"speed",attacks:"attacks",initiative:"initiative",hover:"hover"};
const stat=["str","dex","con","int","wis","cha"];
const traits=(mode,list)=>list.map(type=>["trait",mode,type]);
const changes={
 checkpen:[["penalty","ability.check.all"]],allpen:[["penalty","all"]],halfspeed:[["speedFactor",0.5]],
 concentrationPenalty:[["penalty","concentration"]],defence:[["defence"]],diswis:[["penalty","ability.save.wis"]],
 night:traits("dr",types.filter(t=>!["radiant","psychic"].includes(t))),
 bear:traits("dr",types.filter(t=>t!=="psychic")),resistall:traits("dr",types),
 physical:traits("dr",["bludgeoning","piercing","slashing"]),vulnerable:traits("dv",types),
 spellresist:traits("dr",["spell"]),piercing:traits("dv",["piercing"]),
 light:[["light",arg,i("secondary")]],max:[["maximum",select(eq(arg,"2*X"),calc("mul",2,i("count")),number)]],
 size:[["size",arg,"override"]],dark:[["sense","darkvision",number]],truesight:[["sense","truesight",number]],stop:[["cap",0]],
 skill:[["skill",arg,i("secondaryValue")]],save:[["saveBonus",arg,i("secondaryValue")]],
 advskill:[["skillAdvantage",arg]],saveprof:[["saveProficiency",arg,1]],proficiency:[["skillProficiency",arg,1]],
 saveadv:stat.map(s=>["saveAdvantage",s]),mental:stat.slice(3).map(s=>["saveAdvantage",s]),
 savepen:[["mode","disadvantage.ability.save.all"]],checkadv:[["mode","advantage.ability.check.all"]],
 initadv:[["initiativeMode",1]],stradv:[["saveAdvantage","str"],["checkAdvantage","str"]],
 strpen:[["penalty","ability.save.str"],["penalty","ability.check.str"]],disadv:[["penalty","attack.all"]],
 alladv:[["mode","advantage.all"]],nocrit:[["mode","grants.noCritical.all"]],autocrit:[["mode","critical.all"]],
 weapon:[["meleeWeaponHit",value],["rangedWeaponHit",value],["weaponDamage",value]],
 rangedextra:[["rangedWeaponDamage",value]],walkmin:[["speedMin","walk",number]],climbmin:[["speedMin","climb",number]],
 doublefly:[["speedMin","fly",calc("mul",2,i("walk"))]],water:[["respiration","water"]],
 advantage:[["attackAdvantage"]],symbiotic:[["meleeWeaponDamage","1d6","necrotic"]]
};
for(const name of ["savedex","savestr","savewis","advcon","advwis","advcha"])changes[name]=[["saveAdvantage",name.slice(-3)]];
for(const [name,alias] of Object.entries(aliases))changes[name]=[[alias,value]];
export const rules=[
 {id:"effects.prepare",on:"effect.arguments",steps:[
   done({argument:select(eq(arg,"element"),i("element"),arg),
     roll:select(calc("and",eq(key,"ac"),eq(arg,"1d8"),calc("not",i("rolled"))),"1d8",null)})
 ]},
 {id:"effects.decode",on:"effect.decode",steps:[
   done({status:key},matches(conditions)),
   ...Object.entries(expiry).map(([name,expiry])=>done({expiry},eq(key,name))),
   ...Object.entries(changes).map(([name,changes])=>done({changes},eq(key,name))),
   done({changes:[[select(arg,"speedMin","speedMatch"),key,number]]},matches("fly swim climb")),
   done({changes:[["trait",key,arg]]},calc("and",matches("di dr ci"),arg)),
   done({repeat:arg},eq(key,"repeat")),done({damageSave:arg},eq(key,"repeatDamage")),
   done({extra:{regen:number}},eq(key,"regen")),done({extra:{sense:arg}},eq(key,"sense")),
   done({extra:{bardDie:i("bardDie")}},matches("mentaldie avenger")),
   done({extra:{maxTypes:i("terms")}},eq(key,"maximize")),
   done({marker:[key,arg]},eq(key,"curse")),
   // A passive marker with no immediate changes is still recorded by its name.
   done({})
 ]},
 {id:"effects.replace",on:"effect.replace",steps:[
   done(calc("and",eq(i("creator"),i("previous.creator")),eq(i("row"),i("previous.row")),
     calc("or",calc("not",i("talent")),eq(i("identifier"),i("previous.identifier")))))
 ]}
];
