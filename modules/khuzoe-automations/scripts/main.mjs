import {plans as combatPlans} from "./blocks/combat.mjs";
import {preserveItem} from "./runtime/compatibility.mjs";
import {actionChoices, playerActivities, registerActivityChoices} from "./activity-choices.mjs";
import {prepareCatalogAttack, registerCatalogFocus} from "./catalog-spell-focus.mjs";
import {registerLegendaryUses} from "./legendary-use.mjs";
import {fallbackMessage, importedRules, indexedEdition, isFallback, pendingMessage} from "./editions.mjs";
import {sheetEdition} from "./engine/sheet.mjs";
import {standardRule} from "./engine/standard.mjs";
import {automationService} from "./runtime/documents.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {installEditor} from "./effect-editor.mjs";
import {registerMigration} from "./runtime/migration-menu.mjs";
import {applyWandProfiles, planWandProfiles, registerWandProfiles} from "./runtime/wand-profiles.mjs";
import {oldModules} from "./runtime/compat-cast.mjs";
import {listen as onCombat,combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit,nativeActive} from "./runtime/provider.mjs";
import {effectStatus} from "./runtime/effects.mjs";
import {renderMfCommands} from "./mf-dispatch.mjs";
import {installCampaign} from "./campaign-adapter.mjs";
import {installRuntime,runtimeInfo} from "./runtime/index.mjs";
import {registerMidiRollConfig} from "./midi-roll-config.mjs";
import {applySummonAlias, prepareSummonUpdate, summonDefinition} from "./summon-profiles.mjs";
import {registerSummonAutomations, registerSummonHooks} from "./campaign-summons.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {installComposition} from "./composer/runtime.mjs";
import {installWikiPrograms} from "./runtime/wiki-program.mjs";
import {inspectProfile,nativeProfile,profileInstalled,reservedForProfile} from "./engine/wiki-profile.mjs";
import {SDK as programSDK,validateBinding} from "./blocks/binding.mjs";
import {bound as boundActivity} from "./engine/bindings.mjs";
import {exposeNpcRulesApi, healFromNpcRule} from "./npc-rules.mjs";
import {automationPlan, countLabel, createAutomationToolbar, reportAutomationResult} from "./automation-toolbar.mjs";
import {RELEASE_VERSION} from "./release.mjs";
import {getCampaignAutomation, prepareCampaignItemUpdate, applyCampaignAlias, registerCampaignFeatures, registerCampaignHooks} from "./campaign-features.mjs";
import {confirmManualDamage, rememberDamagePhase} from "./damage-adjustment.mjs";
import {checkNative, passive} from "./engine/programs.mjs";
import {dispatchFinished, eligible, useBasicAction} from "./engine/extension.mjs";
import {plans as progression} from "./blocks/classes.mjs";
import {engineApi, registerEngineSettings, routeEngineMacro} from "./engine/index.mjs";
import {diagnostics, registerDiagnostics} from "./automation-runtime.mjs";
import {abortVerdictSmite, finishVerdictSmite, prepareVerdictCritical} from "./radiant-verdict.mjs";
import {GINEVRA_AUTOMATION, getGinevraAutomation, prepareGinevraItemUpdate, applyGinevraAlias, registerGinevra} from "./ginevra.mjs";
import {registerGinevraChargesApi, registerGinevraChargesSocket} from "./ginevra-charges.mjs";
import {ARCANE_WARD_AUTOMATION, prepareArcaneWardUpdate, registerArcaneWard, registerArcaneWardHooks} from "./arcane-ward.mjs";
import {getArmorerAutomation, applyArmorerAlias, prepareArmorerActivity, prepareArmorerUpdate, registerArmorer, registerArmorerHooks} from "./armorer.mjs";
import {registerCombatFallbackHooks} from "./combat-events.mjs";
import {sceneCreatureChoices, slideTokenFeet} from "./movement-compat.mjs";
import {installCircularAuras, registerCircularAuraHooks, circularSpellAuraVisuals, scheduleCircularAuras} from "./circular-auras.mjs";
import {prepareShieldEffectExpiry, preventProtectedConditions} from "./spells-2014.mjs";
import {applySpellSightRules, checkShadowBladeQuantity, breakCharmOnHarm, enhanceSpellActions, finishShadowBladeThrow} from "./spell-state-rules.mjs";
import {clearSpellConsent, expandedFlameMotion, resolveWardingBondTransfers} from "./expanded-spells-2014.mjs";
import {triggerZone} from "./engine/zones.mjs";
import {registerSpellTerrainType, registerPersistentSpellAreas, moveSpellAreas} from "./persistent-spell-areas.mjs";
import {registerLegacyRegionLight} from "./runtime/legacy-region-light.mjs";
import {reserveResources, refundResources, commitResources} from "./resource-transactions.mjs";
import {runSyntheticActivityData, runSyntheticActivity, khuzoeRegistrationApi, markSnapshotActivityAborted, prepareManualActivity, preferOwnEffect} from "./activity-compat.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {prepareTemporaryHPUpdate, preserveTemporaryDamageSource, rememberTemporaryDamage} from "./temporary-hp.mjs";
import {
  RUNE_KNIGHT_AUTOMATIONS,
  RUNE_KNIGHT_IDENTIFIERS,
  enhanceGiantsMightMedkit,
  prepareRuneKnightItemUpdate,
  reconcileAllRuneUses,
  registerRuneKnight,
  registerRuneKnightSettings,
  restoreGiantsMightTokenSize,
  scheduleRuneUseReconciliation
} from "./rune-knight.mjs";
import {
  WILD_SHAPE_AUTOMATION,
  enhanceWildShapeMedkit,
  exposeWildShapeApi,
  prepareWildShapeItemUpdate,
  registerWildShape
} from "./wild-shape.mjs";
import {
  RAGE_AUTOMATION,
  prepareRageItemUpdate,
  reconcileRageStatus,
  registerRage
} from "./rage.mjs";
import {
  CREATE_BONFIRE_AUTOMATION,
  prepareCreateBonfireItemUpdate,
  registerCreateBonfire
} from "./create-bonfire.mjs";
import {
  WALL_OF_FIRE_AUTOMATION,
  prepareWallOfFireItemUpdate,
  registerWallOfFire
} from "./wall-of-fire.mjs";
import {
  COMBAT_ACTION_AUTOMATIONS,
  cleanupDeletedGrappleEffect, cleanupDeletedGrappleToken, reconcileGrapplerStatus,
  prepareCombatActionItemUpdate,
  registerCombatActions2014
} from "./combat-actions-2014.mjs";
import {
  KEEPER_GIANTS_STRENGTH_AUTOMATION,
  prepareKeeperGiantsStrengthItemUpdate,
  registerKeeperGiantsStrength
} from "./keeper-giants-strength.mjs";
import {
  PALADIN_AUTOMATIONS,
  isPaladinReconciliationItem,
  preparePaladinAuraEffectIcon,
  preparePaladinItemUpdate,
  paladinAuraVisuals,
  reconcileAllPaladins,
  registerPaladin,
  schedulePaladinAuraAfterTokenMovement,
  schedulePaladinAuraReconciliation,
  schedulePaladinReconciliation,
  triggerHolyNimbusTurnStart
} from "./paladin.mjs";
import {
  WIZARD_AUTOMATIONS,
  prepareWizardItemUpdate,
  registerWizard,
  scheduleBladesongStatusCheck
} from "./wizard.mjs";
import {
  ROGUE_AUTOMATIONS,
  prepareRogueItemUpdate,
  registerRogue
} from "./rogue.mjs";
import {
  GOLIATH_AUTOMATIONS,
  prepareGoliathItemUpdate,
  registerGoliath
} from "./goliath.mjs";
import {
  SPELLS_2014_AUTOMATIONS,
  registerSpells2014Settings,
  registerSpells2014
} from "./spells-2014.mjs";
import {
  EXPANDED_SPELL_AUTOMATIONS,
  registerExpandedSpells2014
} from "./expanded-spells-2014.mjs";
import {SPECIAL_SPELL_AUTOMATIONS, registerSpecialSpells2014} from "./special-spells-2014.mjs";
import {SHAPECHANGE_AUTOMATION, registerShapechange} from "./shapechange.mjs";
import {CROWN_OF_STARS_AUTOMATION, registerCrownOfStars} from "./crown-of-stars.mjs";
import {
  DAMAGE_BOND_AUTOMATIONS,
  enhanceDamageBondMedkit,
  prepareDamageBondItemUpdate,
  registerDamageBond,
  resolveQueuedDamageBonds
} from "./damage-bond.mjs";
import {
  HOME_BREW_NPC_AUTOMATIONS,
  HOME_BREW_NPC_IDENTIFIERS,
  ensureHomebrewNpcAuras,
  ensureHomebrewNpcHelpers,
  handleHomebrewNpcActorUpdate,
  reconcileImpenetrableEgo,
  prepareHomebrewNpcItemUpdate,
  registerHomebrewNpcs,
  resolveQueuedNpcDamageTransfers,
  resetEncouragingDanceReaction
} from "./homebrew-npcs.mjs";
import {scheduleCatDamageWorkflowGuards} from "./cat-compat.mjs";

