import {khuzoeLog} from "../diagnostics.mjs";
import {combat as combatService} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {zones as legacy} from "./zone-rules.mjs";
import {plans,areaEventId} from "../blocks/scenes.mjs";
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
 const first=doc(list(w.targets)[0]);
 const {focus,anchor:center,initial,firstTurn}=plans.runSync("scene.area.placement",{
   indexed:!!rule.spell,focus:!!spec.focus,mobile:!!spec.mobile,target:!!first,once:!!spec.once,
   cast:!!rule.spell?.cast,scan:!!spec.scan,pulse:!!spec.initialPulse,inside:!!(spec.inside||spec.changes)
 });
 const controller=focus?await toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item):null;
 if(focus&&(!controller||controller.disabled||controller.duration?.expired))throw Error("Concentrazione assente");
 const anchor=center==="source"?source:center==="target"?first:null;
 const unit=sceneUnitsPerFoot(source.parent);
 const {radius,height,charges,exclude,enemiesOnly}=plans.runSync("scene.area.shape",{
   unit,level:level??0,base:spec.level??level??0,radius:spec.radius,grow:spec.grow??0,height:spec.height??null,
   charges:spec.charges??null,perSlot:spec.perSlot??0,exclude:!!spec.excludeSelected,
   mobile:!!spec.mobile,enemies:!!spec.enemies,expanded:!!rule.spell
 });
 const exempt=exclude?list(w.preSelectedTargets).map(t=>doc(t)?.id).filter(Boolean):[];
 const uuid=w.templateUuid??list(w.templateUuids)[0];
 const template=uuid?await globalThis.fromUuid(uuid):doc(w.template);
 if(!spec.mobile&&template?.parent&&template.parent!==source.parent)throw Error("Scena diversa");
 if(!spec.mobile&&template&&(read(template)||list(template.flags?.cat?.activities).length||
  list(template.flags?.cat?.macros?.region).length||list(template.behaviors).some(b=>b.type!=="displayRegionShape")))return;
 if(!spec.mobile&&!template&&!anchor)throw Error("Scegli un punto o una pedina per centrare l’area.");
 if(input.cancelled())return;
 const zone={engine34:true,slot:level,controller:controller?.uuid,terrain:!!spec.terrain,
   height,square:!!spec.square,exempt,
   ...(rule.spell?{label:spec.label,length:spec.length,width:spec.width,cost:spec.cost,
    lamp:spec.lamp?.map(n=>n*unit),remaining:charges,
    firstTurn:firstTurn?combatTurnKey({}):null,
    initial:firstTurn?list(w.targets).map(t=>doc(t).id):[]}:{} )};
 const region=await createSpellArea({token:source,template,activity:w.activity,castData:w.castData},item,
  {rule:rule.id,controller,radius,seconds:spec.seconds,mobile:!!spec.mobile,enemiesOnly,zone,anchor});
 if(!region)throw Error("Regione non creata");
 if(initial){
  // The membership set is populated asynchronously on Region creation in v14.
  const occupants=list(source.parent.tokens).filter(t=>t.actor&&(t.testInsideRegion?.(region)??region.tokens?.has?.(t)));
  if(initial==="scan")await scan(item,occupants);
  else for(const t of occupants)await triggerZone(region,t,initial);
 }
 return {region};
}

