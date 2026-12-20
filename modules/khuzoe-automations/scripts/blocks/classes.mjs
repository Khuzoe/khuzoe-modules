import {compile, ref, calc} from "./core.mjs";
import {classDefinitions} from "../engine/class-library.mjs";

// The builder runs only when authoring the catalog. Its output is portable
// data, including the breakpoints, costs and branching of every progression.
const x=k=>ref("input."+k),rank=x("rank"),kind=x("kind");
const is=(a,b)=>calc("eq",a,b),all=(...v)=>calc("and",...v),any=(...v)=>calc("or",...v);
const not=v=>calc("not",v),has=id=>calc("includes",x("features"),id);
const pick=(test,a,b)=>calc("if",test,a,b);
const add=(...n)=>calc("add",...n),mul=(a,b)=>calc("mul",a,b),positive=n=>calc("gt",n,0);
const at=(n,level=rank)=>calc("gte",level,n);
const scale=(base,n,levels,level=rank)=>add(base,...levels.map(k=>pick(at(k,level),n,0)));
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const set=(as,value)=>step("set",{value},as);
const guard=test=>step("guard",{test});
const result=value=>step("return",{value});
const rule=(id,on,...steps)=>({id:"class."+id,on,steps});
const value=(id,on,v)=>rule(id,on,result(v));
const style=name=>is(x("style"),name);
const heavy=x("heavy"),free=x("unarmored"),melee=x("melee");
const monk=pick(at(2),scale(10,5,[6,10,14,18]),0);
const martial=scale(pick(x("modern"),6,4),2,[5,11,17]);
const spark=scale(1,1,[7,13,18]);
const effect=(id,description)=>rule(id,"feature.use",step("effect.add",description));
const resistance=["acid","bludgeoning","cold","fire","lightning","necrotic","piercing","poison","psychic","radiant","slashing","thunder"]
  .map(type=>["trait","dr",type]);
const save=(ability,dc)=>step("save.roll",{ability,dc},"passed");
const failed=[guard(is(ref("passed"),false))];
const cunning=(key,ability,statuses,seconds,expiry=[],repeat=null)=>rule("cunning."+key,"target.resolve",
  save(ability,x("dc")),...failed,
  step("effect.add",{id:"cunning-"+key,label:x("label"),seconds,statuses,expiry,...(repeat?{repeat}:{})}));
const extra=(id,pool,count,when=null)=>step("resource.recover",{pool,count,feature:id},null,when??has(id));
const progression="level.compute";
export const sorceryCost=Object.freeze([0,2,3,5,6,7]);
const capacity=calc("lt",x("value"),x("max"));
const option=(label,cost,delta,test,extra={})=>step("choice.add",{label,cost,delta,...extra},null,test);
const feature=x("feature"),source=id=>is(feature,id),op=name=>is(kind,name);
const passiveId=s=>"passive."+s.edition+"."+s.id;
const passiveRules=classDefinitions.filter(s=>s.changes?.length).map(s=>rule(passiveId(s),"sheet.configure",
  ...s.changes.map(([property,...values])=>step("modifier.add",{property,values}))));
