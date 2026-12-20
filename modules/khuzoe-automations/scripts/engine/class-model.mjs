// No document writes or roll providers in this module.
import {classDefinitions} from "./class-library.mjs";
import {plans,poolIds,profileKey} from "../blocks/classes.mjs";
export const calculate=(name,input)=>plans.runSync("class."+name,input);
import {engineEdition,indexEdition} from "../editions.mjs";
export const scope="khuzoe-automations";
export const norm=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const values=x=>Array.from(x?.values?.()??Object.values(x??{}));
export const key=(edition,id)=>edition+":"+norm(id);
// Only cache the normalized catalog key. Ownership, choices, policies and
// suppressed effects are evaluated on every use, including after a sheet edit.
const itemKeys=new WeakMap();
export function itemKey(item){
 const edition=engineEdition(item),id=item.system.identifier,old=itemKeys.get(item);
 if(old&&old.edition===edition&&old.id===id)return old.value;
 const value=key(edition,id);
 itemKeys.set(item,{edition,id,value});
 return value;
}
const byKey=new Map(classDefinitions.map(s=>[key(s.edition,s.id),s]));
for(const s of classDefinitions)indexEdition("feat",s.id,s.edition);
const alias=(ed,slug,id)=>{const s=byKey.get(key(ed,id));if(s){byKey.set(key(ed,slug),s);indexEdition("feat",slug,ed);}};
for(const [a,id] of [["artificer-infusions","infuse-item"],
 ["ki-points","ki"],["song-of-rest-d4","song-of-rest"]])alias(2014,a,id);
