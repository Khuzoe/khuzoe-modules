import {values,norm,scope} from "./class-model.mjs";
import {talent,configOf,styles,selectedElements} from "./talent-model.mjs";
import {grantPassives} from "./grants.mjs";
import {plans} from "../blocks/progression.mjs";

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
    if(!set.has(cls)&&!set.has(sub))continue;
    const duplicate=plans.runSync("progress.style",{class:cls??null,subclass:sub??null});
    if(duplicate.class)set.delete(cls);
    if(duplicate.subclass)set.delete(sub);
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
// Only mutate derived data at the initial effects phase. Removing the feat
// or changing a choice reverses the grant on the next preparation.
export function prepareTalents(a){
 const feats=activeTalents(a);
 if(!feats.size)return;
 const s=a.system;
 const armor=equipped(a,"equipment").map(t=>t.system.type?.value);
 const {bare}=plans.runSync("progress.armor",{armor:armor.filter(Boolean)});
 const tokens=new Set(),styles=fightingStyles(a,feats);
 const grants={
   "proficiency.floor":({group,keys,minimum})=>{
     for(const k of keys)if(group==="tool")tokens.add("tool:"+k);else floor(s.skills?.[k],"value",minimum);
   },
   "trait.add":({key,values})=>{for(const v of values)s.traits?.[key]?.value?.add?.(v);},
   "score.increase":({keys,amount})=>{for(const key of keys){
     const stat=s.abilities?.[key];if(stat)stat.value=Number(stat.value)+amount;
   }}
 };
 for(const [row,t] of feats.copies?[...feats,...feats.copies]:feats){
   const d=talent(t),c=configOf(t);
   for(const v of d.pass?.split(",")??[])tokens.add(v);
   if(c.skill||c.expertise||c.language||c.weapons||c.tool||c.affinity||c.asi)
     plans.runSync("progress.talentChoices",{row,skills:values(c.skill),expertise:values(c.expertise),languages:values(c.language),
       weapons:values(c.weapons),tools:values(c.tool),affinities:values(c.affinity),scores:values(c.asi)},grants);
 }
 if(styles.size||tokens.has("defense"))plans.runSync("progress.styleGrants",{styles:[...styles]},{
   "trait.toggle":({tag,enabled})=>{if(enabled)tokens.add(tag);else tokens.delete(tag);}
 });
 grantPassives(a,tokens,{
   bare,
   get bloodied(){return bloodied(a);},
   get doubleBlade(){return equipped(a,"weapon").some(doubleBlade);},
   get weapons(){return equipped(a,"weapon").filter(t=>/M$/.test(t.system.type?.value)&&!t.system.properties?.has?.("two")).length;},
   get dexCap(){return equipped(a,"equipment").find(t=>t.system.type?.value==="medium")?.system.armor?.dex??null;}
 });
}
