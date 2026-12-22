// A turn or workflow claim belongs to the caller's store. Its key, scope and
// timing belong to these programs. Inputs are ordinary JSON, including the
// active tag names, optional per-tag details and choices keyed by source row.
import {calc,ref} from "./core.mjs";
import {compose} from "./compose.mjs";
import {rules as progression} from "./progression.mjs";
import {passiveEvents} from "./grants.mjs";
import {rules as tagPrograms} from "./effect-tags.mjs";

const i=key=>ref("input."+key);
const facts=(...keys)=>Object.fromEntries(keys.map(key=>[key,i(key)]));
const eq=(a,b)=>calc("eq",a,b),all=(...v)=>calc("and",...v),any=(...v)=>calc("or",...v),not=x=>calc("not",x);
const includes=(set,k)=>calc("includes",set,k),iff=(test,a,b)=>calc("if",test,a,b);
const positive=n=>calc("gt",calc("coalesce",n,0),0);
const has=n=>includes(i("features"),n),some=(...rows)=>any(...rows.map(has));
const tagged=k=>includes(i("tags"),k);
const single=eq(calc("coalesce",i("targetCount"),1),1);
const marked=k=>all(single,calc("fold",calc("coalesce",i("targetEffects"),[]),false,
  any(ref("$memo"),all(eq(ref("$row.creator"),i("owner")),includes(ref("$row.tags"),k)))));
const chosen=(row,key)=>i("choices."+row+"."+key);
const event=(key,on,...steps)=>({id:"effects."+key,on,steps});
const step=(op,args,when,as)=>({op,args,...(when?{when}:{}),...(as?{as}:{})});
const done=value=>step("return",{value});
const guard=test=>step("guard",{test});
const call=(program,input,when,as)=>step("program.run",{program,input},when,as);
const grant=(value,when)=>step("roll.bonus",{value},when);
const min=(value,when)=>step("roll.minimum",{value},when);
const advantage=when=>step("roll.mode",{advantage:true},when);
const disadvantage=when=>step("roll.mode",{disadvantage:true},when);
const convert=(type,when)=>step("roll.convert",{type},when);
const claim=(id,when)=>step("event.claim",{scope:"turn",id},when,id);
const kind=i("kind"),attack=eq(kind,"attack"),damage=eq(kind,"damage"),ability=i("ability");
const weapon=eq(i("item"),"weapon"),spell=eq(i("item"),"spell"),type=i("type");
const healing=eq(type,"healing"),sourceSpell=eq(i("source"),"spell");
const condition=key=>includes(i("conditions"),key);
const concentration=any(eq(kind,"concentration"),i("concentration"));
const cursed=any(...["str","dex","con","int","wis","cha"].map(k=>all(eq(ability,k),tagged("curse"+k))));
const markedByTarget=eq(i("target"),i("details.protect.creator"));
const style=chosen(200,"style"),cleaver=i("details.cleaver.element");
const maxTypes=i("details.maximize.maxTypes");
const shift=iff(tagged("psychicspell"),"psychic",i("details.transpose.element"));
const bonusSpell=(id,when)=>call("progress.damage"+id,{
 class:i("class"),type,int:i("int"),cha:i("cha"),alchemy:tagged("alchemy"),
 wildfire:tagged("wildfire"),focus:chosen(425,"owned"),element:chosen(246,"element")
},when?all(has(id),when):has(id));

