import {engineEdition} from "../editions.mjs";
// Patch the cast copy only. Never persist a replacement Item on an actor.
export function missingNeedle(item) {
  const s=item?.system, base=s?.damage?.base;
  return item?.type==="weapon" && s?.identifier==="ago-nevra-gil" && !s.type?.baseItem &&
    !base?.number && !base?.denomination && !base?.custom?.enabled &&
    Number(s.magicalBonus??0)===0 && Object.values(s.activities??{}).some(a=>a.type==="attack"&&!a.attack?.type?.value&&!a.damage?.parts?.length);
}
export function supplyNeedle(data) {
  if(!missingNeedle(data))return data;
  const s=data.system;
  s.type={...s.type,value:"martialM",baseItem:"shortsword"};
  s.properties=[...new Set([...(s.properties??[]),"mgc","fin","lgt"])];
  s.magicalBonus="2";
  s.damage={...s.damage,base:{...s.damage?.base,number:1,denomination:6,types:["piercing"],bonus:"",custom:{enabled:false,formula:""}}};
  for(const a of Object.values(s.activities))if(a.type==="attack"&&!a.attack?.type?.value&&!a.damage?.parts?.length){
    a.attack={...a.attack,ability:"",flat:false,type:{value:"melee",classification:"weapon"}};
    a.damage={...a.damage,includeBase:true};
    a.consumption={...a.consumption,spellSlot:false};
  }
  return data;
}

// Imported 2014 cards can put the slot on a utility and the attack on a
// separate bonus action. Use one activity on cast, retaining the original cost.
export function sessionItem(item,id) {
  if(item?.type==="weapon"&&item.system?.identifier==="ago-nevra-gil"){
    const raw=item.toObject();
    if(missingNeedle(raw))return supplyNeedle(raw);
  }
  if(item?.type!=="spell"||item.system?.identifier!=="spiritual-weapon"||engineEdition(item)==="2024")return;
  const raw=item.toObject(), actions=raw.system.activities, current=actions[id];
  const strike=Object.values(actions).find(a=>a.type==="attack"&&a.damage?.parts?.length);
  if(current?.type!=="utility"||!strike||current.damage?.parts?.length||current.consumption?.spellSlot===false)return;
  actions[id]={...current,type:"attack",target:strike.target,range:strike.range,
    attack:{...strike.attack,type:{value:"melee",classification:"spell"}},damage:{...strike.damage,includeBase:false}};
  return raw;
}