const MODULE_ID = "khuzoe-automations";
const MODULE_TITLE = "Khuzoe Automations";
const BLESS_VERSION = RELEASE_VERSION;
const ARMOR_OF_AGATHYS_VERSION = RELEASE_VERSION;
const BARDIC_INSPIRATION_VERSION = RELEASE_VERSION;
const BLADE_FLOURISH_VERSION = RELEASE_VERSION;
const MASTERS_FLOURISH_VERSION = RELEASE_VERSION;
const BLESS_UUID = "Compendium.khuzoe-automations.KhuzoeSpells2014.Item.KhzBless14Auto01";
const ARMOR_OF_AGATHYS_UUID_2014 = "Compendium.khuzoe-automations.KhuzoeSpells2014.Item.KhzAgathysAuto01";
const ARMOR_OF_AGATHYS_UUID_2024 = "Compendium.khuzoe-automations.KhuzoeSpells2024.Item.KhzAgathys24Au01";
const BARDIC_INSPIRATION_UUID = "Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.KhzBardicInsp001";
const BLADE_FLOURISH_UUID = "Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.KhzBladeFlour001";
const MASTERS_FLOURISH_UUID = "Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.KhzMasterFlour01";
const ARMOR_EFFECT_IDENTIFIER = "armor-of-agathys-armor";
const ARMOR_CAST_ACTIVITY_ID = "KhzAgathysCast01";
const ARMOR_REFLECT_ACTIVITY_ID = "KhzAgathysRefl01";
const BARDIC_EFFECT_IDENTIFIER = "bardic-inspiration-inspired";
const BLADE_MOVEMENT_ACTIVITY_ID = "KhzBladeMove0001";
const BLADE_MOVEMENT_EFFECT_ID = "KhzBladeMoveEf01";
const DEFENSIVE_FLOURISH_ACTIVITY_ID = "KhzBladeDefn0001";
const MOBILE_FLOURISH_ACTIVITY_ID = "KhzBladeMobl0001";
const SLASHING_FLOURISH_ACTIVITY_ID = "KhzBladeSlsh0001";
const DEFENSIVE_FLOURISH_EFFECT_ID = "KhzBladeDefnEf01";
const BLADE_FLAG_SCOPE = "bladeFlourish";
import {plans as reactionPlans} from "./blocks/reactions.mjs";
import {plans as fallbackPlans} from "./blocks/availability.mjs";
const SUPPORTED_AUTOMATIONS = new Map([
  ["2014:bless", {version: BLESS_VERSION, uuid: BLESS_UUID}],
  ["2014:armor-of-agathys", {version: ARMOR_OF_AGATHYS_VERSION, uuid: ARMOR_OF_AGATHYS_UUID_2014}],
  ["2024:armor-of-agathys", {version: ARMOR_OF_AGATHYS_VERSION, uuid: ARMOR_OF_AGATHYS_UUID_2024}],
  ["2014:bardic-inspiration", {version: BARDIC_INSPIRATION_VERSION, uuid: BARDIC_INSPIRATION_UUID}],
  ["2014:blade-flourish", {version: BLADE_FLOURISH_VERSION, uuid: BLADE_FLOURISH_UUID}],
  ["2014:masters-flourish", {version: MASTERS_FLOURISH_VERSION, uuid: MASTERS_FLOURISH_UUID}],
  [`${WILD_SHAPE_AUTOMATION.rules}:${WILD_SHAPE_AUTOMATION.identifier}`, {
    version: WILD_SHAPE_AUTOMATION.version,
    uuid: WILD_SHAPE_AUTOMATION.uuid
  }],
  [`${RAGE_AUTOMATION.rules}:${RAGE_AUTOMATION.identifier}`, {
    version: RAGE_AUTOMATION.version,
    uuid: RAGE_AUTOMATION.uuid
  }],
  [`${CREATE_BONFIRE_AUTOMATION.rules}:${CREATE_BONFIRE_AUTOMATION.identifier}`, {
    version: CREATE_BONFIRE_AUTOMATION.version,
    uuid: CREATE_BONFIRE_AUTOMATION.uuid
  }],
  [`${WALL_OF_FIRE_AUTOMATION.rules}:${WALL_OF_FIRE_AUTOMATION.identifier}`, {
    version: WALL_OF_FIRE_AUTOMATION.version,
    uuid: WALL_OF_FIRE_AUTOMATION.uuid
  }],
  ...COMBAT_ACTION_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  [`${KEEPER_GIANTS_STRENGTH_AUTOMATION.rules}:${KEEPER_GIANTS_STRENGTH_AUTOMATION.identifier}`, {
    version: KEEPER_GIANTS_STRENGTH_AUTOMATION.version,
    uuid: KEEPER_GIANTS_STRENGTH_AUTOMATION.uuid
  }],
  ...RUNE_KNIGHT_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...PALADIN_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...WIZARD_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...ROGUE_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...GOLIATH_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...SPELLS_2014_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...EXPANDED_SPELL_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...SPECIAL_SPELL_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ["2014:shapechange", {version: SHAPECHANGE_AUTOMATION.version, uuid: SHAPECHANGE_AUTOMATION.uuid}],
  ["2014:crown-of-stars", {version: CROWN_OF_STARS_AUTOMATION.version, uuid: CROWN_OF_STARS_AUTOMATION.uuid}],
  ...DAMAGE_BOND_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid}
  ]),
  ...HOME_BREW_NPC_AUTOMATIONS.map(automation => [
    `${automation.rules}:${automation.identifier}`,
    {version: automation.version, uuid: automation.uuid, type: automation.type}
  ]),
  [`${GINEVRA_AUTOMATION.rules}:${GINEVRA_AUTOMATION.identifier}`, {
    version: GINEVRA_AUTOMATION.version, uuid: GINEVRA_AUTOMATION.uuid
  }]
]);

let registrationComplete = false;

Hooks.once("init", () => {
  registerLegacyRegionLight();
  installRuntime(getSupportedAutomation);
  installEditor();
  registerMigration(getSupportedAutomation);
  registerEngineSettings();
  registerDiagnostics();
  game.settings.register(MODULE_ID, "summonActorAssignments", {scope: "world", config: false, type: Array, default: []});
  registerGinevraChargesApi();
  registerSpellTerrainType();
  registerSpells2014Settings();
  registerRuneKnightSettings();
});
// Activity classes are available here, before world actors are prepared.
Hooks.once("i18nInit", () => {
  if (game.system?.id !== "dnd5e") return;
  registerCatalogFocus((item, activities) => playerActivities(item, activities, getSupportedAutomation));
  registerLegendaryUses();
  libWrapper.register(MODULE_ID, "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.prepareFinalData", function(wrapped, ...args) {
    prepareCatalogAttack(this);
    const result = wrapped(...args);
    prepareArmorerActivity(this);
    return result;
  }, "WRAPPER");
});
Hooks.once("setup", () => {
  registerSpellTerrainType();
  registerActivityChoices(getSupportedAutomation);
  if(combatService()?.source==="khuzoe")installCampaign();
});
Hooks.on("dnd5e.preRollAttackV2", prepareVerdictCritical);
onCombat("midi-qol.preAbort", abortVerdictSmite);
onCombat("midi-qol.preAbort", clearSpellConsent);
Hooks.once("socketlib.ready", registerGinevraChargesSocket);
Hooks.once("socketlib.ready", () => registerWandProfiles(getSupportedAutomation));
Hooks.once("ready", () => registerWandProfiles(getSupportedAutomation));

function timedEffectDuration(seconds, expiry = "turnStart") {
  return {
    value: seconds,
    units: "seconds",
    expiry,
    expired: false
  };
}

function temporaryArmor(workflow,item,actor) {
  const level=Number(workflow?.castData?.castLevel ?? workflow?.workflowOptions?.castData?.castLevel ?? workflow?.item?.system?.level ?? 1);
  return combatPlans.runSync("combat.temporary-armor",{
    level:Number.isFinite(level)?level:1,edition:Number(item?.system?.source?.rules)||2014,
    temporary:Number(actor.system.attributes.hp.temp)||0,replace:workflow.khuzoeAgathysReplace??null
  });
}

import {redirected} from "./engine/selection.mjs";
const agathysChoice=new WeakMap();
async function prepareArmorOfAgathys(ctx) {
  const {workflow}=ctx;
  const rows=redirected(workflow);
  if(!rows)return prepareArmorFor(ctx);
  const choices=new Map();
  agathysChoice.set(workflow,choices);
  for (const {actor} of rows){
    if(workflow.aborted)break;
    const temp={actor,item:workflow.item,activity:workflow.activity,castData:workflow.castData,workflowOptions:workflow.workflowOptions};
    await prepareArmorFor({...ctx,actor,workflow:temp});
    choices.set(actor.uuid,temp.khuzoeAgathysReplace);
  }
}
async function prepareArmorFor({workflow, activity, actor, item}) {
  if ((activity ?? workflow?.activity)?.id !== ARMOR_CAST_ACTIVITY_ID) return;
  actor ??= workflow.actor; item ??= workflow.item;
  const previous = Number(actor.system.attributes.hp.temp ?? 0);
  const {prompt,amount:expected}=temporaryArmor(workflow,item,actor);
  if (prompt) workflow.khuzoeAgathysReplace = await toolkit().utils.dialogUtils.confirm(item.name,
    `Sostituire i ${previous} PF temporanei attuali con i ${expected} di Armor of Agathys?`, {userId: toolkit().utils.queryUtils.firstOwner(actor, true)});
}

async function applyArmorOfAgathys(ctx) {
  const {workflow}=ctx;
  if(workflow?.aborted)return;
  const rows=redirected(workflow);
  if(!rows)return applyArmorFor(ctx);
  for(const {actor} of rows){
    if(workflow.aborted)break;
    try{await applyArmorFor({...ctx,actor,workflow:{actor,item:workflow.item,activity:workflow.activity,
      castData:workflow.castData,workflowOptions:workflow.workflowOptions,khuzoeAgathysReplace:agathysChoice.get(workflow)?.get(actor.uuid)}});}
    catch(error){console.warn("Khuzoe | Armor of Agathys",error);khuzoeLog.warn("Verifica Armor of Agathys su "+actor.name);}
  }
}
async function applyArmorFor({workflow, activity, actor, item}) {
  if (!workflow || activity?.id !== ARMOR_CAST_ACTIVITY_ID) return;

  actor ??= workflow.actor;
  item ??= workflow.item;
  if (!actor || !item) return;

  const {level:castLevel,amount:expectedTempHp,seconds,trackSource,apply}=temporaryArmor(workflow,item,actor);
  const rules = item.system.source.rules === "2024" ? "2024" : "2014";
  if (!apply) {
    if (game.user?.isGM || actor.isOwner) {
      khuzoeLog.info(`${item.name}: mantenuti i PF temporanei già presenti; l'armatura non è stata attivata.`);
    }
    return;
  }

  const {documentUtils, effectUtils} = toolkit().utils;
  const existing = actor.effects.filter(effect => effect.flags.cat?.identifier === ARMOR_EFFECT_IDENTIFIER);
  if (existing.length) {
    await documentUtils.deleteEmbeddedDocuments(actor, "ActiveEffect", existing.map(effect => effect.id));
  }

  const effectData = {
    name: item.name,
    img: item.img,
    origin: item.uuid,
    type: "base",
    duration: timedEffectDuration(seconds),
    flags: {
      cat: {
        identifier: ARMOR_EFFECT_IDENTIFIER,
        castData: {
          castLevel,
          baseLevel: Number(item.system.level ?? 1),
          saveDC: Number(
            workflow.castData?.saveDC
            ?? actor.system.attributes?.spell?.dc
            ?? actor.system.attributes?.spelldc
            ?? -1
          )
        },
        macros: {
          roll: [
            {
              source: MODULE_ID,
              rules,
              identifier: ARMOR_EFFECT_IDENTIFIER
            }
          ]
        }
      },
      "khuzoe-automations": {
        armorOfAgathys: {
          castLevel,
          tempHp: expectedTempHp,
          trackTempSource: trackSource
        }
      }
    }
  };

  const created = await effectUtils.createEffects(actor, [effectData], {rules});
  if (trackSource && created?.[0]?.uuid) await updateDocumentSafely(actor, {
    "system.attributes.hp.temp": expectedTempHp, [`flags.${MODULE_ID}.temporaryHPSource`]: created[0].uuid
  });
}

