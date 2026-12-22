import {summonPlans} from "./blocks/summon.mjs";
import {decide} from "./blocks/form-events.mjs";
import {values,scope,toolkit,doc} from "./runtime/provider.mjs";
import {combat} from "./runtime/combat-provider.mjs";
import {reserveResources,refundResources,commitResources} from "./resource-transactions.mjs";
import {tokenFootprint} from "./summon-placement.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {NPC_IDS,HOME_BREW_NPC_AUTOMATIONS,ensureHomebrewNpcAuras} from "./homebrew-npcs.mjs";
import {byName} from "./mf-npc-attacks.mjs";
import {withDocumentLock} from "./operation-locks.mjs";

const model=a=>a?.type==="npc"&&decide("spirit.model",{npc:true,aura:!!byName(a,NPC_IDS.spiritAura),
  burst:!!byName(a,NPC_IDS.spiritExplosion),strike:!!byName(a,NPC_IDS.energeticStrike),summoned:!!a.flags?.[scope]?.summonedByKhuzoe});
const template=decide("spirit.data"),reach=decide("spirit.position").feet;
// Resolve profile keys lazily. The NPC registry imports these adapters too.
const identifiers=()=>template.features.map(key=>NPC_IDS[key]);
const elegant="spirito-elementale-fatato-p-lo-spirito-utilizza-i";
const art=kind=>"modules/"+scope+"/assets/fey-spirit-"+kind+".webp";
const originalArt=(value,kind)=>value&&!["icons/svg/angel.svg","icons/svg/mystery-man.svg"].includes(value)?value:art(kind);

// Work only on a fresh summon. A world template may itself be at zero HP,
// have a spent reaction or still carry the effects of another encounter.
export function spiritData(base,profiles){
  const raw=base?structuredClone(base):{
    type:"npc",name:template.name,items:[],prototypeToken:{},
    system:{
      abilities:Object.fromEntries(Object.entries(template.stats).map(([k,value])=>[k,{value}])),
      details:{cr:template.rating,type:{value:template.category}},
      attributes:{ac:{calc:"natural",flat:template.armor},hp:{max:template.hp,formula:template.hitDice},movement:{walk:template.walk,units:"ft"}},
      traits:{size:template.size,ci:{value:[...template.immune]},dr:{value:[...template.resist],bypasses:[...template.except]},
        languages:{custom:template.languages}}
    }
  };
  delete raw._id; delete raw.folder; delete raw._stats; delete raw.ownership;
  raw.img=originalArt(raw.img,"avatar");
  const pt=raw.prototypeToken??={};
  pt.texture??={};pt.texture.src=originalArt(pt.texture.src,"token");
  pt.width=pt.height=template.squares;pt.actorLink=true;
  raw.flags={};
  raw.effects=(raw.effects??[]).filter(e=>decide("spirit.inherit",{transfer:!!e.transfer,statuses:!!e.statuses?.length,
    duration:!!e.duration?.value,origin:!!e.origin}));
  const hp=raw.system.attributes.hp;
  const items=raw.items;
  const reset=decide("spirit.refresh",{maximum:Number.isFinite(Number(hp.max))?Number(hp.max):0,
    elegant:items.some(i=>i.system.identifier===elegant||i.name===template.elegant.name)});
  Object.assign(hp,{max:reset.max,value:reset.restore?reset.max:hp.value,temp:reset.temp,tempmax:reset.tempMax});
  if(reset.grant){
    items.push({_id:"KhzFeyElegant001",name:template.elegant.name,type:"feat",system:{identifier:elegant,source:{rules:template.elegant.edition},
      description:{value:"<p>Usa Carisma per gli attacchi senz'armi e i loro danni. Il bonus alla CA è già incluso.</p>"}}});
  }
  for(const id of identifiers()){
    const profile=profiles.find(i=>i.system.identifier===id);
    if(!profile?.flags?.cat?.macros)throw Error("Profilo dello Spirito mancante. Verifica il compendio NPC Khuzoe.");
    const index=items.findIndex(i=>i.system.identifier===id||i.type===profile.type&&i.name===profile.name);
    const previous=items[index];
    if(previous?.flags?.[scope]?.manualOnly)continue;
    const {_id,name,img,type,system,flags}=structuredClone(profile);
    const item={_id:previous?._id??_id,name:previous?.name??name,img:previous?.img??img,type,system,flags:{cat:flags.cat},effects:[]};
    if(previous?.system.description?.value)system.description=previous.system.description;
    if(id===NPC_IDS[template.weapon.feature]){
      // D&D5e already adds the attack ability to the base damage.
      if(template.weapon.abilityInBase)system.damage.base.bonus="";
      Object.assign(system,{equipped:template.weapon.equipped,proficient:Number(template.weapon.proficient),quantity:template.weapon.quantity});
    }
    if(index>=0)items[index]=item;
    else items.push(item);
  }
  return raw;
}

