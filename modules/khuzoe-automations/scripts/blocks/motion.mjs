import {calc,compile,ref} from "./core.mjs";

// Each profile compiles to an independent JSON program. The GM always
// evaluates the local copy, never a distance limit supplied by a caller.
const input=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const all=(...a)=>calc("and",...a);
const when=(cond,a,b)=>calc("if",cond,a,b);
const done=(value,test)=>({op:"return",args:{value},...(test?{when:test}:{})});
const feet=input("feet");
const rulesByKey=new Map();
const normalize=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const crushReach=10;
export const rules=[];
function profile(key,type,action,limit,{eligible=true,minimum,reach=null,automatic=action==="push",once=false,clearance=0}={}){
 const id="motion."+key;
 const placement=action==="place";
 const distance=placement?null:all(calc("gt",feet,0),calc("lte",feet,limit),
   minimum?all(input("mobile"),calc("gte",feet,minimum),eq(calc("floor",feet),feet)):
   action==="push"?eq(feet,limit):true);
 const measured=calc("ne",calc("coalesce",input("distance"),null),null);
 const allowed=reach===null?true:all(measured,calc("lte",input("distance"),calc("add",reach,0.001)));
 const amount=clearance?calc("max",0,calc("min",feet,calc("sub",input("distance"),clearance))):feet;
 const command=placement?null:{action,amount,once};
 const valid=all(eq(input("type"),type),eligible);
 const steps=[done(null,calc("not",valid)),done({placement,limit,automatic:automatic?limit:null,measure:!!(reach||clearance)},eq(input("query"),"profile"))];
 if(placement){
   steps.push(done(limit===null?true:all(calc("ne",input("size"),"grg"),
     calc("lte",input("length"),calc("add",calc("mul",limit,input("unit")),0.001)),
     calc("lte",calc("abs",input("elevation")),calc("add",calc("mul",limit,input("unit")),0.001))),eq(input("query"),"placement")));
 }else{
   steps.push(done(when(all(distance,allowed,clearance?measured:true),command,null),
     all(eq(input("query"),"move"),calc("ne",calc("coalesce",feet,null),null))));
 }
 steps.push(done(null));
 rules.push({id,on:"movement.authorize",steps});
 rulesByKey.set(normalize(key),{key,id,type});
}
profile("shove","feat","push",5);
profile("lama-del-vento","weapon","push",10,{automatic:false,eligible:all(input("equipped"),input("attuned")),reach:15});
profile("tactical-master","feat","push",10);
for(const key of ["brutal-strike","improved-brutal-strike"])profile(key,"feat","push",15);
profile("blade-flourish","feat","push",29,{automatic:false,minimum:6,once:true});
for(const key of ["thunderwave","thunderous-smite","yolandes-regal-presence"])profile(key,"spell","push",10);
for(const key of ["lightning-lure","thorn-whip"])profile(key,"spell","pull",10,{clearance:5});
profile("gust","spell","push",5);
for(const key of ["gust-of-wind","investiture-of-wind"])profile(key,"spell","push",15);
for(const key of ["vortex-warp","telekinesis","levitate","scatter","gravity-fissure","dust-devil","control-water",
  "grasping-vine","maelstrom","ravenous-void","reverse-gravity","bones-of-the-earth"])profile(key,"spell","place",null);
profile("psychic-crush","weapon","place",crushReach,{eligible:calc("not",input("manual"))});
export function motionId(key,type){
 const entry=rulesByKey.get(normalize(key));
 return entry&&(type===entry.type||type==="campaign")?entry.id:null;
}
export const plans=compile(rules);
