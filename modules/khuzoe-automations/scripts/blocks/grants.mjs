import {compile,calc,ref} from "./core.mjs";
import {subclassData} from "../engine/subclass-data.mjs";
import {talentData} from "../engine/talent-data.mjs";
import {types} from "./recipes-language.mjs";

const i=k=>ref("input."+k);
const all=(...xs)=>calc("and",...xs);
const eq=(a,b)=>calc("eq",a,b);
const within=(k,options)=>calc("includes",options,i(k));
const op=(name,args,when)=>({op:name,args,...(when?{when}:{})});
const trait=(key,value,when)=>op("trait.add",{key,value},when);
const min=(group,key,value)=>op("proficiency.floor",{group,key,value});
const ac=when=>op("armor.bonus",{amount:1},when);
const sense=(key,value,mode="floor")=>op("sense.change",{key,feet:value,mode});
const bare=all(i("bare"),within("armorMode",["default",""]));
const mode=(value,when=bare)=>op("armor.mode",{value},when);
const physical=()=>[...["piercing","slashing","bludgeoning"].map(t=>trait("dr",t)),op("resistance.bypass",{type:"mgc"})];
const guard=test=>op("guard",{test});
function build(tag){
  const [key,v]=tag.split(":");
  switch(key){
    case "expert":case "skill":return [min("skill",v,key==="expert"?2:1)];
    case "saveprof":return [min("save",v,1)];
    case "tool":return [min("tool",v==="herbalism"?"herb":v,1)];
    case "weapon":case "armor":return [trait(key+"Prof",v)];
    case "lang":return [trait("languages",v)];
    case "dr":case "di":case "ci":return [trait(key,v)];
    case "physical":return physical();
    case "spellresist":return [trait("dr","spell")];
    case "initiative":return [op("initiative.bonus",{amount:i(({H:"cha",W:"wis",I:"int",B:"prof"})[v])})];
    case "initadv":return [op("initiative.floor",{mode:1})];
    case "blind":case "dark":case "true":return [sense(({blind:"blindsight",dark:"darkvision",true:"truesight"})[key],+v)];
    case "darkPlus":return [sense("darkvision",60,"add")];
    case "speed":case "walk":return [op("speed.change",{key:"walk",feet:+v,mode:"add"},i("walking"))];
    case "fly":case "swim":case "climb":return [op("speed.change",{key,feet:v?+v:null,mode:"floor"})];
    case "hp":return [op("hp.increase",{amount:+v})];
    case "desperate":return [guard(i("bloodied")),...types.filter(t=>t!=="force").map(t=>trait("dr",t))];
    case "tempest":return [guard(i("bloodied")),trait("di","thunder"),trait("di","lightning")];
    case "scales":return [mode("draconic")];
    case "doubleBlade":return [ac(i("doubleBlade"))];
    case "paired":return [ac(calc("gte",i("weapons"),2))];
    case "mediumMaster":return [ac(all(eq(i("dexCap"),2),calc("gte",i("dex"),3),eq(i("armorMode"),"default")))];
    case "defense":return [ac(calc("not",i("bare")))];
    case "heavyAC":return [ac(i("heavy"))];
    case "heavyResist":return [guard(i("heavy")),...physical()];
    case "durable":return [op("armor.bonus",{amount:2},i("concentrating"))];
    case "athlete":return [op("initiative.bonus",{amount:calc("ceil",calc("div",i("prof"),2))},calc("not",i("trained")))];
    case "draconic":return [op("hp.increase",{amount:i("level")}),mode("draconic")];
    case "dance":return [op("armor.mode",{value:"charismatic",formula:{base:10,modifiers:["dex","cha"]}},
      all(bare,calc("or",i("allowShield"),calc("not",i("shield")))))];
    case "umbra":return [
      op("sense.change",{key:"darkvision",feet:calc("if",i("darkvision"),30,60),mode:calc("if",i("darkvision"),"add","floor")})];
    default:return [];
  }
}
export const passiveEvents={143:"umbra",503:"heavyAC",502:"heavyResist",122:"durable",202:"athlete",245:"draconic",862:"dance",879:"dance",1252:"dance"};
const pool=new Set([...subclassData,...talentData].flatMap(d=>d.pass?.split(",")??[]).concat(Object.values(passiveEvents)));
export const grants=new Map(),rules=[];
for(const tag of pool){
  const steps=build(tag);
  if(!steps.length)continue;
  const id="grant."+tag.replaceAll(":",".");
  grants.set(tag,id);
  rules.push({id,on:"actor.prepare",steps});
}
export const plans=compile(rules);