export const rules=[
 ...tagPrograms,
 event("roll","effects.roll",
   step("roll.mode",{advantage:false,disadvantage:false},all(not(damage),any(tagged("normal"),
     all(tagged("trance"),includes(["save","check","skill","attack"],kind))))),
   min(10,all(tagged("trance"),includes(["save","check","skill","attack"],kind))),
   claim("bond",all(not(damage),tagged("bond"))),grant("1d4",ref("bond")),
   call("effects.save",facts("kind","tags","source","features","conditions","damageTypes","concentration","concentrating","ability","int"),
     includes(["save","concentration"],kind)),
   call("effects.check",facts("features","tags","details","skill","ability","trained","proficiency","wis"),includes(["check","skill"],kind)),
   guard(any(attack,damage)),
   call("progress.weapon",{
     ability,modifier:i("modifier"),cha:i("cha"),int:i("int"),magical:i("magical"),
     charisma:chosen(159,"matched"),intelligence:has(431),enchanted:chosen(44,"matched"),linked:chosen(1167,"matched")
   },all(weapon,some(159,431,44,1167))),
   call("effects.attack",facts("owner","targetCount","target","targetEffects","targetFeatures","critical","item","features","tags","details","choices","ranged"),attack),
   guard(all(damage,not(eq(type,"temphp")))),
   grant(i("proficiency"),all(not(healing),marked("hexcurse"))),
   call("effects.weapon",facts("features","bow","choices","transformed","owner","targetCount","targetEffects","tags","details","melee","two","weapons"),weapon),
   call("effects.spell",facts("features","class","level","school","type","int","cha","tags","details","choices"),spell)),
 event("save","effects.roll.save",
   disadvantage(all(tagged("corona"),sourceSpell,any(...["fire","radiant"].map(k=>includes(i("damageTypes"),k))))),
   call("progress.save",{features:i("features"),spell:sourceSpell,fear:condition("frightened"),charm:condition("charmed"),
     stun:condition("stunned"),paralysis:condition("paralyzed")},some(329,1045,147,1120,240,717),"resilient"),
   advantage(any(ref("resilient"),all(tagged("brave"),condition("frightened")))),
   grant(2,all(has(122),i("concentrating"))),
   grant(calc("max",1,i("int")),all(concentration,tagged("bladesong"))),
   min(10,all(concentration,tagged("dragonchecks"))),disadvantage(cursed)),
 event("check","effects.roll.check",
   call("progress.skill",{features:i("features"),skill:i("skill")},some(468,600,422),"training"),
   advantage(ref("training.advantage")),min(ref("training.minimum"),ref("training.minimum")),
   step("roll.dice",{number:1,faces:i("details.mentaldie.bardDie")},all(tagged("mentaldie"),
     includes(["int","wis","cha"],ability),i("details.mentaldie.bardDie"))),
   min(10,all(tagged("dragonchecks"),includes(["int","wis"],ability))),
   call("progress.ability",{features:i("features"),ability,trained:i("trained"),proficiency:i("proficiency"),
     wisdom:i("wis"),skill:i("skill")},some(202,595,749))),
 event("attack","effects.roll.attack",
   call("progress.critical",{immune:all(single,includes(i("targetFeatures"),537)),weapon,improved:has(203),
     marked:any(marked("hexcurse"),tagged("crit"))},null,"critical"),
   step("roll.critical",{threshold:iff(eq(ref("critical"),21),ref("critical"),
     calc("min",ref("critical"),calc("coalesce",i("critical"),20)))},ref("critical")),
   advantage(marked("enmity")),
   disadvantage(all(single,tagged("protect"),i("target"),iff(eq(i("details.protect.subKey"),1149),markedByTarget,not(markedByTarget)))),
   call("progress.weaponStyle",{style,attack:true,ranged:i("ranged")},all(weapon,has(200)),"style"),
   grant(ref("style"),ref("style"))),
 event("weapon","effects.roll.weapon",
   call("progress.magic",{features:i("features"),bow:i("bow"),linked:chosen(682,"matched"),transformed:i("transformed"),
     enchanted:chosen(44,"matched")},null,"magic"),
   step("roll.property",{key:"mgc"},ref("magic")),
   claim("prey",marked("prey")),grant("1d6",ref("prey")),
   convert("force",tagged("planar")),
   step("level.read",{class:"ranger"},tagged("planar"),"rank"),
   grant(iff(calc("gte",ref("rank"),11),"2d8","1d8"),tagged("planar")),
   convert("necrotic",tagged("grave")),
   step("roll.dice",{number:1,copyPart:0},all(tagged("grave"),tagged("dread"))),
   call("progress.weaponStyle",{style,damage:true,melee:i("melee"),two:i("two"),weapons:i("weapons")},has(200),"style"),
   grant(ref("style"),ref("style")),
   convert("force",tagged("forceweapon")),convert(cleaver,all(tagged("cleaver"),cleaver))),
 event("spell","effects.roll.spell",
   ...[10,106,425].map(id=>bonusSpell(id)),
   call("progress.spirits",{class:i("class"),limited:has(1208),level:calc("coalesce",i("level"),0)},
     any(all(has(481),tagged("spirits")),has(1208))),
   guard(not(healing)),
   call("progress.evocation",{class:i("class"),school:i("school"),int:i("int")},has(909)),
   ...[156,248].map(id=>bonusSpell(id)),
   step("roll.maximize",{value:true},all(tagged("maximize"),any(includes(maxTypes,type),includes(maxTypes,"all")))),
   convert(shift,shift)),

 // The formatter of the host can read or mutate only the supplied activity,
 // dice and effect instances. Eligibility and expiration are replayable.
 event("activate","activity.prepare",done(iff(all(spell,eq(i("activation"),"action"),
   any(tagged("quicken"),all(tagged("elder"),eq(i("class"),"paladin")))),"bonus",null))),
 event("expire","effect.expiry",done(all(any(spell,i("attack")),any(
   all(spell,any(tagged("transpose"),tagged("psychicspell"),all(tagged("quicken"),eq(i("subKey"),509)),
     all(i("damage"),tagged("maximize")))),all(i("hit"),tagged("planar")))))),
 event("avoidance","damage.avoidance",done(all(tagged("spellavoid"),not(includes(i("statuses"),"incapacitated")),
   any(spell,i("magical"))))),
 event("evasion","damage.evasion",done(any(has(864),tagged("evade")))),
 event("concentration","effects.concentration",
   call("progress.conjuration",{count:calc("length",i("schools")),allConjuration:calc("fold",i("schools"),true,
     all(ref("$memo"),eq(ref("$row"),"con")))},has(333),"protected"),
   done(all(has(333),ref("protected")))),
 event("passives","effects.passives",
   ...Object.entries(passiveEvents).map(([row,tag])=>step("passive.add",{tag},has(+row))),
   done({allowShield:has(1252),levelSource:iff(has(245),245,null)})),
 event("resistance","effects.resistance",
   guard(some(794,795,1264,268)),
   call("progress.bypass",{features:i("features"),weapon,spell,ranger:any(eq(i("class"),"ranger"),eq(i("subclass"),"ranger")),
     immune:i("immune"),ignored:i("ignored")},null,"bypass"),
   call("progress.necrotic",{class:i("class"),spell},has(268),"necrotic"),
   guard(any(all(eq(type,"fire"),ref("bypass.fire")),all(eq(type,"cold"),ref("bypass.cold")),all(eq(type,"necrotic"),ref("necrotic")))),
   step("set",{value:all(eq(type,"fire"),ref("bypass.halve"))},null,"halve"),
   done({ignoreResistance:true,ignoreImmunity:ref("halve"),
     amount:iff(ref("halve"),calc("floor",calc("div",i("amount"),2)),i("amount"))})),

 event("finish","effects.finish",
   guard(spell),
   step("level.read",{class:"ranger"},has(1266),"rank"),
   call("progress.mark",{spell:i("identifier"),level:ref("rank")},has(1266)),
   guard(all(i("level"),i("consumed"))),
   call("progress.abjuration",{school:i("school"),level:i("level")},has(841)),
   call("progress.divination",{school:i("school"),level:i("level")},some(116,1048))),
 event("init","effects.initiative",
   ...[[108,"combatsuperiority"],[599,"fightingspirit"],[558,"arcaneshot"]].map(([row,pool])=>
     call("progress.recover."+pool,{},has(row)))),
 event("start","effects.turn.start",
   call("progress.heroic",{inspired:i("inspired")},has(895)),
   guard(positive(i("hp"))),
   call("progress.survivor",{hp:i("hp"),maximum:i("maximum"),con:i("con")},has(204)),
   step("hp.restore",{type:"healing",amount:i("details.regen.regen")},all(tagged("regen"),positive(i("details.regen.regen"))))),
 event("end","effects.turn.end",
   guard(all(has(728),positive(i("hp")))),
   step("level.read",{class:"paladin"},null,"rank"),
   call("progress.protector",{hp:i("hp"),maximum:i("maximum"),level:ref("rank")})),
 event("rest","effects.rest",call("progress.dread",{available:has(1238)},has(1240))),
 event("reset","effects.rest.choice",
   step("choice.write",{key:"runes",value:[]},i("runes")),
   guard(i("long")),
   ...["portent","overchannel"].map(key=>step("choice.clear",{key},i(key))),
   step("choice.clear",{key:"item"},all(i("item"),eq(i("row"),44))))
];