const freeSpells=["signature-spells","spell-mastery","primal-awareness","spell-storing-item","faithful-steed","paladins-smite","contact-patron"];
const awareness=["speakwithanimals","beastsense","speakwithplants","locatecreature","communewithnature"];
const steps=calc("includes",["dash","disengage"],x("action"));
const denial=all(op("slowFall"),positive(rank));
export const rules=[
  ...passiveRules,
  value("monkPool","resource.prepare",{points:rank,source:"monk",recovery:"sr"}),
  value("grants","spell.configure",{
    stored:op("store"),allowFeatures:not(any(calc("includes",freeSpells,feature),x("arcanum"),op("always"),source("magical-secrets"))),
    free:any(calc("includes",freeSpells,feature),x("arcanum")),
    levels:pick(source("signature-spells"),[3],pick(any(source("spell-mastery"),op("store")),[1,2],
      pick(x("arcanum"),pick(x("tier"),[x("tier")],[6,7,8,9]),null))),
    spells:calc("coalesce",x("spells"),pick(op("awareness"),awareness,null)),
    maximum:pick(op("store"),mul(2,calc("max",1,x("intelligence"))),pick(source("spell-mastery"),null,1)),
    recovery:pick(source("signature-spells"),"sr","lr"),
    always:calc("includes",["magical-secrets","signature-spells","primal-awareness"],feature),
    class:pick(source("magical-secrets"),"bard",null)}),
  value("preparation","spell.configure",{excluded:[2],cantrip:calc("includes",["cantrip-versatility","cantrip-formulas"],feature),
    prepared:1,unprepared:0}),
  value("equipment","item.configure",{
    types:pick(op("createTool"),["tool","loot","consumable"],pick(any(op("infuse"),op("recharge")),
      ["weapon","equipment","tool","loot","consumable"],["weapon"])),
    bonuses:[1,2,3],enhance:["equipment","weapon"],masteries:["cleave","graze","nick","push","sap","slow","topple","vex"],
    cost:1,charges:1,allowEmpty:op("createTool")}),
  value("metaCost","spell.configure",{
    free:all(has("arcane-apotheosis"),x("turn"),not(x("used")),x("innate")),
    cost:pick(op("twin"),x("twin"),pick(op("heighten"),3,pick(any(op("quick"),op("seeking")),2,1))),
    next:calc("includes",["transmute","extend","quick","careful","distant","subtle","twin"],kind)}),
  value("choiceBonus","actor.prepare",{
    ability:pick(op("ability"),1,0),save:pick(op("sharp"),1,0),
    skill:pick(op("proficiency"),1,pick(any(op("expertise"),op("deft")),2,0))}),
  value("dexterity","attack.prepare",pick(all(x("martial"),any(has("martial-arts"),has("dexterous-attacks")),
    is(x("ability"),"str")),calc("max",0,calc("sub",x("dex"),x("str"))),0)),
  value("shapeCost","resource.prepare",not(all(source("wildshape"),has("archdruid")))),
  value("help","feature.use",{count:scale(0,1,[11,18]),sides:6,seconds:6,
    bonus:pick(op("attack"),"attacks","allChecks"),expiry:[pick(op("attack"),"1Attack","isCheck"),"turnStartSource"]}),
  value("companion","summon.prepare",{profile:"find-familiar",seconds:mul(rank,1800)}),
  value("inspiration","effect.prepare",{seconds:600,die:calc("coalesce",x("die"),scale(6,2,[5,10,15]))}),
  rule("magicInspiration","feature.use",
    guard(calc("includes",[6,8,10,12],x("die"))),
    step("healing.grant",{count:1,sides:x("die")},null,op("healing")),
    step("damage.roll",{count:1,sides:x("die")},null,op("damage"))),
  rule("cleanSpell","effect.remove",
    guard(positive(calc("length",x("options")))),
    step("choice.pick",{options:x("options")},"selected"),guard(calc("includes",x("options"),ref("selected"))),
    step("state.current",{id:ref("selected")},"current"),guard(ref("current")),
    step("resource.spend",{},"paid"),guard(ref("paid")),
    step("effect.remove",{id:ref("selected")}),result(true)),
  rule("retrain","choice.replace",
    guard(positive(calc("length",x("options")))),
    step("choice.pick",{options:x("options"),prompt:"Sostituisci una scelta Khuzoe"},"selected"),
    guard(calc("includes",x("options"),ref("selected"))),
    step("state.current",{id:ref("selected")},"current"),guard(ref("current")),
    result(ref("selected"))),
  value("step","movement.prepare",{
    skill:pick(is(x("action"),"hide"),"ste",null),seconds:6,expiry:["turnEnd"],
    changes:pick(is(x("action"),"dash"),[["speedFactor",2]],[]),
    jump:pick(all(op("step"),steps),2,1)}),
  rule("retry","roll.retry",
    guard(calc("includes",["str","dex","con","int","wis","cha"],x("ability"))),
    step("ability.roll",{kind:pick(op("guidance"),"check","save"),ability:x("ability")},"rolled"),
    guard(ref("rolled")),step("resource.spend")),
  rule("reduce","damage.report",
    step("dice.roll",{formula:"1d10",bonus:add(rank,x("dex"))},"rolled",not(denial)),
    set("total",pick(denial,mul(5,rank),ref("rolled"))),
    result({reduction:ref("total"),remaining:calc("max",0,calc("sub",x("damage"),ref("total"))),
      heal:calc("min",x("damage"),ref("total")),
      counter:all(not(denial),positive(x("damage")),calc("lte",x("damage"),ref("total")),x("targeted"))})),
  rule("focusAim","attack.adjust",
    step("choice.pick",{options:[1,2,3],prompt:"Punti da spendere"},"cost"),
    guard(calc("includes",[1,2,3],ref("cost"))),
    step("resource.spend",{pool:"ki",amount:ref("cost")},"paid"),guard(ref("paid")),result(mul(2,ref("cost")))),
  rule("mind","check.adjust",step("dice.roll",{formula:"1d10"},"die"),
    step("choice.confirm",{bonus:ref("die")},"ok"),guard(ref("ok")),step("resource.spend")),
  rule("luck","roll.adjust",step("choice.pick",{prompt:"Correzione",options:["L’attacco colpisce","Prova con 20 sul dado"]},"mode"),
    guard(ref("mode")),step("resource.spend",{},"paid"),guard(ref("paid")),result(ref("mode"))),
  value("tactical","attack.resolve",{
    count:pick(x("brutal"),pick(at(17),2,1),0),sides:10,seconds:6,
    change:pick(op("slow"),["speed",pick(x("brutal"),-15,-10)],pick(op("stagger"),["penalty","ability.save.all"],
      pick(op("sap"),["penalty","attack.all"],["grantHit","1d10"]))),
    expires:pick(op("slow"),"turnStartSource",pick(op("stagger"),"isSave",pick(op("sap"),"1Attack","isAttacked")))}),
  value("sear","damage.prepare",{enabled:all(x("modern"),not(x("abjure")),has("sear-undead")),
    count:calc("max",1,x("wisdom")),sides:8,type:"radiant"}),
  value("strikeDice","damage.prepare",{count:pick(op("coordinated"),2,0),sides:pick(op("coordinated"),6,0),
    bonus:pick(op("slayer"),x("wisdom"),null)}),
  rule("skill","skill.roll",step("skill.roll",{skill:pick(op("vanish"),"ste",x("skill")),advantage:op("favoredChoice")})),
  rule("advance","movement.use",step("token.relocate",{selfMove:true})),
  value("martial",progression,martial),
  value("bard",progression,scale(6,2,[5,10,15])),
  value("monkSpeed",progression,monk),
  value("spark",progression,spark),
  value("song",progression,calc("coalesce",x("die"),scale(6,2,[9,13,17]))),
  value("channel",progression,pick(is(x("class"),"cleric"),scale(1,1,[6,18]),1)),
  value("destroyUndead",progression,calc("coalesce",x("fixed"),pick(at(8),scale(1,1,[11,14,17]),.5))),
  value("brutal",progression,calc("coalesce",x("fixed"),scale(1,1,[13,17]))),
  rule("armor","actor.prepare",
    set("roving",all(not(heavy),any(has("roving"),has("roving-2014")))),
    set("feet",add(pick(all(has("fast-movement"),not(heavy)),10,0),
      pick(all(free,has("unarmored-movement")),monk,0),pick(ref("roving"),pick(has("roving"),10,5),0))),
    result({calc:pick(x("armored"),null,pick(is(x("defense"),"barbarian"),"unarmoredBarb",
        pick(all(free,is(x("defense"),"monk")),"unarmoredMonk",null))),
      armorBonus:pick(all(style("defense"),x("armored")),1,0),
      speed:mul(ref("feet"),pick(x("metric"),.3,1)),modes:pick(ref("roving"),["climb","swim"],[])})),
  rule("training","actor.prepare",
    step("proficiency.grant",{kind:"weapon",key:"mar"},null,any(has("protector"),has("warden"))),
    step("proficiency.grant",{kind:"armor",key:pick(has("protector"),"hvy","med")},null,any(has("protector"),has("warden"))),
    step("proficiency.upgrade",{kind:"tool",from:1,to:2},null,has("tool-expertise")),
    set("bonus",calc("max",1,calc("floor",calc("div",calc("sub",x("wisdom"),10),2)))),
    ...[["arc",any(has("magician"),has("thaumaturge"))],["nat",has("magician")],["rel",has("thaumaturge")]]
      .map(([key,test])=>step("skill.bonus",{key,value:ref("bonus")},null,test)),
    ...["indomitable","second-wind"].map(id=>step("resource.upgrade",{id,from:1,to:2},null,has(id+"-improvement")))),
  value("save","save.prepare",{
    advantage:any(all(is(x("ability"),"dex"),has("danger-sense"),x("aware")),
      all(has("lands-stride"),calc("includes",["entangle","plantgrowth","ensnaringstrike","wrathofnature","graspingvine"],x("source"))),
      all(x("countercharm"),x("fearOrCharm"))),
    bonus:pick(has("soul-of-artifice"),x("attuned"),0)}),
  value("might","check.prepare",pick(all(has("indomitable-might"),is(x("ability"),"str"),positive(x("strength"))),
    calc("max",x("minimum"),calc("sub",x("strength"),x("bonus"))),null)),
  value("evasion","save.resolve",all(x("half"),any(all(x("dex"),x("evasion")),x("avoidance")))),
  value("concentration","damage.before",any(x("protected"),has("focused-casting"),all(has("relentless-hunter"),x("mark")))),
  rule("attack","attack.prepare",
    step("roll.add",{value:2},null,all(x("weapon"),style("archery"),x("ranged"))),
    step("roll.add",{value:2},null,all(x("weapon"),is(x("role"),"attacker"))),
    step("roll.advantage",{value:true},null,any(all(x("sorcery"),x("innate")),
      all(has("precise-hunter"),x("marked")),all(has("studied-attacks"),x("studied")))),
    step("roll.advantage",{value:false},null,x("elusive"))),
  rule("weapon","damage.prepare",
    step("damage.addDice",{count:1,sides:8,type:"radiant",magical:true,critical:true},null,
      all(melee,any(has("radiant-strikes"),all(has("improved-divine-smite"),not(x("unarmed")),not(x("embedded")))))),
    step("roll.add",{value:2},null,any(all(melee,style("dueling"),not(x("twoHanded")),is(x("weapons"),1)),
      all(not(melee),style("thrown"),x("thrown")))),
    step("damage.property",{property:"mgc"},null,all(x("unarmed"),has("ki-empowered-strikes")))),
  rule("spell","damage.prepare",
    set("cantrip",pick(all(not(x("healing")),x("cantrip")),
      pick(all(calc("includes",["cleric","druid"],x("class")),has("potent-spellcasting")),x("wisdom"),
        pick(x("potentSidekick"),x("modifier"),0)),0)),
    result({bonus:add(ref("cantrip"),pick(x("empowered"),x("modifier"),0)),
      type:pick(all(not(x("healing")),calc("includes",["acid","cold","fire","lightning","poison","thunder"],x("type"))),x("transmute"),null)})),
  value("metamagic","spell.prepare",{
    dc:pick(all(x("sorcery"),x("innate")),1,0),
    activation:pick(all(x("quick"),is(x("activation"),"action")),"bonus",null),
    duration:pick(all(x("extend"),positive(x("duration")),calc("includes",["minute","hour"],x("units"))),
      calc("min",pick(is(x("units"),"hour"),24,1440),mul(2,x("duration"))),null),
    range:pick(all(x("distant"),positive(x("range"))),mul(2,x("range")),null)}),
  rule("initiative","combat.start",
    ...[["perfect-self","ki",4],["perfect-focus","ki",4],["superior-inspiration","bardic",1]].map(([feature,pool,count])=>
      step("resource.recover",{pool,count,feature,limit:count,empty:feature!=="perfect-focus"},null,has(feature)))),
  rule("shortRest","rest.complete",
    guard(not(x("long"))),
    extra("sorcerous-restoration","sorcery",4),extra("font-of-inspiration","bardic",null),extra("advanced-artifice","flash",1),
    step("exhaustion.add",{levels:-1},null,all(has("tireless"),positive(x("exhaustion"))))),
  value("pact","slot.restore",calc("min",calc("sub",x("max"),x("value")),
    pick(is(x("feature"),"magical-cunning"),calc("ceil",calc("div",x("max"),2)),x("max")))),
  rule("exchange","slot.choose",
    set("cost",pick(x("nativeCost"),0,1)),
    option("restore",ref("cost"),1,all(is(kind,"harness"),not(x("pact")),capacity,
      calc("lte",rank,calc("ceil",calc("div",x("proficiency"),2))),at(ref("cost"),x("points")))),
    option("toShape",-1,-1,all(is(kind,"resurgence"),is(x("points"),0),positive(x("value")))),
    option("fromShape",1,1,all(is(kind,"resurgence"),is(x("key"),"spell1"),capacity,
      positive(x("points")),not(x("used"))),{limited:true}),
    option("toPoints",mul(-1,rank),-1,all(is(kind,"convert"),positive(x("value")),at(rank,x("spent")))),
    ...sorceryCost.map((cost,tier)=>option("fromPoints",cost,1,
      all(is(kind,"convert"),not(x("pact")),is(rank,tier),at(cost,x("points"))),{temporary:true})).slice(1)),
  value("strike","damage.prepare",pick(any(at(14),has(pick(x("primal"),"improved-elemental-fury","improved-blessed-strikes"))),2,1)),
  value("flurry","attack.count",pick(has("heightened-focus"),3,2)),
  value("cunningLimit","choice.prepare",pick(all(not(x("fixed")),any(has("improved-cunning-strike"),at(11))),2,1)),
  rule("stun","target.resolve",save("con",x("dc")),...failed,
    step("effect.add",{statuses:["stunned"],seconds:6,expiry:["turnEndSource"]})),
  cunning("poison","con",["poisoned"],60,[],"con"),
  cunning("daze","con",[],6,["turnEnd"]),
  cunning("knock-out","con",["unconscious"],60,["isDamaged"],"con"),
  cunning("obscure","dex",["blinded"],6,["turnEnd"]),
  rule("cunning.trip","target.resolve",save("dex",x("dc")),...failed,step("condition.apply",{status:"prone"})),
  rule("cunning.withdraw","target.resolve",step("token.relocate",{selfMove:true})),
  rule("intervention","feature.use",
    set("automatic",any(x("greater"),at(20),has("divine-intervention-improvement"))),
    step("dice.roll",{formula:"1d100"},"roll",not(ref("automatic"))),
    set("success",any(ref("automatic"),calc("lte",ref("roll"),rank))),
    step("dice.roll",{formula:"2d4"},"delay",x("greater")),
    result({success:ref("success"),rests:pick(x("greater"),ref("delay"),pick(ref("success"),7,1))})),
  value("sense","feature.use",{
    seconds:pick(x("extended"),mul(60,rank),6),
    kinds:pick(x("extended"),["celestial","fiend","undead","aberration","dragon","elemental","fey"],["celestial","fiend","undead"])}),
  value("cleanse","target.choose",pick(is(kind,"restoring"),["blinded","charmed","deafened","frightened","paralyzed","stunned"],
    pick(is(kind,"selfRestore"),["charmed","frightened","poisoned"],["charmed","frightened"]))),
  effect("innate",{id:"innate-sorcery",seconds:60,extraState:{classKind:"innate"}}),
  effect("favored",{seconds:60,extraState:{classKind:"favored",die:scale(4,2,[6,14])}}),
  effect("countercharm",{seconds:6,expiry:["turnEndSource"],extraState:{classKind:"countercharm"}}),
  effect("empty",{seconds:60,statuses:["invisible"],changes:resistance}),
  effect("superior",{seconds:60,changes:resistance}),
  effect("veil",{seconds:6,statuses:["invisible"],expiry:["turnStartSource"]}),
  effect("hide",{seconds:86400,changes:[["skill","ste",10]],extraState:{classKind:"hide"},expiry:["1Attack"]}),
  effect("tinker",{seconds:86400,label:kind,changes:pick(is(kind,"light"),[["light",5,10]],[])}),
  effect("genius",{seconds:60,changes:[[pick(is(kind,"save"),"allSaves","allChecks"),x("modifier")]],
    expiry:[pick(is(kind,"save"),"isSave","isCheck")]}),
  rule("relentless","feature.use",
    save("con",x("dc")),guard(calc("ne",ref("passed"),null)),
    step("counter.set",{key:"relentlessDC",value:add(x("dc"),5)}),
    step("hp.current",{},"hp",ref("passed")),
    step("healing.grant",{amount:1},null,all(ref("passed"),is(ref("hp"),0)))),
  value("turn","target.resolve",{
    seconds:60,expiry:["isDamaged"],statuses:pick(all(not(x("abjure")),x("modern")),["frightened","incapacitated"],["frightened"]),
    label:pick(x("abjure"),"Abiurato","Scacciato")})
];
// Bind the actual sheet, menu and event subscription to the original source
// key. No dispatch by translated name. All expressions are serialized.
export const profileKey=s=>"class.profile."+s.edition+"."+s.id;
const upfront=new Set(["abjure","turn","stun","inspire","divineSense","tireless","innate","incarnate","favored","empty","superior","veil","metabolism"]);
const selectAlias=new Set(["order","strikeChoice","deft"]);
const spellRoles=["transmute","extend","quick","careful","distant","subtle","twin"];
function profile(s){
 const op=s.op??(s.id==="soul-of-artifice"?"infusionRestore":s.id==="unarmored-defense"?"classIdentity":null);
 const active=op==="classIdentity"?not(x("class")):!!op;
 const shared=op==="inspire"?"bardic":op==="convert"&&s.uses?"sorcery":null;
 let uses=s.uses??null;
 if(s.id==="channel-divinity")uses=[pick(is(x("class"),"cleric"),scale(1,1,[6,18]),1),"sr"];
 if(s.id==="indomitable")uses=pick(is(x("class"),"warrior-sidekick"),[pick(at(18),"2","1"),"lr"],uses);
 if(op==="inspire")uses=["max(1,@abilities.cha.mod)",pick(at(5),"sr","lr")];
 return {id:profileKey(s),on:"sheet.configure",steps:[
   ...(shared?[step("pool.exists",{pool:shared,excludeSource:true},"shared")]:[]),
   result({identity:{edition:s.edition,id:s.id,classes:s.classes},uses:shared?pick(ref("shared"),null,uses):uses,
     action:op,button:pick(active,s.activation??"special",null),personal:!s.targets,
     target:s.targets?"targets":"self",spend:s.spend??null,amount:s.amount??1,
     upfront:upfront.has(op),selectPool:op==="metabolism"?"ki":null,
     choiceMenu:!["favoredChoice","store","grant","deft","strikeChoice"].includes(op),
     alias:selectAlias.has(op),die:s.die??null,spells:s.spells??null,cr:s.cr??null,
     arcanum:s.id.startsWith("mystic-arcanum"),tier:Number(s.id.match(/[0-9]/)?.[0])||null,
     greater:s.id==="greater-divine-intervention",clergy:s.id==="divine-order",
     strike:s.id==="blessed-strikes"?"divine-strike":"primal-strike",
     source:s.id==="wild-companion"?"find-familiar":null})
 ]};
}
export const aliasChoices=new Set(classDefinitions.filter(s=>selectAlias.has(s.op)).map(s=>s.id));
export const poolIds={
 breath:["breathweapon","dragonbreath","breathweapondragonborn"],
 psi:["psionicenergydice","psionicpower","psionicenergydie"],superiority:["combatsuperiority","superioritydice"],arcane:["arcaneshot"],flare:["wardingflare"],indomitable:["indomitable"],ward:["arcaneward"],
 ki:["ki","kipoints","monksfocus","focuspoints"],channel:["channeldivinity"],
 shape:["wildshape","wildshapeuses"],bardic:["bardicinspiration","bardicinspirationd6","bardicinspirationd8","bardicinspirationd10","bardicinspirationd12"],
 sorcery:["sorcerypoints","fontofmagic"],lay:["layonhands","layonhandspool"],wind:["secondwind"],
 flash:["flashofgenius"],innate:["innatesorcery"]
};
export const rollEvents={SavingThrow:"save",AbilityCheck:"check",Skill:"skill",Attack:"attack",Damage:"damage"};
const payment=step("resource.spend",{},"paid"),paid=guard(ref("paid"));
const mode=ref("mode"),selected=(name)=>is(mode,name);
const select=(prompt,options,as="mode",when)=>step("choice.pick",{prompt,options},as,when);
const valid=(values,answer=mode)=>guard(calc("includes",values,answer));
const damageTypes=["bludgeoning","piercing","slashing"];
const strikeOptions=pick(x("primal"),["cold","fire","lightning","thunder"],["radiant","necrotic"]);
const monkSide=scale(pick(any(x("modern"),has("martial-arts-die")),6,4),2,[5,11,17]);
const attackProfile=(count,force=false)=>({count,ability:pick(calc("gt",x("str"),x("dex")),"str","dex"),
 type:force?"force":"bludgeoning",bonus:calc("max",x("str"),x("dex")),sides:monkSide});
