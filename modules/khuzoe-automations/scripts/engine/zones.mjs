import {khuzoeLog} from "../diagnostics.mjs";
import {combat as combatService} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {zones as legacy} from "./zone-rules.mjs";
import {spellAreas} from "./spell-library.mjs";
import {effectChanges,expiryFlags} from "./effect-adapter.mjs";
import {makeRoll} from "./spell-tools.mjs";
import {updateDocumentSafely} from "../cat-compat.mjs";
const zones={...legacy,...spellAreas};
import {synthetic,followupOptions} from "./bindings.mjs";
import {createSpellArea} from "../persistent-spell-areas.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {sceneUnitsPerFoot} from "../geometry.mjs";
import {combatTurnKey,isCombatExecutor} from "../combat-events.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

const scope="khuzoe-automations",doc=t=>t?.document??t;
const list=c=>Array.from(c?.values?.()??[]);
const read=r=>r?.flags?.[scope]?.spellArea;
const stamps=new WeakMap(),movements=new WeakSet(),distance=new WeakMap();
let enabled=()=>true;
const report=e=>{console.warn("Khuzoe | Area",e);khuzoeLog.warn("Khuzoe · Verifica l’area sulla scena.");};

export async function beginZone(input){
 const {instance:w,rule,item,level}=input,spec=input.area??zones[rule.id],source=input.anchor??doc(w.token)??item.actor?.getActiveTokens?.(false,true)?.[0];
 if(!spec||!source?.parent||input.cancelled())return;
 const focus=!rule.spell||spec.focus;
 const controller=focus?await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item):null;
 if(focus&&(!controller||controller.disabled||controller.duration?.expired))throw Error("Concentrazione assente");
 const first=doc(list(w.targets)[0]);
 const anchor=spec.mobile?source:(first??(rule.spell?source:null));
 const exempt=(spec.excludeSelected||spec.mobile&&!rule.spell)?list(w.preSelectedTargets).map(t=>doc(t)?.id).filter(Boolean):[];
 const uuid=w.templateUuid??list(w.templateUuids)[0];
 const template=uuid?await globalThis.fromUuid(uuid):doc(w.template);
 if(!spec.mobile&&template?.parent&&template.parent!==source.parent)throw Error("Scena diversa");
 if(!spec.mobile&&template&&(read(template)||list(template.flags?.cat?.activities).length||
  list(template.flags?.cat?.macros?.region).length||list(template.behaviors).some(b=>b.type!=="displayRegionShape")))return;
 if(!spec.mobile&&!template&&!anchor)throw Error("Scegli un punto o una pedina per centrare l’area.");
 if(input.cancelled())return;
 const up=Math.max(0,level-(spec.level??level));
 const radius=spec.radius+(spec.grow??0)*up;
 const unit=sceneUnitsPerFoot(source.parent);
 const zone={engine34:true,slot:level,controller:controller?.uuid,terrain:!!spec.terrain,
   height:(spec.height??radius)*unit,square:!!spec.square,exempt,
   ...(rule.spell?{label:spec.label,length:spec.length,width:spec.width,cost:spec.cost,
    lamp:spec.lamp?.map(n=>n*unit),remaining:spec.charges?spec.charges+(spec.perSlot||0)*up:null,
    firstTurn:spec.once&&rule.spell.cast?combatTurnKey({}):null,
    initial:spec.once&&rule.spell.cast?list(w.targets).map(t=>doc(t).id):[]}:{} )};
 const region=await createSpellArea({token:source,template,activity:w.activity,castData:w.castData},item,
  {rule:rule.id,controller,radius,seconds:spec.seconds,mobile:!!spec.mobile,enemiesOnly:!!spec.mobile&&(!rule.spell||!!spec.enemies),zone,anchor});
 if(!region)throw Error("Regione non creata");
 if(rule.spell&&(spec.inside||spec.changes||spec.scan||spec.initialPulse)){
  // The membership set is populated asynchronously on Region creation in v14.
  const occupants=list(source.parent.tokens).filter(t=>t.actor&&(t.testInsideRegion?.(region)??region.tokens?.has?.(t)));
  if(spec.scan)await scan(item,occupants);
  else for(const t of occupants)await triggerZone(region,t,spec.initialPulse?"enter":"initial");
 }
 return {region};
}