function tokenId(token) {
  return token?.document?.id ?? token?.id;
}

function tokenDocument(token) {
  return token?.document ?? token;
}

function collectionValues(collection) {
  return Array.from(collection ?? []);
}

function findActorItem(actor, identifiers) {
  const wanted = new Set(identifiers);
  return collectionValues(actor?.items).find(item => wanted.has(item.system?.identifier));
}

function getBardicInspirationFormula(actor) {
  const scale = actor?.system?.scale?.bard?.inspiration;
  if (typeof scale?.formula === "string" && scale.formula.trim()) return scale.formula;
  if (typeof scale?.die === "string" && scale.die.trim()) {
    return /^\d+d\d+$/i.test(scale.die) ? scale.die : `1${scale.die}`;
  }

  const bardClass = actor?.classes?.bard
    ?? collectionValues(actor?.items).find(item => item.type === "class" && item.system?.identifier === "bard");
  const level = Number(bardClass?.system?.levels ?? 1);
  return "1d"+progression.runSync("class.inspiration",{rank:Number.isFinite(level)?level:1}).die;
}

function getWorkflowTargetDocuments(workflow, key = "targets") {
  return collectionValues(workflow?.[key]).map(tokenDocument).filter(Boolean);
}

function validateBardicInspirationTarget({workflow, actor}) {
  actor ??= workflow?.actor;
  const targets = getWorkflowTargetDocuments(workflow);
  if (targets.some(t=>t?.actor)) return;

  if (game.user?.isGM || actor?.isOwner) {
    khuzoeLog.warn("Seleziona chi riceve l’ispirazione.");
  }
  return true;
}

async function applyBardicInspiration({workflow, actor, item}) {
  actor ??= workflow?.actor;
  item ??= workflow?.item;
  if (!actor || !item) return;

  const targets = getWorkflowTargetDocuments(workflow);
  const distinct=new Map(targets.filter(t=>t?.actor).map(t=>[t.actor.uuid??t.actor,t.actor]));
  const errors=[];
  for(const recipient of distinct.values()){
    if(workflow.aborted)break;
    try{await inspireOne(recipient,actor,item);}catch(error){errors.push(error);}
  }
  if(errors.length)throw new AggregateError(errors,"Verifica i destinatari di Ispirazione Bardica");
}

export async function inspireOne(targetActor,actor,item) {
  const formula = getBardicInspirationFormula(actor);
  const {documentUtils, effectUtils} = toolkit().utils;
  const existing = collectionValues(targetActor.effects)
    .filter(effect => effect.flags?.cat?.identifier === BARDIC_EFFECT_IDENTIFIER);
  if (existing.length) {
    await documentUtils.deleteEmbeddedDocuments(targetActor, "ActiveEffect", existing.map(effect => effect.id));
  }

  const macroReference = {
    source: MODULE_ID,
    rules: "2014",
    identifier: BARDIC_EFFECT_IDENTIFIER
  };
  const effectData = {
    name: `Bardic Inspiration (${formula})`,
    img: item.img,
    origin: item.uuid,
    type: "base",
    duration: timedEffectDuration(progression.runSync("class.inspiration",{rank:1}).seconds),
    description: `<p>Puoi aggiungere <strong>${formula}</strong> a un tiro per colpire, una prova di caratteristica, una prova di abilità o un tiro salvezza. Il dado viene consumato quando confermi il bonus.</p>`,
    showIcon: 1,
    flags: {
      cat: {
        identifier: BARDIC_EFFECT_IDENTIFIER,
        macros: {
          roll: [macroReference],
          save: [macroReference],
          skill: [macroReference],
          check: [macroReference]
        }
      },
      [MODULE_ID]: {
        expandedSpell:{identifier:"bardic-inspiration",classKind:"inspiration",die:Number(formula.split("d")[1])},
        bardicInspiration: {
          formula,
          sourceActorUuid: actor.uuid
        }
      },
      dae: {
        stackable: "noneNameOnly",
        specialDuration: []
      }
    }
  };

  await effectUtils.createEffects(targetActor, [effectData], {rules: "2014"});
}

function provideBardicInspirationBonus({document, actor, D20Bonus}) {
  if (document?.documentName !== "ActiveEffect" || typeof D20Bonus !== "function") return;
  const die=fallbackPlans.runSync("policy.inspiration-die",{formula:document.flags?.[MODULE_ID]?.bardicInspiration?.formula??null},{
    "program.run":({program,input})=>progression.runSync(program,input)
  });
  const formula=die.formula??die.count+"d"+die.sides;
  const bonus = new D20Bonus(document, {formula, actor});
  return bonus
    .withOnUse(async () => toolkit().utils.documentUtils.deleteDocument(document))
    .initialize();
}

function isEligibleBladeAttack(workflow) {
  if(!workflow)return false;
  const activation=workflow.activity?.activation?.type??"";
  return reactionPlans.runSync("reaction.flourish",{
    cantrip:!!(workflow.workflowOptions?.khuzoeWeaponCantrip||workflow.item?.flags?.[MODULE_ID]?.weaponCantrip),
    id:workflow.item?.system?.identifier??null,aborted:!!workflow.aborted,bonus:/^bonus/.test(activation),
    reaction:/^reaction/.test(activation),offhand:/offhand/i.test(workflow.attackMode??""),
    weapon:!!toolkit().utils.workflowUtils.isAttackType(workflow,"weaponAttack")
  });
}

function getCombatContext(token) {
  token = tokenDocument(token);
  if (!token) return {token: null, tokenId: null, combatData: {inCombat: false}};
  const combatData = toolkit().utils.tokenUtils.getCombatData(token);
  return {token, tokenId: token.id, combatData};
}

function bladeWindow(document,workflow,context,hits) {
  const {token,tokenId,combatData}=context;
  const combat=!!combatData.inCombat;
  return combatPlans.runSync("combat.flourish.window",{
    eligible:isEligibleBladeAttack(workflow),hits,combat,
    turn:reactionPlans.runSync("reaction.flourish-turn",{combat,own:!!(combat&&toolkit().utils.combatUtils.isOwnTurn(token))}),
    moved:!!bladeUsedThisTurn(document,"movementStamps",tokenId,combatData),
    spent:!!bladeUsedThisTurn(document,"flourishStamps",tokenId,combatData)
  });
}
function bladeEffect(defensive,damageType=null) {
  return combatPlans.runSync("combat.flourish.effect",{defensive,damageType});
}

function bladeTurnStamps(item, key) {
  const stamps = item.flags[MODULE_ID]?.[BLADE_FLAG_SCOPE]?.[key];
  return Array.isArray(stamps) ? stamps : [];
}

function bladeUsedThisTurn(item, key, tokenId, combatData) {
  if (!combatData.inCombat || !tokenId) return false;
  return toolkit().utils.combatUtils.isStampedThisTurn(
    bladeTurnStamps(item, key),
    tokenId,
    combatData
  );
}

async function stampBladeUse(item, key, tokenId, combatData) {
  if (!combatData.inCombat || !tokenId) return;
  const stamps = toolkit().utils.combatUtils.addTurnStamp(
    bladeTurnStamps(item, key),
    tokenId,
    combatData
  );
  await updateDocumentSafely(item, {
    [`flags.${MODULE_ID}.${BLADE_FLAG_SCOPE}.${key}`]: stamps
  });
}

function itemActivity(item, id) {
  return item?.system?.activities?.get?.(id);
}

// Internal utility activities do not transfer their effects in native combat.
// Copy the prepared effect onto the bard, leaving the Item's template intact.
async function createBladeEffect(item, id, result) {
  const data = item.effects?.get(id)?.toObject();
  if (!data) throw Error("Effetto mancante su Blade Flourish");
  delete data._id;
  data.origin = item.uuid;
  data.transfer = false;
  const defensive = id === DEFENSIVE_FLOURISH_EFFECT_ID;
  normalizeBladeFlourishEffect(data, bladeEffect(defensive).expiry);
  if (defensive) data.system.changes = [
    {key: "system.attributes.ac.bonus", value: String(result), priority: 20, type: "add"}
  ];
  const [created] = await toolkit().utils.effectUtils.createEffects(item.actor, [data], {rules: "2014"});
  if (!created) throw Error("Effetto di Blade Flourish non confermato");
  return created;
}

async function applyBladeFlourishMovement({workflow, document, token}) {
  return withDocumentLock(document, "applyBladeFlourishMovement", async () => {
    if (!workflow) return;
    const context = getCombatContext(token ?? workflow.token);
    const window = bladeWindow(document,workflow,context,workflow.hitTargets?.size??0);
    if (workflow.wrapDamageRoll && window.die) {
      workflow.wrapDamageRoll(BLADE_FLAG_SCOPE, (config, roll) =>
        rollBladeFlourish({workflow, document, token: context.token}, config, roll));
    }
    if (!window.movement) return;

    const activity = itemActivity(document, BLADE_MOVEMENT_ACTIVITY_ID);
    if (!activity) return;
    const result = workflow.wrapDamageRoll
      ? await createBladeEffect(document, BLADE_MOVEMENT_EFFECT_ID)
      : await runSyntheticActivity(
        activity,
        context.token ? [context.token] : [],
        {consumeUsage: false, consumeResources: false, spellSlot: false}
      );
    if (!result || result.aborted) return false;
    await stampBladeUse(document, "movementStamps", context.tokenId, context.combatData);
  });
}

function itemUsesRemaining(item) {
  const preparedValue = Number(item?.system?.uses?.value);
  if (Number.isFinite(preparedValue)) return Math.max(0, preparedValue);
  const max = Number(item?.system?.uses?.max);
  const spent = Number(item?.system?.uses?.spent ?? 0);
  return Number.isFinite(max) ? Math.max(0, max - spent) : 0;
}

async function consumeItemUse(item) {
  const spent = Number(item?.system?.uses?.spent ?? 0);
  await updateDocumentSafely(item, {"system.uses.spent": spent + 1});
}

