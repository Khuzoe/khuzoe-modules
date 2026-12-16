import {allowed,owns,hidden,quantity,category} from "./model.js";
import {byIcon,kinds} from "./catalog.js";
import {iconPath,isHex} from "./tint.js";

export class InputError extends Error {}
function check(ok,key){
  if(!ok)throw new InputError(key);
}

export const writable=actor=>allowed(actor)&&actor.canUserModify?.(game.user,"update")!==false;
export const editable=(actor,item)=>writable(actor)&&owns(actor,item)&&!hidden(item)
  &&item.canUserModify?.(game.user,"update")!==false;

function imageFor({id,color}){
  check(byIcon.has(id)&&(color===""||isHex(color)),"PickIcon");
  return iconPath(id,color);
}

// Only construct known physical document types. Never copy a compendium item's
// activities, effects or identifier just because the user chose similar art.
export function itemData(actor,draft){
  check(writable(actor),"Denied");
  const {name,kind,qty,bag}=draft;
  const img=imageFor(draft);
  check(typeof name==="string"&&name.trim()&&name.length<=100&&!/[\x00-\x1f<>]/.test(name),"BadName");
  check(typeof kind==="string"&&Object.hasOwn(kinds,kind),"BadType");
  const [type,subtype]=kinds[kind];
  check(Number.isSafeInteger(qty)&&qty>0&&(type!=="container"||qty===1),"BadQuantity");
  const system={quantity:qty};
  if(draft.weight!==undefined){
    check(Number.isFinite(draft.weight)&&draft.weight>=0&&["kg","lb"].includes(draft.units),"BadMeasure");
    system.weight={value:draft.weight,units:draft.units};
  }
  if(draft.price!==undefined){
    check(Number.isFinite(draft.price)&&draft.price>=0&&["cp","sp","ep","gp","pp"].includes(draft.currency),"BadMeasure");
    system.price={value:draft.price,denomination:draft.currency};
  }
  if(subtype)system.type={value:subtype};
  if(bag){
    const target=actor.items.get(bag);
    check(owns(actor,target)&&target.type==="container"&&quantity(target)>0,"BagChanged");
    system.container=target.id;
  }
  return {name:name.trim(),type,system,img};
}

export async function saveDraft(actor,draft,edit=null){
  if(edit){
    const {item,oldImage}=edit;
    check(editable(actor,item),"Denied");
    check(item.img===oldImage,"ImageChanged");
    const img=imageFor(draft);
    if(img===oldImage)return item;
    const updated=await item.update({img});
    check(updated,"NotSaved");
    return updated;
  }
  const data=itemData(actor,draft);
  const created=await actor.createEmbeddedDocuments("Item",[data],{renderSheet:false});
  check(created?.[0]?.id,"NotSaved");
  return created[0];
}

// The remaining value is derived by 5e. Only the spent count is persisted.
export function counters(item){
  if(!item||hidden(item))return [];
  const rows=[];
  if(category(item)&&item.type!=="container"&&Number.isSafeInteger(quantity(item))){
    rows.push({key:"quantity",value:quantity(item),max:Number.MAX_SAFE_INTEGER});
  }
  function add(uses,key,label){
    const max=Number(uses?.max);
    if(!Number.isSafeInteger(max)||max<1)return;
    const spent=Number(uses.spent??(max-Number(uses.value??max)));
    if(!Number.isSafeInteger(spent)||spent<0)return;
    rows.push({key,label,max,spent,value:Math.max(0,max-spent)});
  }
  add(item.system.uses,"uses");
  for(const a of item.system.activities?.values?.()??[]){
    if(!/^[a-zA-Z0-9_-]+$/.test(a.id??"")||a.isRider||a.flags?.cat?.hidden||a.midiProperties?.automationOnly)continue;
    add(a.uses,"activity:"+a.id,a.name||a.type);
  }
  return rows;
}

export async function adjust(actor,item,expected,step){
  if(!editable(actor,item)||!expected||![1,-1].includes(step))return false;
  const row=counters(item).find(c=>c.key===expected.key);
  if(!row||row.value!==expected.value||row.max!==expected.max||row.spent!==expected.spent)return false;
  const value=row.value+step;
  if(value<0||value>row.max)return false;
  if(row.key==="quantity")return !!await item.update({"system.quantity":value});
  const path=row.key==="uses"?"system.uses.spent":`system.activities.${row.key.slice(9)}.uses.spent`;
  return !!await item.update({[path]:row.max-value});
}
