import {engineEdition} from "../editions.mjs";
import {plans} from "../blocks/equipment.mjs";
const profile=item=>plans.runSync("equipment.profile",{
  type:item?.type??null,identifier:item?.system?.identifier??null,
  edition:item?.type==="spell"?Number(engineEdition(item))||null:null
});
const empty=a=>a.type==="attack"&&!a.attack?.type?.value&&!a.damage?.parts?.length;
function template(item,key) {
  const s=item?.system, base=s?.damage?.base;
  const bonus=Number(s?.magicalBonus??0);
  return plans.runSync("equipment.weapon",{
    profile:key,base:!!s?.type?.baseItem,count:!!base?.number,sides:!!base?.denomination,
    custom:!!base?.custom?.enabled,bonus:Number.isFinite(bonus)?bonus:null,
    emptyAttack:Object.values(s?.activities??{}).some(empty)
  });
}
export function missingNeedle(item) {
  return !!template(item,profile(item));
}

// Patch the cast copy only. Never persist a replacement Item on an actor.
export function supplyNeedle(data,plan=template(data,profile(data))) {
  if(!plan)return data;
  const s=data.system,{damage,attack}=plan;
  s.type={...s.type,value:plan.category,baseItem:plan.base};
  s.properties=[...new Set([...(s.properties??[]),...plan.traits])];
  s.magicalBonus=String(plan.bonus);
  s.damage={...s.damage,base:{...s.damage?.base,number:damage.count,denomination:damage.sides,types:[damage.type],bonus:"",custom:{enabled:false,formula:""}}};
  for(const a of Object.values(s.activities))if(empty(a)){
    a.attack={...a.attack,ability:"",flat:false,type:{value:attack.mode,classification:attack.kind}};
    a.damage={...a.damage,includeBase:attack.includeBase};
    a.consumption={...a.consumption,spellSlot:attack.slot};
  }
  return data;
}

export function sessionItem(item,id) {
  const key=profile(item);
  if(!key)return;
  if(key==="missingWeapon"){
    const raw=item.toObject(),plan=template(raw,key);
    if(plan)return supplyNeedle(raw,plan);
    return;
  }
  const raw=item.toObject(), actions=raw.system.activities, current=actions[id];
  const strike=Object.values(actions).find(a=>a.type==="attack"&&a.damage?.parts?.length);
  const plan=plans.runSync("equipment.spell",{profile:key,activity:current?.type??null,
    strike:!!strike,damage:!!current?.damage?.parts?.length,slot:current?.consumption?.spellSlot??null});
  if(!plan)return;
  actions[id]={...current,type:"attack",target:strike.target,range:strike.range,
    attack:{...strike.attack,type:{value:plan.mode,classification:plan.kind}},damage:{...strike.damage,includeBase:plan.includeBase}};
  return raw;
}
