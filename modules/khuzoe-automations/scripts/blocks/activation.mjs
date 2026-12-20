import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key),d=key=>i("definition."+key);
const eq=(a,b)=>calc("eq",a,b),not=a=>calc("not",a);
const all=(...args)=>calc("and",...args),any=(...args)=>calc("or",...args);
const pick=(when,a,b)=>calc("if",when,a,b);
const among=(key,...options)=>calc("includes",options,key);
const guard=(test,otherwise=null)=>({op:"guard",args:{test,otherwise}});
const end=(value,when)=>({op:"return",args:{value},...(when?{when}:{})});
const step=(op,args,as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const policy=(name,on,...steps)=>({id:"policy."+name,on,steps});

// Immutable definitions can be exported alongside a rule. No documents,
// feature flags, module state, or identity of an individual caster are used.
export function definitionOf(r){
 const family=r.ops?"binding":r.talent?"talent":r.sub?"subclass":r.feature?"class":
   r.scene?"scene":r.spell?"library":r.operation?"operation":r.formula?"formula":r.aid?"aid":r.event?"event":"effect";
 return {id:r.id??null,family,group:r.group??"targets",action:r.feature?.op??null,
   recipe:!!(r.sub?.recipe||r.talent?.recipe),potion:!!r.potion,scene:r.scene??null,
   library:!!r.spell};
}
const group=d("group"),family=d("family"),targeted=among(family,"talent","subclass");
const utility=eq(i("activity"),"utility"),plain=all(utility,not(i("damage")));
const clean=all(plain,i("single"));
const direct=among(family,"class","talent","subclass");
const damage=i("rolledDamage"),saved=i("rolledSave");
const routed=pick(targeted,pick(i("selected"),"selected","personal"),
  pick(d("library"),"selected",pick(eq(group,"cast"),"source",
  pick(any(eq(group,"self"),all(d("potion"),not(i("groupPresent")))),"personal","group"))));
const transfers=["still","selfRestore","empty","superior","veil","hide","tireless","innate","incarnate","step"];
export const rules=[
 policy("eligible","activity.inspect",
   guard(not(any(i("disabled"),i("handled"),i("internal"))),false),
   end(true,eq(family,"binding")),
   guard(i("selectedRule"),false),
   end(i("utilityAid"),eq(family,"aid")),
   end(all(d("recipe"),plain,any(i("single"),all(eq(family,"talent"),i("stamped"))),not(i("formula"))),targeted),
   end(all(any(d("action"),among(d("id"),"unarmored-defense","soul-of-artifice")),clean,not(i("formula"))),eq(family,"class")),
   guard(not(eq(family,"event")),false),
   guard(any(not(d("library")),all(i("single"),not(among(i("activity"),"summon","enchant","transform")))),false),
   end(all(among(i("activity"),"save","utility"),not(i("damage")),i("single")),eq(d("scene"),"form")),
   guard(not(all(d("potion"),i("subtype"),not(eq(i("subtype"),"potion")))),false),
   end(pick(any(among(family,"operation","formula"),d("potion"),among(d("scene"),"zone","summon")),clean,true))),
 policy("finish","activity.complete",
   guard(not(any(i("aborted"),i("internal"),i("reaction"),i("overTime")))),
   guard(not(all(eq(family,"aid"),not(i("claimed")),damage))),
   guard(not(all(any(direct,eq(family,"formula")),any(damage,saved)))),
   guard(not(all(eq(family,"operation"),damage))),
   end({recipients:routed,allowEmpty:d("library"),group,route:pick(eq(family,"scene"),d("scene"),family)})),
 policy("transfer","target.prepare",
   end(all(any(i("spell"),i("recipe"),calc("includes",transfers,i("action"))),
     not(any(i("template"),i("automatic"),i("reaction"),i("periodic"),i("internal"),i("opportunity"),i("ignore")))))),
 policy("preselected","target.source",end(all(i("spell"),eq(i("id"),"shield"),not(i("manual")),not(i("explicit"))))),
 policy("class-use","feature.prepare",
   guard(i("profile.action")),
   step("pool.select",{key:i("profile.selectPool")},"ready",i("profile.selectPool")),
   guard(any(not(i("profile.selectPool")),ref("ready"))),
   step("pool.spend",{pool:i("profile.spend"),amount:i("profile.amount")},"paid",i("profile.upfront")),
   guard(any(not(i("profile.upfront")),ref("paid"))),
   end(i("profile.action"))),
 policy("basic","action.activate",guard(among(i("id"),"dash","disengage","dodge")),
   end({standard:true},eq(i("id"),"dodge")),
   end({seconds:6,expiry:["turnEnd"],changes:pick(eq(i("id"),"dash"),[["speedFactor",2]],[])})),
 policy("dispel","effect.dispel",
   step("set",{value:calc("add",i("baseDC"),i("targetLevel"))},"dc"),
   step("check.roll",{ability:"spellcasting",dc:ref("dc")},"total",calc("gt",i("targetLevel"),i("level"))),
   guard(any(calc("lte",i("targetLevel"),i("level")),all(calc("ne",ref("total"),null),calc("gte",ref("total"),ref("dc")))),false),
   step("effect.removeGroup",{sameOrigin:true}),end(true)),
 policy("condition","condition.remove",
   end("update",i("remaining")),
   end("delete",any(not(i("hasChanges")),i("managed"))),
   end("review"))
];
export const plans=compile(rules);
export const policyIds=rules.map(r=>r.id);
export const start=(id,facts)=>plans.runSync("policy."+id,facts);
