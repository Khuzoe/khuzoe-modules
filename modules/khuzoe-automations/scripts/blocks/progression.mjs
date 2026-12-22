import {compile,calc,ref} from "./core.mjs";
import {subclassData} from "../engine/subclass-data.mjs";
import {talentData} from "../engine/talent-data.mjs";

const i=key=>ref("input."+key);
const includes=(set,key)=>calc("includes",set,key);
const has=n=>includes(i("features"),n);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>step("guard",{test});
const result=value=>step("return",{value});
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs);
const eq=(a,b)=>calc("eq",a,b);
const above=(a,b=0)=>calc("gt",a,b);
const half=n=>calc("div",n,2);
const wounded=all(above(i("hp")),calc("lte",i("hp"),half(i("maximum"))));
const linksByNumber=new Map();
export const rules=[];
function add(keys,name,on,...steps){
 const id="progress."+name;
 rules.push({id,on,steps});
 for(const key of keys){
   if(!linksByNumber.has(key))linksByNumber.set(key,[]);
   linksByNumber.get(key).push(id);
 }
}
for(const [row,pool] of [[108,"combatsuperiority"],[599,"fightingspirit"],[558,"arcaneshot"]]){
 add([row],"recover."+pool,"combat.start",
   step("resource.inspect",{pool},"info"),
   guard(all(eq(ref("info.count"),1),eq(ref("info.remaining"),0))),
   step("resource.restore",{amount:1,ceiling:1}));
}
add([333],"conjuration","concentration.test",result(all(above(i("count")),i("allConjuration"))));
add([204],"survivor","turn.start",guard(wounded),
 step("set",{value:calc("add",5,i("con"))},"value"),
 step("hp.restore",{amount:ref("value"),type:"healing"},null,above(ref("value"))));
add([728],"protector","turn.end",guard(wounded),
 step("dice.roll",{row:728,number:1,faces:6,bonus:calc("floor",half(i("level")))},"rolled"),
 step("hp.restore",{amount:ref("rolled"),type:"healing"}));
add([895],"heroic","turn.start",guard(calc("not",i("inspired"))),step("inspiration.grant"));
add([1240],"dread","rest.complete",guard(i("available")),step("resource.restore",{row:1238,amount:1}));
add([1266],"mark","spell.finish",guard(eq(i("spell"),"huntersmark")),
 step("dice.roll",{row:1266,number:1,faces:10,bonus:i("level")},"rolled"),
 step("hp.restore",{amount:ref("rolled"),type:"temphp"}));
add([116,1048],"divination","slot.spent",guard(all(eq(i("school"),"div"),above(i("level"),1))),
 step("slot.choose",{minimum:1,maximum:calc("min",5,calc("sub",i("level"),1)),missing:true},"picked"),
 guard(ref("picked")),step("slot.restore",{amount:1}));
add([147,1120,240,717,329,1045],"save","save.prepare",
 result(any(all(any(has(329),has(1045)),i("spell")),all(any(has(147),has(1120)),any(i("fear"),i("charm"))),
   all(has(240),i("fear")),all(has(717),any(i("stun"),i("paralysis"))))));
add([468,600,422],"skill","skill.prepare",
 result({minimum:calc("if",any(all(has(468),includes(["dec","per"],i("skill"))),all(has(600),eq(i("skill"),"ins"))),10,0),
   advantage:all(has(422),eq(i("skill"),"ste"))}));
add([559,102,681,44],"magic","weapon.damage",
 result(any(all(has(559),i("bow")),all(has(681),i("linked")),all(has(102),i("transformed")),i("enchanted"))));
add([203,537],"critical","attack.prepare",
 result(calc("if",i("immune"),21,calc("if",all(i("weapon"),i("improved")),18,calc("if",i("marked"),19,null)))));
add([268],"necrotic","damage.resistance",result(all(i("spell"),eq(i("class"),"cleric"))));
add([909],"evocation","spell.damage",guard(all(eq(i("class"),"wizard"),eq(i("school"),"evo"))),
 step("event.claim",{scope:"workflow",id:909},"first"),step("roll.bonus",{value:i("int")},null,ref("first")));
