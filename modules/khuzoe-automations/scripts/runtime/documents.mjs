import {preserveItem} from "./compatibility.mjs";
import {isFallback} from "../editions.mjs";
import {combat as combatService} from "./combat-provider.mjs";
import {scope,values,doc,owner,gm,primary,copy,actorToken,sourceFlags} from "./provider.mjs";
const local=d=>!!(d?.isOwner||game.user?.isGM);
const remote=async (action,data)=>{
 if(!gm()||!combatService()?.socket?.())throw Error("Serve il GM per questa modifica");
 const result=await combatService().socket().executeAsGM(action,data);
 if(result==="gmBlocked")throw Error("Dati non validi o permessi insufficienti per la modifica");
 return result;
};
async function createEmbeddedDocuments(a,type,data,options={}){
 if(local(a))return a.createEmbeddedDocuments(type,data,options);
 if(type!=="ActiveEffect")throw Error("Richiesta la proprietà del documento");
 const list=await remote("createEffects",{actorUuid:a.uuid,effects:data,options});
 // The socket reply can overtake Foundry's embedded-document update.
 // Wait for the acknowledged IDs only. Never resend a creation request.
 const lookup=()=>values(list).map(e=>a.effects.get(e._id??e.id)).filter(Boolean);
 let created=lookup();
 for(const ms of [20,60,120,240,480]){
   if(created.length===data.length)break;
   await new Promise(resolve=>setTimeout(resolve,ms));
   created=lookup();
 }
 if(created.length!==data.length)throw Error("Effetto creato, aggiornamento del bersaglio in ritardo");
 return created;
}
async function updateEmbeddedDocuments(a,type,updates,options={}){
 if(local(a))return a.updateEmbeddedDocuments(type,updates,options);
 if(type!=="ActiveEffect")throw Error("Richiesta la proprietà del documento");
 await remote("updateEffects",{actorUuid:a.uuid,updates});
 return updates.map(x=>a.effects.get(x._id));
}
async function update(d,data,options={}){
 if(local(d))return d.update(data,options);
 if(d.documentName==="ActiveEffect")await updateEmbeddedDocuments(d.parent,d.documentName,[{...data,_id:d.id}],options);
 else if(d.documentName==="Actor"&&Object.keys(data).every(k=>/^system\.attributes\.hp\.(value|temp|tempmax)$/.test(k)&&Number.isFinite(data[k])))
    await remote("updateActor",{actorUuid:d.uuid,updates:data,options});
 else throw Error("Richiesta la proprietà del documento");
 return d;
}
async function deleteEmbeddedDocuments(a,type,ids,options={}){
 if(!ids.length)return [];
 if(local(a))return a.deleteEmbeddedDocuments(type,ids,options);
 if(type!=="ActiveEffect")throw Error("Richiesta la proprietà del documento");
 return remote("removeEffects",{actorUuid:a.uuid,effects:ids,options});
}
async function deleteDocument(d,options={}){
 if(!d)return;
 if(local(d))return d.delete(options);
 return deleteEmbeddedDocuments(d.parent,d.documentName,[d.id],options);
}
async function makeDependent(parent,children){
 for(const child of (Array.isArray(children)?children:[children])){
   if(!parent?.uuid||!child?.uuid||parent.uuid===child.uuid)continue;
   if(child.flags?.dnd5e?.dependentOn===parent.uuid)continue;
   if(local(child)&&child.parent?.documentName==="Scene"&&combatService()?.source==="khuzoe")
     await child.update({"flags.dnd5e.dependentOn":parent.uuid,["flags."+scope+".linkedSceneChild"]:true});
   else if(local(child))await child.setFlag("dnd5e","dependentOn",parent.uuid);
   else await remote("addDependent",{documentUuid:parent.uuid,dependentUuid:child.uuid});
 }
}
function getConcentrationEffect(a,item){
 if(!a||!item)return;
 const list=[...new Set([...values(a.concentration?.effects),...values(a.effects)])];
 return list.find(e=>!e.disabled&&!e.duration?.expired&&
   (e.statuses?.has?.("concentrating")||e.flags?.dnd5e?.type==="concentration"||e.flags?.["midi-qol"]?.isConcentration||values(a.concentration?.effects).includes(e))&&
   (e.origin===item.uuid||e.origin?.startsWith(item.uuid+".")||e.flags?.dnd5e?.itemUuid===item.uuid||e.flags?.["midi-qol"]?.itemUuid===item.uuid));
}
function identifiers(item,ids){
 return values(item?.system?.activities).filter(act=>[act.id,act.identifier,act.midiProperties?.identifier].some(k=>k&&ids.includes(k)));
}
async function visibility(item,ids,hide){
 const patch={};
 for(const a of identifiers(item,ids)){
   patch["system.activities."+a.id+".flags.cat.hidden"]=hide;
   patch["system.activities."+a.id+".midiProperties.automationOnly"]=hide;
 }
 if(Object.keys(patch).length)await update(item,patch);
}
async function createEffects(actor,datas,{unhideActivities=[],rules,...options}={}){
 const effects=datas.map(src=>{
   const data={transfer:false,...copy(src)};
   if(unhideActivities.length&&data.origin){
     data.flags??={};(data.flags[scope]??={}).visible=[...unhideActivities];
   }
   return data;
 });
 const docs=await createEmbeddedDocuments(actor,"ActiveEffect",effects,options);
 if(unhideActivities.length)for(const e of docs){
   const item=await fromUuid(e.origin);
   if(item?.actor&&local(item))await visibility(item,unhideActivities,false);
 }
 return docs;
}
export async function restoreVisibility(e){
 const ids=e?.flags?.[scope]?.visible;
 if(!e.origin||!ids?.length)return;
 const item=await fromUuid(e.origin);
 if(!item?.actor||!local(item))return;
 const stillOpen=values(e.parent?.effects).filter(x=>x.origin===e.origin&&x.id!==e.id).flatMap(x=>x.flags?.[scope]?.visible??[]);
 await visibility(item,ids.filter(id=>!stillOpen.includes(id)),true);
}
export function syntheticItem(data,actor){
 const raw=copy(data?.toObject?.()??data);
 raw._id??=foundry.utils.randomID();
 const item=new CONFIG.Item.documentClass(raw,{parent:actor});
 item.prepareData();item.prepareFinalAttributes?.();
 return item;
}
const slot=(a,n)=>Object.entries(a.system.spells??{}).filter(([k,s])=>s.value>0&&Number(k==="pact"?s.level:k.slice(5))>=n)
 .sort(([x],[y])=>(x==="pact"?1:y==="pact"?-1:x.localeCompare(y)))[0]?.[0];
