import {values,scope} from "./provider.mjs";
// Scene documents do not all use D&D5e's DependentDocumentMixin. Register
// only children linked by Khuzoe. The system already deletes registered
// dependents on the primary GM and keeps the actor effects in the same set.
const collections={Region:"regions",AmbientLight:"lights",Token:"tokens",MeasuredTemplate:"templates"};
const byChild=new Map();
export function installLinks(){
 const registry=globalThis.dnd5e?.registry?.dependents??game.dnd5e?.registry?.dependents;
 if(!registry?.track)throw Error("Registro D&D5e delle dipendenze assente");
 const detach=d=>{
   const old=byChild.get(d.uuid);
   if(old){registry.untrack(old,d);byChild.delete(d.uuid);}
 };
 const track=d=>{
   const id=d.flags?.dnd5e?.dependentOn;
   if(!id&&!byChild.has(d.uuid))return;
   if(id&&byChild.get(d.uuid)===id)return;
   detach(d);
   if(!id||d.parent?.documentName!=="Scene"||!d.flags?.[scope]?.linkedSceneChild||
     d.documentName==="Token"&&d.actorLink||!id.includes(".ActiveEffect."))return;
   registry.track(id,d);
   byChild.set(d.uuid,id);
 };
 for(const [type,collection]of Object.entries(collections)){
   Hooks.on("create"+type,track);
   Hooks.on("update"+type,(d,updates)=>{if(updates.flags)track(d);});
   Hooks.on("delete"+type,detach);
   for(const scene of values(game.scenes))for(const d of values(scene[collection]))track(d);
 }
}
