import {calc,compile,ref} from "./core.mjs";

const i=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs),not=x=>calc("not",x);
const pick=(x,a,b)=>calc("if",x,a,b),among=(key,values)=>calc("includes",values,i(key));
const positive=x=>calc("gt",x,0);
const level=i("level"),hp=i("hp"),combat=i("combat"),interval=6;
const maximum=pick(positive(level),calc("mul",level,5),calc("max",0,i("stored")));
const models=["guardian","infiltrator"],abilities=["int","ordinary"];
const aura="aura-of-protection aura-of-courage";
const launcher="lightning-launcher weapon.2014.lightning-launcher",gauntlets="thunder-gauntlets weapon.2014.thunder-gauntlets";
const guard="feat.2024.difesa-impenetrabile",premonition="feat.2024.premonizione-ripetuta";
const reasoning="feat.2024.ragionamento-preciso",lucky="feat.2024.salvaculo-ragionato";
export const rules=[],links={};
function define(profiles,name,on,value){
 const id="feature."+name;
 rules.push({id,on,steps:[{op:"return",args:{value}}]});
 for(const profile of profiles.split(" ")){
   const key=profile.includes(".")?profile:"feat.2014."+profile;
   (links[key]??=[]).push(id);
 }
}
define(aura,"aura.range","aura.radius",pick(calc("gte",level,18),30,10));
define(aura,"aura.ready","aura.source",all(positive(hp),not(calc("includes",i("statuses"),"dead")),not(calc("includes",i("statuses"),"unconscious"))));
define(aura,"aura.member","aura.contains",all(i("ally"),calc("gte",i("distance"),0),calc("lte",i("distance"),calc("add",i("radius"),1e-6))));
define(aura,"aura.prefer","aura.compare",pick(all(eq(i("kind"),"aura-of-protection"),not(eq(i("bonus"),i("previous")))),
 calc("gt",i("bonus"),i("previous")),i("first")));
define(aura,"aura.effect","aura.apply",pick(eq(i("kind"),"aura-of-protection"),
 {key:"save",value:i("bonus")},{key:"immunity",value:"frightened"}));
define("lay-on-hands","hands","resource.prepare",{maximum,spent:calc("min",maximum,calc("max",0,i("spent"))),
 remaining:calc("max",0,calc("sub",maximum,i("spent")))});
define("divine-smite","smite","attack.eligible",all(eq(i("action"),"mwak"),not(among("identifier",["unarmed-strike","unarmed-strike-2014","colpo-senz-armi"]))));
define(launcher,"launcher","weapon.range",{long:300});
define(launcher,"launcher.turn","attack.window",pick(combat,i("ownTurn"),calc("floor",calc("div",i("seconds"),interval))));
define(launcher,"launcher.reserve","attack.reserve",all(i("turn"),not(eq(i("previous"),i("turn"))),eq(i("requested"),i("turn"))));
define("arcane-armor armor-model","armor.options","armor.options",{models,abilities,types:["light","medium","heavy"]});
define("arcane-armor armor-model","armor.valid","armor.validate",all(among("model",models),among("ability",abilities),
 any(not(i("bind")),not(i("previous")),all(eq(i("model"),i("previous")),eq(i("ability"),i("previousAbility"))))));
define(launcher+" "+gauntlets+" defensive-field","armor.attack","armor.attack",calc("lte",i("count"),1));
define("defensive-field","field","resource.prepare",{max:"@prof",recovery:[{period:"lr",type:"recoverAll"}]});
define("dampening-field armor-model","stealth","skill.eligible",eq(i("skill"),"ste"));
define(guard+" "+premonition+" "+gauntlets,"expiry","effect.duration",
 {value:pick(combat,1,interval),units:pick(combat,"turns","seconds"),expiry:"turnStart"});
define(guard,"first","turn.record",all(i("attack"),i("ownTurn"),not(i("recorded"))));
define(reasoning,"reasoning","resource.prepare",{max:"max(1, @abilities.int.mod)",recovery:[{period:"lr",type:"recoverAll"}],count:1,sides:6});
define(reasoning,"natural","roll.natural",calc("includes",i("active"),20));
define(lucky,"evasion","save.eligible",all(calc("includes",i("abilities"),"int"),i("lucky"),i("evasion"),eq(i("onSave"),"half")));
define("regeneration","healing","turn.current",all(positive(hp),calc("lt",hp,calc("add",i("max"),i("tempmax")))));
export const plans=compile(rules);
export const featureValue=(name,facts={})=>plans.runSync("feature."+name,facts);