export const actorUtils={
 getFirstToken:actorToken,getEffects:a=>values(a?.effects),getLevelOrCR:a=>Number(a.system.details?.level??a.system.details?.cr??0),
 getSize:a=>Object.keys(CONFIG.DND5E.actorSizes).indexOf(a?.system?.traits?.size),
 hasUsedReaction:a=>!!combatService()?.hasUsedReaction?.(a),
 getEquivalentSpellSlotName:slot,hasSpellSlots:(a,n=1)=>!!slot(a,n),
 typeOrRace:a=>String(a?.system?.details?.type?.value??a?.system?.details?.race?.name??a?.system?.details?.race??"").toLowerCase(),
 checkTrait:(a,k,v)=>!!a?.system?.traits?.[k]?.value?.has?.(v),
 async applyConditions(a,ids){
   for(const id of ids){
     if(a.statuses?.has(id)||a.system.traits?.ci?.value?.has(id))continue;
     if(local(a))await a.toggleStatusEffect(id,{active:true});
     else {
       const status=await CONFIG.ActiveEffect.documentClass.fromStatusEffect(id);
       await createEffects(a,[status.toObject()]);
     }
   }
 }
};
export const queryUtils={firstOwner:owner,gmUser:gm,isTheGM:primary,hasPermission:d=>local(d)};
export const documentUtils={createEmbeddedDocuments,updateEmbeddedDocuments,deleteEmbeddedDocuments,update,deleteDocument,makeDependent,
 getIdentifier:d=>sourceFlags(d)?.identifier??d?.system?.identifier};
export const effectUtils={createEffects,getConcentrationEffect};
export const getSaveDC=act=>Number(act?.save?.dc?.value??act?.item?.actor?.system?.attributes?.spell?.dc??act?.actor?.system?.attributes?.spell?.dc??act?.actor?.system?.attributes?.spelldc??10);
export const itemUtils={syntheticItem,getSaveDC,unhideActivities:(item,ids)=>visibility(item,ids,false),rehideActivities:(item,ids)=>visibility(item,ids,true),
 async enchantItem(item,raw){const [e]=await createEmbeddedDocuments(item,"ActiveEffect",[{...raw,type:"enchantment",transfer:false}]);return e;}};

