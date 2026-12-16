// Deliberately explicit. A similar name or a spell description is never
// sufficient to change someone else's actor.
import {features} from "./traits.mjs";
import {summonSpecs} from "./companions.mjs";
import {zones} from "./zone-rules.mjs";
import {registerFormulas} from "./formulas.mjs";
import {library} from "./spell-library.mjs";
import {classDefinitions} from "./class-library.mjs";
import {talent,talentRule} from "./talent-model.mjs";
import {subclass,subRule} from "./subclass-model.mjs";
import {definition} from "./class-model.mjs";
import {engineEdition, indexEdition} from "../editions.mjs";
const byKey = new Map();
export const normalize = s => String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const keyFor = (rules,type,id) => rules+":"+type+":"+normalize(id);
function add(ids, properties, editions=[2014,2024], type="spell") {
  for (const id of ids.split(" ")) for (const edition of editions) {
    const key=keyFor(edition,type,id);
    if (byKey.has(key)) throw Error("Duplicate mechanic "+key);
    indexEdition(type,id,edition);
    byKey.set(key, Object.freeze({id,edition,type,group:"targets",...properties}));
  }
}
const buff = (seconds, changes, extra={})=>({seconds,changes,...extra});
const save = (status,seconds,ability,extra={})=>({group:"failedSaves",statuses:status?[status]:[],seconds,repeat:ability,...extra});
const self = {group:"self"};
const focus = {concentration:true};
const flight = ["speedMin","fly",60];
const swift = ["speed",10];
const resist = damage=>["trait","dr",damage];
const ac = x=>["ac",x];
const dexterity = ["saveAdvantage","dex"];
const untouchable = ["defence"];
add("aid",{aid:true});
add("longstrider",buff(3600,[swift]));
add("darkvision",buff(28800,[["sense","darkvision",60]]),[2014]);
add("darkvision",buff(28800,[["sense","darkvision",150]]),[2024]);
add("mage-armor",buff(28800,[["armor","mage"]]));
add("barkskin",buff(3600,[["floor",16]],focus),[2014]);
add("barkskin",buff(3600,[["floor",17]]),[2024]);
add("shield-of-faith",buff(600,[ac(2)],focus));
add("haste",buff(60,[["speedFactor",2],ac(2),dexterity],{...focus,after:"lethargy"}));
add("slow",{...save(null,60,"wis",focus),changes:[["speedFactor",0.5],ac(-2),["saveBonus","dex",-2]]});
add("fly",buff(600,[flight],focus));
add("greater-invisibility",buff(60,[],{statuses:["invisible"],...focus}));
add("invisibility",buff(3600,[],{statuses:["invisible"],...focus,expiry:["1Attack","1Spell"]}));
add("blur",buff(60,[untouchable],{...focus,...self}));
add("spider-climb",buff(3600,[["speedMatch","climb"]],focus));
add("mind-blank",buff(86400,[["trait","di","psychic"],["trait","ci","charmed"]]));
add("intellect-fortress",buff(3600,[resist("psychic"),...["int","wis","cha"].map(a=>["saveAdvantage",a])],focus),[2014]);
add("protection-from-energy",buff(3600,[],{...focus,choice:["acid","cold","fire","lightning","thunder"]}));