const maneuvers={poison:[1,"Veleno"],trip:[1,"Sbilanciare"],withdraw:[1,"Ritirata"],daze:[2,"Frastornare"],"knock-out":[6,"Mettere KO"],obscure:[3,"Accecare"]};
const aliases=Object.keys(maneuvers);
const allAbilities=["str","dex","con","int","wis","cha"];
const damageResult=calc("sub",x("value"),x("cost"));
const extraRules=[
 ...classDefinitions.map(profile),
 value("use.guard","resource.spend",any(not(x("pool")),x("native"),x("paid"),x("free"))),
 value("recovery","resource.recover",calc("min",x("spent"),calc("coalesce",x("amount"),x("spent")),
   pick(is(x("floor"),null),x("spent"),calc("sub",x("floor"),x("available"))))),
 value("slot.source","slot.choose",{
   allow:any(not(x("native")),op("pact"),op("harness")),automatic:op("harness"),
   pool:pick(op("resurgence"),"shape",pick(op("harness"),"channel","sorcery")),
   cost:pick(all(not(x("native")),positive(x("capacity"))),1,0)}),
 value("rest","rest.complete",{
   clearExchange:all(x("long"),x("exchangeUsed")),resetDC:x("relentless"),
   clearCast:all(x("spent"),any(x("long"),is(x("recovery"),"sr"))),
   rests:pick(all(x("long"),positive(x("intervention"))),calc("max",0,calc("sub",x("intervention"),1)),null)}),
 value("weapon.eligible","weapon.prepare",all(x("unarmored"),not(x("internal")),
   any(x("unarmed"),x("dedicated"),x("shortsword"),all(x("simple"),not(x("heavy")),not(x("two")))))),
 value("armor.bonus","actor.prepare",pick(all(x("equipment"),x("equipped"),not(x("magical"))),x("bonus"),0)),
 value("mark.bonus","damage.prepare",all(x("active"),any(not(x("turn")),all(not(x("used")),x("own"))))),
 value("careful","save.resolve",calc("includes",x("protected"),x("target"))),
 value("finish","activity.complete",{
   study:pick(all(x("attack"),x("single"),has("studied-attacks")),pick(x("miss"),6,pick(x("same"),-1,0)),0),
   temp:pick(all(x("defense"),has("heightened-focus"),x("token")),{count:2,sides:scale(6,2,[5,11,17])},null),
   expire:pick(x("spell"),spellRoles,[])}),
 value("cunning.remaining","damage.prepare",{count:calc("max",0,damageResult),minimum:pick(x("minimum"),3,0)}),
 rule("cunning.options","choice.prepare",
   ...Object.entries(maneuvers).map(([key,[cost,label]])=>step("choice.add",{key,label,cost},null,
    all(not(calc("includes",x("selected"),key)),at(cost,x("available")),
      pick(calc("includes",aliases,x("fixed")),is(x("fixed"),key),any(cost===1,source("devious-strikes"),at(14),has("devious-strikes")))))),
   result({automatic:calc("includes",aliases,x("fixed")),limit:pick(all(not(calc("includes",aliases,x("fixed"))),
     any(has("improved-cunning-strike"),at(11))),2,1)})),
 rule("target.turn","target.resolve",
   step("choice.confirm",{prompt:"Segna come morto al posto di scacciarlo"},"destroy",
     all(not(x("modern")),x("gm"),is(kind,"undead"),at(x("cr"),x("limit")))),
   step("condition.apply",{status:"dead"},null,ref("destroy")),
   step("effect.add",{seconds:60,expiry:["isDamaged"],statuses:pick(all(not(x("abjure")),x("modern")),["frightened","incapacitated"],["frightened"]),
     label:pick(x("abjure"),"Abiurato","Scacciato")},null,not(ref("destroy")))),
 rule("action.spark","feature.use",
   select("Scintilla divina",["healing","necrotic","radiant"]),valid(["healing","necrotic","radiant"]),payment,paid,
   step("healing.grant",{count:spark,sides:8,bonus:x("wisdom")},null,selected("healing")),
   step("damage.roll",{save:"con",half:true,count:spark,sides:8,type:mode,bonus:x("wisdom")},null,not(selected("healing")))),
 rule("action.strike","feature.use",
   select("Tipo di danno",strikeOptions),valid(strikeOptions),
   step("damage.roll",{count:pick(any(at(14),has(pick(x("primal"),"improved-elemental-fury","improved-blessed-strikes"))),2,1),sides:8,type:mode})),
 rule("action.unarmed","feature.use",step("attack.roll",attackProfile(1))),
 rule("action.forceHit","feature.use",step("attack.roll",attackProfile(1,true))),
 rule("action.flurry","feature.use",payment,paid,step("attack.roll",attackProfile(pick(has("heightened-focus"),3,2)))),
 rule("action.counter","damage.prevent",
   step("healing.grant",{amount:x("heal")},null,all(x("apply"),positive(x("damage")))),
   guard(x("counter")),step("choice.confirm",{prompt:"Spendi 1 punto e colpisci i bersagli selezionati"},"ok"),guard(ref("ok")),
   step("resource.spend",{pool:"ki"},"paid"),paid,
   step("attack.roll",attackProfile(1),null,not(x("modern"))),
   step("damage.roll",{save:"dex",count:2,sides:monkSide,type:"bludgeoning",bonus:x("dex")},null,x("modern"))),
 rule("action.slayer","feature.use",select("Saggezza da aggiungere",["hit","damage"]),valid(["hit","damage"]),
   step("notice.show",{key:mode,amount:x("wisdom")},null,any(selected("hit"),not(positive(x("wisdom"))))),
   guard(all(selected("damage"),positive(x("wisdom")))),select("Tipo",damageTypes,"type"),valid(damageTypes,ref("type")),
   step("damage.roll",{count:0,sides:0,type:ref("type"),bonus:x("wisdom")})),
 rule("action.coordinated","feature.use",select("Tipo di danno",damageTypes),valid(damageTypes),
   step("damage.roll",{count:2,sides:6,type:mode})),
 rule("action.restore","feature.use",
   guard(positive(calc("length",x("options")))),select("Condizione",x("options"),"picked",positive(calc("sub",calc("length",x("options")),1))),
   set("condition",pick(is(calc("length",x("options")),1),x("options.0"),ref("picked"))),valid(x("options"),ref("condition")),payment,paid,
   step("condition.remove",{status:ref("condition"),all:true})),
 rule("action.tireless","feature.use",step("hp.temporary",{count:1,sides:8,bonus:x("wisdom")})),
 rule("action.metabolism","feature.use",step("resource.recover",{pool:"ki"}),step("healing.grant",{count:1,sides:scale(6,2,[5,11,17]),bonus:rank})),
 rule("action.song","feature.use",step("healing.grant",{count:1,sides:calc("coalesce",x("die"),scale(6,2,[9,13,17]))})),
 rule("action.companion","feature.use",
   step("summon.place",{profile:"find-familiar",seconds:mul(rank,1800),edition:2014},"placed"),guard(ref("placed")),payment),
 rule("action.infusionRestore","feature.use",
   step("notice.show",{message:"La scheda non è a 0 PF.",private:true},null,not(is(x("hp"),0))),guard(is(x("hp"),0)),
   step("notice.show",{message:"Nessuna infusione Khuzoe da interrompere. Puoi risolvere la reazione dalla scheda.",private:true},null,not(calc("length",x("options")))),
   guard(calc("length",x("options"))),select("Termina un’infusione per tornare a 1 PF",x("options")),valid(x("options")),
   step("state.current",{id:mode,hp:0},"valid"),guard(ref("valid")),
   step("choice.clear",{id:mode}),step("healing.grant",{amount:1})),
 rule("action.genius","feature.use",select("Applica al prossimo tiro",["check","save","current"]),valid(["check","save","current"]),payment,paid,
   step("notice.show",{message:"Correzione",amount:x("intelligence")},null,selected("current")),
   step("effect.add",{seconds:60,changes:[[pick(selected("save"),"allSaves","allChecks"),x("intelligence")]],
    expiry:[pick(selected("save"),"isSave","isCheck")]},null,not(selected("current")))),
 rule("action.help","feature.use",select("Aiuta con",["attack","check"]),valid(["attack","check"]),
   step("effect.add",{seconds:6,changes:pick(selected("attack"),[["attackAdvantage"]],allAbilities.map(k=>["checkAdvantage",k])),
     bonus:pick(selected("attack"),"attacks","allChecks"),count:scale(0,1,[11,18]),sides:6,
     expiry:[pick(selected("attack"),"1Attack","isCheck"),"turnStartSource"]})),
 rule("action.tinker","feature.use",select("Proprietà",["light","sound","image","odor"]),valid(["light","sound","image","odor"]),
   step("effect.add",{seconds:86400,label:mode,changes:pick(selected("light"),[["light",5,10]],[])})),
 rule("action.step","feature.use",set("moves",pick(op("cunningAction"),["dash","disengage","hide"],["dash","disengage"])),
   select("Movimento",ref("moves")),valid(ref("moves")),payment,paid,
   step("skill.roll",{skill:"ste"},null,selected("hide")),
   step("effect.add",{seconds:6,expiry:["turnEnd"],changes:pick(selected("dash"),[["speedFactor",2]],[]),
     label:pick(selected("dash"),pick(op("step"),"Scatto · salto ×2","Scatto"),pick(op("step"),"Disimpegno · salto ×2","Disimpegno"))},null,not(selected("hide")))),
 rule("action.tactical","feature.use",set("modes",pick(op("brutal"),["push","slow","stagger","sunder"],["push","slow","sap"])),
   select("Effetto",ref("modes")),valid(ref("modes")),select("Tipo di danno",damageTypes,"type",op("brutal")),
   guard(any(not(op("brutal")),calc("includes",damageTypes,ref("type")))),
   step("damage.roll",{count:pick(at(17),2,1),sides:10,type:ref("type")},null,op("brutal")),
   step("token.relocate",{},null,selected("push")),
   step("effect.add",{seconds:6,mode,changes:[pick(selected("slow"),["speed",pick(op("brutal"),-15,-10)],pick(selected("stagger"),["penalty","ability.save.all"],
     pick(selected("sap"),["penalty","attack.all"],["grantHit","1d10"])))],
     expiry:[pick(selected("slow"),"turnStartSource",pick(selected("stagger"),"isSave",pick(selected("sap"),"1Attack","isAttacked"))),"turnStartSource"]},null,not(selected("push"))))
];
// The same UI adapter handles finite menus, an owned document picker and
// configuration changes. The rows contain the actual alternatives and costs.
const selectable={"style":["defense","archery","dueling","thrown","protection"],role:["attacker","protection"],
 sharp:["int","wis","cha"],order:pick(source("divine-order"),["protector","thaumaturge"],["warden","magician"]),
 school:x("schools"),classIdentity:x("classes")};
