// Foundry handles stay in the adapter. The program can request one reservation
// but never read its receipt, name another actor or redirect an update.
import {reserveResources,refundResources,commitResources} from "./resource-transactions.mjs";

export function reservation(actor,{workflow,item}={}){
  let pending;
  async function reserve(cost){
    if(pending)return false;
    pending=await reserveResources(actor,{...cost,workflow});
    return !!pending;
  }
  async function settle(fn){
    const id=pending;
    if(!id)return;
    pending=null;
    await fn(id);
  }
  return {
    ports:{
      "reaction.reserve":()=>reserve({reaction:true}),
      "resource.reserve":({amount})=>!!item&&Number.isSafeInteger(amount)&&amount>0&&reserve({item,amount}),
      "resource.commit":()=>settle(commitResources)
    },
    rollback:()=>settle(refundResources),
    get pending(){return !!pending;}
  };
}

// A port writes only to the pending roll. Roll results and native options stay
// local, including the marker used to identify exactly one additional die pool.
export function extraDice({count,sides,type,magical},tag){
  return {parts:[count+"d"+sides],data:{},situational:false,
    options:{type,types:[type],properties:magical?["mgc"]:[],...(tag?{[tag]:true}:{})}};
}