async function chooseBladeFlourish() {
  return toolkit().utils.dialogUtils.buttonDialog(
    "Blade Flourish",
    "<p>Scegli il tipo di flourish da applicare a questo attacco.</p>",
    [
      ["Defensive Flourish", "defensive", {image: "icons/skills/melee/swords-parry-block-blue.webp"}],
      ["Mobile Flourish", "mobile", {image: "icons/skills/movement/feet-winged-boots-brown.webp"}],
      ["Slashing Flourish", "slashing", {image: "icons/skills/melee/strike-sword-slashing-red.webp"}],
      ["Nessun flourish", false, {image: "icons/svg/cancel.svg"}]
    ],
    {displayAsRows: true}
  );
}

async function chooseMastersFlourish(item, usesRemaining) {
  if (usesRemaining <= 0) return true;
  return toolkit().utils.dialogUtils.confirm(
    "Master's Flourish",
    `<p>Usare <strong>Master's Flourish</strong> con 1d6 senza consumare Bardic Inspiration?</p><p>Scegli <strong>No</strong> per usare il dado completo di Bardic Inspiration (${getBardicInspirationFormula(item.actor)}).</p>`
  );
}

function flourishDamageResult(workflow) {
  const value = Number(workflow?.damageRolls?.at?.(-1)?.total);
  return Number.isFinite(value) ? value : 0;
}

function flourishDamageType(workflow) {
  return bladeEffect(false,workflow?.defaultDamageType ?? workflow?.damageRolls?.[0]?.options?.type).type;
}

async function applyDefensiveFlourish(item, token, result) {
  const effect = item.effects?.get?.(DEFENSIVE_FLOURISH_EFFECT_ID);
  const activity = itemActivity(item, DEFENSIVE_FLOURISH_ACTIVITY_ID);
  if (!effect || !activity) return;

  await updateDocumentSafely(effect, {
    "system.changes": [
      {
        key: "system.attributes.ac.bonus",
        value: String(result),
        priority: 20,
        type: "add"
      }
    ]
  });
  await runSyntheticActivity(
    activity,
    token ? [token] : [],
    {consumeUsage: false, consumeResources: false, spellSlot: false}
  );
}

async function applyMobileFlourish(item, sourceToken, targetToken, distance, native = false) {
  const activity = itemActivity(item, MOBILE_FLOURISH_ACTIVITY_ID);
  if (!activity || !targetToken) return;

  if (!native) await runSyntheticActivity(
    activity,
    [targetToken],
    {consumeUsage: false, consumeResources: false, spellSlot: false}
  );

  const confirmed = await toolkit().utils.dialogUtils.confirm(
    "Mobile Flourish",
    `<p>Spingere <strong>${escapeHtml(targetToken.name)}</strong> fino a <strong>${distance} ft</strong> lontano dal bardo?</p>`
  );
  if (!confirmed) return;
  await slideTokenFeet(targetToken, {
    item,
    sourceToken,
    distance,
    action: "catForce"
  });
}

async function selectSlashingFlourishTarget(sourceToken, primaryTarget) {
  const {dialogUtils} = toolkit().utils;
  const nearby = sceneCreatureChoices(sourceToken)
    .filter(target => combatPlans.runSync("combat.flourish.target",{
      primary:target.id===primaryTarget?.id,source:target.id===sourceToken?.id
    }));
  if (!nearby.length) {
    khuzoeLog.info("Slashing Flourish: nessun'altra creatura sulla scena.");
    return null;
  }

  const selection = await dialogUtils.selectTargetDialog(
    "Slashing Flourish",
    "<p>Scegli un'altra creatura che subirà lo stesso danno del dado di ispirazione.</p>",
    nearby,
    {
      type: "one",
      skipDeadAndUnconscious: false,
      coverToken: sourceToken,
      displayDistance: true
    }
  );
  return selection?.result ?? null;
}

async function applySlashingFlourish(item, sourceToken, primaryTarget, result, damageType, nativeRoll) {
  const activity = itemActivity(item, SLASHING_FLOURISH_ACTIVITY_ID);
  if (!activity || !sourceToken) return;
  const secondaryTarget = await selectSlashingFlourishTarget(sourceToken, primaryTarget);
  if (!secondaryTarget) return;
  if (nativeRoll) {
    const properties = new Set(nativeRoll.options.properties ?? []);
    return combatService().applyTokenDamage([{value:result, type:damageType, properties}], result,
      new Set([secondaryTarget]), item);
  }

  const activityData = toolkit().utils.activityUtils.getDamageModifiedActivityData(
    activity,
    String(result),
    {types: [damageType]}
  );
  await runSyntheticActivityData(
    activityData,
    item,
    [secondaryTarget],
    {options: {workflowOptions: {khuzoeManualTarget: true}}}
  );
}

async function chooseBladeDie({workflow, document, actor, token}) {
  if (!workflow) return;
  const hitTargets = getWorkflowTargetDocuments(workflow, "hitTargets");
  actor ??= workflow.actor;
  const context = getCombatContext(token ?? workflow.token);
  const ready=()=>bladeWindow(document,workflow,context,hitTargets.length).die;
  if (!ready()) return;

  const bardicInspiration = findActorItem(actor, ["bardic-inspiration"]);
  const mastersFlourish = passive("masters-flourish", {items:actor?.items}, () => findActorItem(actor, ["masters-flourish"]));
  const usesRemaining = itemUsesRemaining(bardicInspiration);
  let receipt;
  const formula=getBardicInspirationFormula(actor);
  const choice=await combatPlans.run("combat.flourish",{
    master:!!mastersFlourish,remaining:usesRemaining,hits:hitTargets.length,formula
  },{
    "choice.pick":async({options})=>{
      if(!options.includes("free"))return chooseBladeFlourish();
      if(!workflow.wrapDamageRoll)return await chooseMastersFlourish(document,usesRemaining)?"free":"inspiration";
      return toolkit().utils.dialogUtils.buttonDialog(
        "Master's Flourish", "<p>Scegli il dado da aggiungere ai danni.</p>",
        [["1d6 gratuito","free"],[formula+" · Bardic Inspiration","inspiration"]]
      );
    },
    "turn.valid":()=>!workflow.done&&!workflow.aborted&&ready(),
    "resource.reserve":async({amount})=>{
      receipt=await reserveResources(actor,{item:bardicInspiration,amount,workflow});
      if(!receipt)khuzoeLog.warn("Blade Flourish · Ispirazione bardica non disponibile.");
      return !!receipt;
    }
  });
  if(choice)return {context,flourish:choice.style,formula:choice.formula,receipt,target:hitTargets[0]};
}

async function finishBladeFlourish(document,{context,flourish,target},result,damageType,nativeRoll){
  return combatPlans.run("combat.flourish.result",{style:flourish,amount:result,type:damageType??null},{
    "turn.mark":()=>stampBladeUse(document,"flourishStamps",context.tokenId,context.combatData),
    "defence.raise":({amount})=>nativeRoll?createBladeEffect(document,DEFENSIVE_FLOURISH_EFFECT_ID,amount):
      applyDefensiveFlourish(document,context.token,amount),
    "movement.push":({feet})=>applyMobileFlourish(document,context.token,target,feet,!!nativeRoll),
    "damage.secondary":({amount,type})=>applySlashingFlourish(document,context.token,target,amount,type,nativeRoll)
  });
}

// The player may change the weapon's damage type in the dialog. Match the
// final selection and physical properties before evaluation and chat posting.
Hooks.on("dnd5e.postDamageRollConfiguration", (rolls, config) => {
  if (!config?.workflow?.wrapDamageRoll || (rolls?.length ?? 0) < 2) return;
  const bonus = rolls.find(r => r.options?.khuzoeBladeFlourish);
  if (!bonus) return;
  const base = rolls[0].options;
  if (base?.type) bonus.options.type = base.type;
  if (base?.properties) bonus.options.properties = Array.from(base.properties);
});

async function rollBladeFlourish(input, config, roll) {
  const {workflow, document} = input;
  return withDocumentLock(document, "applyBladeFlourish", async () => {
    let choice;
    try { choice = await chooseBladeDie(input); }
    catch (error) {
      console.error("Khuzoe | Scelta Blade Flourish", error);
      khuzoeLog.warn("Blade Flourish · Verifica l’Ispirazione bardica. Proseguo con i danni dell’arma.");
    }
    if (!choice) return workflow.aborted || workflow.done ? [] : roll();
    const {formula, receipt} = choice;
    let rolled = false;
    try {
      if (workflow.aborted || workflow.done) return [];
      const type = flourishDamageType(workflow);
      config.rolls = [...(config.rolls ?? []), {
        parts: [formula], data: {}, situational: false,
        options: {type, types: [type], properties: [], khuzoeBladeFlourish: true}
      }];
      const rolls = await roll();
      if (!rolls?.length || workflow.aborted || workflow.done) return [];
      const bonus = rolls.find(r => r.options?.khuzoeBladeFlourish);
      if (!Number.isFinite(bonus?.total)) {
        khuzoeLog.warn("Blade Flourish · Il tiro non include il dado. Ispirazione non spesa.");
        return rolls;
      }
      rolled = true;
      // The weapon roll is already published. A follow-up failure must not
      // discard it or cause a second damage roll or resource debit.
      try {
        await commitResources(receipt);
        await finishBladeFlourish(document, choice, bonus.total, bonus.options.type, bonus);
      } catch (error) {
        console.error("Khuzoe | Blade Flourish", error);
        khuzoeLog.warn("Blade Flourish · Verifica l’effetto aggiuntivo. Il dado è già incluso nei danni.");
      }
      return rolls;
    } finally {
      if (!rolled) await refundResources(receipt);
    }
  });
}

// The external CAT/Midi path still supplies its own post-roll bonus API.
async function applyBladeFlourish(input) {
  const {workflow, document} = input;
  if (workflow?.wrapDamageRoll) return;
  return withDocumentLock(document, "applyBladeFlourish", async () => {
    const choice = await chooseBladeDie(input);
    if (!choice) return;
    const damageType = flourishDamageType(workflow);
    try { await toolkit().utils.workflowUtils.bonusDamage(workflow, choice.formula, {damageType}); }
    catch (error) { await refundResources(choice.receipt); throw error; }
    await finishBladeFlourish(document, choice, flourishDamageResult(workflow), damageType);
  });
}

