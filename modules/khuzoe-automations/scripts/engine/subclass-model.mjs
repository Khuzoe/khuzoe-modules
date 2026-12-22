// Exact sheet identifiers only. Localised titles are display data.
import {scope,norm,values,level,actorLevel,mod,prof,bardDie,martialDie,key,itemKey} from "./class-model.mjs";
import {subclassData,sharedSubclasses} from "./subclass-data.mjs";
import {indexEdition} from "../editions.mjs";
import {plans as scaling,classChecks} from "../blocks/scaling.mjs";
import {recipeFormula} from "../blocks/recipes-language.mjs";
export {branches,possibleTypes,types} from "../blocks/recipes-language.mjs";
const index=new Map(),catalogue=new Map();
for(const d of subclassData){
 indexEdition("feat",d.id,d.edition);
 const k=key(d.edition,d.id);
 if(!index.has(k))index.set(k,[]);
 index.get(k).push(d);
 catalogue.set("subclass-"+d.n,d);
}
const shared=new Map(sharedSubclasses.map(([ed,id,cls])=>[key(ed,id),{id,cls}]));
export const subclassRules=()=>subclassData.map(d=>subRule(structuredClone(d)));
export const subChoices=f=>f?.flags?.[scope]?.subChoice??{};
export const subRule=d=>d&&({type:"feat",edition:d.edition,id:"subclass-"+d.n,sub:d,group:"targets",event:"subclass"});
export function knownSubclassRule(r){return r?.type==="feat"&&catalogue.get(r.id)?.edition===r.edition;}
export function catalogueRule(row){
 const list=index.get(key(row.edition,row.name))??[];
 const sub=norm(row.group?.split(" / ").at(-1));
 return subRule(list.find(d=>norm(d.sub)===sub)??(list.length===1?list[0]:undefined));
}
export function subclassDocument(row){
 const d=row.rule?.sub;
 if(!d&&row.rule){
   const existing=shared.get(key(row.edition,row.name));
   if(existing)return {type:"feat",name:row.name,system:{identifier:existing.id,source:{rules:String(row.edition)},type:{value:"class"}},
     flags:{[scope]:{classOrigin:existing.cls}}};
 }
 if(d)return {type:"feat",name:row.name,system:{identifier:d.id,source:{rules:String(d.edition)},type:{value:"class"}},
    flags:{[scope]:{subOrigin:d.n}}};
}
const same=(first,next)=>["recipe","event","pass","cost"].every(k=>first[k]===next[k])&&
 JSON.stringify(first.spells)===JSON.stringify(next.spells)&&JSON.stringify(first.stock)===JSON.stringify(next.stock);
export function subclass(item){
 if(item?.type!=="feat"||!item.system?.identifier||["monster","race","background","origin"].includes(item.system.type?.value))return;
 const list=index.get(itemKey(item));
 if(!list)return;
 const explicit=item.flags?.[scope]?.subOrigin;
 if(explicit)return list.find(d=>d.n===explicit);
 if(item.flags?.[scope]?.classOrigin)return;
 if(list.length===1){
   const row=list[0].n,checks=classChecks.get(row);
   if(checks&&!scaling.runSync("scaling.matches",{row,classes:checks.filter(cls=>level(item.actor,cls))}))return;
   return list[0];
 }
 const a=item.actor;
 const from=item.flags?.dnd5e?.advancementOrigin?.split?.(".")[0];
 const origin=from&&a?.items?.get?.(from);
 const sub=norm(origin?.system?.identifier??item.system.subclassIdentifier);
 const matches=(d,value)=>value&&(norm(d.sub)===value||value===norm(d.cls+d.sub));
 const exact=list.filter(d=>matches(d,sub));
 if(exact.length===1)return exact[0];
 const attached=values(a?.itemTypes?.subclass??a?.items).filter(f=>f.type==="subclass").map(f=>norm(f.system.identifier));
 const chosen=list.filter(d=>attached.some(v=>matches(d,v)));
 if(chosen.length===1)return chosen[0];
 const classes=list.filter(d=>level(a,d.cls));
 if(classes.length===1)return classes[0];
 // Identical options can share the implementation, never guess a domain damage type.
 if(list.every(d=>d.cls===list[0].cls&&same(d,list[0])))return list[0];
}
export const rank=(a,d)=>level(a,d.cls)||actorLevel(a);
const profile=d=>scaling.runSync("scaling.profile",{row:d.n??null,stat:d.stat??null,class:d.cls??null});
export const ability=d=>profile(d).ability;
export function subclassSheet(item,d){
 const plan={kind:"sheet",changes:[],sub:d};
 if(d.stock){
   const [max,recovery]=Array.isArray(d.stock)?d.stock:d.stock.split(".");
   const stock=scaling.runSync("scaling.stock",{maximum:max,recovery});
   plan.uses=[stock.maximum,[[stock.period,stock.mode,""]],stock.spent];
 }
 if(d.recipe){
   plan.button=profile(d).activation;plan.personal=false;
 }
 return plan;
}
export function numbers(actor,d){
 const L=d.row?actorLevel(actor):rank(actor,d),B=prof(actor),[S,D,C,I,W,H]=["str","dex","con","int","wis","cha"].map(k=>mod(actor,k));
 const K=martialDie(L,d.edition===2024),J=bardDie(L);
 const Q=martialDie(L,true);
 const floors=scaling.runSync("scaling.minimums",{cha:H,wis:W,int:I});
 return {L,B,S,D,C,I,W,H,K,J,Q,...floors,maxhp:Number(actor.system.attributes?.hp?.effectiveMax??actor.system.attributes?.hp?.max??0)};
}
export function expression(i,raw){
 return recipeFormula(raw,{stats:i.stats,number:i.number,symbiotic:i.symbiotic,count:i.targets.length});
}

let enabled=()=>false;
export const setSubclassPolicy=fn=>{enabled=fn;};
export function feats(a){
 const m=new Map();
 if(!a||!enabled())return m;
 for(const f of values(a.itemTypes?.feat??a.items)){
   const d=subclass(f);
   if(!d||f.disabled||f.isSuppressed||f.flags?.[scope]?.manualOnly||!enabled(f,d))continue;
   m.set(d.n,f);
 }
 return m;
}
