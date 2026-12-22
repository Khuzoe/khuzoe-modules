import {response,protectionTypes} from "../blocks/response-events.mjs";
// A small compatibility layer for the values actually stored on 2014 sheets.
// Never evaluate an expression taken from an effect. Only the exact condition
// used by Protection from Evil and Good is supported.
const own="khuzoe-automations",old="midi-qol",cpr="chris-premades";
const namespaces=[own,old];
const list=x=>Array.from(x?.values?.()??[]);
export const enabledFlag=v=>v===true||v===1||v==="1"||v==="true";
const condition="['"+protectionTypes.join("','")+"'].includes(raceOrType)";
export function isProtection(v){
 return typeof v==="string"&&v.length<180&&v.replaceAll('"',"'").replaceAll(" ","")===condition;
}
export function appliesProtection(target,source){
 if(!target||!source||!namespaces.some(n=>isProtection(target.flags?.[n]?.grants?.disadvantage?.attack?.all)))return false;
 const type=source.system?.details?.type;
 return response("protected",{type:String(type?.value??type??"").trim().toLowerCase()});
}
export function customFlag(target,c,current,delta,changes){
 if(target?.documentName!=="Actor"||!changes||typeof c?.key!=="string")return;
 // Use the temporary prepared result only. Never rewrite a source effect.
 const m=/^flags\.(?:midi-qol|khuzoe-automations)\.(potentCantrip|magicResistance\.all|superSaver\.dex|(?:grants\.)?(?:advantage|disadvantage)\.(?:attack\.(?:all|[mr][ws]ak|str|dex|con|int|wis|cha)|ability\.(?:save|check)\.(?:all|str|dex|con|int|wis|cha)|skill\.[a-z]{3}|concentration|deathSave))$/.exec(c.key);
 if(!m)return;
 if(/^(?:0|1|true|false)$/.test(String(c.value)))changes[c.key]=enabledFlag(c.value)?1:0;
 else if(m[1]==="grants.disadvantage.attack.all"&&isProtection(c.value))changes[c.key]=c.value;
}
export function potent(w){
 return w.item?.type==="spell"&&w.item.system?.level===0&&
   namespaces.some(n=>enabledFlag((w.actor??w.item.actor)?.flags?.[n]?.potentCantrip));
}
export function evades(a,id){
 return !!id&&namespaces.some(n=>enabledFlag(a?.flags?.[n]?.superSaver?.[id]));
}
export function attackAbility(a,mode,id){
 return !!id&&namespaces.some(n=>enabledFlag(a?.flags?.[n]?.[mode]?.attack?.[id]));
}
export function checkMinimum(a,id){
 const values=namespaces.map(n=>Number(a?.flags?.[n]?.min?.ability?.check?.[id]));
 return Math.max(0,...values.filter(x=>Number.isInteger(x)&&x>=1&&x<=20));
}
export function rollBonus(a,concentration=false){
 for(const n of namespaces){
   const f=a?.flags?.[n],s=String((concentration?f?.concentrationSaveBonus:f?.grants?.attack?.bonus?.all)??"").trim();
   if(/^[+-]?(?:\d{1,3}|[1-9]d(?:4|6|8|10|12|20)(?:[+-]\d{1,2})?)$/.test(s))return s;
 }
}
export function saveAdvantage(w,a,ability){
 if(response("spellResistance",{spell:w.item?.type==="spell",resistant:namespaces.some(n=>{
   const f=a?.flags?.[n]?.magicResistance;return enabledFlag(f?.all)||enabledFlag(f?.[ability]);
 })}))return true;
 const cr=a?.flags?.[cpr]?.CR,protection=appliesProtection(a,w.actor);
 if(!cr&&!protection)return false;
 const statuses=new Set();
 const read=eff=>{for(const id of list(eff?.statuses))statuses.add(id)};
 const act=w.activity;
 for(const e of list(act?.applicableEffects))read(e);
 for(const ref of list(act?.effects))read(ref.statuses?ref:w.item?.effects?.get?.(ref._id??ref.id??ref));
 // Restrict inference to known identifiers, never description substrings.
 const inferred=response("inferStatus",{id:String(w.item?.system?.identifier??"")});
 if(inferred)statuses.add(inferred);
 return [...statuses].some(s=>response("saveGuard",{status:String(s),resistant:enabledFlag(cr?.[s]),protected:protection}));
}
// The legacy template flag describes a combat modifier only. Never grant
// map visibility or ignore a wall, fog of war, a hidden token or a user ACL.
export function darknessModifiers(source,defender,feet,adv,dis){
 if(!Number.isFinite(feet)||!source?.center||!defender?.center)return;
 const scene=source.document?.parent??source.parent;
 if(!scene?.regions?.size)return;
 const sees=(actor,magical)=>{
   const ranges=actor?.system?.attributes?.senses?.ranges;
   const num=x=>Number.isFinite(Number(x))?Number(x):0;
   return response("sense",{feet,magical:!!magical,dark:num(actor?.flags?.[cpr]?.senses?.magicalDarkness),
     blind:num(ranges?.blindsight),tremor:num(ranges?.tremorsense),trueSight:num(ranges?.truesight)});
 };
 for(const t of list(scene.regions)){
   const vis=t.flags?.[cpr]?.template?.visibility??t.flags?.[own]?.visibility;
   if(!vis?.obscured||t.disabled)continue;
   const point=x=>({x:x.center.x,y:x.center.y,elevation:x.document?.elevation??x.elevation??0});
   const from=point(source),to=point(defender);
   if(!t.testPoint?.(from)&&!t.testPoint?.(to)&&!t.segmentizeMovementPath?.([from,to],[{x:0,y:0}])?.length)continue;
   const outcome=response("obscurity",{sourceSees:sees(source.actor,vis.magicalDarkness),defenderSees:sees(defender.actor,vis.magicalDarkness)});
   if(outcome.disadvantage)dis.add("obscured target");
   if(outcome.advantage)adv.add("obscured attacker");
 }
}

// Resolve the known legacy Hold Person marker from the originating item.
// No arbitrary formula or user-supplied DC is executed on another client.
export const holdTemplate="turn=end,label=Hold Person (End of Turn),allowIncapacitated=true,rollType=save,saveAbility=wis,saveDC=$activity.dc,saveDamage=nodamage,saveCount=1-,saveMagic=true,rollMode=public,";
export function bindHold(c,src){
 if(c.key!=="flags.midi-qol.OverTime"||c.type!=="custom"||c.value!==holdTemplate||
    src?.system?.identifier!=="hold-person"||src.type!=="spell")return;
 const saves=list(src.system.activities).filter(a=>a.save?.ability?.has?.("wis")||a.save?.ability?.includes?.("wis"));
 const dc=Number((saves.length===1?saves[0]?.save.dc?.value:undefined)??src.actor?.system?.attributes?.spell?.dc);
 if(!Number.isInteger(dc)||dc<=0||dc>100)return;
 return {...c,value:holdTemplate.replace("$activity.dc",String(dc))};
}