alias(2024,"focus-points","monks-focus");
export function definition(item){
 if(item?.flags?.[scope]?.subOrigin||item?.flags?.[scope]?.talentOrigin)return;
 const sys=item?.system;
 if(!sys?.identifier||item.type!=="feat"||["monster","race","background","origin"].includes(sys.type?.value))return;
 return byKey.get(itemKey(item));
}
export function classDocument(a,cls){
 const match=v=>norm(v)===norm(cls)||(cls?.endsWith("-sidekick")&&norm(v)===norm(cls.split("-")[0]));
 return a?.classes?.[cls]??values(a?.items).find(t=>t.type==="class"&&match(t.system?.identifier));
}
export function level(a,cls){
 const n=Number(classDocument(a,cls)?.system?.levels);
 return n>0?n:0;
}
export function ownerClass(item,s=definition(item)){
 const candidates=s?.classes??[],a=item.actor;
 const fixed=item.flags?.[scope]?.classChoice?.cls??item.flags?.[scope]?.classOrigin??item.system?.classIdentifier;
 const id=candidates.find(c=>norm(c)===norm(fixed));
 if(id)return id;
 const grant=item.flags?.dnd5e?.advancementOrigin?.split?.(".")[0];
 const origin=grant&&a?.items?.get?.(grant);
 const linked=candidates.find(c=>norm(c)===norm(origin?.system?.identifier));
 if(linked)return linked;
 const present=candidates.filter(c=>level(a,c));
 if(present.length===1)return present[0];
 return candidates.length===1?candidates[0]:undefined;
}
// D&D5e reads bonuses.overall only when the maximum is being calculated.
// Adjust the prepared value on fixed-HP sheets. Never write the source maximum.
export function addMaximumHP(hp,amount){
 if(!hp||!Number.isFinite(amount)||!amount)return;
 if(Number.isFinite(hp.max))hp.max+=amount;
 else if(hp.bonuses)hp.bonuses.overall=hp.bonuses.overall?hp.bonuses.overall+" + "+amount:String(amount);
 else hp.tempmax=Number(hp.tempmax??0)+amount;
}
export const actorLevel=a=>Number(a?.system?.details?.level??a?.system?.details?.cr)||1;
export const mod=(a,ability)=>Number(a?.system?.abilities?.[ability]?.mod)||0;
export const prof=a=>Number(a?.system?.attributes?.prof)||2;
export const dc=(a,k)=>8+prof(a)+mod(a,k);
export function featureLevel(item,s=definition(item)){
 const cls=ownerClass(item,s);
 return (cls&&level(item.actor,cls))||actorLevel(item.actor);
}
export function martialDie(level,modern=false){
 return calculate("martial",{rank:Number(level)||0,modern:!!modern});
}
export const bardDie=l=>calculate("bard",{rank:Number(l)||0});
export const monkSpeed=l=>calculate("monkSpeed",{rank:Number(l)||0});
export const sparkDie=l=>calculate("spark",{rank:Number(l)||0});
export {sorceryCost} from "../blocks/classes.mjs";
export {poolIds};
export function poolCandidates(actor,kind,item){
 if(kind==="self")return item?[item]:[];
 const ids=poolIds[kind]??[];
 const found=values(actor?.items).filter(f=>f.type==="feat"&&ids.includes(norm(f.system?.identifier))&&f.system?.uses?.max);
 const matches=found.filter(f=>f.system.source?.rules===item?.system?.source?.rules);
 const candidates=matches.length?matches:found;
 const cls=item&&ownerClass(item);
 const byClass=cls&&candidates.filter(f=>ownerClass(f)===cls);
 return byClass?.length?byClass:candidates;
}
export function featureProfile(item,s){
 const cls=ownerClass(item,s),rank=featureLevel(item,s);
 return plans.runSync(profileKey(s),{rank,class:cls??null},{
   "pool.exists":({pool,excludeSource})=>poolCandidates(item.actor,pool,item).some(t=>!excludeSource||t.id!==item.id)
 });
}
export function usePlan(item,s){
 const uses=featureProfile(item,s).uses;
 return uses?[String(uses[0]),uses[1]]:undefined;
}
export function actionPlan(item,original){
 const s=definition(item);
 const a=item.actor;
 if(!a?.system||item.type!=="feat")return original;
 if(!s){
   if(norm(item.system.identifier)==="recklessattack"&&item.system.source?.rules==="2014")
     return {...original,kind:"sheet",changes:[],button:"special",personal:true};
   if(norm(item.system.identifier)==="secondwind"&&level(a,"warrior-sidekick")&&!level(a,"fighter")&&original)
     return {...original,uses:[level(a,"warrior-sidekick")>=20?"2":"1",[["sr","recoverAll",""]],true]};
   if(norm(item.system.identifier)==="patientdefense"&&original)return {...original,button:"bonus",personal:true};
   return original;
 }
 const changes=[];
 if(s.changes?.length)plans.runSync("class.passive."+s.edition+"."+s.id,{},{
   "modifier.add":({property,values})=>{changes.push([property,...values]);}
 });
 const result={kind:"sheet",changes,classDef:s};
 const profile=featureProfile(item,s);
 if(profile.uses)result.uses=[String(profile.uses[0]),[[profile.uses[1],"recoverAll",""]],false];
 if(profile.button){result.button=profile.button;result.personal=profile.personal;}
 return result;
}
export const completeCost=activity=>!!(values(activity?.consumption?.targets).length||activity?.consumption?.spellSlot);
export function matchingEffect(actor,id){
 return values(actor.effects).find(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&e.flags?.[scope]?.expandedSpell?.identifier===id);
}
export function creatureKind(a){return a.system?.details?.type?.value??a.system?.details?.type;}
export function spellClass(item){
 const sys=item?.system;
 return norm(sys?.classIdentifier||sys?.sourceClass||sys?.sourceItem?.system?.identifier||sys?.sourceItem);
}
export function turnKey(combat=globalThis.game?.combat){
 return combat?.started?[combat.id,combat.round,combat.turn].join("."):"";
}

const classGroups={"Barbaro":"barbarian","Druido":"druid","Ladro":"rogue","Expert Sidekick":"expert-sidekick","Monaco":"monk",
 "Artefice":"artificer","Bardo":"bard","Chierico":"cleric","Ranger":"ranger","Stregone":"sorcerer","Guerriero":"fighter",
 "Mago":"wizard","Paladino":"paladin","Spellcaster Sidekick":"spellcaster-sidekick","Warlock":"warlock","Warrior Sidekick":"warrior-sidekick"};
export function classDocumentData(row){
 const spec=row.rule?.feature,cls=classGroups[row.group];
 if(!spec||!cls||!spec.classes.includes(cls)||norm(row.name)!==norm(spec.id)||row.edition!==spec.edition)return;
 return {name:row.name,type:"feat",system:{identifier:spec.id,type:{value:"class"},source:{rules:String(row.edition)}},flags:{[scope]:{classOrigin:cls}}};
}