add("bless",buff(60,[["attacks","1d4"],["allSaves","1d4"]],focus));
add("bane",{...save(null,60,null,focus),changes:[["attacks","-1d4"],["allSaves","-1d4"]]});
add("divine-favor",buff(60,[["weaponDamage","1d4[radiant]"]],{...self,...focus}),[2014]);
add("divine-favor",buff(60,[["weaponDamage","1d4[radiant]"]],self),[2024]);
add("resistance",buff(60,[["allSaves","1d4"]],{...focus,expiry:["isSave"]}),[2014]);
add("guidance",buff(60,[["allChecks","1d4"]],{...focus,expiry:["isCheck","isSkill"]}),[2014]);
add("true-seeing",buff(3600,[["sense","truesight",120]]));
add("shield",buff(6,[ac(5)],{...self,expiry:["turnStartSource"]}));
add("earthbind",{...save(null,60,null,focus),changes:[["speedSet","fly",0]]},[2014]);
add("ray-of-frost",buff(6,[["speed",-10]],{group:"hitTargets",expiry:["turnStartSource"]}));
add("hold-person hold-monster",save("paralyzed",60,"wis",focus));
add("hideous-laughter tashas-hideous-laughter",{...save("incapacitated",60,"wis",focus),prone:true,damageSave:"wis",damageAdvantage:true});
add("cause-fear",save("frightened",60,"wis",focus),[2014]);
add("charm-person charm-monster",save("charmed",3600));
add("dominate-person",save("charmed",60,null,{...focus,damageSave:"wis",durations:{6:600,7:3600,8:28800}}));
add("dominate-beast",save("charmed",60,null,{...focus,damageSave:"wis",durations:{5:600,6:3600,7:28800}}));
add("dominate-monster",save("charmed",3600,null,{...focus,damageSave:"wis",durations:{9:28800}}));
add("entangle",save("restrained",60,null,focus));
add("hypnotic-pattern",{...save("charmed",60,null,focus),expiry:["isDamaged"],statuses:["charmed","incapacitated"],changes:[["speedFactor",0]]});
add("blindness-deafness blindness-or-deafness",{...save(null,60,"con"),choice:["blinded","deafened"]});
add("color-spray",save("blinded",6,null,{expiry:["turnEndSource"]}),[2024]);
add("dodge",buff(6,[dexterity,untouchable],{...self,expiry:["turnStartSource"]}),[2014,2024],"feat");
add("reckless-attack",buff(6,[["grantAdvantage"],["strengthAttack"]],{...self,expiry:["turnStartSource"]}),[2014,2024],"feat");
add("patient-defense",buff(6,[dexterity,untouchable],{...self,expiry:["turnStartSource"]}),[2014],"feat");
add("heroism",buff(60,[["trait","ci","frightened"]],{...focus,heroism:true}));
add("beacon-of-hope",buff(60,[["saveAdvantage","wis"],["deathSave"]],{...focus,beacon:true}));
add("pass-without-trace",buff(3600,[["skill","ste",10]],focus));
add("chill-touch",buff(6,[["trait","di","healing"]],{group:"hitTargets",expiry:["turnStartSource"]}));
add("ray-of-sickness",save("poisoned",6,null,{expiry:["turnEndSource"]}),[2014]);
add("ray-of-sickness",buff(6,[],{statuses:["poisoned"],group:"hitTargets",expiry:["turnEndSource"]}),[2024]);
add("animal-friendship",save("charmed",86400));
add("crown-of-madness",save("charmed",60,"wis",focus));
add("fear",save("frightened",60,null,focus));
add("modify-memory",{...save("charmed",60,null,focus),statuses:["charmed","incapacitated"],expiry:["isDamaged"]});
add("compulsion",save("charmed",60,"wis",focus),[2024]);
add("wrathful-smite",save("frightened",60,"wis"),[2024]);
add("banishment",save("incapacitated",60,null,focus),[2024]);
add("phantasmal-killer",save("frightened",60,"wis",focus),[2014]);
const energies=["acid","cold","fire","force","lightning","necrotic","poison","psychic","radiant","thunder"];
const allDamage=energies.concat("bludgeoning","piercing","slashing");
add("feign-death",buff(3600,[["speedFactor",0],...allDamage.filter(d=>d!=="psychic").map(resist)],{statuses:["blinded","incapacitated"]}));

// Consumables apply to the selected recipients. When drinking without a
// target use the consuming actor. Consumption is always left to D&D5e.
const potion=(id,rule,editions)=>add("potion-of-"+id,{...rule,potion:true},editions,"consumable");
for(const type of energies)potion(type+"-resistance",buff(3600,[resist(type)]));
for(const [giant,score] of Object.entries({hill:21,stone:23,frost:23,fire:25,cloud:27,storm:29}))
  potion(giant+"-giant-strength",buff(3600,[["strength",score]]));
