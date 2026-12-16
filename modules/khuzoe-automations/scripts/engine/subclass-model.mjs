// Exact sheet identifiers only. Localised titles are display data.
import {scope,norm,values,level,actorLevel,mod,prof,bardDie,martialDie,key,itemKey} from "./class-model.mjs";
import {subclassData,sharedSubclasses} from "./subclass-data.mjs";
import {indexEdition} from "../editions.mjs";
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
   if(list[0].n===9&&level(item.actor,"rogue")&&!level(item.actor,"ranger"))return;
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
export const ability=d=>d.stat??({fighter:[563,565].includes(d.n)?"str":"int",barbarian:"con",rogue:d.n===1242?"int":"dex",wizard:"int",artificer:"int",monk:"wis",ranger:"wis",cleric:"wis",druid:"wis"})[d.cls]??"cha";
const resources={B:"@prof","2B":"2*@prof",I:"max(1,@abilities.int.mod)",superiority:"4+min(2,floor((@classes.fighter.levels+1)/8))",ward:"max(1,2*@classes.wizard.levels+@abilities.int.mod)"};
export function subclassSheet(item,d){
 const plan={kind:"sheet",changes:[],sub:d};
 if(d.stock){
   const [max,recovery]=Array.isArray(d.stock)?d.stock:d.stock.split(".");
   plan.uses=[resources[max]??max,[[recovery,"recoverAll",""]],false];
 }
 if(d.recipe){
   plan.button=d.n===109?"bonus":d.n===221?"action":"special";plan.personal=false;
 }
 return plan;
}
export function numbers(actor,d){
 const L=d.row?actorLevel(actor):rank(actor,d),B=prof(actor),[S,D,C,I,W,H]=["str","dex","con","int","wis","cha"].map(k=>mod(actor,k));
 const K=martialDie(L,d.edition===2024),J=bardDie(L);
 const Q=6+2*[5,11,17].filter(n=>L>=n).length;
 return {L,B,S,D,C,I,W,H,K,J,Q,maxH:Math.max(1,H),maxW:Math.max(1,W),maxI:Math.max(1,I),maxhp:Number(actor.system.attributes?.hp?.effectiveMax??actor.system.attributes?.hp?.max??0)};
}
export function expression(i,raw){
 const {L,W,K}=i.stats,X=Number(i.number??0);
 const last=(n,a,b)=>L>=n?a:b;
 const forms={samurai:last(15,15,last(10,10,5)),whip:(X+1)+"d10",jolt:last(15,"4d6","2d6"),spirit:(2+Number(L>=10)+Number(L>=14))+"d6",
  cleaver:last(14,"2d6","1d6"),tree:(2+Number(L>=9)+Number(L>=16))+"d6",divine:last(14,"2d8","1d8"),
  whispers:[2,3,5,8][[5,10,15].filter(n=>L>=n).length]+"d6",
  stars:last(10,"2d8+W","1d8+W"),land:(2+Number(L>=10)+Number(L>=14))+"d6",
  spores:(i.symbiotic?2:1)+"d"+(4+2*[6,10,14].filter(n=>L>=n).length),
  oceandice:Math.max(1,W)+"d6",breath:(L>=11?3:2)+"d"+K,twiceXd10:2*X+"d10",sunburst:(2+2*X)+"d6",
  dreadful:last(11,"1d6","1d4"),drake:last(15,"10d6","8d6"),swarm:last(11,"1d8","1d6"),
  wails:Math.ceil(Math.ceil(L/2)/2)+"d6",tentacle:last(10,"2d8","1d8"),spellfire:last(6,"1d4+H+L","1d4+H"),flare:last(6,"1d8","1d4"),
  count:i.targets.length,telepathy:60*L,vessel:7200*i.stats.B};
 const s=String(forms[raw]??raw),keys={...i.stats,count:i.targets.length,X};
 return s.replace(/maxhp|max[HIW]|count|[LBSDCIWHKJQXMV]/g,k=>String(keys[k])).replaceAll("+-","-");
}
export const possibleTypes={
 physical:["bludgeoning","piercing","slashing"],holy:["radiant","necrotic"],nature:["cold","fire","lightning"],
 standard:["acid","cold","fire","lightning","thunder"],storm:["lightning","thunder"],dragon:["acid","cold","fire","lightning","poison"],
 genie:["bludgeoning","cold","fire","thunder"],scion:["psychic","poison","necrotic"],solar:["fire","radiant"]
};
possibleTypes.monk=possibleTypes.standard;
possibleTypes.energy=[...possibleTypes.standard,"necrotic","poison","psychic","radiant"];
possibleTypes.all=[...new Set(Object.values(possibleTypes).flat().concat("force"))];
export const types=possibleTypes.all;
export function branches(recipe){
 return recipe.split("|").map(part=>{
  const [label,body]=part.includes(">")?part.split(">"):["",part];
  return {label,steps:body.split(";").map(s=>s.trim().split(/\s+/))};
 });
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