async function reflectArmorOfAgathys({workflow, sourceToken, document, actor}) {
  if (!workflow || document?.documentName !== "ActiveEffect") return;

  const protectedTokenId = tokenId(sourceToken);
  const wasHit = Array.from(workflow.hitTargets ?? []).some(target => tokenId(target) === protectedTokenId);
  // The target owns the temporary HP. The actor in CAT context may be the attacker.
  const owner=document.parent??actor;
  const action=workflow.activity?.getActionType?.(workflow.attackMode)??workflow.activity?.actionType??workflow.item?.system?.actionType;
  const attacker=tokenDocument(workflow.token);
  return combatPlans.run("combat.retaliation",{
    hit:wasHit,temporary:Number(owner?.system?.attributes?.hp?.temp??0),
    sameSource:!document.flags?.[MODULE_ID]?.armorOfAgathys?.trackTempSource||
      owner.flags?.[MODULE_ID]?.temporaryHPSource===document.uuid,
    action:action??null,attacker:!!attacker,level:Number(document.flags?.cat?.castData?.castLevel??1)
  },{
    "effect.remove":()=>toolkit().utils.documentUtils.deleteDocument(document),
    "activity.use":async({level})=>{
      if(!attacker?.uuid){console.warn(MODULE_TITLE+" | Attaccante non disponibile.");return;}
      const item=await fromUuid(document.origin);
      const activity=item?.system?.activities?.get(ARMOR_REFLECT_ACTIVITY_ID);
      if(activity)await runSyntheticActivity(activity,[attacker],{atLevel:level,consumeUsage:false,consumeResources:false,spellSlot:false});
    }
  });
}

function packAutomation(item) {
  const summon = summonDefinition(item);
  if (summon) return summon;
  if (item?.type === "feat" && item.system?.identifier === "arcane-ward" && item.system?.source?.rules === "2014") return ARCANE_WARD_AUTOMATION;
  const armorer = getArmorerAutomation(item);
  if (armorer) return armorer;
  const campaign = getCampaignAutomation(item);
  if (campaign) return campaign;
  const ginevra = getGinevraAutomation(item);
  if (ginevra) return ginevra;
  const identifier = item?.system?.identifier;
  const rules = importedRules(item);
  const automation = SUPPORTED_AUTOMATIONS.get(`${rules}:${identifier}`);
  const type = automation?.type ?? (automation?.uuid?.includes(".KhuzoeSpells") ? "spell" : "feat");
  if (automation && item.type !== type) return null;
  return automation ? {identifier, rules, ...automation} : null;
}

export function getSupportedAutomation(item) {
  const match = packAutomation(item);
  if (importedRules(item) !== "2024" || match?.rules === "2024") return match;
  // An integrated 2024 handler takes priority over a 2014 compendium entry.
  if (indexedEdition(item.type, item.system.identifier) === "2024" || item.flags?.[MODULE_ID]?.manualOnly) return null;
  if (match?.rules === "2014") return match;
  if (!item.system.identifier) return null;
  const legacy = packAutomation({
    type: item.type, name: item.name, flags: item.flags,
    system: {identifier: item.system.identifier, description: item.system.description, source: {rules: "2014"}}
  });
  return legacy?.rules === "2014" ? legacy : null;
}

export function fallbackNotice(item) {
  if (importedRules(item) !== "2024") return "";
  const profile = item.flags?.[MODULE_ID]?.compatibility;
  if (profile?.modelRules === "2014" && !item.flags[MODULE_ID].manualOnly && !oldModules().length
      && isFallback(item, getSupportedAutomation(item))) return fallbackMessage;
  if (preserveItem(item)) return "";
  const match = getSupportedAutomation(item);
  if (match) {
    if (!isFallback(item, match)) return "";
    return item.flags?.[MODULE_ID]?.editionFallback === "2014" ? fallbackMessage : pendingMessage;
  }
  if (isFallback(item, standardRule(item))) return fallbackMessage;
  return item.flags?.[MODULE_ID]?.sheet && sheetEdition(item) === "2014" ? fallbackMessage : "";
}

function getCompendiumCollection(uuid) {
  const parts = String(uuid ?? "").split(".");
  if (parts[0] !== "Compendium" || parts.length < 4) return null;
  return `${parts[1]}.${parts[2]}`;
}

function preserveBardicInspirationUses(item, changes) {
  if (item?.system?.identifier !== "bardic-inspiration") return;
  if (changes?.flags?.cat?.automation?.source !== MODULE_ID) return;
  if (!changes.system?.uses) return;

  const currentUses = item.toObject?.().system?.uses ?? item.system?.uses;
  if (!currentUses) return;
  changes.system.uses = structuredClone(currentUses);
}

function normalizeBladeFlourishEffect(effect, expiry) {
  if (!effect) return;

  effect.duration = {
    ...(effect.duration ?? {}),
    value: null,
    units: "seconds",
    expiry,
    expired: false
  };
  effect.flags ??= {};
  effect.flags.dae ??= {};
  effect.flags.dae.specialDuration = [];
  effect.flags.dae.expiryMode = "delete";
}

function normalizeBladeFlourishUpdate(item, changes) {
  const identifier = changes?.system?.identifier ?? item?.system?.identifier;
  if (identifier !== "blade-flourish" || !Array.isArray(changes?.effects)) return;

  for (const effect of changes.effects) {
    if (effect?._id === BLADE_MOVEMENT_EFFECT_ID) {
      normalizeBladeFlourishEffect(effect, bladeEffect(false).expiry);
    } else if (effect?._id === DEFENSIVE_FLOURISH_EFFECT_ID) {
      normalizeBladeFlourishEffect(effect, bladeEffect(true).expiry);
    }
  }
}

function prepareKhuzoeAutomationItemUpdate(item, changes) {
  const editionFallback = changes.flags?.[MODULE_ID]?.editionFallback;
  // CAT replaces flags wholesale; keep Wiki Sync's tree identity and archive links.
  if (changes.flags?.cat?.automation?.source === MODULE_ID && item.flags?.["cripta-wiki-sync"]) {
    changes.flags["cripta-wiki-sync"] = structuredClone(item.flags["cripta-wiki-sync"]);
  }
  preserveBardicInspirationUses(item, changes);
  normalizeBladeFlourishUpdate(item, changes);
  prepareWildShapeItemUpdate(item, changes);
  prepareRageItemUpdate(item, changes);
  prepareCreateBonfireItemUpdate(item, changes);
  prepareWallOfFireItemUpdate(item, changes);
  prepareCombatActionItemUpdate(item, changes);
  prepareKeeperGiantsStrengthItemUpdate(item, changes);
  prepareRuneKnightItemUpdate(item, changes);
  preparePaladinItemUpdate(item, changes);
  prepareWizardItemUpdate(item, changes);
  prepareRogueItemUpdate(item, changes);
  prepareGoliathItemUpdate(item, changes);
  prepareDamageBondItemUpdate(item, changes);
  prepareHomebrewNpcItemUpdate(item, changes);
  prepareCampaignItemUpdate(item, changes);
  prepareGinevraItemUpdate(item, changes);
  prepareArcaneWardUpdate(item, changes);
  prepareArmorerUpdate(item, changes);
  prepareSummonUpdate(item, changes);
  // Some NPC, summon and class handlers restore the old flags wholesale.
  // Keep the edition chosen by the transfer, including when upgrading to 2024.
  if (editionFallback !== undefined && changes.flags?.cat?.automation?.source === MODULE_ID) {
    (changes.flags[MODULE_ID] ??= {}).editionFallback = editionFallback;
  }
}