for(const [id,number,bonus] of [["healing",2,2],["greater-healing",4,4],["superior-healing",8,8],["supreme-healing",10,20]])
  potion(id,{formula:{base:1,number,faces:4,bonus,damage:"healing"}});
potion("invulnerability",buff(60,allDamage.map(resist)));
potion("climbing",buff(3600,[["speedMatch","climb"]]));
potion("flying",buff(3600,[["speedMatch","fly"],["hover"]]));
potion("speed",buff(60,[["speedFactor",2],ac(2),dexterity],{after:"lethargy"}),[2014]);
potion("speed",buff(60,[["speedFactor",2],ac(2),dexterity]),[2024]);
potion("invisibility",buff(3600,[],{statuses:["invisible"],expiry:["1Attack","1Spell"]}));
potion("greater-invisibility",buff(3600,[],{statuses:["invisible"]}),[2024]);
for(const [id,operation] of [["lesser-restoration","lesser"],["protection-from-poison","poison"],["power-word-heal","powerHeal"],
 ["dispel-magic","dispel"],["enhance-ability","focus"],["absorb-elements","element"]])
  add(id,{operation,...(operation==="element"?self:{})},[2014]);
for(const [id,operation] of [["second-wind","secondWind"],["wholeness-of-body","wholeness"],["fighting-spirit","samurai"],
 ["mantle-of-inspiration","mantle"],["action-surge","surge"],["quickened-healing","burst"]])
  add(id,{operation,...(operation==="mantle"?{}:self)},[2014],"feat");
add("steady-aim",buff(6,[["attackAdvantage"]],{...self,expiry:["1Attack","turnEnd"]}),[2014],"feat");
add("channel-divinity-sacred-weapon",buff(60,[["light",20,40]],self),[2014],"feat");
add("bestow-curse",save(null,60,null,{...focus,choice:["str","dex","con","int","wis","cha"],curse:true,durations:{4:600,5:28800,7:86400}}),[2014]);
add("faerie-fire",save(null,60,null,{changes:[["grantAdvantage"],["light",0,10]],...focus}),[2014]);
add("motivational-speech",buff(3600,[["saveAdvantage","wis"]]),[2014]);
add("polymorph true-polymorph",{scene:"form"},[2014]);
for(const id of Object.keys(summonSpecs))add(id,{scene:"summon",group:"cast"},[2014]);
for(const id of Object.keys(zones))add(id,{scene:"zone",group:"cast"},[2014]);
add("counterspell",{event:"reaction"},[2014]);
for(const id of features)add(id,{event:"trait"},[2014],"feat");
registerFormulas(add);
for(const feature of classDefinitions)add(feature.id,{feature,group:feature.targets?"targets":"self",event:"class"},[feature.edition],"feat");
for(const [id,spell] of Object.entries(library)){
 add(id,{spell,group:"cast",...(spell.scene?{scene:spell.scene}:{})},[spell.edition]);
}
byKey.set(keyFor(2024,"spell","syluns-viper"),byKey.get(keyFor(2024,"spell","sylunes-viper")));
export function standardRule(item) {
  const system=item?.system;
  if (!system?.identifier) return;
  const edition=engineEdition(item);
  const ft=talent(item);
  if(ft)return talentRule(ft);
  const sub=subclass(item);
  if(sub){
    // Existing activity bindings retain their original cost and toggle. A
    // newly generated subclass button owns its own post-choice payment.
    const prior=byKey.get(keyFor(edition,item.type,system.identifier));
    if(prior?.operation&&!item.flags?.["khuzoe-automations"]?.subOrigin&&
       !Array.from(system.activities?.values?.()??[]).some(a=>a.flags?.["khuzoe-automations"]?.subAction===sub.n))return prior;
    return subRule(sub);
  }
  const def=item.type==="feat"?definition(item):null;
  return byKey.get(keyFor(edition,item.type,def?.id??system.identifier));
}
export function standards() {return [...new Set(byKey.values())].map(v=>structuredClone(v));}
