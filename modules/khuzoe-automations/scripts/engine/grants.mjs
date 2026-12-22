import {addMaximumHP,prof} from "./class-model.mjs";
import {plans,grants} from "../blocks/grants.mjs";
const floor=(o,k,n)=>{if(o&&!(Number(o[k])>=n))o[k]=n;};
const add=(o,k,n)=>{if(o&&n)o[k]=o[k]?o[k]+" + "+n:String(n);};
const feet=(n,obj)=>n*(obj?.units==="m"?0.3:1);
export function grantPassives(actor,tokens,facts){
 if(!tokens.size)return;
 const s=actor.system,{movement,init,hp,ac,senses}=s.attributes??{},ranges=senses?.ranges;
 const proficiency=({group,key,value})=>{
   if(group==="skill")return floor(s.skills?.[key],"value",value);
   if(group==="save")return floor(s.abilities?.[key],"proficient",value);
   const tool=globalThis.CONFIG?.DND5E?.tools?.[key];
   if(s.tools&&tool?.ability){
     s.tools[key]??={value:0,ability:tool.ability,bonuses:{check:""}};
     floor(s.tools[key],"value",value);
   }
 };
 const host={
  "proficiency.floor":proficiency,
  "trait.add":({key,value})=>{s.traits?.[key]?.value?.add?.(value);},
  "resistance.bypass":({type})=>{s.traits?.dr?.bypasses?.add?.(type);},
  "armor.bonus":({amount})=>add(ac,"bonus",amount),
  "armor.mode":({value,formula})=>{
    if(!ac)return;
    if(formula){ac.calc="custom";ac.formula=[formula.base,...formula.modifiers.map(k=>"@abilities."+k+".mod")].join(" + ");}
    else ac.calc=value;
  },
  "initiative.bonus":({amount})=>add(init,"bonus",amount),
  "initiative.floor":({mode})=>floor(init?.roll,"mode",mode),
  "sense.change":({mode,key,feet:n})=>{
    if(!ranges)return;
    const value=feet(n,senses);
    if(mode==="add")ranges[key]=Number(ranges[key]??0)+value;
    else floor(ranges,key,value);
  },
  "speed.change":({mode,key,feet:n})=>{
    if(!movement)return;
    const value=n===null?Number(movement.walk??0):feet(n,movement);
    if(mode==="add")movement[key]=Number(movement[key])+value;
    else floor(movement,key,value);
  },
  "hp.increase":({amount})=>addMaximumHP(hp,amount)
 };
 for(const tag of tokens){
   const id=grants.get(tag);
   if(!id){
     // Tool proficiency chosen on the sheet, outside the fixed catalog.
     if(tag.startsWith("tool:"))proficiency({group:"tool",key:tag.slice(5),value:1});
     continue;
   }
   const input={};
   for(const path of plans.describe(id).inputs){
     const key=path.slice(6);
     if(["dex","cha","wis","int"].includes(key))input[key]=Math.floor((Number(s.abilities?.[key]?.value??10)-10)/2);
     else if(key==="armorMode")input[key]=ac?.calc??null;
     else if(key==="walking")input[key]=movement?.walk>0;
     else if(key==="darkvision")input[key]=ranges?.darkvision>0;
     else if(key==="prof")input[key]=prof(actor);
     else if(key==="trained")input[key]=!!init?.value;
     else input[key]=facts[key]??null;
   }
   plans.runSync(id,input,host);
 }
}