export async function freshSpirit(base){
  const profiles=await Promise.all(identifiers().map(async id=>{
    const ref=HOME_BREW_NPC_AUTOMATIONS.find(d=>d.identifier===id);
    const item=await fromUuid(ref.uuid);
    if(item?.type!==ref.type||item.system.identifier!==id)throw Error("Aggiorna il compendio delle capacità NPC Khuzoe.");
    return item.toObject();
  }));
  const data=spiritData(base?.toObject(),profiles);
  return new CONFIG.Actor.documentClass(data,{strict:true});
}

// Recompute both range and footprint from live GM documents. Never accept
// token data, ownership, initiative or a template UUID from the player.
export function spiritPosition(source,prototype,p,feet=reach) {
  const scene=source.parent;
  if (![p?.x,p?.y].every(Number.isFinite)) return;
  const {center,width,height}=tokenFootprint(scene,prototype);
  const raw={x:Math.round(p.x-center.x),y:Math.round(p.y-center.y)};
  const {x,y}=prototype.getSnappedPosition?.(raw)??raw;
  const candidate={parent:scene,x,y,width:prototype.width,height:prototype.height,elevation:source.elevation};
  const d=scene.dimensions;
  if (x<d.sceneX||y<d.sceneY||x+width>d.sceneX+d.sceneWidth||y+height>d.sceneY+d.sceneHeight||
      !(tokenDistanceFeet(source,candidate)<=feet+0.001)) return;
  for (const t of values(scene.tokens)) {
    if (!t.actor || t.elevation!==source.elevation) continue;
    const rect=tokenFootprint(scene,t);
    if (t.x<x+width && t.x+rect.width>x && t.y<y+height && t.y+rect.height>y) return;
  }
  return {x,y};
}

export async function summonSpirit(feature,source,point,sender,ask,valid) {
  const actor=feature.actor, scene=source.parent;
  const models=values(game.actors).filter(model);
  const known=models.find(m=>m.uuid===feature.flags?.[scope]?.summonSourceUuid);
  const selection=decide("spirit.select",{known:!!known,count:models.length});
  let base=selection==="known"?known:selection==="single"?models[0]:null;
  if (selection==="pick") base=await toolkit().utils.dialogUtils.selectDocumentDialog(
    feature.name,"Seleziona il modello dello Spirito.",models);
  if (!base && selection!=="default") return false;
  const fresh=await freshSpirit(base);
  const prototype=await fresh.getTokenDocument({},{parent:scene});
  const free=({feet})=>spiritPosition(source,prototype,point,feet)??null;
  const preview=await summonPlans.run("summon.fey-spirit.preview",{gm:!!sender.isGM},{
    "position.free":free,
    "choice.confirm":async()=>!!await ask(feature.name,sender.name+" · Evochi "+fresh.name+" per "+actor.name+"?")
  });
  if(preview!==true)return preview==="range"?"Scegli uno spazio libero entro "+reach+" ft.":false;
  return withDocumentLock(actor,"mf-spirit",async()=>{
    const active=()=>!!valid()&&(!base||(!!model(base)&&game.actors.get(base.id)===base))&&!!model(fresh);
    const track=!!game.combat?.started && game.combat.scene?.id===scene.id;
    let previous,receipt,summon,placed,paid=false,committed=false;
    const svc=combat(),manager=toolkit().lib.constants.summons;
    const messages={occupied:"Lo spazio scelto non è più disponibile.",turn:"Azione bonus già utilizzata.",
      empty:"Evocazione giornaliera già utilizzata.",rollback:"Evocazione annullata. Uso restituito."};
    try {
      const result=await summonPlans.run("summon.fey-spirit.place",{valid:active(),combat:track},{
        "position.free":free,"source.valid":active,
        "turn.available":()=>!svc.hasUsedBonusAction(actor),
        "summon.snapshot":()=>{previous=manager.getSummonsBySource(feature);},
        "resource.reserve":async()=>!!(receipt=await reserveResources(actor,{item:feature})),
        "turn.consume":async()=>{await svc.setBonusActionUsed(actor);paid=true;},
        "summon.create":async({label,initiative,dismissAtZero})=>{
          summon=await manager.createSummon(actor,fresh,Number(game.time.worldTime),{
            sourceDocument:feature,name:label+" — "+actor.name,disposition:source.disposition,
            initiative,dismissAtZero,updates:{flags:{[scope]:{npcSummonerUuid:actor.uuid}}}
          });
        },
        "summon.spawn":async({position})=>!!(placed=await manager.spawnSummon(summon,scene,{...position},{elevation:source.elevation})),
        "resource.commit":async()=>{await commitResources(receipt);committed=true;},
        "summon.dismissPrevious":async()=>{
          for(const old of previous) {
            try { await manager.deleteSummon(old); }
            catch(e) { console.warn("Khuzoe | Rimuovi la precedente evocazione",e); }
          }
        },
        "aura.refresh":()=>ensureHomebrewNpcAuras(doc(placed))
      });
      return messages[result]??result;
    } catch (e) {
      if(!receipt||committed)throw e;
      console.warn("Khuzoe | Evocazione Spirito",e);
      return messages.rollback;
    } finally {
      if(receipt&&!committed){
        try { if(summon)await manager.deleteSummon(summon); }
        finally {
          try { await refundResources(receipt); }
          finally { if(paid)await svc.removeBonusActionUsed(actor); }
        }
      }
    }
  });
}