// A profile can grant a tag to another creature. These are links to the
// consumer of that tag, not a requirement that the recipient own the ability.
export const links={};
function link(names,rows,talents=[]){
 for(const source of [...rows.map(row=>"subclass."+row),...talents.map(row=>"talent."+row)]){
   const ids=links[source]??=[];
   for(const name of names)if(!ids.includes("effects."+name))ids.push("effects."+name);
 }
}
const surges=[400,404,1131,1132,1135];
const expire=[80,118,525,650,760,912,1154,...surges];
link(["roll"],[
  10,15,23,26,27,28,44,69,102,104,105,106,122,147,156,159,160,161,162,163,200,202,203,240,246,248,253,
  254,258,259,260,275,302,306,319,329,391,421,422,425,431,456,457,468,479,481,482,537,546,559,560,565,595,600,
  672,681,682,705,717,749,767,780,781,842,850,851,852,909,1045,1120,1128,1129,1141,1149,1151,1167,1208,1263,
  ...expire
],[11,218,223]);
link(["expire"],[509,...expire],[218,223]);
link(["activate"],[373,509,...surges]);
link(["start"],[204,373,895,...surges]);
link(["end"],[728]);
link(["avoidance"],[1277]);
link(["evasion"],[864],[39,45]);
link(["resistance"],[268,794,795,1264]);
link(["concentration"],[333]);
link(["passives"],Object.keys(passiveEvents));
link(["init"],[108,599,558]);
link(["finish"],[116,841,1048,1266]);
link(["rest"],[1240]);
link(["reset"],[44,118,338,912,1050]);
export const plans=compose([...progression,...rules]);