export function zoneRoll(item,area,phase,intervals=1){
 const spec=zones[area.rule];
 if(!spec?.events?.includes(phase)||phase==="left")return;
 if(spec.roll)return makeRoll({item,level:area.slot,rule:{spell:spec,id:area.rule},dc:area.saveDC,caption:"Area"},spec.roll);
 const damage=phase==="end"&&spec.endDamage||spec.damage;
 const stat=phase==="end"&&spec.endSave||spec.save;
 const parts=[];
 if(damage){
   const [base,dice,type,min,growth=1]=damage;
   const increase=min?Math.max(0,Math.min(9,Number(area.slot)||min)-min)*growth:0;
   const n=(base+increase)*intervals;
   if(!Number.isSafeInteger(n)||n<=0)throw Error("Dadi area non validi");
   parts.push({number:n,denomination:dice,types:[type],bonus:"",custom:{enabled:false,formula:""},scaling:{mode:"",number:null}});
 }
 const action=synthetic(item,parts);
 action.name=item.name+" · area";
 if(stat){
   if(!(Number.isFinite(area.saveDC)&&area.saveDC>0))throw Error("CD area assente");
   action.type="save";action.save={ability:[stat],dc:{calculation:"",formula:String(area.saveDC)}};
   action.damage.onSave=spec.half?"half":"none";
 }
 return action;
}

const applied=new WeakSet();
let applyAreaDamage=false;
const manualDamage=()=>combatService()?.configSettings?.()?.autoApplyDamage==="none";

// Only settle a single generated area roll with no Midi application or card.
// Never replay raw dice or apply resistances a second time.
export async function settleZoneDamage(token,result){
 const actor=token?.actor;
 if(!actor||!game.user?.isGM||!result||result.aborted||result.forceApply||!manualDamage()||applied.has(result))return;
 const entries=list(result.damageList);
 if(entries.length!==1)return;
 const [d]=entries;
 if(!d||d.isHit===false||d.wasHit===false||d.actorUuid&&d.actorUuid!==actor.uuid)return;
 const uuid=d.tokenUuid??d.targetUuid;
 if(uuid?uuid!==token.uuid:!d.tokenId||d.tokenId!==token.id)return;
 const {oldHP,newHP,oldTempHP,newTempHP}=d;
 if(![oldHP,newHP,oldTempHP,newTempHP].every(v=>Number.isSafeInteger(v)&&v>=0))return;
 const loss=oldHP-newHP,absorbed=oldTempHP-newTempHP;
 if(loss<0||absorbed<0||loss+absorbed<=0||loss>0&&newTempHP>0)return;
 applied.add(result);
 return withDocumentLock(actor,"zone-damage",async()=>{
   if(token.actor!==actor||result.aborted||!manualDamage())return;
   const hp=actor.system?.attributes?.hp;
   if(hp?.value!==oldHP||(hp.temp??0)!==oldTempHP)return;
   await actor.applyDamage(loss+absorbed,{ignore:true});
   const after=actor.system.attributes.hp;
   if(after.value!==newHP||(after.temp??0)!==newTempHP)throw Error("Verifica i PF nella regione.");
 });
}

export async function triggerZone(region,target,phase,context={},intervals=1,apply=applyAreaDamage){
 const token=doc(target),area=read(region),spec=area?.engine34&&zones[area.rule];
 if(!token?.actor||token.parent!==region.parent)return;
 if(spec&&spellAreas[area.rule])return resolveArea(region,token,area,spec,phase,context,apply);
 if(!spec?.events.includes(phase))return;
 if(spec.mobile&&(area.exempt.includes(token.id)||area.sourceTokenId===token.id||
   !toolkit().utils.tokenUtils.isEnemy(region.parent.tokens.get(area.sourceTokenId),token)))return;
 const actor=token.actor;
 const web=()=>list(actor.effects).find(e=>e.flags?.[scope]?.webZone===region.uuid);
 const turn=combatTurnKey(context);
 return withDocumentLock(region,"zone/"+token.id,async()=>{
  if(phase==="left"){const e=web();if(e)await toolkit().utils.documentUtils.deleteDocument(e);return;}
  if(!enabled(area.rule)||region.parent.regions?.get?.(region.id)!==region)return;
  if(spec.status==="restrained"&&web())return;
  const [controller,item]=await Promise.all([globalThis.fromUuid(area.controller),globalThis.fromUuid(area.itemUuid)]);
  if(!controller||controller.disabled||controller.duration?.expired||!item?.actor)return;
  let cache=stamps.get(region);
  if(!cache)stamps.set(region,cache=new Map());
  const key=token.id+(phase==="end"?"/end":"/in");
  if(turn&&phase!=="distance"&&cache.get(key)===turn)return;
  const data=zoneRoll(item,area,phase,intervals);
  if(!data)return;
  // Stamp before rolling. A second notification must not spend a second roll,
  // even when a player cancels or the outcome is uncertain.
  if(turn&&phase!=="distance")cache.set(key,turn);
  const settle=apply===true&&manualDamage()&&!!spec.damage&&game.user?.isGM;
  const result=await runSyntheticActivityData(data,item,[token],followupOptions());
  if(settle&&token.actor===actor)await settleZoneDamage(token,result);
  if(!result||result.aborted||!spec.status||!list(result.failedSaves).some(t=>doc(t).uuid===token.uuid))return;
  if(spec.status==="prone")return toolkit().utils.actorUtils.applyConditions(actor,["prone"]);
  if(web()||!region.parent.regions.has(region.id)||token.actor!==actor)return;
  const created=await toolkit().utils.effectUtils.createEffects(actor,[{name:item.name,img:item.img,origin:item.uuid,
   type:"base",system:{changes:[]},transfer:false,statuses:["restrained"],flags:{[scope]:{webZone:region.uuid}}}],{rules:"2014"});
  if(created?.length)await toolkit().utils.documentUtils.makeDependent(controller,created);
 });
}