function isKhuzoeAutomationCurrent(item, automation) {
  if (item?.flags?.[MODULE_ID]?.compatibility) return true;
  if (item?.flags?.cat?.automation?.source !== MODULE_ID) return false;
  if (isFallback(item, automation) !== (item.flags?.[MODULE_ID]?.editionFallback === "2014")) return false;
  const currentVersion = item.flags.cat.automation.version;
  if (!currentVersion) return false;

  try {
    return !foundry.utils.isNewerVersion(automation.version, currentVersion);
  } catch (_error) {
    return currentVersion === automation.version;
  }
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

export function canManageAutomations(actor) {
  if (game.user?.isGM) return true;
  if (!actor) return false;
  if (actor.isOwner) return true;
  try {
    return Boolean(actor.testUserPermission?.(
      game.user,
      globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? "OWNER"
    ));
  } catch (_error) {
    return false;
  }
}

const automationApplications = new Map();
const automationToolbar = createAutomationToolbar({
  getSupportedAutomation, isCurrent: isKhuzoeAutomationCurrent,
  canManage: canManageAutomations, applyAll: applyAllKhuzoeAutomations, fallbackNotice
});

export async function applyAllKhuzoeAutomations(actor, app, button) {
  if (!canManageAutomations(actor)) {
    reportAutomationResult("warn", `${MODULE_TITLE} · Serve il proprietario del personaggio o il GM.`);
    return;
  }
  const key = actor.uuid ?? actor;
  if (automationApplications.has(key)) return automationApplications.get(key);
  const task = performApplyAllKhuzoeAutomations(actor, app, button);
  automationApplications.set(key, task);
  try { return await task; }
  catch (error) {
    console.error(MODULE_TITLE, error);
    reportAutomationResult("error", `${MODULE_TITLE} · Operazione interrotta. Controlla la console.`);
  }
  finally {
    automationApplications.delete(key);
    automationToolbar.refresh(actor);
  }
}

function protectedItemsHtml(entries) {
  const rows = entries.map(({item, automation, reason: check}) => {
    const flags = item.flags ?? {};
    const providers = [flags["chris-premades"] && "Chris’s Premades",
      (flags["midi-qol"] || flags.midiProperties) && "Midi-QOL", flags.dae && "DAE",
      flags.itemacro && "Item Macro", flags.cat && "CAT"].filter(Boolean);
    const reason = check || (flags[MODULE_ID]?.manualOnly ? "Gestione manuale" : providers.join(", ") || "Configurazione personalizzata");
    const edition = isFallback(item, automation) ? " · Importata 2024, disponibile 2014" : "";
    return `<li><strong>${escapeHtml(item.name)}</strong><br><small>${escapeHtml(reason)}${edition}</small></li>`;
  });
  return `<p>La bacchetta conserva le configurazioni esistenti di queste voci.</p>
    <ul style="max-height:35vh;overflow:auto;overflow-wrap:anywhere">${rows.join("")}</ul>`;
}

async function showProtectedItems(actor, counts, preserved) {
  const summary = [countLabel(counts.current, "aggiornata", "aggiornate"),
    countLabel(counts.preserved, "protetta", "protette")].join(" · ");
  const Dialog = globalThis.foundry?.applications?.api?.DialogV2;
  if (!Dialog?.wait) {
    reportAutomationResult("info", `${MODULE_TITLE} · ${summary}. Nessuna modifica.`);
    return;
  }
  await Dialog.wait({
    window: {title: MODULE_TITLE}, position: {width: 490},
    content: `<p><strong>${escapeHtml(actor.name)}</strong> · ${summary}</p>
      <p>Nessuna modifica eseguita.</p>${protectedItemsHtml(preserved)}`,
    buttons: [{action: "dismiss", label: "Chiudi", default: true}], rejectClose: false
  });
}

async function performApplyAllKhuzoeAutomations(actor, app, button) {
  const {counts, pending, candidates, preserved} = automationPlan(actor, {getSupportedAutomation, isCurrent: isKhuzoeAutomationCurrent});

  if (!counts.total) {
    reportAutomationResult("info", `${MODULE_TITLE} · Nessuna automazione da compendio per questa scheda.`);
    return;
  }

  const {ready, skipped} = await planWandProfiles(candidates, getSupportedAutomation);
  preserved.push(...skipped);
  counts.preserved = preserved.length;
  const proposed = [...pending, ...ready];
  if (!proposed.length) {
    if (preserved.length) return showProtectedItems(actor, counts, preserved);
    reportAutomationResult("info", `${MODULE_TITLE} · Automazioni già aggiornate (${counts.current}).`);
    return;
  }

  const missingCollections = Array.from(new Set(
    pending
      .map(({automation}) => getCompendiumCollection(automation.uuid))
      .filter(collection => collection && !game.packs.get(collection))
  ));
  if (missingCollections.length) {
    console.error(
      `${MODULE_TITLE} | Compendi sorgente non caricati: ${missingCollections.join(", ")}. `
      + "È necessario riavviare completamente l'applicazione Foundry dopo l'installazione o l'aggiornamento del modulo."
    );
    reportAutomationResult("error",
      `${MODULE_TITLE}: il nuovo compendio delle automazioni non è ancora caricato. `
      + "Chiudi completamente Foundry e riaprilo, poi riprova."
    );
    return;
  }

  const unavailableSources = [];
  for (const {item, automation} of pending) {
    try {
      if (!(await fromUuid(automation.uuid))) unavailableSources.push(item.name);
    } catch (error) {
      console.error(`${MODULE_TITLE} | Lettura del compendio non riuscita per ${item.name}.`, error);
      unavailableSources.push(item.name);
    }
  }
  if (unavailableSources.length) {
    console.error(`${MODULE_TITLE} | Sorgenti assenti nel compendio caricato: ${unavailableSources.join(", ")}.`);
    reportAutomationResult("error", `${MODULE_TITLE} · Sorgenti mancanti per ${escapeHtml(unavailableSources.join(", "))}. Chiudi completamente Foundry, riaprilo e riprova.`);
    return;
  }

  const itemList = proposed.map(({item, automation, beforeHash}) => `<li>${escapeHtml(item.name)}${isFallback(item, automation)
    ? ' <strong>! Importata 2024 · automazione 2014</strong>' : ""}${beforeHash ? " · collegamento" : ""}</li>`).join("");
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: {title: `${MODULE_TITLE} — applicazione multipla`},
    content: `
      <p>Automazioni Khuzoe da applicare o aggiornare su <strong>${escapeHtml(actor.name)}</strong> (${proposed.length})</p>
      <ul style="max-height:35vh;overflow:auto;overflow-wrap:anywhere">${itemList}</ul>
      ${ready.length ? "<p>Per le voci con collegamento, Khuzoe mantiene attività, effetti e macro originali e usa la propria automazione al lancio. Il GM può annullare il collegamento dalla Cronologia.</p>" : ""}
      ${preserved.length ? `<details><summary>${countLabel(preserved.length, "voce protetta esclusa", "voci protette escluse")}</summary>${protectedItemsHtml(preserved)}</details>` : ""}
    `, yes: {label: "Applica"}, no: {label: "Annulla"}, rejectClose: false
  });
  if (!confirmed || !canManageAutomations(actor)) return;

  button.disabled = true;
  const originalHtml = button.innerHTML;
  const isToolbar = button.dataset?.khuzoeAction === "sheet-automations";
  if (!isToolbar) button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Applicazione in corso…';

  let applied = 0;
  const failures = [];
  try {
    if (ready.length) {
      try {
        const linked = new Set(await applyWandProfiles(actor, ready, getSupportedAutomation));
        for (const {item} of ready) {
          if (linked.has(item.uuid)) applied++;
          else failures.push(item.name);
        }
      } catch (error) {
        console.error(MODULE_TITLE, "Collegamento non riuscito", error);
        failures.push(...ready.map(({item}) => item.name));
      }
    }
    for (const {item, automation: expected} of pending) {
      try {
        const automation = getSupportedAutomation(item);
        if (!canManageAutomations(actor) || preserveItem(item) || automation?.uuid !== expected.uuid) {
          failures.push(item.name);
          continue;
        }
        const sourceDocument = automation?.uuid ? await fromUuid(automation.uuid) : null;
        if (!sourceDocument) {
          throw new Error(`Documento sorgente non disponibile: ${automation?.uuid ?? item.name}`);
        }

        if (isFallback(item, automation) || item.flags?.[MODULE_ID]?.editionFallback) {
          // CAT resolves by the imported edition. Transfer the selected handler
          // directly so neither CAT nor an alias needs to retag the original.
          await automationService(getSupportedAutomation).updateItem(item, {source: MODULE_ID});
        } else {
          await applySummonAlias(item, automation, () => applyArmorerAlias(item, automation, () => applyCampaignAlias(item, automation, () => applyGinevraAlias(item, automation, () => toolkit().utils.automationUtils.updateItem(item, {
            source: MODULE_ID,
            skipEvent: true
          })))));
        }

        const updated = actor.items.get?.(item.id) ?? item;
        if (isKhuzoeAutomationCurrent(updated, automation)) applied += 1;
        else failures.push(item.name);
      } catch (error) {
        failures.push(item.name);
        console.error(`${MODULE_TITLE} | Applicazione non riuscita per ${item.name}.`, error);
      }
    }
  } finally {
    button.disabled = false;
    if (!isToolbar) button.innerHTML = originalHtml;
  }

  if (failures.length) {
    const failed = countLabel(failures.length, "non riuscita", "non riuscite");
    reportAutomationResult("warn", `${MODULE_TITLE} · ${countLabel(applied, "applicata", "applicate")} · ${failed} (${escapeHtml(failures.join(", "))}).`);
  } else {
    const details = [countLabel(applied, "applicata", "applicate"),
      counts.current && countLabel(counts.current, "già aggiornata", "già aggiornate"),
      counts.preserved && countLabel(counts.preserved, "protetta", "protette")].filter(Boolean).join(" · ");
    reportAutomationResult("info", `${MODULE_TITLE} · ${details}.`);
  }

  app.render();
}

function enhanceActorMedkit(app, html) {
  const root = app?.element ?? html?.[0] ?? html;
  const section = root?.querySelector?.('fieldset[data-section="actor-automations"]');
  const actor = app?.document ?? app?.actor ?? app?.object;
  if (!section || actor?.documentName !== "Actor") return;
  if (section.querySelector('[data-khuzoe-action="apply-all"]')) {
    enhanceWildShapeMedkit(app, section);
    enhanceGiantsMightMedkit(app, section);
    enhanceDamageBondMedkit(app, section);
  enhanceSpellActions(app, section);
    return;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.dataset.khuzoeAction = "apply-all";
  button.dataset.tooltip = "Rileva e applica in blocco soltanto le automazioni fornite da Khuzoe Automations";
  button.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Applica tutte le automazioni Khuzoe';
  button.disabled = !canManageAutomations(actor);
  button.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    void applyAllKhuzoeAutomations(actor, app, button);
  });
  section.append(button);
  enhanceWildShapeMedkit(app, section);
  enhanceGiantsMightMedkit(app, section);
  enhanceDamageBondMedkit(app, section);
  enhanceSpellActions(app, section);
}

