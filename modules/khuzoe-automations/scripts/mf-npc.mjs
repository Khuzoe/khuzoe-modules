import {values,scope,toolkit,doc,primary} from "./runtime/provider.mjs";
import {combat,nativeCombat,listen} from "./runtime/combat-provider.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {pickPoint} from "./summon-dialog.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {rollTargetSavingThrow} from "./target-saves.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {NPC_IDS,applyBrainStormPoison,applyMaximizedHealing,receivesNanissHealing,runNpcAttacks,dismissNpcSpirit,handleHomebrewNpcActorUpdate,offerSpiritProtection,finishSpirit} from "./homebrew-npcs.mjs";
import {byName,isElathel,named,npcCopy,telekineticData} from "./mf-npc-attacks.mjs";
import {summonSpirit} from "./mf-npc-spirit.mjs";
import {registerSpiritTurns} from "./mf-spirit-turn.mjs";
import {decide} from "./blocks/form-events.mjs";

const bent=i=>i?.type==="weapon" && i.flags?.[scope]?.mfBent===true;
import {plans} from "./blocks/party.mjs";
export const bendable=i=>i?.type==="weapon"&&plans.runSync("party.bendable",{weapon:true,bent:bent(i),
  type:i.system?.type?.value??null,unarmed:named(i,"unarmed-strike"),enchanted:values(i.system?.properties).includes("mgc"),
  bonus:!!Number(i.system?.magicalBonus),magic:!!i.system?.isMagical});
const tokenOf=a=>doc(a?.token??values(globalThis.canvas?.tokens?.controlled).find(t=>t.actor===a)??
  values(a?.getActiveTokens?.(false,true)).find(t=>doc(t).parent===globalThis.canvas?.scene));
const validId=s=>typeof s==="string"&&/^[\w-]{1,64}$/.test(s);
const canSee=(s,t)=>!combat()?.canSee||combat().canSee(s.object??s,t.object??t);
const inRange=(s,t,n)=>t?.actor&&(n===null || tokenDistanceFeet(s,t)<=n+.001);
const npcFacts=(a,item)=>({
  summon:named(item,NPC_IDS.nanissSummon),aura:!!byName(a,NPC_IDS.nanissAura),
  psionic:isElathel(a),spell:item.type==="spell",bend:named(item,"bend-the-spoon")
});
const warn=text=>globalThis.ui?.notifications?.warn?ui.notifications.warn(text):khuzoeLog.warn(text);
const weaponDialog=(name,actor,filter)=>toolkit().utils.dialogUtils.selectDocumentDialog(
  name,"Scegli l’arma di "+actor.name,values(actor.items).filter(filter));

export async function receiveNpc(a,p,sender,ask) {
  const scene=globalThis.canvas?.scene;
  if (!scene || !game.user?.isGM || !a || a.uuid!==p?.actorUuid || scene.id!==p.sceneId ||
      ![p.sourceId,p.itemId].every(validId)) return "gmBlocked";
  const source=scene.tokens.get(p.sourceId), item=a.items.get(p.itemId);
  const valid=()=>sender?.active && scene===globalThis.canvas?.scene && scene.tokens.get(source?.id)===source &&
    source?.actor===a && a.items.get(item?.id)===item && item?.actor===a && !item.pack && !item.flags?.[scope]?.manualOnly &&
    (sender.isGM || (!source.hidden && (!sender.viewedScene||sender.viewedScene===scene.id) && a.testUserPermission(sender,"OWNER")));
  if (!valid()) return "gmBlocked";
  if(typeof p.action!=="string"||p.action.length>32)return "gmBlocked";
  const profile=decide("npc.request",{...npcFacts(a,item),action:p.action,
    purifying:named(item,NPC_IDS.purifyingStrike),brain:named(item,NPC_IDS.brainStorm),mending:named(item,"mending")});
  if(!profile)return "gmBlocked";
  if (p.action==="spirit")
    return summonSpirit(item,source,p.point,sender,ask,valid);
  if (!validId(p.targetId)) return "gmBlocked";
  const target=scene.tokens.get(p.targetId);
  const ready=(n=profile.feet)=>valid()&&target&&scene.tokens.get(target.id)===target&&(sender.isGM||!target.hidden)&&
    inRange(source,target,n)&&(!profile.visible||canSee(source,target));
  if(!ready())return "gmBlocked";
  if (p.action==="maximize") {
    if(!receivesNanissHealing(a,target))return "gmBlocked";
    if (!sender.isGM && !target.actor.testUserPermission(sender,"OWNER") &&
        !await ask(item.name,sender.name+" · Massimizza le cure di "+target.name+" fino al prossimo turno?")) return false;
    if (!ready() || !receivesNanissHealing(a,target)) return false;
    await applyMaximizedHealing(item,target);
    return true;
  }
  if (p.action==="brain") {
    if (!sender.isGM && !target.actor.testUserPermission(sender,"OWNER") &&
        !await ask(item.name,sender.name+" · Applica Avvelenato a "+target.name+" dopo il TS fallito?")) return false;
    if (!ready()) return false;
    await applyBrainStormPoison(item,target);
    return true;
  }
  const repair=p.action==="mending";
  if(!repair&&p.action!=="bend")return "gmBlocked";
  const eligible=repair?bent:bendable;
  const candidates=values(target.actor.items).filter(eligible);
  if (!candidates.length) return "Nessuna arma idonea.";
  // The GM chooses from the target's inventory. A player never receives an
  // enemy's item list, nor can the socket request an arbitrary item update.
  const weapon=await weaponDialog(item.name,target.actor,eligible);
  if (!weapon||!candidates.includes(weapon)) return false;
  return withDocumentLock(weapon,"mf-bend",async()=>{
    const unattended=target.actor.type==="object"||!!target.actor.flags?.["item-piles"]?.data?.enabled;
    return plans.run("party.bend",{repair,unattended},{
      "state.current":({feet})=>!!(ready(feet)&&target.actor.items.get(weapon.id)===weapon&&eligible(weapon)),
      "item.repair":()=>weapon.unsetFlag(scope,"mfBent"),
      "save.roll":async({ability,dc})=>{
        const result=await rollTargetSavingThrow(target,ability,dc);
        return result?!!result.success:null;
      },
      "item.mark":async()=>{
        await weapon.setFlag(scope,"mfBent",true);
        globalThis.ui?.notifications?.info("Arma deformata · svantaggio e danni dimezzati fino alla riparazione.");
      }
    });
  });
}

