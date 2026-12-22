// No hooks or document writes here. Match by identifier, independent of title.
import {indexEdition} from "../editions.mjs";
import {scope,key,itemKey,norm,values,mod} from "./class-model.mjs";
import {talentData} from "./talent-data.mjs";
import {plans as sheetPlans,talentProfile} from "../blocks/sheet.mjs";
import {response} from "../blocks/response-events.mjs";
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
       plan.changes.push(amount===undefined?[stat]:subject==null?[stat,amount]:[stat,subject,amount]);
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
 const inherited=response("origin",{row:d.row??null});
 const source=inherited&&values(a.items).find(t=>talent(t)?.row===inherited);
 const mods=Object.fromEntries(["str","dex","con","int","wis","cha"].map(k=>[k,mod(a,k)]));
 return response("ability",{configured:configOf(item).ability??null,ability:d.ability??null,
   inherited:configOf(source).ability??null,score:chosenScore(item)??null,
   from:d.select?.from??null,casting:a.system.attributes?.spellcasting??null,mods})??undefined;
}
export {markSkills,artisan} from "../blocks/rolls.mjs";
export {styles} from "../blocks/response-events.mjs";
export const talentSpellId=t=>norm(t?.system?.identifier||t?.name);