function registerAutomations() {
  if (registrationComplete) return true;

  const module = game.modules.get(MODULE_ID);
  const api = khuzoeRegistrationApi(toolkit()?.api, routeEngineMacro);

  if (!module?.active || !api) return false;

  try {
    api.registerSourceName(MODULE_ID, MODULE_TITLE);

    const macroResults = ["2014", "2024"].flatMap(rules => [
      api.registerFnMacro({
        source: MODULE_ID,
        rules,
        identifier: "armor-of-agathys",
        roll: [
          {pass: "itemPreambleComplete", macro: prepareArmorOfAgathys, priority: 20},
          {
            pass: "itemRollFinished",
            macro: applyArmorOfAgathys,
            priority: 50
          }
        ]
      }),
      api.registerFnMacro({
        source: MODULE_ID,
        rules,
        identifier: ARMOR_EFFECT_IDENTIFIER,
        roll: [
          {
            pass: "targetOnHit",
            macro: reflectArmorOfAgathys,
            priority: 250
          }
        ]
      })
    ]);

    macroResults.push(
      api.registerFnMacro({
        source: MODULE_ID,
        rules: "2014",
        identifier: "bardic-inspiration",
        roll: [
          {
            pass: "itemPreItemRoll",
            macro: validateBardicInspirationTarget,
            priority: 50
          },
          {
            pass: "itemRollFinished",
            macro: applyBardicInspiration,
            priority: 50
          }
        ]
      }),
      api.registerFnMacro({
        source: MODULE_ID,
        rules: "2014",
        identifier: BARDIC_EFFECT_IDENTIFIER,
        roll: [
          {
            pass: "actorOptionalBonusAttack",
            macro: provideBardicInspirationBonus,
            priority: 50
          }
        ],
        save: [
          {
            pass: "actorOptionalBonus",
            macro: provideBardicInspirationBonus,
            priority: 50
          }
        ],
        skill: [
          {
            pass: "actorOptionalBonus",
            macro: provideBardicInspirationBonus,
            priority: 50
          }
        ],
        check: [
          {
            pass: "actorOptionalBonus",
            macro: provideBardicInspirationBonus,
            priority: 50
          }
        ]
      }),
      api.registerFnMacro({
        source: MODULE_ID,
        rules: "2014",
        identifier: "blade-flourish",
        roll: [
          {
            pass: "actorAttackRollComplete",
            macro: applyBladeFlourishMovement,
            priority: 50
          },
          {
            pass: "actorDamageRollBonuses",
            macro: applyBladeFlourish,
            priority: 50
          }
        ]
      })
    );

    const automationResults = [
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2014",
        identifier: "bless",
        version: BLESS_VERSION,
        uuid: BLESS_UUID,
        type: "spell",
        notes: "Applica automaticamente +1d4 ai tiri per colpire e ai tiri salvezza dei bersagli, con durata e concentrazione gestite dal sistema e dal motore attivo."
      }),
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2014",
        identifier: "armor-of-agathys",
        version: ARMOR_OF_AGATHYS_VERSION,
        uuid: ARMOR_OF_AGATHYS_UUID_2014,
        type: "spell",
        notes: "Conferisce 5 PF temporanei per livello di lancio e infligge automaticamente lo stesso ammontare di danni da freddo a chi colpisce l'incantatore con un attacco in mischia."
      }),
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2024",
        identifier: "armor-of-agathys",
        version: ARMOR_OF_AGATHYS_VERSION,
        uuid: ARMOR_OF_AGATHYS_UUID_2024,
        type: "spell",
        notes: "Versione 2024: lancio come azione bonus, 5 PF temporanei per livello e danno da freddo automatico contro chi colpisce in mischia."
      }),
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2014",
        identifier: "bardic-inspiration",
        version: BARDIC_INSPIRATION_VERSION,
        uuid: BARDIC_INSPIRATION_UUID,
        type: "feat",
        notes: "Conferisce a un'altra creatura il dado di Bardic Inspiration del bardo. Il motore lo propone nei bonus facoltativi di attacchi, prove di caratteristica, prove di abilità e tiri salvezza, consumandolo solo quando viene scelto."
      }),
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2014",
        identifier: "blade-flourish",
        version: BLADE_FLOURISH_VERSION,
        uuid: BLADE_FLOURISH_UUID,
        type: "feat",
        notes: "Automatizza il bonus di movimento e le tre scelte Defensive, Mobile e Slashing Flourish una volta per turno, usando il dado di Bardic Inspiration del bardo."
      }),
      api.registerAutomation({
        source: MODULE_ID,
        rules: "2014",
        identifier: "masters-flourish",
        version: MASTERS_FLOURISH_VERSION,
        uuid: MASTERS_FLOURISH_UUID,
        type: "feat",
        notes: "Abilita in Blade Flourish l'opzione di usare 1d6 senza consumare Bardic Inspiration. Quando rimangono usi, consente di scegliere tra il d6 gratuito e il dado completo."
      })
    ];

    const runeKnight = registerRuneKnight(api);
    macroResults.push(...runeKnight.macros);
    automationResults.push(...runeKnight.automations);

    const wildShape = registerWildShape(api);
    macroResults.push(...wildShape.macros);
    automationResults.push(...wildShape.automations);

    const rage = registerRage(api);
    macroResults.push(...rage.macros);
    automationResults.push(...rage.automations);

    const createBonfire = registerCreateBonfire(api);
    macroResults.push(...createBonfire.macros);
    automationResults.push(...createBonfire.automations);

    const wallOfFire = registerWallOfFire(api);
    macroResults.push(...wallOfFire.macros);
    automationResults.push(...wallOfFire.automations);

    const combatActions2014 = registerCombatActions2014(api);
    macroResults.push(...combatActions2014.macros);
    automationResults.push(...combatActions2014.automations);

    const keeperGiantsStrength = registerKeeperGiantsStrength(api);
    macroResults.push(...keeperGiantsStrength.macros);
    automationResults.push(...keeperGiantsStrength.automations);

    const paladin = registerPaladin(api);
    macroResults.push(...paladin.macros);
    automationResults.push(...paladin.automations);

    const wizard = registerWizard(api);
    macroResults.push(...wizard.macros);
    automationResults.push(...wizard.automations);
    const ward = registerArcaneWard(api);
    macroResults.push(...ward.macros);
    automationResults.push(...ward.automations);
    const armorer = registerArmorer(api);
    macroResults.push(...armorer.macros);
    automationResults.push(...armorer.automations);

    const rogue = registerRogue(api);
    macroResults.push(...rogue.macros);
    automationResults.push(...rogue.automations);

    const goliath = registerGoliath(api);
    macroResults.push(...goliath.macros);
    automationResults.push(...goliath.automations);

    const spells2014 = registerSpells2014(api);
    macroResults.push(...spells2014.macros);
    automationResults.push(...spells2014.automations);

    macroResults.push(registerPersistentSpellAreas(api,triggerZone));
    const expandedSpells2014 = registerExpandedSpells2014(api);
    macroResults.push(...expandedSpells2014.macros);
    automationResults.push(...expandedSpells2014.automations);

    const specialSpells2014 = registerSpecialSpells2014(api);
    macroResults.push(...specialSpells2014.macros);
    automationResults.push(...specialSpells2014.automations);

    const shapechange = registerShapechange(api);
    macroResults.push(...shapechange.macros);
    automationResults.push(...shapechange.automations);
    const crownOfStars = registerCrownOfStars(api);
    macroResults.push(...crownOfStars.macros);
    automationResults.push(...crownOfStars.automations);

    const damageBond = registerDamageBond(api);
    macroResults.push(...damageBond.macros);
    automationResults.push(...damageBond.automations);

    const homebrewNpcs = registerHomebrewNpcs(api);
    macroResults.push(...homebrewNpcs.macros);
    automationResults.push(...homebrewNpcs.automations);
    const campaign = registerCampaignFeatures(api);
    macroResults.push(...campaign.macros);
    automationResults.push(...campaign.automations);
    const ginevra = registerGinevra(api);
    macroResults.push(...ginevra.macros);
    automationResults.push(...ginevra.automations);
    automationResults.push(...registerSummonAutomations(api));

    if (macroResults.includes(false) || automationResults.includes(false)) {
      throw new Error("Il gestore ha rifiutato una o più registrazioni Khuzoe.");
    }

    registrationComplete = true;
    console.info(`${MODULE_TITLE} | Automazioni di classi, incantesimi e capacità NPC 2014/2024 registrate in ${nativeActive()?"Khuzoe":"CAT"}.`);
    return true;
  } catch (error) {
    console.error(`${MODULE_TITLE} | Impossibile registrare le automazioni.`, error);
    if (game.user?.isGM) {
      khuzoeLog.error(`${MODULE_TITLE}: registrazione non riuscita. Controlla la console.`);
    }
    return false;
  }
}

Hooks.once("catReady", () => {
  registerAutomations();
  installCircularAuras();
  registerCircularAuraHooks();
  scheduleCircularAuras();
  scheduleCatDamageWorkflowGuards();
});

function registerPaladinAuraVisuals() {
  game.khuzoeAuras?.registerVisualProvider?.(`${MODULE_ID}.spell-auras`, circularSpellAuraVisuals);
  return game.khuzoeAuras?.registerVisualProvider?.(
    `${MODULE_ID}.paladin-aura`,
    token => paladinAuraVisuals(token)
  ) ?? false;
}

Hooks.once("khuzoeAuras.ready", registerPaladinAuraVisuals);

// Fallback per ordini di caricamento non standard: non duplica la registrazione.
Hooks.once("ready", () => {
  registerSummonHooks();
  registerGinevraChargesApi();
  registerGinevraChargesSocket();
  registerSpellTerrainType();
  exposeNpcRulesApi();
  installComposition();
  registerMidiRollConfig();
  registerAutomations();
  registerCampaignHooks();
  registerArcaneWardHooks();
  registerArmorerHooks();
  installCircularAuras();
  registerCircularAuraHooks();
  scheduleCircularAuras();
  if(!nativeActive())scheduleCatDamageWorkflowGuards();
  registerPaladinAuraVisuals();
  void reconcileAllRuneUses();
  void reconcileAllPaladins().then(() => schedulePaladinAuraReconciliation());
  exposeWildShapeApi();
  const module = game.modules.get(MODULE_ID);
  if (module) module.api = {...module.api, actionChoices: item => actionChoices(item, getSupportedAutomation), useBasicAction};
  if (module?.api?.composition?.native) {
    const isManaged = (item,activity) => !!(reservedForProfile(item,activity) || boundActivity(item,activity) ||
      item?.system?.identifier && (standardRule(item) || getSupportedAutomation(item)));
    installWikiPrograms({isManaged});
    module.api.program = Object.freeze({version:1,revision:2,sdk:programSDK,isManaged,
      profileInstalled,inspectProfile:(item,cache)=>inspectProfile(item,getSupportedAutomation,cache),
      prepareProfile(item,choice){
        if(!game.user?.isGM||item.actor?.type!=="npc"||item.actor?.isToken||item.actor?.items?.get(item.id)!==item)
          throw Error("Serve la capacità originale di un PNG.");
        return nativeProfile(item,getSupportedAutomation,undefined,choice);
      },
      validate(value,activities,options) {
        const item=options?.item;
        if (isManaged(item,item?.system?.activities?.get?.(value?.activity)))
          throw Error("Capacità già gestita da Khuzoe. Collegamento duplicato evitato.");
        return validateBinding(value,activities,options);
      }
    });
  }
  if (module && game.user?.isGM) module.api = {...module.api, diagnostics, engine:engineApi, runtime:runtimeInfo, effects:effectStatus, combat:()=>combatService()?.source==="khuzoe"?{source:"khuzoe",...combatService().status()}:{source:"midi-qol"}, recipes:nativeActive()?toolkit().recipes:undefined};
  void ensureHomebrewNpcAuras();
  void ensureHomebrewNpcHelpers();
});

// Gli attori dei token non collegati vengono costruiti quando la scena entra
// nel canvas e non fanno parte di game.actors: migriamo anche quelle aure.
Hooks.on("canvasReady", canvasInstance => {
  schedulePaladinAuraReconciliation(canvasInstance?.scene);
  void ensureHomebrewNpcAuras();
  void ensureHomebrewNpcHelpers();
});

Hooks.on("createToken", token => {
  if (token?.parent?.id === globalThis.canvas?.scene?.id) {
    schedulePaladinAuraReconciliation(token.parent, token.actor);
  }
  void ensureHomebrewNpcAuras(token);
  void ensureHomebrewNpcHelpers(token);
});

Hooks.on("updateToken", (token, changes, options) => {
  if (options?.khuzoePaladinAuraReconcile) return;
  if (token?.parent?.id !== globalThis.canvas?.scene?.id) return;
  const relevant = ["x", "y", "elevation", "width", "height", "disposition", "actorId", "actorLink"]
    .some(field => Object.hasOwn(changes ?? {}, field));
  if (relevant) {
    void moveSpellAreas(token);
    if (Object.hasOwn(changes, "x") || Object.hasOwn(changes, "y")) void expandedFlameMotion(token);
    schedulePaladinAuraAfterTokenMovement(token);
  }
});

Hooks.on("deleteToken", token => {
  if (game.user.isGM) void cleanupDeletedGrappleToken(token);
  if (token?.parent?.id === globalThis.canvas?.scene?.id) {
    schedulePaladinAuraReconciliation(token.parent, token.actor);
  }
});