const meta=["transmute","distant","extend","subtle","quick","careful","empower","heighten","twin","seeking"];
const twinCost=[1,2,3,4,5,6,7,8,9],elements=["acid","cold","fire","lightning","poison","thunder"],rerolls=[4,6,8,10,12];
const nextSpell=calc("includes",spellRoles,mode);
const storeChoice=(key,value,when)=>step("choice.store",{key,value},null,when);
const atLeastOne=options=>positive(calc("length",options));
const configRules=[
 ...Object.entries(selectable).map(([name,options])=>rule("config."+name,"choice.configure",
   select(({sharp:"Competenza nei TS",school:"Scuola",classIdentity:"Formula della CA"})[name]??"Scegli",options),
   valid(options),storeChoice(({sharp:"stat",school:"school",classIdentity:"cls"})[name]??"option",mode))),
 rule("config.replace","choice.configure",
   set("menu",pick(x("protection"),["change","reset","protect"],["change","reset"])),
   select(x("label"),ref("menu")),valid(ref("menu")),
   step("choice.clear",{},null,selected("reset")),
   step("effect.add",{seconds:6,changes:[["defence"]],expiry:["isAttacked"]},null,selected("protect")),result(selected("change"))),
 rule("config.scores","choice.configure",
   step("choice.multiple",{options:allAbilities,limit:2,repeat:true},"selected"),guard(ref("selected")),
   guard(calc("lte",calc("length",ref("selected")),2)),
   ...[0,1].map(n=>guard(any(not(ref("selected."+n)),calc("includes",allAbilities,ref("selected."+n))))),
   storeChoice("stats",ref("selected"))),
 rule("config.skills","choice.configure",step("choice.multiple",{options:x("options"),repeat:false},"selected"),
   guard(ref("selected")),storeChoice("skills",ref("selected"))),
 rule("config.strike","choice.configure",
   set("strike",pick(source("blessed-strikes"),"divine-strike","primal-strike")),
   set("options",[ref("strike"),"potent-spellcasting","use","shield"]),
   select("Potenziamento",ref("options")),valid(ref("options")),
   step("program.run",{program:"class.action.strike",input:{primal:is(ref("strike"),"primal-strike"),features:x("features"),rank}},null,selected("use")),
   step("hp.temporary",{amount:calc("max",1,mul(2,x("wisdom")))},null,selected("shield")),
   storeChoice("option",mode,any(is(mode,ref("strike")),selected("potent-spellcasting")))),
 rule("config.favored","choice.configure",
   select(x("label"),["sur","nat","his","inv","change"],"mode",x("label")),
   guard(any(not(x("label")),calc("includes",["sur","nat","his","inv","change"],mode))),
   step("skill.roll",{skill:mode,advantage:true},null,all(x("label"),not(selected("change")))),
   guard(any(not(x("label")),selected("change"))),step("choice.text",{prompt:"Specie o ambiente"},"name"),
   guard(ref("name")),storeChoice("name",ref("name"))),
 rule("config.deft","choice.configure",select("Esploratore",["expertise","roving-2014","tireless"]),
   step("program.run",{program:"class.config.skills",input:ref("input")},null,selected("expertise")),
   step("program.run",{program:"class.action.tireless",input:ref("input")},null,selected("tireless")),
   storeChoice("option",mode,selected("roving-2014"))),
 rule("config.prepare","choice.configure",
   guard(atLeastOne(x("other"))),select("Togli dalla preparazione",x("ready"),"remove",atLeastOne(x("ready"))),
   guard(any(not(atLeastOne(x("ready"))),calc("includes",x("ready"),ref("remove")))),
   select("Prepara",x("other")),valid(x("other")),step("spell.prepare",{add:mode,remove:ref("remove"),prepared:1,unprepared:0})),
 rule("config.metamagic","choice.configure",
   select("Metamagia",meta),valid(meta),
   select("Costo in punti",twinCost,"twin",selected("twin")),guard(any(not(selected("twin")),calc("includes",twinCost,ref("twin")))),
   select("Tipo",elements,"element",selected("transmute")),guard(any(not(selected("transmute")),calc("includes",elements,ref("element")))),
   step("state.read",{},"current"),
   set("free",all(ref("current.turn"),ref("current.innate"),not(ref("current.used")))),
   set("cost",pick(selected("twin"),ref("twin"),pick(selected("heighten"),3,pick(any(selected("quick"),selected("seeking")),2,1)))),
   step("turn.consume",{},"spent",ref("free")),
   step("resource.spend",{pool:pick(x("talent"),"self","sorcery"),amount:ref("cost")},"paid",not(ref("free"))),
   guard(any(ref("spent"),ref("paid"))),
   step("effect.add",{seconds:60,mode,damageType:ref("element"),selected:pick(selected("careful"),x("selected"),[])},null,nextSpell),
   step("notice.show",{key:mode},null,any(selected("twin"),selected("careful"))),guard(not(nextSpell)),
   step("effect.add",{seconds:60,changes:[["penalty","ability.save.all"]],expiry:["isSave"]},null,selected("heighten")),
   guard(not(selected("heighten"))),
   select("Dado da ritirare",rerolls,"die",selected("empower")),
   step("dice.roll",{count:1,sides:ref("die")},null,calc("includes",rerolls,ref("die"))),
   step("notice.show",{key:mode,cost:pick(ref("free"),0,ref("cost"))},null,not(ref("die")))),
 rule("config.freeCast","activity.use",
   set("unlimited",is(x("maximum"),null)),set("available",any(ref("unlimited"),calc("lt",x("used"),x("maximum")))),
   step("choice.confirm",{prompt:"Usi gratuiti esauriti"},"allow",not(ref("available"))),
   guard(any(ref("allow"),ref("available"))),step("activity.use",{spellSlot:false,resources:false,scaling:0},"used"),
   step("resource.mark",{count:add(x("used"),1),recovery:x("recovery")},null,all(ref("used"),ref("available"),not(ref("unlimited"))))),
 rule("config.equipment","item.configure",
   set("menu",pick(op("infuse"),["bonus","copy"],pick(op("recharge"),["charge","copy"],[]))),
   select(pick(op("infuse"),"Infusione","Modifica"),ref("menu"),"picked",atLeastOne(ref("menu"))),
   guard(any(not(atLeastOne(ref("menu"))),calc("includes",ref("menu"),ref("picked")))),
   set("mode",calc("coalesce",ref("picked"),pick(op("createTool"),"copy",kind))),
   step("item.copyChoice",{},null,selected("copy")),guard(not(selected("copy"))),
   step("item.select",{depleted:selected("charge")},"item"),guard(ref("item")),
   step("slot.select",{},"slot",selected("charge")),
   step("slot.exchange",{slot:ref("slot"),cost:-1,delta:-1},null,all(selected("charge"),ref("slot"))),guard(not(selected("charge"))),
   select("Potenziamento",[1,2,3],"bonus",selected("bonus")),
   guard(any(not(selected("bonus")),calc("includes",[1,2,3],ref("bonus")))),
   step("notice.show",{key:"magical"},null,all(selected("bonus"),ref("item.magic"))),guard(not(all(selected("bonus"),ref("item.magic")))),
   set("invalid",all(selected("bonus"),not(calc("includes",["weapon","equipment"],ref("item.type"))))),
   step("notice.show",{key:"type"},null,ref("invalid")),guard(not(ref("invalid"))),
   select("Maestria",x("masteries"),"mastery",selected("mastery")),
   step("item.mastery",{key:ref("mastery")},null,all(selected("mastery"),calc("includes",x("masteries"),ref("mastery")))),
   step("item.remember",{bonus:ref("bonus")},null,not(selected("mastery")))),
 rule("config.grant","spell.configure",
   guard(atLeastOne(x("options"))),
   select("Modalità",["cast","setup"],"picked",all(x("free"),atLeastOne(x("pool")))),
   guard(any(not(all(x("free"),atLeastOne(x("pool")))),calc("includes",["cast","setup"],ref("picked")))),
   set("intent",calc("coalesce",ref("picked"),"setup")),
   set("always",all(is(ref("intent"),"setup"),op("always"))),
   step("choice.confirm",{prompt:"Prepara sempre le magie trovate"},"ok",ref("always")),
   step("spell.prepareAll",{prepared:2},null,ref("ok")),guard(not(ref("always"))),
   set("options",pick(is(ref("intent"),"cast"),x("pool"),x("options"))),select("Opzione",ref("options")),valid(ref("options")),
   step("activity.select",{id:mode},"activity",is(ref("intent"),"cast")),
   step("program.run",{program:"class.config.freeCast",input:{activity:ref("activity"),stored:op("store"),maximum:x("maximum"),used:x("used"),recovery:x("recovery")}},null,ref("activity")),
   guard(is(ref("intent"),"setup")),step("item.select",{},"item",op("store")),guard(any(not(op("store")),ref("item"))),
   step("spell.prepare",{id:mode,prepared:2,cls:x("class")},null,all(not(op("store")),x("always"),not(calc("includes",x("feats"),mode)))),
   step("spell.remember",{id:mode,item:ref("item")}),
   step("sheet.open",{id:mode},null,all(not(op("store")),calc("includes",x("feats"),mode))))
];
const configByOp={classIdentity:"classIdentity",ability:"scores",expertise:"skills",proficiency:"skills",prepare:"prepare",
 grant:"grant",always:"grant",store:"grant",awareness:"grant",style:"style",role:"role",sharp:"sharp",school:"school",
 order:"order",strikeChoice:"strike",favoredChoice:"favored",deft:"deft",metamagic:"metamagic",infuse:"equipment",
 dedicated:"equipment",mastery:"equipment",recharge:"equipment",createTool:"equipment"};