// Distance along the chord inside a circle or an ellipse. Work in scene pixels
// until the last step so a metric scene and a grid in feet give the same roll.
export function insideLength(a,b,shape){
 const {radiusX:rx,radiusY:ry}=shape;
 if(shape.type!=="ellipse"||!(rx>0&&ry>0)||shape.rotation&&rx!==ry)return 0;
 const x=(a.x-shape.x)/rx,y=(a.y-shape.y)/ry,dx=(b.x-a.x)/rx,dy=(b.y-a.y)/ry;
 const u=dx*dx+dy*dy,v=x*dx+y*dy,disc=v*v-u*(x*x+y*y-1);
 if(!(u>0&&disc>0))return 0;
 const h=Math.sqrt(disc);
 return Math.max(0,Math.min(1,(-v+h)/u)-Math.max(0,(-v-h)/u))*Math.hypot(b.x-a.x,b.y-a.y);
}
export function crossingFeet(token,movement,region){
 const {grid}=token.parent,shape=list(region.shapes)[0];
 const px=grid.size*sceneUnitsPerFoot(token.parent)/grid.distance;
 if(!shape||!(px>0))return 0;
 const centre=p=>({x:p.x+token.width*grid.size/2,y:p.y+token.height*grid.size/2});
 let length=0,from=movement.origin;
 for(const to of movement.passed?.waypoints??[]){
   const airborne=p=>Number(p.elevation??0)>region.elevation.top||Number(p.elevation??0)<region.elevation.bottom;
   if(!["teleport","fly","burrow"].includes(to.action)&&!globalThis.CONFIG?.Token?.movement?.actions?.[to.action]?.teleport
     &&!airborne(from)&&!airborne(to))length+=insideLength(centre(from),centre(to),shape);
   from=to;
 }
 return length/px;
}
export async function spikeMove(token,movement,options){
 if(!isCombatExecutor()||!movement?.origin||!token?.actor||movements.has(movement)||options?.cat?.movement?.ignore)return;
 movements.add(movement);
 for(const region of list(token.parent.regions)){
   const a=read(region);
   if(!a?.engine34||a.rule!=="spike-growth"||!enabled(a.rule))continue;
   const length=crossingFeet(token,movement,region);
   if(!(length>0))continue;
   let remaining=distance.get(region);
   if(!remaining)distance.set(region,remaining=new Map());
   const total=(remaining.get(token.id)??0)+length;
   const steps=Math.floor(total/5+1e-8);
   remaining.set(token.id,Math.max(0,total-5*steps));
   if(steps)await triggerZone(region,token,"distance",{},steps);
 }
}
export function registerZones(allowed){
 if(game.settings?.register){
   game.settings.register(scope,"applyAreaDamage",{
     name:"Applica danni delle aree Khuzoe",scope:"world",config:true,restricted:true,type:Boolean,default:false,
     hint:"Solo GM, quando Midi-QOL è su none. Usa i PF calcolati dal tiro di area. Lascia disattivato se applichi i danni a mano o con altri moduli.",
     onChange:value=>{applyAreaDamage=value===true;}
   });
   applyAreaDamage=game.settings.get(scope,"applyAreaDamage")===true;
 }
 enabled=allowed;
 globalThis.Hooks?.on?.("moveToken",(t,m,o)=>{void spikeMove(t,m,o).catch(report);});
}

