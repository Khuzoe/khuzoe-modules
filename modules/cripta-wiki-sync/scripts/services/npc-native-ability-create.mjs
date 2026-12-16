import {nativePatchMissingPaths} from "./npc-native-model.mjs";
import {npcNativeSnapshotEnabled} from './npc-native-snapshot.mjs';

const sourceOf=document=>JSON.parse(JSON.stringify(document.toJSON?.()??document.toObject(true)));
const missing=(source,wanted)=>["name","type","img","system","flags","effects"].filter(key=>Object.hasOwn(wanted,key)).flatMap(path=>nativePatchMissingPaths(source,{path,op:'set',value:wanted[path]}));

// Drafts created with the earlier generator carried defaults from all three
// schemas. Remove just these redundant defaults before the strict comparison.
// The same shape must be checked on the first write and on a retry.
function forNativeModel(input) {
 const data=structuredClone(input);
 for(const a of Object.values(data.system?.activities??{})){
  // Only SaveActivity supports onSave on an effect link, including for utility powers without damage.
  if(a.type!=="save")for(const link of a.effects??[])if(link.onSave===false)delete link.onSave;
  const d=a.damage;
  if(!d||!["attack","damage","save"].includes(a.type))continue;
  if(a.type==="attack"&&d.critical?.allow===true)delete d.critical.allow;
  if(a.type==="save"&&d.critical?.allow===false&&d.critical.bonus===""&&Object.keys(d.critical).length===2)delete d.critical;
  if(a.type!=="attack"&&d.includeBase===false)delete d.includeBase;
  if(a.type!=="save"&&["none","half","full"].includes(d.onSave))delete d.onSave;
 }
 return data;
}

// This path is used only for newly generated pilot abilities. Existing Items
// are never replaced or deleted. Retrying verifies the same transfer identity.
export async function createVerifiedNpcAbility(actor,command,data,existing=null) {
 if(command.nativeAbilityVersion!==1||!npcNativeSnapshotEnabled(command.campaignId,actor))return{status:"failed",error:"Creazione nativa non compatibile con questo NPC."};
 data=forNativeModel(data);
 if(existing){const lost=missing(sourceOf(existing),data);return lost.length?{status:"conflict",error:`La capacità esiste già ma alcuni valori sono cambiati (${lost.join(", ")}). Verificala in Foundry: non è stata creata una seconda copia.`}:{status:"applied",actor};}
 try {
  const ItemClass=globalThis.CONFIG?.Item?.documentClass;
  if(!ItemClass)throw new Error("Modello Item non disponibile.");
  const detached=new ItemClass(structuredClone(data),{parent:actor,strict:true});
  const lost=missing(sourceOf(detached),data);
  if(lost.length)throw new Error(`Il modello non conserva ${lost.join(", ")}.`);
 }catch(error){return{status:"failed",error:`Capacità non creata: ${error.message}`};}
 let created;
 try {
  const result=await actor.createEmbeddedDocuments("Item",[structuredClone(data)],{criptaWikiSyncCommand:true});
  created=result?.[0];if(!created)throw new Error("Foundry non ha restituito la capacità creata.");
  const saved=actor.items?.get?.(created.id)||created,lost=missing(sourceOf(saved),data);
  if(lost.length)throw new Error(`Foundry non ha conservato ${lost.join(", ")}.`);
  return{status:"applied",actor};
 }catch(error){
  if(created){
   try {
    const identity=sourceOf(created).flags?.["cripta-wiki-sync"]?.transferId;
    if(!created.id||identity!==command.target?.transferId)throw new Error("Identità della nuova capacità non verificabile.");
    await actor.deleteEmbeddedDocuments("Item",[created.id],{criptaWikiSyncCommand:true});
   }catch(rollback){return{status:"failed",error:`${error.message} Ripristino incompleto: ${rollback.message}. Verifica la nuova capacità in Foundry.`};}
  }
  return{status:"failed",error:`Capacità non creata: ${error.message}`};
 }
}