rules.push(...extraRules,...configRules);
export const plans=compile(rules);

// Entries describe a shared calculation or action that actually runs. A
// feature with a remaining manual choice need not be fully resolved here.
const eventPlans={
  shapeCost:["archdruid"],dexterity:["dexterous-attacks","martial-arts"],metaCost:["arcane-apotheosis"],
  monkPool:["ki","monks-focus"],sear:["sear-undead"],
  armor:["unarmored-movement","unarmored-defense","fast-movement","roving"],
  training:["warden","protector","magician","thaumaturge","tool-expertise","indomitable-improvement","second-wind-improvement"],
  save:["danger-sense","lands-stride","soul-of-artifice","countercharm"],
  concentration:["focused-casting","relentless-hunter"],
  initiative:["perfect-self","perfect-focus","superior-inspiration"],
  shortRest:["font-of-inspiration","sorcerous-restoration","advanced-artifice","tireless"],
  attack:["martial-role","fighting-style","elusive","precise-hunter","studied-attacks"],
  weapon:["fighting-style","ki-empowered-strikes","improved-divine-smite","radiant-strikes"],
  spell:["potent-spellcasting","potent-cantrips","empowered-spells"],
  strike:["improved-blessed-strikes","improved-elemental-fury"],
  channel:["channel-divinity"],flurry:["heightened-focus"],might:["indomitable-might"],
  evasion:["evasion"],brutal:["brutal-critical"],destroyUndead:["destroy-undead"],
  martial:["martial-arts","martial-arts-die"]
};
const actionPlans={
  magicInspiration:["magicInspiration"],retrain:["retrain"],cleanseSpell:["cleanSpell"],
  companion:["companion"],inspire:["inspiration"],step:["step"],cunningAction:["step"],
  indomitable:["retry"],saveReroll:["retry"],guidance:["retry"],deflect:["reduce"],slowFall:["reduce"],
  prepare:["preparation"],grant:["grants"],awareness:["grants"],always:["grants"],store:["grants"],
  createTool:["equipment"],dedicated:["equipment"],infuse:["equipment"],recharge:["equipment"],mastery:["equipment"],
  expertise:["choiceBonus"],proficiency:["choiceBonus"],ability:["choiceBonus"],sharp:["choiceBonus"],
  focusAim:["focusAim"],help:["help"],mind:["mind"],luck:["luck"],brutal:["tactical"],tactical:["tactical"],
  coordinated:["strikeDice"],slayer:["strikeDice"],favoredChoice:["skill"],vanish:["skill"],halfMove:["advance"],
  turn:["turn"],abjure:["turn"],still:["cleanse"],restoring:["cleanse"],selfRestore:["cleanse"],
  stun:["stun"],favored:["favored"],harness:["exchange"],resurgence:["exchange"],convert:["exchange"],
  relentless:["relentless"],countercharm:["countercharm"],intervention:["intervention"],style:["armor"],
  empty:["empty"],flurry:["flurry","martial"],divineSense:["sense"],hide:["hide"],sense:["sense"],
  metamagic:["metamagic","spell","metaCost"],pact:["pact"],song:["song"],genius:["genius"],tinker:["tinker"],
  deft:["armor"],strikeChoice:["strike","spell"],order:["training"],strike:["strike"],unarmed:["martial"],
  innate:["innate","metamagic"],incarnate:["innate","metamagic"],forceHit:["martial"],metabolism:["martial"],
  veil:["veil"],superior:["superior"],spark:["spark"],
  cunning:["cunningLimit",...plans.forEvent("target.resolve").filter(id=>id.startsWith("class.cunning.")).map(id=>id.slice(6))]
};
export function classRuleIds(r){
 const s=r?.feature;
 if(!s)return [];
 const ids=new Set(Object.hasOwn(actionPlans,s.op)?actionPlans[s.op]:[]);
 if(s.changes?.length)ids.add(passiveId(s));
 if(s.id.startsWith("destroy-undead-"))ids.add("destroyUndead");
 if(s.id.startsWith("brutal-critical-"))ids.add("brutal");
 for(const [id,features] of Object.entries(eventPlans))if(features.includes(s.id))ids.add(id);
 const extra={
   convert:["slot.source"],harness:["slot.source"],resurgence:["slot.source","rest"],pact:["slot.source"],
   metamagic:["finish","careful"],intervention:["rest"],relentless:["rest"],dedicated:["weapon.eligible"],
   grant:["rest"],awareness:["rest"],always:["rest"],store:["rest"],infuse:["armor.bonus"],
   turn:["target.turn"],abjure:["target.turn"],step:["action.step"],cunningAction:["action.step"],
   tactical:["action.tactical"],brutal:["action.tactical"],cunning:["cunning.options","cunning.remaining"],
   deflect:["action.counter"],slowFall:["action.counter"],favored:["mark.bonus"],
   still:["action.restore"],selfRestore:["action.restore"],restoring:["action.restore"],
   strikeChoice:["action.strike"],deft:["action.tireless"]
 };
 const byId={"soul-of-artifice":["action.infusionRestore"],"heightened-focus":["finish"],"studied-attacks":["finish"],
   "martial-arts":["weapon.eligible"],"martial-arts-die":["weapon.eligible"]};
 for(const k of [...(extra[s.op]??[]),...(byId[s.id]??[])])ids.add(k);
 if(s.op&&extraRules.some(r=>r.id==="class.action."+s.op))ids.add("action."+s.op);
 const config=configByOp[s.op??(s.id==="unarmored-defense"?"classIdentity":null)];
 if(config)ids.add("config."+config);
 if(config||s.op==="retrain")ids.add("config.replace");
 if(s.spend||s.op)ids.add("use.guard");
 if(["metabolism","convert","initiative","shortRest"].some(t=>t===s.op||ids.has(t)))ids.add("recovery");
 return [profileKey(s),...[...ids].map(id=>"class."+id)];
}
