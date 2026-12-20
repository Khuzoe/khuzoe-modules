// No hooks or document writes here. Match by identifier, independent of title.
import {indexEdition} from "../editions.mjs";
import {scope,key,itemKey,norm,values,mod} from "./class-model.mjs";
import {talentData} from "./talent-data.mjs";
import {plans as sheetPlans,talentProfile} from "../blocks/sheet.mjs";
const byName=new Map(talentData.map(d=>[key(d.edition,d.id),d]));
for(const d of talentData)indexEdition("feat",d.id,d.edition);
const byRule=new Map(talentData.map(d=>[d.n,d]));
export const talentRule=d=>d&&({id:d.n,edition:d.edition,type:"feat",group:"targets",event:"talent",talent:d});
export const talentRules=()=>talentData.map(d=>talentRule(structuredClone(d)));
export const knownTalent=r=>r?.type==="feat"&&byRule.get(r.id)?.edition===r.edition;
export const talentEntry=row=>talentRule(byName.get(key(row.edition,row.name)));
export function talent(item){
 const sys=item?.system,flags=item?.flags?.[scope];
 if(item?.type!=="feat"||!sys?.identifier||flags?.classOrigin||flags?.subOrigin)return;
 if(["class","monster","race","background","vehicle","enchantment"].includes(sys.type?.value))return;
 const d=byName.get(itemKey(item));
 if(!d||flags?.talentOrigin&&flags.talentOrigin!==d.row)return;
 return d;
}
export function talentDocument(row){
 const d=row.rule?.talent;
 if(!d)return;
 return {name:row.name,type:"feat",system:{identifier:d.id,source:{rules:String(d.edition)},type:{value:"feat"}},
    flags:{[scope]:{talentOrigin:d.row}}};
}
export const elements = Object.freeze({acid:"Acido",cold:"Freddo",fire:"Fuoco",lightning:"Fulmine",thunder:"Tuono"});
export function legacyAffinity(item,effect) {
  if(item?.type!=="feat"||item.system?.identifier!=="elemental-adept"||!effect?.transfer)return;
  const changes=values(effect.system?.changes??effect.changes);
  const c=changes[0];
  if(changes.length===1 && c.key==="system.traits.idr.value" && Object.hasOwn(elements,c.value))return c.value;
}
export function legacyElements(item){
  return values(item?.effects).filter(e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired).map(e=>legacyAffinity(item,e)).filter(Boolean);
}
export function selectedElements(item) {
  const configured=configOf(item).affinity;
  return Array.isArray(configured)&&configured.length ? configured.filter(k=>Object.hasOwn(elements,k)) : legacyElements(item);
}
export function ownBonus(e){
 const f=e?.flags?.[scope];
 return !!(f?.sheetChoice||f?.sheetTransfer);
}
export function talentPlan(item,d,base){
 // Keep the existing ASI and permanent effects. The button manages cast and
 // resource choices without paying for configuration or debiting twice.
 const profile=talentProfile(d.row,base);
 const plan={kind:"sheet",changes:[],select:d.select,talent:d};
 if(profile){
   sheetPlans.runSync(profile,{},{
     "sheet.bonus":({stat,subject,amount})=>{
       plan.changes.push(subject==null?[stat,amount]:[stat,subject,amount]);
     },
     "sheet.abilityChoice":({from,save,limit})=>{plan.select={from:[...from],save,limit};}
   });
 }else{
   plan.changes=base?.changes??[];
   plan.select=base?.select??d.select;
 }
 if(d.stock){
   const [max,recovery]=d.stock.split(".");
   plan.uses=[max==="B"?"@prof":max,[[recovery,"recoverAll",""]],false];
 }
 if(d.recipe){plan.button="special";plan.personal=false;}
 return plan;
}
export const configOf=item=>item?.flags?.[scope]?.talentChoice??{};
export const chosenScore=item=>values(item?.effects).find(e=>!e.disabled&&e.flags?.[scope]?.sheetChoice)?.flags[scope].sheetChoice;
export function talentAbility(a,item,d){
 const configured=configOf(item).ability;
 if(configured&&["str","dex","con","int","wis","cha"].includes(configured))return configured;
 if(["str","dex","con","int","wis","cha"].includes(d.ability))return d.ability;
 if(d.ability==="strong")return mod(a,"str")>=mod(a,"con")?"str":"con";
 const inherited=[55,89].includes(d.row)?97:[52,53,54].includes(d.row)?82:null;
 if(inherited){
   const f=values(a.items).find(t=>talent(t)?.row===inherited);
   if(configOf(f).ability)return configOf(f).ability;
 }
 const score=chosenScore(item);
 if(d.ability!=="mental"&&score)return score;
 const keys=d.ability==="mental"?["int","wis","cha"]:d.select?.from??["int","wis","cha"];
 const casting=a.system.attributes?.spellcasting;
 return keys.includes(casting)?casting:[...keys].sort((x,y)=>mod(a,y)-mod(a,x))[0];
}
export {markSkills,artisan} from "../blocks/rolls.mjs";
export const styles={114:"archery",115:"defense",116:"dueling",117:"great",118:"interception",119:"protection",120:"thrown",121:"unarmed",139:"two",148:"blind"};
export const talentSpellId=t=>norm(t?.system?.identifier||t?.name);