add([481,1208],"spirits","spell.damage",guard(eq(i("class"),"bard")),
 step("event.claim",{scope:"workflow",id:481},"first"),guard(ref("first")),
 step("event.claim",{scope:"turn",id:"spirits"},"fresh",all(i("limited"),above(i("level")))),
 step("roll.bonus",{value:"1d6"},null,any(calc("not",i("limited")),ref("fresh"))));
// Choice grants apply only to derived fields. Programs consume the recorded
// selections, with no compendium or live actor dependency.
const when=(test,yes,no)=>calc("if",test,yes,no);
const not=x=>calc("not",x);
const row=i("row"),is=n=>eq(row,n),armor=i("armor");
const selected=d=>/(?:^|[>;])(skillpick|expertise|toolpick|language|weapons|affinity|asi)(?:[ ;|]|$)/.test(d.recipe??"");
const subChoices=[44,200,249,822,...subclassData.filter(selected).map(d=>d.n)];
const styleRows=[73,114,115,116,117,118,119,120,121,139,148];
const talentChoices=talentData.filter(selected).map(d=>d.row);
const grants=[503,502,245,1252,862,879];
const passive=(ids,name,on,...steps)=>add(ids.map(n=>"talent."+n),name,on,...steps);
const field=(key,value)=>step("set",{value},key);
add([...grants,44,200,"talent.115","talent.73"],"armor","actor.prepare",
 result({bare:not(any(...["light","medium","heavy"].map(k=>includes(armor,k)))),shield:includes(armor,"shield"),heavy:includes(armor,"heavy")}));
add(subChoices,"subChoices","actor.prepare",
 step("proficiency.floor",{group:"skill",keys:i("skills"),minimum:when(is(269),2,1)},null,i("skills")),
 step("trait.add",{key:"languages",values:i("languages")},null,i("languages")),
 step("proficiency.floor",{group:"tool",keys:i("tools"),minimum:1},null,i("tools")),
 step("trait.add",{key:"dr",values:[i("element")]},null,all(any(is(249),is(822)),i("element"))),
 step("armor.bonus",{amount:1},null,any(all(is(200),eq(i("style"),"defense"),not(i("bare"))),
   all(is(44),i("equipped"),i("equipment"),not(i("magic"))))));
passive(talentChoices,"talentChoices","actor.prepare",
 step("proficiency.floor",{group:"skill",keys:i("skills"),minimum:1},null,i("skills")),
 step("proficiency.floor",{group:"skill",keys:i("expertise"),minimum:2},null,i("expertise")),
 step("trait.add",{key:"languages",values:i("languages")},null,i("languages")),
 step("trait.add",{key:"weaponProf",values:i("weapons")},null,i("weapons")),
 step("proficiency.floor",{group:"tool",keys:i("tools"),minimum:1},null,i("tools")),
 step("trait.add",{key:"dr",values:i("affinities")},null,all(not(is(25)),i("affinities"))),
 step("score.increase",{keys:i("scores"),amount:1},null,all(is(140),i("scores"))));
passive(styleRows,"style","actor.prepare",result({
  class:includes(["archery","defense","dueling","thrown"],i("class")),
  subclass:includes(["archery","defense","dueling"],i("subclass"))}));
passive([73,115,148],"styleGrants","actor.prepare",
 step("trait.toggle",{tag:"defense",enabled:includes(i("styles"),"defense")}),
 step("trait.toggle",{tag:"blind:10",enabled:true},null,includes(i("styles"),"blind")));
passive([224,267],"concentration","concentration.test",result(any(i("always"),all(i("known"),any(i("granted"),i("recorded"))))));
passive([137,267],"used","activity.after",result({
  clear:all(i("spell"),not(i("granted")),i("recorded")),
  reveal:all(is(137),i("invisible"),includes(["action","bonus","reaction"],i("activation")))}));
passive([104],"precision","attack.after",result(all(is(104),i("hit"),not(i("prepaid")))));
passive([71,266,59,267],"rest","rest.complete",result({
  spells:is(71),expertise:all(i("long"),is(266)),card:all(i("long"),is(59)),protected:all(i("long"),is(267))}));
