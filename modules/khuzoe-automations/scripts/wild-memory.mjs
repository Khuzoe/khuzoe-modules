import {values,scope} from "./runtime/provider.mjs";
import {ginevraEffect,setGinevraCharges,GINEVRA_EFFECT} from "./ginevra-charges.mjs";

const adverse = new Set(["blinded","charmed","deafened","exhaustion","frightened","grappled",
  "incapacitated","paralyzed","petrified","poisoned","prone","restrained","stunned"]);
const negative = effect => values(effect.statuses).some(id=>adverse.has(id));
// Foundry 14 can set transfer=true even on a native status created
// directly on the Actor. Only effects embedded in items are passives here.
const active = effect => effect.parent?.documentName!=="Item" && !effect.disabled && !effect.isSuppressed && !effect.duration?.expired;
const stamp = effect => [effect.origin??"",effect.name,values(effect.statuses).sort().join(",")].join("|");

export function retainEmbrace(host,data) {
  const effect = ginevraEffect(host);
  const item = effect && values(host.items).find(i=>i.uuid===effect.origin && i.system?.identifier==="abbraccio-di-ginevra");
  if (!item || !Array.isArray(data.items) || !Array.isArray(data.effects)) return;
  if (!data.items.some(i=>i._id===item.id)) data.items.push(item.toObject());
  if (!data.effects.some(e=>e.flags?.cat?.identifier===GINEVRA_EFFECT)) data.effects.push(effect.toObject());
}

export async function connectEmbrace(shape,original,state) {
  const prior=ginevraEffect(original), effect=ginevraEffect(shape);
  if (!prior || !effect) return;
  const item=values(shape.items).find(i=>i.system?.identifier==="abbraccio-di-ginevra");
  if (!item) return;
  if (effect.origin!==item.uuid) await effect.update({origin:item.uuid},{khuzoeWildShape:true});
  state.embrace={id:prior.id,charges:prior.flags?.[scope]?.charges??0,shapeId:effect.id};
}

export function snapshotForm(shape,state) {
  const effect=ginevraEffect(shape);
  return {
    conditions:values(shape.effects).filter(e=>active(e)&&negative(e)).map(e=>e.toObject()),
    embrace:state.embrace && effect && state.embrace.shapeId===effect.id ?
      {...state.embrace,value:effect.flags?.[scope]?.charges??0}:null
  };
}

export async function restoreForm(original,snapshot) {
  const current=values(original.effects).filter(active), present=new Set(current.map(stamp));
  const statuses=new Set(current.flatMap(e=>values(e.statuses)));
  const additions=[];
  for(const effect of snapshot.conditions) {
    const key=stamp(effect);
    if(present.has(key)||values(effect.statuses).every(k=>statuses.has(k)))continue;
    present.add(key);
    for(const id of values(effect.statuses))statuses.add(id);
    const {_id,_stats,...data}=effect;
    additions.push({...data,transfer:false});
  }
  if(additions.length)await original.createEmbeddedDocuments("ActiveEffect",additions,{khuzoeWildShape:true});
  const carry=snapshot.embrace, effect=ginevraEffect(original);
  if(carry && effect && effect.id===carry.id && carry.value!==carry.charges){
    const current=Number(effect.flags?.[scope]?.charges??0);
    await setGinevraCharges(original,Math.min(100,Math.max(0,current+carry.value-carry.charges)),{value:current,effectId:effect.id});
  }
}
