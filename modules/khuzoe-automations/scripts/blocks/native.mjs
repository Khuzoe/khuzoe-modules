// Portable equivalents of data-only activities. A host that delegates the
// native activity must not apply its effects twice. No live item code or
// formula strings are read by this compiler.
import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key),eq=(a,b)=>calc("eq",a,b);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>step("guard",{test,otherwise:false});
const done=value=>step("return",{value});
const run=guard(calc("not",i("nativeHandled")));
export const links={},rules=[];
const key=id=>"native."+id;
function add(id,on,steps,type="spell",suffix=""){
 const name=key(id)+suffix;
 rules.push({id:name,on,steps});
 (links[type+".2014."+id]??=[]).push(name);
}
const protectedTypes=["aberration","celestial","elemental","fey","fiend","undead"];
const castEffect=(id,seconds,changes,expiry=[],focus=true,group="targets")=>add(id,"activity.use",[
 run,step("effect.apply",{seconds,changes,expiry,concentration:focus,recipients:{selection:group,distinct:true}}),done(true)]);
castEffect("bless",60,[["bonus","save","1d4"],["bonus","attack","1d4"]]);
castEffect("shield-of-faith",600,[["ac",2]]);
castEffect("shield",6,[["ac",5]],["sourceStart"],false,"self");
castEffect("protection-from-evil-and-good",600,[["attackDisadvantageFrom",protectedTypes]]);
add("shield","damage.before",[
 guard(calc("or",eq(i("identifier"),"magic-missile"),eq(i("normalized"),"magic-missile"))),
 guard(calc("gt",i("amount"),0)),step("damage.prevent",{amount:i("amount")}),done(true)],"spell",".darts");
add("protection-from-evil-and-good","save.prepare",[
 guard(calc("includes",protectedTypes,i("type"))),guard(i("control")),done({label:"Protection from Evil and Good",type:"advantage"})],"spell",".save");
add("cunning-action","activity.use",[run,guard(calc("includes",["dash","disengage","hide"],i("action"))),
 step("action.use",{action:i("action"),activation:"bonus"}),done(true)],"feat");
add("reliable-talent","check.prepare",[run,guard(i("proficient")),done({minimum:10})],"feat");
add("evasion","save.resolve",[run,guard(calc("and",eq(i("ability"),"dex"),eq(i("onSave"),"half"))),
 done({multiplier:calc("if",i("saved"),0,0.5)})],"feat");

const specs=[
 ["burning-hands",1,3,6,"fire","dex"],
 ["frost-fingers",1,2,8,"cold","con"],
 ["guiding-bolt",1,4,6,"radiant",null,{seconds:6,changes:[["grantAttackAdvantage"]],expiry:["isAttacked"]}],
 ["mind-sliver",0,1,6,"psychic","int",{seconds:12,changes:[["bonus","save","-1d4"]],expiry:["sourceEnd","isSave"]}],
 ["raulothims-psychic-lance",4,7,6,"psychic","int",{seconds:6,statuses:["incapacitated"],expiry:["sourceStart"]}],
 ["spray-of-cards",2,2,10,"force","dex",{seconds:12,statuses:["blinded"],expiry:["turnEnd"]}]
];
for(const [id,base,count,sides,type,ability,effect] of specs){
 const n=base?calc("add",count,calc("max",0,calc("sub",i("level"),base))):
   calc("add",count,...[5,11,17].map(min=>calc("if",calc("gte",i("casterLevel"),min),1,0)));
 const saved=ability?ref("saved"):false;
 const child=key(id)+".target";
 add(id,"activity.use",[run,
   ...(!ability?[step("attack.roll",{mode:"ranged",spell:true},"attack"),guard(ref("attack.hit"))]:[]),
   step("dice.roll",{count:n,sides,type,critical:ability?false:ref("attack.critical")},"amount"),
   guard(calc("ne",ref("amount"),null)),
   step("target.each",{program:child,input:{amount:ref("amount"),dc:i("dc")}}),done(true)]);
 add(id,"damage.resolve",[
   ...(ability?[step("save.roll",{ability,dc:i("dc")},"saved"),guard(calc("ne",saved,null))]:[]),
   step("damage.apply",{type,amount:i("amount"),multiplier:calc("if",saved,base?0.5:0,1),magic:true}),
   ...(effect?[step("effect.apply",effect,null,calc("not",saved))]:[]),done(true)],"spell",".target");
}
export const plans=compile(rules);