export function zoneRoll(item,area,phase,intervals=1,snapshot){
 const spec=zones[area.rule];
 if(!spec?.events?.includes(phase)||phase==="left")return;
 if(spec.roll)return makeRoll({item,level:area.slot,rule:{spell:spec,id:area.rule},dc:area.saveDC,caption:"Area"},snapshot?.cast??spec.roll);
 if(!Object.hasOwn(legacy,area.rule))return;
 const slot=Number(area.slot);
 const resolved=snapshot??plans.runSync("scene.area."+area.rule,{level:Number.isFinite(slot)?slot:0,phase,intervals});
 if(!resolved)return;
 const {damage,save:stat,half}=resolved;
 const parts=[];
 if(damage){
   const {count:n,sides:dice,type}=damage;
   if(!Number.isSafeInteger(n)||n<=0)throw Error("Dadi area non validi");
   parts.push({number:n,denomination:dice,types:[type],bonus:"",custom:{enabled:false,formula:""},scaling:{mode:"",number:null}});
 }
 const action=synthetic(item,parts);
 action.name=item.name+" · area";
 if(stat){
   if(!(Number.isFinite(area.saveDC)&&area.saveDC>0))throw Error("CD area assente");
   action.type="save";action.save={ability:[stat],dc:{calculation:"",formula:String(area.saveDC)}};
   action.damage.onSave=half?"half":"none";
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
 const amount=plans.runSync("scene.area.loss",{oldHP,newHP,oldTempHP,newTempHP});
 if(!amount)return;
 applied.add(result);
 return withDocumentLock(actor,"zone-damage",async()=>{
   if(token.actor!==actor||result.aborted||!manualDamage())return;
   const hp=actor.system?.attributes?.hp;
   if(hp?.value!==oldHP||(hp.temp??0)!==oldTempHP)return;
   await actor.applyDamage(amount,{ignore:true});
   const after=actor.system.attributes.hp;
   if(after.value!==newHP||(after.temp??0)!==newTempHP)throw Error("Verifica i PF nella regione.");
 });
}

export async function triggerZone(region,target,phase,context={},intervals=1,apply=applyAreaDamage){
 const token=doc(target),a=read(region),s=a?.engine34&&zones[a.rule],program=s&&areaEventId(a.rule);
 if(!program||!token?.actor||token.parent!==region.parent)return;
 const actor=token.actor,scene=region.parent,indexed=!!spellAreas[a.rule];
   const source=scene.tokens?.get?.(a.sourceTokenId);
 const present=kind=>list(actor.effects).find(e=>indexed?
   e.flags?.[scope]?.zoneSource===region.uuid&&e.flags[scope].zoneKind===kind:e.flags?.[scope]?.webZone===region.uuid);
 const lock=s.charges?"charges":(indexed?"area/":"zone/")+token.id;
 return withDocumentLock(region,lock,async()=>{
   let item,controller,result;
   const turn=combatTurnKey(context);
   const hostile=phase!=="left"&&!!source&&(s.enemies||s.allies||s.mobile&&!indexed)
     &&toolkit().utils.tokenUtils.isEnemy(source,token);
   const slot=Number(a.slot);
   const facts={
     phase,intervals,level:Number.isFinite(slot)?slot:0,remaining:Number(read(region)?.remaining??0),
     hostile:!!hostile,excluded:!!a.exempt?.includes(token.id),self:a.sourceTokenId===token.id,
     existing:!!(s.persist||s.status||s.crush)&&!!present("failure"),
     alreadyCast:!!turn&&a.firstTurn===turn&&!!a.initial?.includes(token.id),
     apply:apply===true&&(indexed||!!game.user?.isGM&&manualDamage())
   };
   return plans.run(program,facts,{
     "area.active":async()=>{
       if(!enabled(a.rule)||scene.regions?.get?.(region.id)!==region||indexed&&!source)return false;
       [controller,item]=await Promise.all([globalThis.fromUuid(a.controller),globalThis.fromUuid(a.itemUuid)]);
       return !!(controller&&!controller.disabled&&!controller.duration?.expired&&item?.actor);
     },
     "turn.claim":({bucket})=>{
       if(!turn||!bucket)return true;
       let cache=stamps.get(region);
       if(!cache)stamps.set(region,cache=new Map());
       const key=token.id+"/"+bucket;
       if(cache.get(key)===turn)return false;
       // Claim before any activity starts. A cancelled roll must not replay.
       cache.set(key,turn);
       return true;
     },
     "roll.resolve":async spec=>{
       const data=zoneRoll(item,a,phase,intervals,spec);
       if(!data)return null;
       if(spec.skipSave){data.type="damage";delete data.save;}
       result=await runSyntheticActivityData(data,item,[token],followupOptions());
       return {completed:!!result&&!result.aborted,failed:list(result?.failedSaves).some(t=>doc(t).uuid===token.uuid)};
     },
     "damage.settle":()=>token.actor===actor?settleZoneDamage(token,result):undefined,
     "condition.apply":({status})=>toolkit().utils.actorUtils.applyConditions(actor,[status]),
     "effect.remove":async({kind})=>{
       const effect=present(kind);
       if(effect)await toolkit().utils.documentUtils.deleteDocument(effect);
     },
     "effect.apply":async({kind,statuses,changes,label,seconds,repeat})=>{
       if(present(kind)||!scene.regions.has(region.id)||token.actor!==actor)return;
       const data={name:label?item.name+" · "+label:item.name,img:item.img,origin:item.uuid,type:"base",
         system:{changes:effectChanges(changes,token)},transfer:false,statuses,
         flags:{[scope]:indexed?{zoneSource:region.uuid,zoneKind:kind}:{webZone:region.uuid}}};
       if(seconds){
         data.duration={units:"seconds",value:seconds,expiry:"turnEnd",expired:false};
         Object.assign(data.flags,expiryFlags(["turnEnd"]));
       }
       if(repeat){
         data.flags[scope].expandedSpell={engine32:true,identifier:a.rule,kind:"supplement",repeat,dc:a.saveDC};
         data.flags.cat={identifier:"khuzoe-expanded-spell-effect",macros:{combat:[{source:scope,rules:"2014",identifier:"khuzoe-expanded-spell-effect"}]}};
       }
       const effects=await toolkit().utils.effectUtils.createEffects(actor,[data],{rules:String(s.edition??2014)});
       if(effects?.length)await toolkit().utils.documentUtils.makeDependent(controller,effects);
     },
     "notice.show":async({text})=>{
       const users=list(game.users).filter(u=>u.isGM||item.actor.testUserPermission?.(u,"OWNER"));
       await ChatMessage.create({whisper:users.map(u=>u.id),content:foundry.utils.escapeHTML(item.name+" · "+text)});
     },
     "target.scan":()=>scan(item,[token]),
     "resource.update":({remaining})=>updateDocumentSafely(region,{["flags."+scope+".spellArea.remaining"]:remaining})
   });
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
   if(plans.runSync("scene.area.segment",{action:to.action??null,airborne:airborne(from)||airborne(to),
     teleport:!!globalThis.CONFIG?.Token?.movement?.actions?.[to.action]?.teleport}))length+=insideLength(centre(from),centre(to),shape);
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
   const {steps,balance}=plans.runSync("scene.area.distance",{length,balance:remaining.get(token.id)??0});
   remaining.set(token.id,balance);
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
 const found=tokens.filter(t=>plans.runSync("scene.area.scan",{hidden:!!t.hidden,kind:t.actor?.system?.details?.type?.value??null}));
 const text=found.map(t=>t.name).join(", ")||"Nessuna presenza visibile rilevata";
 return ChatMessage.create({whisper:[game.user.id],content:foundry.utils.escapeHTML(item.name+" · "+text)});
}
