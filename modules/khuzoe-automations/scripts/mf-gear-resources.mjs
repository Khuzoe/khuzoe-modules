import {values,scope,toolkit} from "./runtime/provider.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {compatibleReactionRoll} from "./runtime/variants.mjs";
import {plans} from "./blocks/gear.mjs";
import {response} from "./blocks/response-events.mjs";

export const canonical=s=>String(s??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
export const available=i=>!!i&&!i.isSuppressed&&!i.disabled&&!i.flags?.[scope]?.manualOnly;
export const named=(actor,name)=>values(actor?.items).find(i=>available(i)&&canonical(i.name)===canonical(name));
export const worn=i=>response("worn",{available:available(i),equipped:i?.system?.equipped===true,attuned:i?.system?.attuned===true});
export const dailyKey=()=>response("day",{seconds:Number(globalThis.game?.time?.worldTime)||0});
export function spent(a,key){
 const val=a.flags?.[scope]?.gear?.[key];
 return response("spent",{period:val?.period??null,date:val?.date??null,today:dailyKey(),marked:!!val});
}
export async function spend(a,key,period=response("period",{key})){
 if(spent(a,key))return false;
 const updated=await a.setFlag(scope,"gear."+key,{date:dailyKey(),period});
 if(updated===false||updated===null)throw Error("Uso non confermato.");
 return true;
}
export const refund=(a,key)=>a.unsetFlag(scope,"gear."+key);
export async function resetGear(a,long){
 const patch={};
 for(const [key,value] of Object.entries(a.flags?.[scope]?.gear??{})){
   if(plans.runSync("gear.reset",{period:value?.period??null,long:!!long}))patch["flags."+scope+".gear.-="+key]=null;
 }
 if(Object.keys(patch).length)await a.update(patch);
}
export function fracture(a,id){
 const feat=named(a,response("grant").feature);
 if(!feat||typeof id!=="string")return;
 const grant=plans.runSync("gear.freeCast",{items:[canonical(feat.name)],spell:id,spent:spent(a,canonical(id))});
 if(!grant)return;
 for(const item of values(a.itemTypes?.spell??a.items)){
   const level=Number(item.system?.level);
   if(!response("grantItem",{available:available(item),type:item.type??null,identifier:item.system?.identifier??null,
     requested:id,level:Number.isFinite(level)?level:null,grantedLevel:grant.level}))continue;
   if(item.flags?.cat?.automation?.source&&item.flags.cat.automation.source!==scope)continue;
   const activity=values(item.system.activities).find(x=>x.type==="utility"&&!x.flags?.cat?.hidden&&
     !x.flags?.[scope]?.payment&&!x.flags?.[scope]?.saveOnly&&!x.midiProperties?.automationOnly&&
     compatibleReactionRoll(item,x)&&!x.damage?.parts?.length&&!x.damage?.includeBase&&!x.healing?.formula);
   if(activity)return {item,activity,grant};
 }
}
export async function castFracture(actor,id,targets,chain=[]){
 const key=canonical(id);
 return withDocumentLock(actor,"mf-fracture-"+key,async()=>{
   const candidate=fracture(actor,id);
   const reaction=candidate?.grant.reaction;
   if(!candidate||!actor.isOwner||!plans.runSync("gear.fractureReady",{targets:targets.length,reaction:!!reaction,
     spent:!!reaction&&!!toolkit().utils.actorUtils.hasUsedReaction(actor)}))return;
   if(!await spend(actor,key,candidate.grant.period))return;
   let committed=false;
   try{
     const options={mfFracture:true,...(reaction?{isReaction:true,khuzoeReaction:true,khuzoeChain:[...chain,actor.uuid]}:{})};
     const w=await toolkit().utils.workflowUtils.completeActivityUse(candidate.activity,targets,{
       config:{consume:false,scaling:false,spell:{slot:"spell"+candidate.grant.level}},consumeUsage:false,
       consumeResources:false,spellSlot:false,fast:true,dialog:{configure:false},options:{workflowOptions:options}
     });
     const result=response("grantOutcome",{created:!!w,aborted:!!w?.aborted,countered:!!w?.workflowOptions?.khuzoeCountered});
     committed=result.commit;
     if(result.completed)return w;
   }finally{if(!committed)await refund(actor,key);}
 });
}
