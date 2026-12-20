import {calc,compile,ref} from "./core.mjs";
import {library} from "../engine/spell-library.mjs";
import {specialId} from "./follow-special.mjs";

const i=key=>ref("input."+key);
const op=(name,args={},as,when)=>({op:name,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>op("guard",{test,otherwise:false});
const not=x=>calc("not",x);
const complete=op("return",{value:true});
const programs=new Map(),commandIndex=new Map();
export const rules=[];

function build(id,spell,cmd){
 const s={...cmd,seconds:cmd.seconds??spell.seconds??null,concentration:!!spell.concentration&&!cmd.seconds};
 const steps=[];
 const needs=!!(s.heal||s.roll||s.statuses||s.move||["escape","grip","break","strength","maze","hitDice"].includes(s.mechanic));
 if(needs){
   steps.push(op("target.resolve",{fallback:s.heal?"caster":null,minimum:1},"available",i("manual")),
     guard(calc("or",not(i("manual")),ref("available"))));
 }
 if(s.types)steps.push(op("choice.pick",{prompt:"Tipo di danno",options:s.types},"element"),
   guard(calc("includes",s.types,ref("element"))));
 if(s.roll){
   steps.push(op("roll.resolve",{roll:s.roll,type:s.types?ref("element"):null},"resolved"),guard(ref("resolved")));
   if(s.banish)steps.push(op("target.filter",{maxHP:50}));
   if(s.mechanic==="drain")steps.push(op("damage.leech",{fraction:0.5}));
   if(s.banish||s.statuses?.length||s.tick||s.persist)
     steps.push(op("effect.group",{...s,suffix:"-secondary",...(s.banish?{statuses:["incapacitated"]}:{})}));
 }else if(s.heal)steps.push(op("roll.health",{formula:s.heal,type:s.healType??null}));
 else if(s.dice)steps.push(op("dice.roll",{formula:s.dice,label:s.label}));
 else if(s.move)steps.push(op("position.move",s));
 else if(s.note)steps.push(op("notice.show",{text:s.label}));
 else if(s.mechanic==="mischief")steps.push(op("action.special",{program:"spell.action.mischief"}));
 else if(s.mechanic==="hitDice")steps.push(op("hitDice.spend",{limit:calc("coalesce",i("hitLimit"),calc("max",2,i("level")))}));
 else if(["immune","resist"].includes(s.mechanic))
   steps.push(op("effect.self",{suffix:"-temporary",changes:[["trait",s.mechanic==="immune"?"di":"dr",ref("element")]],seconds:6}));
 else {
   const program=specialId(s.mechanic);
   if(!program)throw Error("Azione non definita · "+id+" · "+s.label);
   steps.push(op("action.special",{program,command:s},"completed"),guard(ref("completed")));
 }
 return [...steps,complete];
}
const key=(id,cmd)=>id+"|"+JSON.stringify(cmd);
for(const [id,spell] of Object.entries(library)){
 for(const [option,variant] of [spell,...spell.options??[]].entries()){
   const ids=[];
   for(const [n,cmd] of (variant.commands??[]).entries()){
     const name="follow."+id+"."+option+"."+n;
     rules.push({id:name,on:"action.activate",steps:build(id,spell,cmd)});
     commandIndex.set(key(id,cmd),name);
     ids.push(name);
   }
   if(ids.length)programs.set(variant.commands,ids);
 }
}
export const commandIds=commands=>programs.get(commands);
export function commandId(id,cmd){
 const name=commandIndex.get(key(id,cmd));
 if(!name)throw Error("Azione non registrata · "+id);
 return name;
}
rules.push({id:"follow.settle",on:"action.complete",steps:[
  guard(i("completed")),guard(calc("ne",i("remaining"),null)),
  op("set",{value:calc("max",0,calc("sub",i("remaining"),1))},"left"),
  op("resource.update",{remaining:ref("left")}),
  op("resource.report",{remaining:ref("left")}),
  op("effect.remove",{group:"source"},null,calc("and",not(ref("left")),i("endSource"))),
  op("effect.remove",{group:"actions"},null,not(ref("left"))),complete
]});
export const plans=compile(rules);
