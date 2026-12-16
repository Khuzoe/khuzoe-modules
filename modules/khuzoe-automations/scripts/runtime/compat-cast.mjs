import {syntheticItem} from "./documents.mjs";
import {scope} from "./provider.mjs";
import {canonical,transient} from "./migration.mjs";
import {reviewed} from "./migration-signatures.mjs";
let lookup;
export const setModelResolver=f=>{lookup=f;};
export const oldModules=()=>["midi-qol","dae","cat","chris-premades","itemacro"].filter(k=>globalThis.game?.modules?.get?.(k)?.active);
export async function runtimeActivity(a){
 const item=a?.item,profile=item?.flags?.[scope]?.compatibility;
 if(!profile||!item?.actor||oldModules().length||item.flags?.[scope]?.manualOnly)return;
 const raw=item.toObject(),key=profile.key;
 let source;
 if(reviewed[key]?.model){
   const def=lookup?.(item);
   if(reviewed[key].modelRules&&def?.rules!==reviewed[key].modelRules)return;
   const uuid=def?.uuid;
   if(!uuid?.startsWith("Compendium."+scope+"."))return;
   source=(await fromUuid(uuid))?.toObject();
 }
 const runtime=await transient(raw,source,a.id);
 if(!runtime||canonical(raw)!==canonical(item.toObject())||oldModules().length)return;
 const temp=syntheticItem(runtime.data,item.actor);
 const candidate=temp.system.activities.get(runtime.id);
 if(!candidate||candidate.item===item||candidate.item?.flags?.[scope]?.compatibility)return;
 return candidate;
}