// 2024 imports also use opaque activity IDs. Match those against the actual
// source once during application, never by display name or when opening a roll.
async function importedActivityIds(item,current,sourceActivities){
 const activities=current.system.activities??{};
 const extras=Object.keys(activities).filter(id=>!sourceActivities[id]&&!/^dnd5eactivity\d{3}$/.test(id));
 if(!extras.length||!Object.keys(sourceActivities).length)return [];
 const original=current._stats?.compendiumSource??current.flags?.core?.sourceId;
 const identifier=item.system.identifier;
 const match=doc=>doc?.type===item.type&&doc.system?.identifier===identifier;
 const ids=new Set();
 async function inspect(uuid){
   const doc=await fromUuid(uuid);
   if(!match(doc)||doc.system.source?.rules!=="2024")return;
   const stock=doc.toObject().system.activities??{};
   for(const id of extras)if(stock[id]?.type===activities[id].type)ids.add(id);
 }
 try{
   if(original?.startsWith("Compendium."))await inspect(original);
   // Some importers drop the source UUID. A matching identifier alone is
   // insufficient. Only hide IDs also present in the official 2024 entry.
   const packs={spell:["spells24"],feat:["classes24","feats24","monsterfeatures24"],weapon:["equipment24"]};
   for(const name of packs[item.type]??[]){
     if(ids.size)break;
     const pack=game.packs?.get("dnd5e."+name);
     if(!pack?.getIndex||pack.visible===false)continue;
     const index=await pack.getIndex({fields:["system.identifier"]});
     for(const row of values(index).filter(match))await inspect("Compendium.dnd5e."+name+".Item."+row._id);
   }
 }catch(error){console.warn("Khuzoe | Attività di origine non verificabili",item.name,error);}
 return [...ids];
}
// Transfer automation fields only. Never replace the character's identity, quantity,
// biography, advancement data, spent uses or flags belonging to other modules.
export function automationService(supported){
 return {getConfigValue:(d,k)=>sourceFlags(d)?.config?.[k],
 async updateItem(item,{source}={}){
   if(!local(item)||source!==scope)throw Error("Sorgente o permesso non valido");
   if(preserveItem(item))throw Error("Configurazione protetta. Verifica la compatibilità dalla bacchetta Khuzoe sulla scheda.");
   const def=supported(item);
   if(!def?.uuid?.startsWith("Compendium."+scope+"."))throw Error("Oggetto non riconosciuto");
   const src=await fromUuid(def.uuid);
   if(!src||src.type!==item.type||sourceFlags(src)?.automation?.source!==scope||
      (def.rules&&src.system?.source?.rules&&String(src.system.source.rules)!==String(def.rules)))throw Error("Sorgente non compatibile");
   const data=src.toObject(),current=item.toObject(),system={};
   const fallback=isFallback(item,def);
   for(const k of ["activities","uses","activation","range","target","duration","actionType","damage","save","identifier"])
     if(data.system[k]!==undefined)system[k]=data.system[k];
   // Keep the source ID set independent when appending player activities.
   if(system.activities)system.activities={...system.activities};
   // A generic spell profile has no daily counter. Innate casts keep their
   // per-item limit, recovery schedule and spent uses when linked.
   if(system.uses&&current.system.uses){
     if(item.type==="spell"&&current.system.method==="innate"&&current.system.uses.max&&!system.uses.max){
       system.uses=current.system.uses;
     }else system.uses.spent=current.system.uses.spent??0;
   }
   for(const [id,act] of Object.entries(system.activities??{})){
     const old=current.system.activities?.[id];
     if(old?.uses?.spent&&act.uses)act.uses.spent=old.uses.spent;
   }
   for(const [id,act] of Object.entries(current.system.activities??{})){
     if(!system.activities||id in system.activities)continue;
     // Never discard a custom activity because its name matches a translated
     // activity in the other edition. The picker hides verified duplicates.
     const duplicate=!fallback&&Object.values(data.system.activities??{}).some(a=>a.type===act.type&&a.name===act.name);
     if(act.flags?.[scope]?.manualOnly||(!duplicate&&!act.flags?.cat?.hidden&&!act.flags?.[scope]))system.activities[id]=act;
     else system.activities["-="+id]=null;
   }
   const flags={...data.flags,...current.flags,
     [scope]:{...current.flags?.[scope],...data.flags?.[scope]},
     cat:{...current.flags?.cat,...data.flags.cat,config:{...data.flags.cat?.config,...current.flags?.cat?.config}}};
   // Keep the imported edition on system.source. The copied macro references
   // and this marker identify the installed implementation independently.
   if(fallback){
     flags[scope].editionFallback="2014";
     const replaced=await importedActivityIds(item,current,data.system.activities??{});
     if(replaced.length)flags[scope].replacedActivities=replaced;
   }else if(current.flags?.[scope]?.editionFallback){
     flags[scope].editionFallback=null;
     flags[scope].replacedActivities=[];
   }
   if(data.flags.dnd5e?.riders)flags.dnd5e={...flags.dnd5e,riders:data.flags.dnd5e.riders};
   const effects=[...(data.effects??[]),...(current.effects??[]).filter(e=>!e.flags?.cat&&!e.flags?.[scope]&&!data.effects?.some(f=>f._id===e._id))];
   return item.update({flags,system,effects},{diff:false});
 }};
}