async function scan(item,tokens){
 const found=tokens.filter(t=>!t.hidden&&["aberration","celestial","elemental","fey","fiend","undead"].includes(t.actor?.system?.details?.type?.value));
 const text=found.map(t=>t.name).join(", ")||"Nessuna presenza visibile rilevata";
 return ChatMessage.create({whisper:[game.user.id],content:foundry.utils.escapeHTML(item.name+" · "+text)});
}
async function resolveArea(region,token,a,s,phase,context,apply){
 const actor=token.actor,scene=region.parent,origin=scene.tokens.get(a.sourceTokenId);
 const present=kind=>list(actor.effects).find(e=>e.flags?.[scope]?.zoneSource===region.uuid&&e.flags[scope].zoneKind===kind);
 const remove=async kind=>{const effect=present(kind);if(effect)await toolkit().utils.documentUtils.deleteDocument(effect);};
 return withDocumentLock(region,s.charges?"charges":"area/"+token.id,async()=>{
  if(phase==="left"){
   await remove("inside");
   if(!s.hang&&!s.persist&&!s.brief)await remove("failure");
   return;
  }
  if(!enabled(a.rule)||scene.regions.get(region.id)!==region||!origin||a.exempt?.includes(token.id))return;
  if(s.mobile&&!s.allies&&origin.id===token.id&&a.rule!=="warding-wind")return;
  if(s.enemies&&!toolkit().utils.tokenUtils.isEnemy(origin,token))return;
  if(s.allies&&toolkit().utils.tokenUtils.isEnemy(origin,token))return;
  if(!s.alert&&!s.inside&&!s.changes&&!s.scan&&!s.events?.includes(phase))return;
  const [controller,item]=await Promise.all([fromUuid(a.controller),fromUuid(a.itemUuid)]);
  if(!controller||controller.disabled||controller.duration?.expired||!item?.actor)return;
  async function add(kind,statuses=[],steps=[],brief=false){
   if(present(kind)||!scene.regions.has(region.id))return;
   const data={name:item.name+" · "+(s.failure??s.label),img:item.img,origin:item.uuid,type:"base",
    system:{changes:effectChanges(steps,token)},transfer:false,statuses,
    flags:{[scope]:{zoneSource:region.uuid,zoneKind:kind}}};
   if(brief){data.duration={units:"seconds",value:6,expiry:"turnEnd",expired:false};Object.assign(data.flags,expiryFlags(["turnEnd"]));}
   if(s.repeat){
     data.flags[scope].expandedSpell={engine32:true,identifier:a.rule,kind:"supplement",repeat:s.repeat,dc:a.saveDC};
     data.flags.cat={identifier:"khuzoe-expanded-spell-effect",macros:{combat:[{source:scope,rules:"2014",identifier:"khuzoe-expanded-spell-effect"}]}};
   }
   const effects=await toolkit().utils.effectUtils.createEffects(actor,[data],{rules:String(s.edition)});
   if(effects?.length)await toolkit().utils.documentUtils.makeDependent(controller,effects);
  }
  if((s.inside||s.changes)&&["initial","enter","start"].includes(phase))await add("inside",s.inside,s.changes);
  if(s.alert&&phase==="enter"&&token!==origin){
    const users=list(game.users).filter(u=>u.isGM||item.actor.testUserPermission?.(u,"OWNER"));
    await ChatMessage.create({whisper:users.map(u=>u.id),content:foundry.utils.escapeHTML(item.name+" · ingresso nella zona")});
  }
  if(s.scan&&phase==="enter")await scan(item,[token]);
  if(!s.events?.includes(phase))return;
  if(s.charges&&!(read(region).remaining>0))return;
  const existing=present("failure");
  if(existing&&(s.persist||s.status==="restrained"&&!s.crush))return;
  const turn=combatTurnKey(context);
  let cache=stamps.get(region);
  if(!cache)stamps.set(region,cache=new Map());
  const key=token.id+(phase==="end"&&!s.once?"/end":"/in");
  if(turn&&(cache.get(key)===turn||a.firstTurn===turn&&a.initial?.includes(token.id)))return;
  const data=zoneRoll(item,a,phase);
  if(!data)return;
  if(existing&&s.crush){data.type="damage";delete data.save;}
  if(turn)cache.set(key,turn);
  const result=await runSyntheticActivityData(data,item,[token],followupOptions());
  if(!result||result.aborted)return;
  if(s.charges)await updateDocumentSafely(region,{["flags."+scope+".spellArea.remaining"]:Math.max(0,read(region).remaining-1)});
  if(apply===true&&s.roll.damage)await settleZoneDamage(token,result);
  if(!s.automatic&&!list(result.failedSaves).some(t=>doc(t).uuid===token.uuid))return;
  if(s.status==="prone")return toolkit().utils.actorUtils.applyConditions(actor,["prone"]);
  if(s.status||s.failure||s.penalty)await add("failure",s.status?[s.status]:[],s.penalty?[["allSaves","-1d6"]]:[],s.brief||s.penalty);
 });
}