// Il trasferimento non deve aprire un secondo workflow Midi mentre quello del
// danno principale sta ancora applicando i PF. RollComplete viene emesso da
// Midi dopo WorkflowState_RollFinished: la prima quota è quindi già conclusa e
// non dipende dal fatto che il Legame si trovi sul bersaglio anziché
// sull'attaccante.
onCombat("midi-qol.RollComplete", async workflow => {
  // Target choices in supplemental rules never hold Midi's completion hook.
  try { const task=dispatchFinished(workflow); if(combatService()?.source==="khuzoe")await task; }
  catch (error) { console.warn("Khuzoe | Estensioni",error); }
  try { await healFromNpcRule(workflow); }
  catch (error) {
    console.error("Khuzoe Automations | Cura del preset NPC fallita", error);
    khuzoeLog.error("Cura dai danni non applicata. Controlla la console di Foundry.");
  }
  for (const resolve of [
    () => finishVerdictSmite({workflow}), () => finishShadowBladeThrow(workflow),
    () => resolveQueuedDamageBonds({workflow}), () => resolveQueuedNpcDamageTransfers({workflow}),
    () => resolveWardingBondTransfers(workflow)
  ]) {
    try { await resolve(); }
    catch (error) {
      console.error("Khuzoe Automations | Operazione di fine tiro fallita", error);
      khuzoeLog.error("Operazione di fine tiro fallita. Controlla la console di Foundry.");
    }
  }
});

registerCombatFallbackHooks();

Hooks.on("combatTurnChange", (combat, _prior, current) => {
  void resetEncouragingDanceReaction(combat, current);
  void triggerHolyNimbusTurnStart(combat, current);
});

// In v14 combatTurnChange viene emesso solo dopo i workflow di fine/inizio
// turno del core. Un errore in un effetto di un altro modulo può interrompere
// quella catena prima dell'hook. updateCombat è il percorso di sicurezza più
// precoce; il reset è idempotente e può quindi essere richiamato da entrambi.
Hooks.on("updateCombat", (combat, changes, options) => {
  if (options?.turnEvents === false) return;
  if (!["round", "turn", "combatants"].some(field => Object.hasOwn(changes ?? {}, field))) return;
  void resetEncouragingDanceReaction(combat, combat.current);
  void triggerHolyNimbusTurnStart(combat, combat.current);
});

Hooks.on("renderApplicationV2", (app, html) => {
  enhanceActorMedkit(app, html);
  automationToolbar.render(app, html);
  renderMfCommands(app);
});
Hooks.on("renderActorSheet", (app, html) => automationToolbar.render(app, html));
Hooks.on("closeApplicationV2", app => automationToolbar.close(app));
Hooks.on("closeActorSheet", app => automationToolbar.close(app));

// CAT sostituisce l'intero oggetto quando si applica una sorgente. Per Bardic
// Inspiration conserviamo usi spesi, formula del massimo e recupero già
// configurato dall'attore (incluso Font of Inspiration).
Hooks.on("preUpdateItem", prepareKhuzoeAutomationItemUpdate);
onCombat("midi-qol.preAbort", markSnapshotActivityAborted);
Hooks.on("preUpdateActor", prepareTemporaryHPUpdate);
Hooks.on("dnd5e.preApplyDamage", preserveTemporaryDamageSource);
Hooks.on("updateActor", confirmManualDamage);
onCombat("midi-qol.preTargetDamageApplication", rememberDamagePhase);
onCombat("midi-qol.preTargetDamageApplication", rememberTemporaryDamage);

Hooks.on("preCreateActiveEffect", effect => {
  if (preventProtectedConditions(effect) === false) return false;
  prepareShieldEffectExpiry(effect);
  preparePaladinAuraEffectIcon(effect);
});

Hooks.on("createItem", item => {
  checkNative(item);
  automationToolbar.refresh(item.actor);
  if (item?.type === "equipment") void reconcileImpenetrableEgo(item.actor);
  scheduleBladesongStatusCheck(item?.actor);
  if (RUNE_KNIGHT_IDENTIFIERS.has(item?.system?.identifier)) scheduleRuneUseReconciliation(item.actor);
  if (isPaladinReconciliationItem(item)) schedulePaladinReconciliation(item.actor);
  if (HOME_BREW_NPC_IDENTIFIERS.has(item?.system?.identifier)) {
    void ensureHomebrewNpcAuras();
    void ensureHomebrewNpcHelpers(item.actor);
  }
});

Hooks.on("updateItem", (item, changes, options) => {
  automationToolbar.refresh(item.actor);
  if (item?.type === "equipment") void reconcileImpenetrableEgo(item.actor);
  if (item.actor && item.type === "equipment") void reconcileRageStatus(item.actor);
  scheduleBladesongStatusCheck(item?.actor);
  if (options?.khuzoeRuneReconcile || options?.khuzoePaladinReconcile) return;
  const updatedIdentifier = changes?.system?.identifier ?? item?.system?.identifier;
  if (RUNE_KNIGHT_IDENTIFIERS.has(updatedIdentifier)) scheduleRuneUseReconciliation(item.actor);
  if (isPaladinReconciliationItem(item, updatedIdentifier)) schedulePaladinReconciliation(item.actor);
  if (HOME_BREW_NPC_IDENTIFIERS.has(updatedIdentifier)) {
    void ensureHomebrewNpcAuras();
    void ensureHomebrewNpcHelpers(item.actor);
  }
});

Hooks.on("deleteItem", item => {
  automationToolbar.refresh(item.actor);
  if (item?.type === "equipment" || item?.system?.identifier === "impenetrable-ego") void reconcileImpenetrableEgo(item.actor);
  if (HOME_BREW_NPC_IDENTIFIERS.has(item?.system?.identifier)) void ensureHomebrewNpcAuras();
  scheduleBladesongStatusCheck(item?.actor);
  if (RUNE_KNIGHT_IDENTIFIERS.has(item?.system?.identifier)) scheduleRuneUseReconciliation(item.actor);
  if (isPaladinReconciliationItem(item)) schedulePaladinReconciliation(item.actor);
});

Hooks.on("deleteActiveEffect", (effect, options, userId) => {
  if (userId === game.user.id) void reconcileGrapplerStatus(effect?.parent?.actor ?? effect?.parent);
  void reconcileImpenetrableEgo(effect?.parent?.actor ?? effect?.parent);
  if (userId === game.user.id) cleanupDeletedGrappleEffect(effect);
  if (userId === game.user.id && !options?.khuzoeGiantsMightRefresh) void restoreGiantsMightTokenSize(effect);
  if (!options?.khuzoePaladinAuraReconcile) {
    schedulePaladinAuraReconciliation(globalThis.canvas?.scene, effect?.parent?.actor ?? effect?.parent);
  }
});

Hooks.on("createActiveEffect", (effect, options, userId) => {
  void reconcileImpenetrableEgo(effect?.parent?.actor ?? effect?.parent);
  if (userId === game.user.id) {
    const actor = effect?.parent?.actor ?? effect?.parent;
    void reconcileRageStatus(actor);
    scheduleBladesongStatusCheck(actor);
    void reconcileGrapplerStatus(actor);
  }
  if (!options?.khuzoePaladinAuraReconcile) {
    schedulePaladinAuraReconciliation(globalThis.canvas?.scene, effect?.parent?.actor ?? effect?.parent);
  }
});

Hooks.on("updateActiveEffect", (effect, _changes, options, userId) => {
  void reconcileImpenetrableEgo(effect?.parent?.actor ?? effect?.parent);
  if (userId === game.user.id) {
    const actor = effect?.parent?.actor ?? effect?.parent;
    void reconcileRageStatus(actor);
    scheduleBladesongStatusCheck(actor);
    void reconcileGrapplerStatus(actor);
  }
  if (!options?.khuzoePaladinAuraReconcile) {
    schedulePaladinAuraReconciliation(globalThis.canvas?.scene, effect?.parent?.actor ?? effect?.parent);
  }
});

Hooks.on("updateActor", (actor, changes, options, userId) => {
  if (changes?.ownership || Object.keys(changes ?? {}).some(key => key.startsWith("ownership."))) automationToolbar.refresh(actor);
  // The initiating client also checks this in handleHomebrewNpcActorUpdate.
  if (userId !== game.user.id) void reconcileImpenetrableEgo(actor);
  if (userId === game.user.id) {
    const hp = actor.system?.attributes?.hp;
    if (Number(hp?.temp ?? 0) <= 0) {
      for (const effect of collectionValues(actor.effects)) {
        if (effect.flags?.cat?.identifier === ARMOR_EFFECT_IDENTIFIER) void toolkit().utils.documentUtils.deleteDocument(effect);
      }
    }
    if (Number(hp?.value ?? 0) <= 0) {
      for (const effect of collectionValues(actor.effects)) {
        const state = effect.flags?.[MODULE_ID]?.expandedSpell;
        if (state?.identifier === "warding-bond" && state.kind === "bond-source") void toolkit().utils.documentUtils.deleteDocument(effect);
      }
    }
    scheduleBladesongStatusCheck(actor);
    void reconcileGrapplerStatus(actor);
    void handleHomebrewNpcActorUpdate(actor, changes);
    void reconcileRageStatus(actor);
  }
  if (
    !options?.khuzoePaladinAuraReconcile
    && (
      foundry.utils.hasProperty(changes, "system.abilities.cha")
      || foundry.utils.hasProperty(changes, "system.attributes.hp")
    )
  ) {
    schedulePaladinAuraReconciliation(globalThis.canvas?.scene, actor);
  }
});

onCombat("midi-qol.preAttackRollConfig", applySpellSightRules);
onCombat("midi-qol.preTargetDamageApplication", breakCharmOnHarm);
function allowManualTargets(activity, usage) {
  prepareManualActivity(activity,usage,!!eligible(activity?.item,activity));
}
onCombat("midi-qol.premades.preApplyDynamicEffects", workflow=>{
  try { preferOwnEffect(workflow,eligible); }
  catch(error) { console.warn("Khuzoe | Gestione effetti del lancio",error); }
});
onCombat("midi-qol.preTargetingV2", ({workflow, usage}) => allowManualTargets(workflow?.activity, usage));
Hooks.on("dnd5e.preUseActivity", activity => checkNative(activity?.item));
Hooks.on("dnd5e.preUseActivity", allowManualTargets);
Hooks.on("dnd5e.activityConsumption", allowManualTargets);
Hooks.on("dnd5e.preUseActivity", checkShadowBladeQuantity);
