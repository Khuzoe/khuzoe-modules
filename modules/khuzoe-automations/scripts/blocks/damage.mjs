import {compile,calc,ref} from "./core.mjs";

const i=k=>ref("input."+k),r=k=>ref("$row."+k),m=k=>ref("$memo."+k),s=k=>ref("totals."+k);
const step=(as,value)=>({op:"set",as,args:{value}});
const end=value=>({op:"return",args:{value}});
const rule=(name,...steps)=>({id:"damage."+name,on:"damage.calculate",steps});
const pick=(test,a,b)=>calc("if",test,a,b);
const eq=(a,b)=>calc("eq",a,b);
const any=(...args)=>calc("or",...args),all=(...args)=>calc("and",...args);
const add=(...args)=>calc("add",...args),sub=(a,b)=>calc("sub",a,b);
const cap=x=>calc("max",0,x),whole=x=>calc("floor",cap(x));
const fold=(seed,update)=>calc("fold",i("parts"),seed,update);
export const elements=["acid","cold","fire","lightning","thunder"];
const type=r("type"),value=r("value"),exclude=["healing","temphp","midi-none","vitality","maximum"];
const part=pick(calc("includes",exclude,type),0,value);
const sum=fold(0,add(ref("$memo"),part));
const typed=pick(i("types"),calc("includes",i("types"),type),calc("not",calc("includes",[...exclude,"none"],type)));
const generic=calc("includes",["none","midi-none"],type);
const total=ref("net"),absorbed=ref("spent"),old=i("old"),temp=i("temp");
const fraction=pick(r("vulnerable"),2,1);
const loss=sub(value,calc("mul",calc("floor",calc("div",value,calc("mul",2,fraction))),fraction));
const reduction=(type)=>step("result_"+type,fold({skip:calc("includes",i("ignore"),type),amount:0},
  pick(eq(r("type"),type),{skip:any(m("skip"),r("immune"),r("resistant")),amount:add(m("amount"),pick(calc("gt",value,0),loss,0))},ref("$memo"))));
const difference=type=>pick(ref("result_"+type+".skip"),0,cap(sub(whole(ref("raw")),whole(sub(ref("raw"),ref("result_"+type+".amount"))))));
export const rules=[
 rule("amount",end(pick(i("parts"),whole(sum),cap(add(i("hpLoss"),i("tempLoss")))))),
 rule("effective",end(pick(i("parts"),whole(add(
   fold(0,add(ref("$memo"),pick(typed,cap(value),0))),
   fold(0,add(ref("$memo"),pick(generic,calc("min",0,value),0))))),
   pick(i("types"),0,cap(add(i("hpLoss"),i("tempLoss"))))))),
 rule("adjust",end(pick(any(eq(i("type"),"healing"),calc("gte",i("amount"),0)),i("amount"),
   calc("max",i("amount"),sub(0,i("damage")))))),
 rule("predict",
  step("totals",fold({damage:0,healing:0,grant:0},{
    damage:add(m("damage"),part),healing:add(m("healing"),pick(eq(type,"healing"),value,0)),
    grant:calc("max",m("grant"),pick(eq(type,"temphp"),calc("abs",value),0))})),
  step("net",add(whole(s("damage")),calc("ceil",s("healing")))),
  step("spent",pick(calc("gt",total,0),calc("min",temp,total),0)),
  step("nextTemp",calc("max",s("grant"),sub(temp,absorbed))),
  step("loss",calc("min",old,sub(total,absorbed))),
  step("hp",pick(eq(i("maximum"),null),ref("loss"),calc("max",sub(old,i("maximum")),ref("loss")))),
  end({totalDamage:pick(i("whole"),whole(s("damage")),cap(s("damage"))),healingAdjustedTotalDamage:total,
    hpDamage:ref("hp"),newTempHP:ref("nextTemp"),tempDamage:sub(temp,ref("nextTemp")),newHP:sub(old,ref("hp"))})),
 // A resistance truncates each component before vulnerability. Only round
 // the aggregate after subtracting the eligible reduction for this element.
 rule("resist",step("raw",sum),...elements.map(reduction),
   end(Object.fromEntries(elements.map(type=>[type,difference(type)]))))
];
export const plans=compile(rules);
