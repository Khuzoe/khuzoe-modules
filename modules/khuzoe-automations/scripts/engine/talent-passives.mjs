import {values,norm,scope,addMaximumHP} from "./class-model.mjs";
import {talent,configOf,styles,selectedElements} from "./talent-model.mjs";
import {types} from "./subclass-model.mjs";

let check=()=>false;
export const setTalentPolicy=fn=>{check=fn;};
export const enabled=()=>check();
export function activeTalents(a){
 const m=new Map();
 if(!a||!enabled())return m;
 for(const f of values(a.itemTypes?.feat??a.items)){
    const d=talent(f);
    if(!d||f.isSuppressed||f.disabled||f.flags?.[scope]?.manualOnly||!check(f,d))continue;
    if((d.row===140||d.row===25)&&m.has(d.row)){
      (m.copies??=[]).push([d.row,f]);
    }else m.set(d.row,f);
 }
 return m;
}
export function affinities(feats){
 const all=selectedElements(feats.get(25));
 if(!feats.copies)return all;
 return [...new Set([...all,...feats.copies.flatMap(([n,f])=>n===25?selectedElements(f):[])])];
}
export function fightingStyles(a,feats){
 const set=new Set();
 for(const [row,f] of feats){
    const value=styles[row]??(row===73?configOf(f).style:null);
    if(value)set.add(value);
 }
 if(!set.size)return set;
 for(const f of values(a.itemTypes?.feat??a.items)){
    const flags=f.flags?.[scope];
    if(!flags||flags.manualOnly||f.isSuppressed||f.disabled)continue;
    const cls=flags.classChoice?.option,sub=flags.subChoice?.style;
    if(["archery","defense","dueling","thrown"].includes(cls))set.delete(cls);
    if(["archery","defense","dueling"].includes(sub))set.delete(sub);
 }
 return set;
}
export const equipped=(a,type)=>values(a.itemTypes?.[type]??a.items).filter(t=>t.type===type&&t.system.equipped);
export const bloodied=a=>{
 const hp=a?.system?.attributes?.hp,maximum=hp?.effectiveMax??hp?.max;
 return maximum>0&&hp.value<=maximum/2;
};
export const doubleBlade=t=>[t?.system?.type?.baseItem,t?.system?.identifier,t?.name].some(k=>["doublebladedscimitar","scimitardoublebladed"].includes(norm(k)));
const floor=(o,k,n)=>{if(o&&!(Number(o[k])>=n))o[k]=n;};
const add=(o,k,n)=>{if(o&&n)o[k]=o[k]?o[k]+" + "+n:String(n);};
// Only mutate derived data at the initial effects phase. Removing the feat
// or changing a choice reverses the grant on the next preparation.
export function prepareTalents(a){
 const feats=activeTalents(a);
 if(!feats.size)return;
 const s=a.system,{movement:m,ac,hp,senses}=s.attributes??{};
 const ranges=senses?.ranges;
 const armor=equipped(a,"equipment").map(t=>t.system.type?.value);
 const bare=!armor.some(k=>["heavy","light","medium"].includes(k));
 const feet=(v,obj=m)=>v*(obj?.units==="m"?0.3:1);
 const trait=(key,v)=>s.traits?.[key]?.value?.add?.(v);
 const tokens=new Set(),styles=fightingStyles(a,feats);
 for(const [row,t] of feats.copies?[...feats,...feats.copies]:feats){
   const d=talent(t),c=configOf(t);
   for(const v of d.pass?.split(",")??[])tokens.add(v);
   for(const k of c.skill??[])floor(s.skills?.[k],"value",1);
   for(const k of c.expertise??[])floor(s.skills?.[k],"value",2);
   for(const k of c.language??[])trait("languages",k);
   for(const k of c.weapons??[])trait("weaponProf",k);
   for(const k of c.tool??[])tokens.add("tool:"+k);
   if(row!==25)for(const k of c.affinity??[])trait("dr",k);
   if(row===140)for(const key of c.asi??[]){
     const stat=s.abilities?.[key];if(stat)stat.value=Number(stat.value)+1;
   }
 }
 if(styles.has("defense")&&!bare)add(ac,"bonus",1);
 if(styles.has("blind"))tokens.add("blind:10");
 for(const tok of tokens){
   const [key,v]=tok.split(":");
   switch(key){
     case "armor":case "weapon":trait(key+"Prof",v);break;
     case "lang":trait("languages",v);break;
     case "expert":floor(s.skills?.[v],"value",2);break;
     case "tool":{
       const tool=globalThis.CONFIG?.DND5E?.tools?.[v];
       if(s.tools&&tool?.ability){
         s.tools[v]??={value:0,ability:tool.ability,bonuses:{check:""}};
         floor(s.tools[v],"value",1);
       }
       break;
     }
     case "walk":if(m?.walk>0)m.walk=Number(m.walk)+feet(+v);break;
     case "climb":floor(m,"climb",Number(m?.walk??0));break;
     case "blind":floor(ranges,"blindsight",feet(+v,senses));break;
     case "true":floor(ranges,"truesight",feet(+v,senses));break;
     case "darkPlus":if(ranges)ranges.darkvision=Number(ranges.darkvision??0)+feet(60,senses);break;
     case "hp":addMaximumHP(hp,+v);break;
     case "desperate":if(bloodied(a))for(const t of types)if(t!=="force")trait("dr",t);break;
     case "tempest":if(bloodied(a)){trait("di","thunder");trait("di","lightning");}break;
     case "scales":if(ac&&bare&&["","default"].includes(ac.calc))ac.calc="draconic";break;
     case "doubleBlade":if(equipped(a,"weapon").some(doubleBlade))add(ac,"bonus",1);break;
     case "paired":if(equipped(a,"weapon").filter(t=>/M$/.test(t.system.type?.value)&&!t.system.properties?.has?.("two")).length>=2)add(ac,"bonus",1);break;
     case "mediumMaster":{
       const medium=equipped(a,"equipment").find(t=>t.system.type?.value==="medium");
       const dex=Math.floor((Number(s.abilities?.dex?.value??10)-10)/2);
       if(medium&&medium.system.armor?.dex===2&&dex>=3&&ac?.calc==="default")add(ac,"bonus",1);
       break;
     }
   }
 }
}