const castRows=talentData.filter(d=>/\b(freecast|markSlot|ritual|playCard|reactspell|genie|mistEscape)\b/.test(d.recipe??"")).map(d=>d.row);
const countedRows=talentData.filter(d=>/\b(sunlight|lastStand|infuse)\b/.test(d.recipe??"")).map(d=>d.row);
passive([...new Set([...castRows,...countedRows,71])],"charge","rest.balance",
 result(when(all(above(i("spent")),any(i("long"),eq(i("period"),"sr"))),0,null)));
const marked=eq(i("kind"),"markSlot");
passive(castRows,"spellSources","talent.spells",result({
  names:when(marked,i("expanded"),calc("coalesce",i("chosen"),i("defaults"))),
  columns:when(marked,["spells","expanded"],[]),
  expired:all(eq(i("kind"),"playCard"),not(eq(i("until"),null)),calc("lte",i("until"),i("now")))
}));
passive([98,134],"start","combat.start",
 ...[98,134].map(key=>step("resource.restore",{row:key,amount:1},null,has(key))));
passive([227],"daylight","turn.start",
 field("expired",any(not(i("enabled")),...["incapacitated","dead","stunned","paralyzed","unconscious","petrified"].map(s=>includes(i("statuses"),s)))),
 step("effect.remove",{},null,ref("expired")),guard(not(ref("expired"))),
 step("hp.restore",{type:"temphp",amount:10,targets:"party",self:true}));
add([202,595,749],"ability","check.prepare",
 step("roll.bonus",{value:calc("ceil",half(i("proficiency")))},null,all(has(202),includes(["str","dex","con"],i("ability")),not(i("trained")))),
 step("roll.bonus",{value:i("wisdom")},null,all(has(595),eq(i("skill"),"per"))),
 step("roll.bonus",{value:calc("max",1,i("wisdom"))},null,all(has(749),eq(i("ability"),"cha"))));
add([159,431,44,1167],"weapon","weapon.prepare",
 guard(includes(["str","dex"],i("ability"))),
 step("roll.bonus",{value:calc("sub",i("cha"),i("modifier"))},null,i("charisma")),
 step("roll.bonus",{value:calc("sub",i("int"),i("modifier"))},null,all(not(i("charisma")),i("intelligence"),i("magical"),above(i("int"),i("modifier")))),
 step("roll.bonus",{value:1},null,all(i("enchanted"),not(i("magical")))),
 step("roll.bonus",{value:1},null,i("linked")));
add([200],"weaponStyle","weapon.prepare",result(when(any(all(eq(i("style"),"archery"),i("attack"),i("ranged")),
  all(eq(i("style"),"dueling"),i("damage"),i("melee"),not(i("two")),eq(i("weapons"),1))),2,0)));
add([794,795,1264],"bypass","damage.resistance",result({
 fire:any(has(794),all(has(795),i("spell"))),halve:all(has(794),i("immune"),not(i("ignored"))),
 cold:all(has(1264),any(i("weapon"),i("ranger")))}));
add([841],"abjuration","spell.finish",guard(eq(i("school"),"abj")),
 step("resource.restore",{row:841,amount:calc("mul",i("level"),2)}));
const additions=[
 [10,all(i("alchemy"),eq(i("class"),"artificer"),includes(["healing","acid","fire","necrotic","poison"],i("type"))),calc("max",1,i("int"))],
 [106,all(i("wildfire"),eq(i("class"),"druid"),includes(["healing","fire"],i("type"))),"1d8"],
 [425,all(i("focus"),eq(i("class"),"artificer"),not(eq(i("type"),"healing"))),"1d8"],
 [156,includes(["fire","radiant"],i("type")),i("cha")],
 [248,all(not(eq(i("type"),"healing")),eq(i("element"),i("type"))),i("cha")]
];
for(const [key,test,value] of additions)add([key],"damage"+key,"spell.damage",guard(test),
 step("event.claim",{scope:"workflow",id:key},"first"),step("roll.bonus",{value},null,ref("first")));
export const links=Object.fromEntries([...linksByNumber].map(([n,ids])=>[typeof n==="string"?n:"subclass."+n,ids]));
links["subclass.914"]=["trait.sculpt-spells"];
export const plans=compile(rules);