export async function requestNpc(item,p,source=tokenOf(item.actor)) {
  if (!source?.parent || !item.actor.isOwner) { warn("Seleziona il token di chi usa la capacità.");return false; }
  const packet={...p,actorUuid:item.actor.uuid,itemId:item.id,sceneId:source.parent.id,sourceId:source.id};
  const result=game.user.isGM?await receiveNpc(item.actor,packet,game.user):await combat().socket().executeAsGM("mfNpc",packet);
  if (typeof result==="string") warn(result==="gmBlocked"?"Verifica i permessi, la visuale e la distanza.":result);
  return result===true;
}

const canonical=v=>String(v??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
export function innateData(item,id) {
  const casting=byName(item.actor,"spellcasting-psionics");
  if(!casting?.system?.description?.value?.includes("@UUID[."+item.id+"]"))return;
  const raw=item.toObject(),act=raw.system.activities?.[id];
  if(!act)return;
  const profile=plans.runSync("party.innate",{linked:true,name:canonical(item.name),identifier:canonical(item.system?.identifier),
    maximum:Number(raw.system.uses?.max)||0,otherCost:!!act.consumption?.targets?.some(t=>t.type!=="itemUses")});
  if(!profile)return;
  act.consumption={spellSlot:profile.slot,scaling:{allowed:false},targets:profile.daily?[{type:"itemUses",target:"",value:"1",scaling:{}}]:[]};
  if(act.save)act.save.dc={calculation:"",formula:String(profile.dc)};
  raw.system.ability=profile.ability;
  return raw;
}

export function bendAction(activity) {
  const activation=activity?.activation?.type??activity?.item?.system?.activation?.type;
  return decide("npc.bend-action",{activation:activation??null});
}

export function npcUseProfile(item) {
  const a=item?.actor;
  if (!nativeCombat() || !a?.isOwner || a.type!=="npc" || item.flags?.[scope]?.manualOnly) return;
  const spent=Number(item.system.uses?.spent),maximum=Number(item.system.uses?.max);
  return decide("npc.use",{...npcFacts(a,item),limited:Number.isFinite(spent)&&Number.isFinite(maximum),
    spent:Number.isFinite(spent)?spent:0,maximum:Number.isFinite(maximum)?maximum:0,
    multiPurifying:named(item,NPC_IDS.nanissMultiattack),hasPurifying:!!byName(a,NPC_IDS.purifyingStrike),
    multiEnergy:named(item,NPC_IDS.spiritMultiattack),hasEnergy:!!byName(a,NPC_IDS.energeticStrike),
    multiPsychic:named(item,NPC_IDS.elathelMultiattack),crush:named(item,"psychic-crush"),telekinetic:named(item,"telekinetic-crush")});
}
export async function useNpc(activity,config={},dialog={},message={}) {
  if(config.mfNpc||config.khuzoeManual||config.midiOptions?.workflowOptions?.khuzoeInternalActivity)return;
  const item=activity?.item,a=item?.actor;
  const profile=npcUseProfile(item);
  if(!profile)return;
  if (profile.mode==="spirit") {
    if (profile.exhausted) {
      warn("Evocazione giornaliera già utilizzata.");return false;
    }
    const source=tokenOf(a);
    globalThis.ui?.notifications?.info("Spirito · clicca uno spazio libero entro "+profile.feet+" ft, Esc per annullare.");
    const point=await pickPoint(a,item.img,"Spirito · spazio libero entro "+profile.feet+" ft");
    return point?requestNpc(item,{action:"spirit",point},source):false;
  }
  if(profile.mode==="attack")return runNpcAttacks(item,profile.sequence);
  if (profile.mode==="bend") {
    const source=tokenOf(a);
    if (!source) return false;
    const ids=await pickSceneTargets({sceneId:source.parent.id,max:profile.maximum,title:item.name},true);
    if (!ids?.length) return false;
    const result=await requestNpc(item,{action:"bend",targetId:ids[0]},source);
    if (result && game.combat?.started) await (await import("./runtime/combat-bridge.mjs")).mark(a,bendAction(activity));
    return result;
  }
  if (profile.mode!=="spell") return;
  const tele=profile.telekinetic;
  const raw=tele?telekineticData(item):innateData(item,activity.id);
  if (!raw) return;
  const copy=npcCopy(raw,a);
  const act=tele?values(copy.system.activities)[0]:copy.system.activities.get(activity.id);
  if (!act) return;
  const usage={...config,mfNpc:true};
  if (!tele) {
    usage.scaling=false;
    if (usage.consume!==false) usage.consume={...usage.consume,spellSlot:false};
  } else {
    usage.midiOptions={...config.midiOptions,workflowOptions:{...config.midiOptions?.workflowOptions,autoRollDamage:"always"}};
  }
  return (await act.use(usage,dialog,message))??false;
}

export function bentDamage(actor,parts,opts) {
  if(bent(opts?.item))opts.multiplier=plans.runSync("party.bent",{multiplier:Number(opts.multiplier??1)}).multiplier;
}
export async function afterNpcRoll(w) {
  if (w?.aborted || w?.workflowOptions?.khuzoeInternalActivity || !w?.item) return;
  const profile=decide("npc.after",{telekinetic:w.item.flags?.[scope]?.mfRoll==="telekinetic",
    spell:w.item.type==="spell",mending:named(w.item,"mending")});
  if (profile.prone) {
    for(const t of values(w.failedSaves))await plans.run("party.knockdown",{},{
      "condition.apply":({status})=>toolkit().utils.actorUtils.applyConditions(doc(t).actor,[status])
    });
  }
  if (profile.repair) {
    for (const t of values(w.targets)) if (values(doc(t).actor?.items).some(bent))
      await requestNpc(w.item,{action:"mending",targetId:doc(t).id},doc(w.token));
  }
}

export function registerNpc() {
  registerSpiritTurns();
  listen("midi-qol.preTargetDamageApplication",async(t,context)=>{await offerSpiritProtection(t,context);});
  listen("midi-qol.preAttackRollConfig",w=>{if(bent(w.item))w.disadvantage=plans.runSync("party.bent").disadvantage;});
  listen("midi-qol.premades.postRollFinished",afterNpcRoll);
  listen("dnd5e.preCalculateDamage",bentDamage);
  listen("dnd5e.restCompleted",async (actor,result)=>{
    if (!actor.isOwner || !decide("npc.repair",{long:!!result?.longRest,bent:values(actor.items).some(bent)})) return;
    const weapon=await weaponDialog("Riposo breve · ripara con strumenti adatti",actor,bent);
    if (weapon && bent(weapon)) await weapon.unsetFlag(scope,"mfBent");
  });
  listen("createActiveEffect",async effect=>{
    const actor=effect.parent;
    if (!primary() || actor?.documentName!=="Actor" || !effect.statuses?.has?.("dead")) return;
    const mode=decide("spirit.ending",{dead:true,disabled:!!effect.disabled,spirit:!!byName(actor,NPC_IDS.spiritExplosion)});
    if (mode==="finish") await finishSpirit(actor);
    else if(mode==="dismiss")await dismissNpcSpirit(actor);
  });
  listen("updateActor",async (actor,changes,options,user)=>{
    if (!primary() || !nativeCombat() || user===game.user.id || actor.type!=="npc" ||
        !foundry.utils.hasProperty(changes,"system.attributes.hp.value")) return;
    if (byName(actor,NPC_IDS.spiritExplosion)||byName(actor,NPC_IDS.nanissSummon))
      await handleHomebrewNpcActorUpdate(actor,changes);
  });
}
