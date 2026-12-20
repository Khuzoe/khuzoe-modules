import {compile,ref,calc} from "./core.mjs";

const input=key=>ref("input."+key);
const step=(op,args={},as)=>({op,args,...(as?{as}:{})});
const guard=(test,otherwise)=>step("guard",{test,...(otherwise!==undefined?{otherwise}:{})});
const done=value=>step("return",{value});
const eq=(a,b)=>calc("eq",a,b);
const gte=(a,b)=>calc("gte",a,b);
const names=new Map();
export const rules=[];
export function specialId(mechanic){return names.get(mechanic);}

function action(mechanic,...steps){
 const id="follow.special."+mechanic;
 names.set(mechanic,id);
 rules.push({id,on:"spell.command",steps});
}
function targets(mechanic,...steps){
 const program="follow.special."+mechanic+".target";
 rules.push({id:program,on:"spell.target",steps});
 action(mechanic,step("target.each",{
   program,serial:true,input:{stat:input("stat"),dc:input("dc"),level:input("level")}
 }));
}

// Documents never cross the port boundary. Each selection is scoped to the
// current command and checked before any charge, action or item is created.
action("linked",
 guard(input("linked"),false),
 step("item.resolve",{uuid:input("linked")},"link"),
 guard(calc("and",ref("link.sameActor"),eq(ref("link.type"),"spell")),false),
 step("activity.choose",{prompt:"Attività custodita"},"chosen"),guard(ref("chosen"),false),
 step("activity.use",{consume:{spellSlot:false,resources:false,action:false}}));
action("potion",
 step("item.choose",{prompt:"Modello di pozione",type:"consumable",subtype:"potion"},"chosen"),
 guard(ref("chosen"),false),
 step("item.copy",{quantity:1,appendOrigin:true,conjured:true}));
action("weaponRoll",
 step("item.choose",{prompt:"Arma",type:"weapon"},"chosen"),guard(ref("chosen"),false),
 step("item.use"));

targets("escape",
 step("effect.find",{activeOnly:true,controls:false},"found"),guard(ref("found")),
 step("save.roll",{ability:input("stat"),dc:input("dc"),magic:true},"success"),
 guard(ref("success")),step("effect.remove"));
const tier=calc("if",gte(input("level"),6),10,calc("if",gte(input("level"),4),5,0));
targets("strength",step("check.roll",{ability:"str",dc:calc("add",input("dc"),tier)}));
targets("maze",
 step("check.roll",{ability:"int",dc:20},"success"),guard(ref("success")),
 step("effect.find",{activeOnly:false,controls:false},"found"),
 guard(ref("found")),step("effect.remove"));
targets("break",step("condition.clear",{statuses:["charmed","frightened","possessed"],all:true}));
targets("grip",step("effect.apply",{statuses:["restrained"],seconds:6}));

for(const [mechanic,suffix,changes,expiry] of [
 ["dash","-dash",[["speedFactor",2]],["turnEnd"]],
 ["zephyr","-strike",[["weaponAdvantage"],["weaponDamage","1d8[force]"],["speed",30]],["1Attack","turnEnd"]],
 ["fortune","-boon",[["attackAdvantage"],["saveAdvantage","all"],["checkAdvantage","all"]],["1Attack","1Save","1Check"]]
])action(mechanic,step("effect.apply",{suffix,changes,expiry,seconds:6}));

action("fatigue",step("save.roll",{ability:"con",dc:15,magic:true},"success"),done(ref("success")));
action("detonate",
 guard(calc("gt",input("count"),0),false),
 step("roll.resolve",{save:"dex",half:true,damage:[[calc("add",12,input("elapsed")),6,"fire",1]]},"rolled"),
 guard(ref("rolled"),false),step("effect.remove"),done(true));

export const plans=compile(rules);
