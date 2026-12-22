import {khuzoeLog} from "./diagnostics.mjs";
import {plans as npc} from "./blocks/npc.mjs";
import {decide} from "./blocks/form-events.mjs";
import {combat as combatService,nativeCombat} from "./runtime/combat-provider.mjs";
import {chooseBlow,moveCrush,ownCrushTurn,psychicDc,byName,isElathel} from "./mf-npc-attacks.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {offer} from "./mf-offer.mjs";
import {swap} from "./mf-swap.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {executionId} from "./automation-runtime.mjs";
import {RELEASE_VERSION} from "./release.mjs";
import {sceneUnitsPerFoot} from "./geometry.mjs";
import {adjustAppliedDamage, appliedDamageAmount, damageDealt, whenDamageApplied} from "./damage-adjustment.mjs";
import {grantTemporaryHP} from "./temporary-hp.mjs";
import {runSyntheticActivity} from "./activity-compat.mjs";
import {healActor} from "./healing.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {reserveResources, refundResources, commitResources} from "./resource-transactions.mjs";
import {applyResolvedDamage} from "./resolved-damage.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {rollTargetSavingThrow as savingThrow} from "./target-saves.mjs";

const MODULE_ID = "khuzoe-automations";
const MODULE_TITLE = "Khuzoe Automations";
import {plans as encounters} from "./blocks/encounters.mjs";
const RULES = "2014";
const VERSION = RELEASE_VERSION;
const PACK = "Compendium.khuzoe-automations.KhuzoeNpcFeatures2014.Item";

export const NPC_IDS = Object.freeze({
  nanissAura: "naniss-p-unaura-di-energia-be",
  nanissSummon: "naniss-p-come-azione-bonus-na",
  nanissDance: "naniss-p-quando-una-creatura-a",
  nanissMultiattack: "naniss-p-naniss-effettua-tre",
  purifyingStrike: "colpo-purificante",
  spiritAura: "spirito-elementale-fatato-p-ogni-creatura-entro-1",
  spiritExplosion: "spirito-elementale-fatato-p-quando-lo-spirito-muo",
  spiritProtector: "spirito-elementale-fatato-p-quando-una-creatura-n",
  spiritMultiattack: "spirito-elementale-fatato-p-lo-spirito-effettua-d",
  energeticStrike: "colpo-energico",
  elathelMultiattack: "multiattack",
  psychicMelee: "psychic-strike-melee",
  psychicRanged: "psychic-strike-ranged",
  brainStorm: "brain-storm",
  impenetrableEgo: "impenetrable-ego",
  appeal: "appeal-to-the-fervent"
});

export const NPC_AURA_IDS = Object.freeze({
  naniss: "khz-naniss-reinvigorating",
  spirit: "khz-fey-spirit-reinvigorating"
});

const EFFECT_IDS = Object.freeze({
  brainPoison: "khuzoe-elathel-brain-storm-poison",
  danceSpent: "khuzoe-naniss-dance-spent",
  healingMaximum: "khuzoe-naniss-maximized-healing",
  psychicStun: "khuzoe-elathel-psychic-stun"
});

const DOCUMENTS = Object.freeze([
  [NPC_IDS.nanissAura, "KhzNpcNanAura001", "feat", "Crea e mantiene l'Aura Rinvigorente da 15 ft, con 1d6 cure all'inizio e alla fine del turno di ogni alleato."],
  [NPC_IDS.nanissSummon, "KhzNpcNanSumm001", "feat", "Evoca lo Spirito Elementale Fatato nella posizione scelta e lo collega all'iniziativa di Na'Niss."],
  [NPC_IDS.nanissDance, "KhzNpcNanDance01", "feat", "Propone 1d10+5 come reazione ai d20 degli alleati dentro l'aura."],
  [NPC_IDS.nanissMultiattack, "KhzNpcNanMulti01", "feat", "Esegue tre Colpi Purificanti sul bersaglio selezionato."],
  [NPC_IDS.purifyingStrike, "KhzNpcNanStrike1", "weapon", "Cura un alleato dentro le aure per i danni effettivamente inflitti e gestisce la soglia di due colpi."],
  [NPC_IDS.spiritAura, "KhzNpcFeyAura001", "feat", "Crea l'Aura Rinvigorente Espansa da 15 ft; la sua cura passiva si somma a quella di Na'Niss."],
  [NPC_IDS.spiritExplosion, "KhzNpcFeyExpl001", "feat", "Alla morte cura di 4d6 tutti gli alleati che si trovano in una delle due aure."],
  [NPC_IDS.spiritProtector, "KhzNpcFeyProt001", "feat", "Propone la protezione soltanto agli alleati nell'aura; trasferisce il danno dopo la conclusione del colpo originale."],
  [NPC_IDS.spiritMultiattack, "KhzNpcFeyMulti01", "feat", "Esegue due Colpi Energici sul bersaglio selezionato."],
  [NPC_IDS.energeticStrike, "KhzNpcFeyStrike1", "weapon", "Conferisce a un alleato dentro le aure PF temporanei pari ai danni effettivamente inflitti."],
  [NPC_IDS.psychicMelee, "KhzNpcElaMelee01", "weapon", "Conta i colpi di Psychic Strike sullo stesso bersaglio e applica lo stordimento dopo il secondo fallimento su INT."],
  [NPC_IDS.psychicRanged, "KhzNpcElaRange01", "weapon", "Corregge la variante ranged a 60 ft e condivide il conteggio per lo stordimento."],
  [NPC_IDS.brainStorm, "KhzNpcElaBrain01", "feat", "Corregge il danno a 9d6 e gestisce Avvelenato con nuovo TS INT a fine turno."],
  [NPC_IDS.impenetrableEgo, "KhzNpcElaEgo0001", "feat", "Aggiunge automaticamente Carisma ai TS mentre El'Athel è cosciente e senza armatura o scudo, con vantaggio contro charme e paura."],
  [NPC_IDS.appeal, "KhzNpcElaAppeal1", "feat", "Quando El'Athel viene bersagliato, propone lo scambio con un alleato adiacente e reindirizza l'attacco."]
]);

export const HOME_BREW_NPC_IDENTIFIERS = new Set(DOCUMENTS.map(([identifier]) => identifier));

export const HOME_BREW_NPC_AUTOMATIONS = DOCUMENTS.map(([identifier, id, type, notes]) => Object.freeze({
  source: MODULE_ID,
  rules: RULES,
  identifier,
  version: VERSION,
  uuid: `${PACK}.${id}`,
  type,
  notes
}));

const attackCounters = new Map();
const spiritTransferFallback = new WeakMap();
const danceReactionResetTasks = new WeakMap();
let missingAuraWarningShown = false;

function values(collection) {
  if (!collection) return [];
  if (Array.isArray(collection?.contents)) return Array.from(collection.contents);
  if (Array.isArray(collection)) return collection;
  if (collection instanceof Map) return Array.from(collection.values());
  if (typeof collection.values === "function") return Array.from(collection.values());
  if (typeof collection === "object" && !collection[Symbol.iterator]) return Object.values(collection);
  return Array.from(collection);
}

function slug(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function identifier(document) {
  return slug(document?.system?.identifier || document?.flags?.cat?.identifier || document?.name);
}

function tokenDocument(token) {
  return token?.document ?? token ?? null;
}

function sameToken(left, right) {
  left = tokenDocument(left);
  right = tokenDocument(right);
  if (!left || !right) return false;
  if (left.uuid && right.uuid) return left.uuid === right.uuid;
  return Boolean(left.id && right.id && left.id === right.id && left.parent?.id === right.parent?.id);
}

function targetDocuments(workflow, key = "targets") {
  return values(workflow?.[key]).map(tokenDocument).filter(token => token?.actor);
}

function actorItem(actor, itemIdentifier) {
  return values(actor?.items).find(item => identifier(item) === itemIdentifier) ?? null;
}

function itemActivity(item) {
  return item?.system?.activities?.contents?.[0]
    ?? values(item?.system?.activities)[0]
    ?? null;
}

function sourceTokenForActor(actor) {
  if (!actor) return null;
  const active = values(actor?.getActiveTokens?.(false, true)).map(tokenDocument).find(token => token?.parent?.id === globalThis.canvas?.scene?.id);
  return active ?? values(globalThis.canvas?.scene?.tokens).find(token => (
    (token?.actor?.uuid && actor?.uuid && token.actor.uuid === actor.uuid)
    || (token?.actor?.id && actor?.id && token.actor.id === actor.id)
  )) ?? null;
}

function ownerUserId(document) {
  return toolkit()?.utils?.queryUtils?.firstOwner?.(document, true) ?? game.user.id;
}

function escapeHtml(value) {
  if (!globalThis.document?.createElement) return String(value ?? "");
  const element = document.createElement("span");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

function consciousness(actor) {
  return {hp:Number(actor?.system?.attributes?.hp?.value??0),statuses:values(actor?.statuses)};
}
function isConscious(actor) {
  return npc.runSync("npc.conscious",consciousness(actor));
}
function canReact(actor,program="npc.reaction.ready") {
  const marker=actor?.flags?.[MODULE_ID]?.nanissDanceReaction;
  const combat=game.combat;
  return npc.runSync(program,{...consciousness(actor),started:!!combat?.started,combat:combat?.id??null,
    spentIn:marker?.combatId??null,spent:!!toolkit()?.utils?.actorUtils?.hasUsedReaction?.(actor)});
}

function isAlly(source, target) {
  source = tokenDocument(source);
  target = tokenDocument(target);
  if (!source || !target) return false;
  try {
    return toolkit()?.utils?.tokenUtils?.isAlly?.(source, target) ?? source.disposition === target.disposition;
  } catch (_error) {
    return source.disposition === target.disposition;
  }
}

function within(source, target, distance) {
  source = tokenDocument(source);
  target = tokenDocument(target);
  if (!source || !target || source.parent?.id !== target.parent?.id) return false;
  return Number(toolkit()?.utils?.tokenUtils?.getDistance?.(source, target, {wallsBlock: true}) ?? Infinity) <= distance;
}

function auraApi({notify = false} = {}) {
  const api = game.khuzoeAuras;
  if (api?.getAuraSources && api?.getEligibleTargets) return api;
  if (notify && game.user?.isGM && !missingAuraWarningShown) {
    missingAuraWarningShown = true;
    khuzoeLog.warn(`${MODULE_TITLE}: attiva Khuzoe Auras per le capacità coordinate di Na'Niss e dello Spirito Elementale Fatato.`);
  }
  return null;
}

function auraSourceEntries(scene = globalThis.canvas?.scene) {
  const api = auraApi();
  if (!api || !scene) return [];
  return Object.values(NPC_AURA_IDS).flatMap(auraId => api.getAuraSources(scene, auraId));
}

function auraFamily(actor, scene) {
  if (!actor) return null;
  const explicit=actor.flags?.[MODULE_ID]?.npcSummonerUuid;
  const summon=toolkit()?.lib?.constants?.summons?.getSummonData?.(actor);
  const spirit=!!actorItem(actor,NPC_IDS.spiritAura);
  const leaders=!explicit&&!summon?.ownerUuid&&spirit
    ?new Set(values(scene?.tokens).filter(t=>actorItem(t.actor,NPC_IDS.nanissAura)).map(t=>t.actor.uuid)):new Set();
  return npc.runSync("npc.aura.family",{actor:actor.uuid??null,explicit:explicit??null,owner:summon?.ownerUuid??null,
    spirit,leaders:leaders.size,soleLeader:leaders.values().next().value??null});
}

function eligibleAuraTargets(scene = globalThis.canvas?.scene, {includeInactiveSource = false, sourceActor} = {}) {
  const api = auraApi({notify: true});
  const targets = new Map();
  if (!api || !scene) return [];
  const sourceFamily=auraFamily(sourceActor,scene);
  for (const {token, aura} of auraSourceEntries(scene)) {
    const {include,allowInactive}=npc.runSync("npc.aura.source",{source:sourceActor?.uuid??null,sourceFamily,
      actor:token.actor?.uuid??null,family:sourceActor?auraFamily(token.actor,scene):null,includeInactive:includeInactiveSource});
    if(!include)continue;
    for (const target of api.getEligibleTargets(token, aura.id, {includeInactiveSource: allowInactive})) {
      targets.set(target.uuid ?? `${scene.id}.${target.id}`, target);
    }
  }
  return Array.from(targets.values());
}

function targetInsideAuras(target, options = {}) {
  return eligibleAuraTargets(target?.parent ?? globalThis.canvas?.scene, options).some(candidate => sameToken(candidate, target));
}

function spiritCoverage(spiritToken,target) {
  const api=auraApi({notify:true});
  if(!api?.isTargetEligible)return {inside:false,insideOwner:false,owner:null};
  const inside=!!api.isTargetEligible(spiritToken,target,NPC_AURA_IDS.spirit);
  const owner=spiritToken.actor?.flags?.[MODULE_ID]?.npcSummonerUuid??null;
  const insideOwner=!inside&&!!owner&&api.getAuraSources(target.parent,NPC_AURA_IDS.naniss).some(({token})=>
    token.actor?.uuid===owner&&api.isTargetEligible(token,target,NPC_AURA_IDS.naniss));
  return {inside,owner,insideOwner};
}

function workflowSpiritTransferQueue(workflow, {create = false} = {}) {
  if (!workflow || (typeof workflow !== "object" && typeof workflow !== "function")) return null;
  try {
    if (create) workflow.khuzoeSpiritualProtectorTransfers ??= [];
    return workflow.khuzoeSpiritualProtectorTransfers ?? null;
  } catch (_error) {
    let queue = spiritTransferFallback.get(workflow);
    if (!queue && create) {
      queue = [];
      spiritTransferFallback.set(workflow, queue);
    }
    return queue ?? null;
  }
}

function reinvigoratingAura(id, name, color, visual = {}) {
  const {action,...definition}=encounters.runSync("aura.reinvigorate");
  return {
    id,name,enabled:true,...structuredClone(definition),
    actions:[{id:id+"-heal",...action,save:{enabled:false,ability:"con",dc:"0",onSuccess:"none"}}],
    visual: {
      visible: true,
      color,
      opacity: visual.opacity ?? 0.045,
      lineOpacity: visual.lineOpacity ?? 0.28,
      lineWidth: visual.lineWidth ?? 1.25
    }
  };
}

const AURA_DEFINITIONS = Object.freeze({
  [NPC_IDS.nanissAura]: reinvigoratingAura(
    NPC_AURA_IDS.naniss,
    "Aura Rinvigorente",
    "#58c987",
    {opacity: 0.075, lineOpacity: 0.48, lineWidth: 1.5}
  ),
  [NPC_IDS.spiritAura]: reinvigoratingAura(
    NPC_AURA_IDS.spirit,
    "Aura Rinvigorente Espansa",
    "#9be7a7",
    {opacity: 0.06, lineOpacity: 0.38, lineWidth: 1.35}
  )
});

// Khuzoe Auras expands omitted save defaults when reading a stored aura.
// Compare the fields we own, including the number and order of actions.
function managedAuraMatches(current, expected) {
  if (current === expected) return true;
  if (!current || !expected || typeof expected !== "object") return false;
  if (Array.isArray(expected)) return Array.isArray(current) && current.length === expected.length &&
    expected.every((value, i) => managedAuraMatches(current[i], value));
  return Object.keys(expected).every(key => managedAuraMatches(current[key], expected[key]));
}

async function reconcileNpcAura(api, token) {
  if (token.parent?.tokens?.get && token.parent.tokens.get(token.id) !== token) return false;
  if (!token.actor) return false;
  const definition = Object.entries(AURA_DEFINITIONS).find(([id]) => actorItem(token.actor, id))?.[1];
  const current = api.getAuras(token);
  if (!definition) {
    const retained = current.filter(aura => !Object.values(NPC_AURA_IDS).includes(aura.id));
    if (retained.length === current.length) return false;
    await api.setAuras(token, retained);
    return true;
  }
  const existing = current.find(a => a.id === definition.id);
  const expected = {...definition, enabled: existing?.enabled ?? true, area: existing?.area ?? {
    ...definition.area, distance: definition.area.distance * sceneUnitsPerFoot(token.parent)
  }};
  if (!existing?.visualOnly && managedAuraMatches(existing, expected)) return false;
  const next = existing ? current.map(a => a.id === definition.id ? expected : a) : [...current, expected];
  await api.setAuras(token, next);
  return true;
}

export async function ensureHomebrewNpcAuras(subject = globalThis.canvas?.scene) {
  if (!npcMaintenanceWriter()) return false;
  const api = auraApi({notify: true});
  if (!api) return false;
  const tokens = subject?.documentName === "Token" || subject?.actor
    ? [tokenDocument(subject)]
    : values(subject?.tokens);
  let changed = false;
  for (const token of tokens) {
    if (!token?.actor) continue;
    // The creation hook and the summon flow can both request the same install.
    // Serialize only potential sources and tokens with a stale managed aura.
    if (!Object.keys(AURA_DEFINITIONS).some(id => actorItem(token.actor, id)) &&
        !api.getAuras(token).some(a => Object.values(NPC_AURA_IDS).includes(a.id))) continue;
    if (await withDocumentLock(token, "npc-aura", () => reconcileNpcAura(api, token))) changed = true;
  }
  return changed;
}

export async function ensureHomebrewNpcHelpers(subject = globalThis.canvas?.scene) {
  if (!npcMaintenanceWriter()) return;
  const actors = subject?.documentName === "Actor"
    ? [subject]
    : subject?.actor
      ? [subject.actor]
      : values(subject?.tokens).map(token => token.actor).filter(Boolean);
  for (const actor of new Set(actors)) {
    await reconcileImpenetrableEgo(actor);
    const dance = actorItem(actor, NPC_IDS.nanissDance);
    if (dance) {
      const updates = {};
      for (const activity of values(dance.system?.activities)) {
        if (activity.activation?.type === "special" && activity.activation?.value == null && activity.activation?.override === true) continue;
        const activityId = activity.id ?? activity._id;
        if (!activityId) continue;
        updates[`system.activities.${activityId}.activation.type`] = "special";
        updates[`system.activities.${activityId}.activation.value`] = null;
        updates[`system.activities.${activityId}.activation.override`] = true;
      }
      if (Object.keys(updates).length) await updateDocumentSafely(dance, updates);
    }

    if (!actorItem(actor, NPC_IDS.psychicMelee) || !actorItem(actor, NPC_IDS.psychicRanged)) continue;
    const multiattack = actorItem(actor, NPC_IDS.elathelMultiattack);
    if (!multiattack) continue;
    const reference = {source: MODULE_ID, rules: RULES, identifier: NPC_IDS.elathelMultiattack};
    const current = values(multiattack.flags?.cat?.macros?.roll);
    if (current.some(entry => entry.source === reference.source && entry.rules === reference.rules && entry.identifier === reference.identifier)) continue;
    await updateDocumentSafely(multiattack, {
      "flags.cat.macros.roll": [...current, reference],
      [`flags.${MODULE_ID}.npcHelper`]: {kind: "elathel-multiattack", version: VERSION}
    });
  }
}

async function refreshAuraFeature({document, item} = {}) {
  const feature = document?.documentName === "Item" ? document : item;
  const token = sourceTokenForActor(feature?.actor);
  if (token) await ensureHomebrewNpcAuras(token);
}

async function chooseAuraTarget(item, {message, candidates} = {}) {
  candidates ??= eligibleAuraTargets(globalThis.canvas?.scene, {sourceActor: item.actor});
  const filtered = candidates.filter(target => target?.actor);
  if (!filtered.length) {
    khuzoeLog.warn(`${item.name}: nessun alleato idoneo dentro le aure.`);
    return null;
  }
  if (filtered.length === 1) return filtered[0];
  const selection = await toolkit().utils.dialogUtils.selectTargetDialog(
    item.name,
    message,
    filtered,
    {
      type: "one",
      displayDistance: false,
      skipDeadAndUnconscious: false,
      userId: ownerUserId(item.actor)
    }
  );
  return tokenDocument(selection?.result);
}

async function createChat(item, content, actor = item?.actor) {
  try {
    await ChatMessage.create({
      user: game.user.id,
      speaker: ChatMessage.getSpeaker({actor}),
      flavor: item?.name ?? MODULE_TITLE,
      content
    });
  } catch (_error) {
    // Il messaggio è unicamente informativo.
  }
}

async function updateDocumentAsOwnerOrGM(document, updates, options = {}) {
  return updateDocumentSafely(document, updates, options);
}

async function applyHealing(item, target, amount, {maximized = false, maximizeFormula} = {}) {
  const hp = target?.actor?.system?.attributes?.hp;
  if (!amount || !hp) return 0;
  const before = Number(hp.value ?? 0);
  await healActor(target.actor, amount, {sourceItem: item, token: target, maximizeFormula});
  const after = Number(target.actor.system?.attributes?.hp?.value ?? before);
  const applied = Math.max(0, after - before);
  try {
    await createChat(item, `<p><strong>${escapeHtml(target.name)}</strong> recupera <strong>${applied}</strong> PF${maximized ? " (cura massimizzata)" : ""}.</p>`);
  } catch (error) {
    console.warn(`${MODULE_TITLE} | Cura applicata; messaggio di riepilogo non disponibile.`, error);
  }
  return applied;
}

async function applyTemporaryHitPoints(item, target, amount) {
  amount = Math.max(0, Math.floor(Number(amount ?? 0)));
  if (!amount || !target?.actor) return 0;
  const before = Number(target.actor.system?.attributes?.hp?.temp ?? 0);
  await grantTemporaryHP(target.actor, amount, item);
  const after = Number(target.actor.system?.attributes?.hp?.temp ?? before);
  await createChat(item, `<p><strong>${escapeHtml(target.name)}</strong> ottiene <strong>${Math.max(0, after - before)}</strong> PF temporanei (totale ${after}).</p>`);
  return Math.max(0, after - before);
}

function damageDone(workflow, target) {
  return damageDealt(workflow, target);
}

async function rollFormula(formula, actor) {
  const RollClass = globalThis.foundry?.dice?.Roll ?? globalThis.Roll;
  const roll = typeof RollClass?.create === "function"
    ? RollClass.create(formula, actor?.getRollData?.() ?? {})
    : new RollClass(formula, actor?.getRollData?.() ?? {});
  return roll.evaluate({allowInteractive: false});
}

function macroReference(effectIdentifier) {
  return {source: MODULE_ID, rules: RULES, identifier: effectIdentifier};
}

function effectByIdentifier(actor, effectIdentifier) {
  return values(actor?.effects).find(effect => effect.flags?.cat?.identifier === effectIdentifier) ?? null;
}

async function replaceEffect(actor, data) {
  const existing = effectByIdentifier(actor, data.flags?.cat?.identifier);
  if (existing) await toolkit().utils.documentUtils.deleteDocument(existing);
  return toolkit().utils.effectUtils.createEffects(actor, [data], {rules: RULES});
}

function timedDuration(seconds, expiry = "turnEnd") {
  return {value: seconds, units: "seconds", expiry, expired: false};
}

function savePorts(target, item) {
  let last;
  return {
    "save.roll":async ({ability,dc,magic=false}) => {
      last = await savingThrow(target,ability,dc,{isMagicSave:magic,saveItemUuid:magic ? item?.uuid : ""});
      return last?.success ?? null;
    },
    "save.report":async ({dc,success}) => {
      if (!last) {
        khuzoeLog.warn(`${item.name}: il tiro salvezza su Costituzione del bersaglio non è stato completato.`);
        return null;
      }
      await createChat(item, [
        `<p><strong>${escapeHtml(target.name)}</strong> è stato colpito almeno due volte nello stesso turno.</p>`,
        `<p>TS Costituzione CD ${dc}: <strong>${last.total}</strong> — <strong>${success ? "superato" : "fallito"}</strong>.</p>`
      ].join(""), target.actor);
      return last.margin;
    }
  };
}

async function applyHitCondition(item,target,{status,seconds,expiry}) {
  const stun = status === "stunned";
  await replaceEffect(target.actor, {
    name: stun ? `${item.name}: Stordito` : "Psychic Crush · Trattenuto",
    img: item.img, origin: item.uuid, type: "base", system: {changes: []},
    duration: timedDuration(seconds, expiry),
    statuses: [status],
    ...(stun ? {description:"<p>Stordito fino alla fine del prossimo turno di questa creatura.</p>"} : {}),
    showIcon: 1,
    flags: {
      cat: {identifier: stun ? EFFECT_IDS.psychicStun : "khuzoe-elathel-crush"},
      dae: {transfer:false, stackable:stun ? "noneNameOnly" : "noneName",
        specialDuration:expiry==="sourceStart" ? ["turnStartSource"] : [], expiryMode:"delete"}
    }
  });
}

function hitPorts(item,target,workflow) {
  return {
    ...savePorts(target,item),
    "counter.advance":({family,threshold})=>recordHit(item.actor,target,family,workflow,threshold),
    "condition.apply":args=>applyHitCondition(item,target,args),
    "movement.offer":({feet})=>moveCrush(item,workflow,target,feet)
  };
}

function counterWindow() {
  const combat = game.combat;
  if(combat?.started)return `:${combat.id}:${combat.round}:${combat.turn}`;
  return ":world:"+decide("npc.interval",{now:Date.now()});
}

async function recordHit(actor, target, family, workflow, threshold) {
  return withDocumentLock(actor, "npc-hits", async () => {
  // Dots in a synthetic actor UUID are expanded to nested keys by Foundry.
  const currentTurn = counterWindow();
  const key = `${family}:${actor.uuid}:${target.uuid}${currentTurn}`.replaceAll(".", "_");
  const stored = actor.flags?.[MODULE_ID]?.npcHits ?? {};
  const state = structuredClone(stored[key] ?? attackCounters.get(key) ?? {hits: 0, fired: false, workflows: []});
  const event = executionId(workflow);
  if (event && state.workflows?.includes(event)) return false;
  state.workflows ??= [];
  if (event) state.workflows.push(event);
  const {hits,reached,fired} = npc.runSync("npc.counter",{hits:state.hits ?? 0,fired:Boolean(state.fired),threshold});
  Object.assign(state,{hits,fired});
  attackCounters.set(key, state);
  if (attackCounters.size > 200) attackCounters.delete(attackCounters.keys().next().value);
  const retained = Object.fromEntries(Object.entries(stored).filter(([entry]) => entry.endsWith(currentTurn)));
  retained[key] = state;
  const stale = Object.fromEntries(Object.keys(stored).filter(k => !Object.hasOwn(retained,k)&&!k.includes(".")).map(k => ["-="+k,null]));
  await updateDocumentSafely(actor, {[`flags.${MODULE_ID}.npcHits`]: {...retained,...stale}});
  return reached;
  });
}

async function handlePsychicStrike({workflow, document, item} = {}) {
  if (workflow?.workflowOptions?.mfNpcBlow && document) return;
  const strike = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!strike || !workflow) return;
  const target = targetDocuments(workflow, "hitTargets")[0];
  if (!target) return;
  await npc.run("npc.strike",{},hitPorts(strike,target,workflow));
}

export async function finishPsychicCrush({workflow, item=workflow?.item}={}) {
  const target=targetDocuments(workflow,"hitTargets")[0];
  if (!target || !item?.actor || workflow.aborted) return;
  await npc.run("npc.crush",{
    ownTurn:Boolean(ownCrushTurn(item.actor,workflow)),
    size:target.actor?.system?.traits?.size ?? null,
    immune:Boolean(target.actor?.system?.traits?.ci?.value?.has?.("restrained")),
    dc:psychicDc(item)
  },hitPorts(item,target,workflow));
}

export async function applyMaximizedHealing(item, target, {seconds,expiry}=decide("npc.maximize")) {
  if (nativeCombat() && !target.actor.isOwner) {
    const {requestNpc}=await import("./mf-npc.mjs");
    return requestNpc(item,{action:"maximize",targetId:target.id});
  }
  await replaceEffect(target.actor, {
    name: "Cure massimizzate da Na'Niss",
    img: item.img,
    origin: item.uuid,
    type: "base",
    system: {
      changes: [{key: "flags.midi-qol.grants.max.damage.heal", value: "1", priority: 20, type: nativeCombat()?"override":"custom"}]
    },
    duration: timedDuration(seconds, expiry),
    statuses: [],
    description: `<p>Tutti i dadi di cura ricevuti sono massimizzati fino all'inizio del prossimo turno di Na'Niss.</p>`,
    showIcon: 1,
    flags: {
      cat: {identifier: EFFECT_IDS.healingMaximum},
      dae: {transfer: false, stackable: "noneNameOnly", specialDuration: [], expiryMode: "delete"}
    }
  });
}

function recoveryPorts(item,message) {
  let chosen;
  return {
    "target.choose":async () => {
      chosen=await chooseAuraTarget(item,{message});
      return Boolean(chosen);
    },
    "healing.maximize":args=>applyMaximizedHealing(item,chosen,args),
    "healing.grant":({amount,maximized})=>applyHealing(item,chosen,amount,{maximized}),
    "hp.temporary":({amount})=>applyTemporaryHitPoints(item,chosen,amount)
  };
}

async function resolvePurifyingThreshold(item, struckTarget) {
  const message = `<p><strong>${escapeHtml(struckTarget.name)}</strong> ha fallito il TS di Multiattacco. Scegli chi curare di 2d8.</p>`;
  await npc.run("npc.purify.bonus",{}, {...savePorts(struckTarget,item),...recoveryPorts(item,message)});
}

async function handlePurifyingStrike({workflow, document, item} = {}) {
  if (workflow?.workflowOptions?.mfNpcBlow && document) return;
  const strike = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!strike || !workflow) return;
  const struckTarget = targetDocuments(workflow, "hitTargets")[0];
  if (!struckTarget) return;
  const thresholdReached = await npc.run("npc.purify",{},hitPorts(strike,struckTarget,workflow));
  await whenDamageApplied(workflow, struckTarget, "Colpo Purificante", async applied => {
    const damage = damageDone(applied, struckTarget);
    const message = `<p>Il Colpo Purificante ha inflitto <strong>${damage}</strong> danni. Scegli un alleato dentro le aure da curare.</p>`;
    await npc.run("npc.purify.heal",{damage},recoveryPorts(strike,message));
  });
  if (thresholdReached) await resolvePurifyingThreshold(strike, struckTarget);
}

async function handleEnergeticStrike({workflow, document, item} = {}) {
  if (workflow?.workflowOptions?.mfNpcBlow && document) return;
  const strike = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!strike || !workflow) return;
  const struckTarget = targetDocuments(workflow, "hitTargets")[0];
  if (!struckTarget) return;
  return whenDamageApplied(workflow, struckTarget, "Colpo Energico", applied => grantStrikeHP(applied, struckTarget, strike));
}

export async function grantStrikeHP(applied, struckTarget, strike) {
  const damage = damageDone(applied, struckTarget);
  const message = `<p>Il Colpo Energico ha inflitto <strong>${damage}</strong> danni. Scegli chi riceve i PF temporanei.</p>`;
  await npc.run("npc.energy",{damage},recoveryPorts(strike,message));
}

function bonusTargetToken(data) {
  return tokenDocument(data?.token)
    ?? sourceTokenForActor(data?.actor)
    ?? values(globalThis.canvas?.scene?.tokens).find(token => (
      token.actor?.uuid && data?.actor?.uuid && token.actor.uuid === data.actor.uuid
    ));
}

async function consumeEncouragingDanceReaction(sourceActor) {
  if (!canReact(sourceActor)) return false;
  const receipt = await reserveResources(sourceActor, {reaction: true});
  if (!receipt) return false;
  // The native GM transaction already marks the reaction and displays the
  // indicator. An allied roller need not own Na'Niss to accept the bonus.
  if (nativeCombat()) {
    await commitResources(receipt);
    return true;
  }
  const combat = game.combat;
  try {
    if (combat?.started) {
    await updateDocumentSafely(sourceActor, {
      [`flags.${MODULE_ID}.nanissDanceReaction`]: {
        combatId: combat.id,
        round: Number(combat.round ?? 0)
      }
    });
    }
  } catch (error) {
    await refundResources(receipt);
    throw error;
  }
  try {
    const dance = actorItem(sourceActor, NPC_IDS.nanissDance);
    if (dance && !effectByIdentifier(sourceActor, EFFECT_IDS.danceSpent)) {
      await toolkit().utils.effectUtils.createEffects(sourceActor, [{
        name: `${dance.name}: Reazione usata`,
        img: dance.img,
        origin: dance.uuid,
        type: "base",
        system: {changes: []},
        statuses: [],
        description: "<p>Na'Niss ha già usato Danza Incoraggiante e recupera la reazione all'inizio del suo prossimo turno.</p>",
        showIcon: 2,
        flags: {
          cat: {identifier: EFFECT_IDS.danceSpent},
          dae: {transfer: false, stackable: "noneNameOnly", specialDuration: [], expiryMode: "delete"},
          [MODULE_ID]: {nanissDanceSpent: true}
        }
      }], {rules: RULES});
    }
  } catch (error) {
    // L'indicatore è solo informativo: un problema grafico non deve annullare
    // il bonus appena applicato né riaprire la reazione.
    console.warn(`${MODULE_TITLE} | Impossibile mostrare l'effetto di Danza Incoraggiante.`, error);
  }
  return true;
}

export async function resetEncouragingDanceReaction(combat, current) {
  if (!game.user?.isActiveGM || !combat || !current) return false;
  const actor = combat.combatants?.get?.(current.combatantId)?.actor
    ?? combat.scene?.tokens?.get?.(current.tokenId)?.actor;
  if (!actorItem(actor, NPC_IDS.nanissDance)) return false;

  const activeReset = danceReactionResetTasks.get(actor);
  if (activeReset) return activeReset;
  const reset = performEncouragingDanceReactionReset(actor);
  danceReactionResetTasks.set(actor, reset);
  try {
    return await reset;
  } finally {
    if (danceReactionResetTasks.get(actor) === reset) danceReactionResetTasks.delete(actor);
  }
}

async function performEncouragingDanceReactionReset(actor) {
  const marker = actor.flags?.[MODULE_ID]?.nanissDanceReaction;

  // Midi-QOL conserva una propria marcatura della reazione usata. Rimuovere
  // soltanto il flag Khuzoe lasciava quindi Danza permanentemente non valida
  // dopo il primo utilizzo. All'inizio del turno di Na'Niss vanno ripristinati
  // entrambi gli stati, come per qualunque altra reazione di D&D 5e.
  await combatService()?.setReactionUsed?.(actor, false);
  const spentEffect = effectByIdentifier(actor, EFFECT_IDS.danceSpent);
  if (nativeCombat() && !marker && !spentEffect) return true;
  if (spentEffect) {
    try {
      await toolkit().utils.documentUtils.deleteDocument(spentEffect);
    } catch (error) {
      // La cancellazione può essere già stata completata da un altro evento di
      // fine durata. In quel caso il risultato desiderato è già raggiunto.
      if (!/ActiveEffect .* does not exist/i.test(String(error?.message ?? error))) throw error;
    }
  }
  const update = {
    "flags.midi-qol.actions.reactionsUsed": 0,
    "flags.midi-qol.actions.reaction": false,
    "flags.midi-qol.actions.-=reactionCombatRound": null
  };
  if (marker) update[`flags.${MODULE_ID}.-=nanissDanceReaction`] = null;
  await updateDocumentSafely(actor, update);
  return true;
}

function provideEncouragingDanceBonus(data) {
  const item = data?.document;
  const sourceActor = item?.actor;
  const rolledToken = bonusTargetToken(data);
  if (!item || typeof data?.D20Bonus !== "function" || !rolledToken || !canReact(sourceActor)) return;
  const choice=encounters.runSync("bonus.dance",{ready:true,inside:!!targetInsideAuras(rolledToken,{sourceActor})});
  if(!choice)return;
  const bonus=new data.D20Bonus(item,{formula:choice.formula,actor:sourceActor,targetActor:data.actor});
  return bonus
    // CAT routes an ally's bonus through request(), whose default is rejection.
    // Ask the source actor's owner before the selected bonus spends a reaction.
    .withDefaultRequest()
    .withValidation(() => canReact(sourceActor))
    .withOnUse(async () => {
      const consumed = await consumeEncouragingDanceReaction(sourceActor);
      // CAT adds the roll even when onUse returns false. A second concurrent
      // selection must therefore contribute zero after losing the reservation.
      if (!consumed) bonus.roll = new bonus.rollClass("0");
      return consumed;
    })
    .initialize();
}

function selectedTargets(workflow) {
  const workflowTargets = targetDocuments(workflow);
  if (workflowTargets.length) return workflowTargets;
  return values(game.user?.targets).map(tokenDocument).filter(token => token?.actor);
}

export async function runNpcAttacks(multiattack,kind) {
  const actor=multiattack.actor,scene=globalThis.canvas?.scene;
  if(!scene||!actor?.isOwner)return false;
  let item,target,activity,result;
  return encounters.run("sequence."+kind,{combat:!!game.combat?.started},{
    "attack.choose":async({index,count,choices,single,maxTargets})=>{
      if(globalThis.canvas?.scene!==scene)return false;
      if(single||choices.length>1){
        const choice=await chooseBlow(actor,index,count,single);
        if(!choice)return false;
        ({item,target}=choice);
      }else{
        item=byName(actor,choices[0]);
        if(!item)return false;
        const ids=await pickSceneTargets({sceneId:scene.id,max:maxTargets,title:item.name+" · "+(index+1)+"/"+count},index===0);
        target=scene.tokens.get(ids?.[0]);
      }
      activity=values(item?.system?.activities).find(a=>a.type==="attack");
      return !!activity&&!!target?.actor&&globalThis.canvas?.scene===scene;
    },
    "attack.execute":async({manual,autoRollDamage})=>{
      result=await runSyntheticActivity(activity,[target],{
        options:{workflowOptions:{khuzoeManualTarget:manual,autoRollDamage,mfNpcBlow:true}},userId:game.user.id
      });
      return !!result&&!result.aborted;
    },
    "turn.consume":async({action})=>{
      const {mark}=await import("./runtime/combat-bridge.mjs");
      if(game.combat?.started)await mark(actor,action);
    },
    "attack.after":async()=>{
      // A linked attack skips the item macro. Resolve only the actual blow
      // against its final target, including any successful redirection.
      const rider=decide("npc.rider",{crush:item.flags?.[MODULE_ID]?.mfRoll==="crush",
        purifying:identifier(item)===NPC_IDS.purifyingStrike,energy:identifier(item)===NPC_IDS.energeticStrike});
      const fn={crush:finishPsychicCrush,purifying:handlePurifyingStrike,energy:handleEnergeticStrike,psychic:handlePsychicStrike}[rider];
      await fn({workflow:result,item});
    }
  });
}

async function executeRepeatedAttack(multiattack, workflow, attack, sequence) {
  const targets = selectedTargets(workflow);
  const activity = itemActivity(attack);
  if (!targets.length || !activity) {
    khuzoeLog.warn(`${multiattack.name}: seleziona almeno un bersaglio prima di usare il Multiattacco.`);
    return;
  }
  let target;
  await encounters.run("sequence."+sequence,{combat:false},{
   "attack.choose":async({index,count})=>{
    const retargeted = index ? selectedTargets({}) : [];
    const candidates = retargeted.length ? retargeted : targets;
    const selected = candidates.length === 1 ? candidates[0] : await toolkit().utils.dialogUtils.selectTargetDialog(
      multiattack.name, `Scegli il bersaglio dell'attacco ${index + 1} di ${count}.`, candidates,
      {type: "one", userId: ownerUserId(multiattack.actor), skipDeadAndUnconscious: false}
    );
    target=tokenDocument(selected?.result??selected);
    return !!target?.actor;
   },
   "attack.execute":async({manual})=>{
    const result = await runSyntheticActivity(activity, [target], {
      consumeUsage: false,
      consumeResources: false,
      spellSlot: false,
      options: {workflowOptions: {khuzoeManualTarget: manual}},
      userId: ownerUserId(multiattack.actor)
    });
    return !!result&&!result.aborted;
   },
   // The non-native path runs the actual item's macros and spends its own
   // action. The sequence must not apply either a second time.
   "attack.after":()=>{},"turn.consume":()=>{}
  });
}

async function executeNpcMultiattack({workflow, document, item} = {}) {
  const multiattack = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!multiattack || !workflow || workflow.options?.workflowOptions?.khuzoeNpcMultiattack) return;
  if (workflow.activity?.type && workflow.activity.type !== "utility") return;
  const id = identifier(multiattack);
  const native=!!nativeCombat(),psionic=isElathel(multiattack.actor);
  const sequence=decide("npc.sequence",{native,psionic,purifying:id===NPC_IDS.nanissMultiattack,
    energy:id===NPC_IDS.spiritMultiattack,multi:id===NPC_IDS.elathelMultiattack});
  if(!sequence)return;
  if(native&&(psionic||sequence!=="psychic"))return runNpcAttacks(multiattack,sequence);
  if(sequence!=="psychic"){
    const key={energy:NPC_IDS.energeticStrike,purifying:NPC_IDS.purifyingStrike}[sequence];
    return executeRepeatedAttack(multiattack,workflow,actorItem(multiattack.actor,key),sequence);
  }
  const choice = await toolkit().utils.dialogUtils.buttonDialog(
    multiattack.name,
    "<p>Scegli la variante di Psychic Strike da usare per i tre attacchi.</p>",
    [
      ["Melee", NPC_IDS.psychicMelee, {image: actorItem(multiattack.actor, NPC_IDS.psychicMelee)?.img}],
      ["Ranged", NPC_IDS.psychicRanged, {image: actorItem(multiattack.actor, NPC_IDS.psychicRanged)?.img}],
      ["Annulla", false, {image: "icons/svg/cancel.svg"}]
    ],
    {displayAsRows: true, userId: ownerUserId(multiattack.actor)}
  );
  if (!choice) return;
  return executeRepeatedAttack(multiattack, workflow, actorItem(multiattack.actor, choice), sequence);
}

async function prepareFeySpiritSummon({workflow, document, item} = {}) {
  const feature = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!feature || !workflow) return;
  const actor = feature.actor;
  const sourceUuid = feature.flags?.[MODULE_ID]?.summonSourceUuid;
  const configured = sourceUuid ? await globalThis.fromUuid?.(sourceUuid) : null;
  const possible = values(game.actors).filter(candidate => actorItem(candidate, NPC_IDS.spiritAura)
    && !toolkit()?.lib?.constants?.summons?.getSummonData?.(candidate));
  const mode=decide("spirit.select",{known:!!configured,count:possible.length});
  let sourceActor=mode==="known"?configured:mode==="single"?possible[0]:null;
  if (mode==="pick") sourceActor = await toolkit().utils.dialogUtils.selectDocumentDialog(feature.name,
    "Scegli l’attore da usare come modello dello Spirito.", possible, {userId: ownerUserId(actor)});
  const manager = toolkit()?.lib?.constants?.summons;
  if (!sourceActor || !manager) {
    khuzoeLog.warn(`${feature.name}: attore sorgente “Spirito Elementale Fatato” non disponibile.`);
    workflow.aborted = true;
    return true;
  }
  if (sourceActor?.documentName && sourceActor.documentName !== "Actor") { workflow.aborted = true; return true; }
  workflow.khuzoeSpiritSourceUuid = sourceActor.uuid;
  workflow.khuzoeSpiritBonusPreviouslyUsed = Boolean(combatService()?.hasUsedBonusAction?.(actor));
  if (feature.flags?.[MODULE_ID]?.summonSourceUuid !== sourceActor.uuid) await updateDocumentSafely(feature, {[`flags.${MODULE_ID}.summonSourceUuid`]: sourceActor.uuid});
}

async function summonFeySpirit({workflow, document, item} = {}) {
  const feature = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!feature || !workflow || workflow.aborted) return;
  const sourceActor = workflow.khuzoeSpiritSourceUuid ? await fromUuid(workflow.khuzoeSpiritSourceUuid) : null;
  if (!sourceActor) return;
  const actor = feature.actor, manager = toolkit().lib.constants.summons;
  const receipt = await reserveResources(actor, {item: feature});
  if (!receipt) { khuzoeLog.warn(`${feature.name}: nessun utilizzo disponibile.`); return; }
  const previousSummons = [...manager.getSummonsBySource(feature)];
  const profile=decide("spirit.data");
  let summon, placed;
  try {
  summon = await manager.createSummon(actor, sourceActor, Number(game.time?.worldTime ?? 0), {
    sourceDocument: feature,
    name: profile.name+" — "+actor.name,
    disposition: tokenDocument(workflow.token)?.disposition,
    initiative: profile.initiative,
    dismissAtZero: profile.dismissAtZero,
    updates: {flags: {[MODULE_ID]: {npcSummonerUuid: actor.uuid}}}
  });
  placed = await summon.place(0, {token: tokenDocument(workflow.token)});
  if (!placed) throw new Error("Posizionamento annullato.");
  } catch (error) {
    try { if (summon) await manager.deleteSummon(summon); }
    finally {
      await refundResources(receipt);
      if (workflow.khuzoeSpiritBonusPreviouslyUsed === false) await combatService()?.removeBonusActionUsed?.(actor);
    }
    khuzoeLog.warn(`${feature.name}: evocazione annullata; utilizzo restituito.`);
    return;
  }
  // Placement commits the new summon. Cleanup failures must not destroy it.
  for (const previous of previousSummons) {
    try { await manager.deleteSummon(previous); }
    catch (error) { console.error(error); khuzoeLog.warn(`${feature.name}: rimuovi manualmente la precedente evocazione.`); }
  }
  await ensureHomebrewNpcAuras(tokenDocument(placed));
  return placed;
}

export async function applyBrainStormPoison(item, target) {
  const profile=decide("npc.poison",{immunities:values(target.actor.system?.traits?.ci?.value)});
  if (!profile) return;
  await replaceEffect(target.actor, {
    name: `${item.name}: Avvelenato`,
    img: item.img,
    origin: item.uuid,
    type: "base",
    system: {changes: []},
    duration: timedDuration(profile.seconds,profile.expiry),
    statuses: [profile.condition],
    description: `<p>Avvelenato. Ripete il TS ${profile.ability.toUpperCase()} CD ${profile.dc} alla fine di ogni suo turno.</p>`,
    showIcon: 1,
    flags: {
      cat: {
        identifier: EFFECT_IDS.brainPoison,
        macros: {combat: [macroReference(EFFECT_IDS.brainPoison)]}
      },
      dae: {transfer: false, stackable: "noneNameOnly", specialDuration: [], expiryMode: "delete"},
      [MODULE_ID]: {brainStorm: {remainingSaves: profile.remaining}}
    }
  });
}

async function finishBrainStorm({workflow, document, item} = {}) {
  const feature = document?.documentName === "Item" ? document : item ?? workflow?.item;
  if (!feature || !workflow) return;
  for (const target of targetDocuments(workflow, "failedSaves")) {
    if (nativeCombat() && !target.actor.isOwner) {
      const {requestNpc}=await import("./mf-npc.mjs");
      await requestNpc(feature,{action:"brain",targetId:target.id},tokenDocument(workflow.token));
    } else await applyBrainStormPoison(feature,target);
  }
}

async function repeatBrainStormSave({document, actor} = {}) {
  if (document?.documentName !== "ActiveEffect" || !actor) return;
  const token = sourceTokenForActor(actor) ?? {actor, name: actor.name};
  const remaining = Number(document.flags?.[MODULE_ID]?.brainStorm?.remainingSaves ?? decide("npc.poison").remaining);
  return npc.run("npc.poison.repeat",{remaining},{
    ...savePorts(token),
    "effect.remove":async ()=>{await toolkit().utils.documentUtils.deleteDocument(document);},
    "effect.update":async ({remaining})=>{
      await updateDocumentSafely(document, {[`flags.${MODULE_ID}.brainStorm.remainingSaves`]: remaining});
    }
  });
}

function egoActive(actor) {
  if(!actor)return false;
  const hp=Number(actor.system?.attributes?.hp?.value??0);
  const equipped=values(actor.items).filter(item=>item.type==="equipment"&&item.system?.equipped)
    .map(item=>String(item.system?.type?.value??item.system?.armor?.type??""));
  return encounters.runSync("passive.unarmored",{hp:Number.isFinite(hp)?hp:0,equipped,
    statuses:["dead","unconscious"].filter(k=>actor.statuses?.has?.(k))});
}

function npcMaintenanceWriter() {
  const activeGM = game.users?.activeGM ?? toolkit()?.utils?.queryUtils?.gmUser?.();
  return Boolean(game.user.isGM && (!activeGM?.id || activeGM.id === game.user.id));
}

export async function reconcileImpenetrableEgo(actor) {
  if (!actor?.uuid || !npcMaintenanceWriter()) return;
  return withDocumentLock(actor, "ego-ac", async () => {
    const feature = actorItem(actor, NPC_IDS.impenetrableEgo);
    const effect = values(actor.effects).find(entry => entry.flags?.[MODULE_ID]?.egoArmorCorrection);
    const ac = actor._source?.system?.attributes?.ac ?? actor.system?.attributes?.ac;
    const formula = String(ac?.formula ?? "").replace(/\s+/g, "");
    const match = /^@attributes\.ac\.armor\+@attributes\.ac\.dex\+([+-]?\d+)$/.exec(formula);
    // Only reconcile the known NPC formula or an explicitly declared embedded bonus.
    const embedded = feature?.flags?.[MODULE_ID]?.embeddedEgoAcBonus ?? (match ? Number(match[1]) : null);
    const delta=npc.runSync("npc.ego",{feature:!!feature,custom:ac?.calc==="custom",embedded:embedded===null?null:Number(embedded),
      active:!!feature&&!!egoActive(actor),charisma:Number(actor.system?.abilities?.cha?.mod??0)});
    if (!delta) { if (effect) await toolkit().utils.documentUtils.deleteDocument(effect); return; }
    const changes = [{key: "system.attributes.ac.bonus", value: String(delta), type: "add", priority: 20}];
    if (effect) {
      if (JSON.stringify(effect.system?.changes ?? effect.changes) !== JSON.stringify(changes)) await updateDocumentSafely(effect, {"system.changes": changes});
      return;
    }
    await toolkit().utils.effectUtils.createEffects(actor, [{name: `${feature.name}: CA`, img: feature.img,
      origin: feature.uuid, type: "base", system: {changes}, flags: {[MODULE_ID]: {egoArmorCorrection: true},
        dae: {transfer: false, stackable: "noneNameOnly", specialDuration: []}}}], {rules: RULES});
  });
}

async function impenetrableEgoSaveBonus({actor, document, roll} = {}) {
  actor ??= document?.actor;
  if (!roll||!actor) return;
  const bonus=decide("npc.ego",{active:egoActive(actor),charisma:Number(actor.system?.abilities?.cha?.mod??0)});
  if (!bonus) return;
  return toolkit().utils.rollUtils.addToRoll(roll,String(bonus),{rollData:actor.getRollData()});
}

function saveContextText(config, options) {
  const uuid = foundry.utils.getProperty(config ?? {}, "cat.activityUuid");
  const activity = uuid ? fromUuidSync(uuid, {strict: false}) : null;
  const statuses = values(activity?.effects).flatMap(link => {
    const effect = activity?.item?.effects?.get?.(link?._id ?? link?.id);
    return values(effect?.statuses);
  });
  return `${activity?.name ?? ""} ${activity?.item?.name ?? ""} ${activity?.item?.system?.description?.value ?? ""} ${statuses.join(" ")} ${options?.subject?.name ?? ""}`.toLowerCase();
}

function impenetrableEgoAdvantage({actor, document, config, options} = {}) {
  actor ??= document?.actor;
  if (!egoActive(actor) || !options) return;
  if(encounters.runSync("passive.mental",{active:true,context:saveContextText(config,options)}))options.advantage=true;
}

async function appealToFervent({workflow, document} = {}) {
  if (!workflow?.activity?.attack || !document?.actor || !canReact(document.actor)) return;
  const elathel = targetDocuments(workflow).find(target => (
    (target.actor?.uuid && document.actor.uuid && target.actor.uuid === document.actor.uuid)
    || (target.actor?.id && document.actor.id && target.actor.id === document.actor.id)
  ));
  if (!elathel) return;
  const attacker = tokenDocument(workflow.token);
  if (!attacker || (combatService()?.canSee && !combatService().canSee(elathel.object ?? elathel, attacker.object ?? attacker))) return;
  let candidates,ally,original,receipt,undo,completed=false;
  const open=()=>!workflow.aborted&&!workflow.done;
  const eligible=(t,feet)=>!!t?.actor&&npc.runSync("npc.ally",{self:sameToken(t,elathel),attacker:sameToken(t,attacker),
    ally:!!isAlly(elathel,t),conscious:isConscious(t.actor),near:within(elathel,t,feet)});
  try {
    await encounters.run("reaction.interpose",{attack:true,visible:true},{
      "reaction.ready":()=>!!canReact(document.actor)&&open(),
      "target.find":({feet})=>{
        candidates=values(elathel.parent?.tokens).filter(t=>eligible(t,feet));
        return candidates.length>0;
      },
      "reaction.offer":async()=>!!await offer(workflow,document.actor,{heading:document.name,accept:"Scambia",entries:[{
        title:candidates.length===1?"Scambia posizione e bersaglio con "+candidates[0].name:"Scambia posizione e bersaglio con un alleato adiacente",value:true
      }]}),
      "target.choose":async()=>{
        if(!open())return false;
        const selection=candidates.length===1?candidates[0]:await toolkit().utils.dialogUtils.selectTargetDialog(
          document.name,"Scegli un alleato adiacente sulla mappa.",candidates,
          {type:"one",coverToken:elathel,userId:ownerUserId(document.actor)}
        );
        ally=tokenDocument(selection?.result??selection);
        return candidates.includes(ally);
      },
      "target.valid":({feet})=>{
        original=targetDocuments(workflow);
        return eligible(ally,feet)&&original.some(t=>sameToken(t,elathel))&&open();
      },
      "reaction.reserve":async()=>!!(receipt=await reserveResources(document.actor,{reaction:true})),
      "position.swap":async()=>open()&&!!(undo=await swap(elathel,ally,{item:document,workflow})),
      "event.open":open,
      "target.redirect":async()=>{
        await toolkit().utils.workflowUtils.updateTargets(workflow,original.map(t=>sameToken(t,elathel)?ally:t));
        if(!targetDocuments(workflow).some(t=>sameToken(t,ally)))throw Error("Cambio bersaglio non riuscito.");
        return open();
      },
      "resource.commit":async()=>{await commitResources(receipt);completed=true;}
    });
  } catch (error) {
    console.warn("Khuzoe | Appeal",error);
  } finally {
    if (receipt&&!completed) {
      try {
        if (undo) {
          try { if (!await undo()) globalThis.ui?.notifications?.warn("Appeal · controlla le posizioni dei due token."); }
          finally { await toolkit().utils.workflowUtils.updateTargets(workflow,original); }
        }
      } finally { await refundResources(receipt); }
    }
  }
}

function incomingDamage(ditem) {
  return appliedDamageAmount(ditem);
}

// A target only in the summoner's aura has no local protector effect.
// Both paths can run for one hit, even if a token moved while deciding.
const protectionOffers = new WeakMap();
export async function offerSpiritProtection(token,{workflow,damageItem}={}) {
  const target=tokenDocument(token);
  if(!target?.actor||!workflow||!damageItem)return;
  const context={amount:incomingDamage(damageItem),aborted:!!workflow.aborted,transfer:!!workflow.workflowOptions?.khuzoeDamageTransfer,
    unreducible:!!workflow.workflowOptions?.khuzoeUnreducible};
  const api=auraApi();
  if (!api || target.parent!==globalThis.canvas?.scene) return;
  for (const {token:source} of api.getAuraSources(target.parent,NPC_AURA_IDS.spirit)) {
    const feature=actorItem(source.actor,NPC_IDS.spiritProtector);
    if(!feature||!npc.runSync("npc.protect.listen",{...context,manual:!!feature.flags?.[MODULE_ID]?.manualOnly,enabled:!!feature.flags?.cat?.macros?.aura?.length}))continue;
    if (await useSpiritualProtector({workflow,document:feature,ditem:damageItem,targetToken:target})) return;
  }
}

export async function useSpiritualProtector({workflow, document, ditem, targetToken} = {}) {
  const spirit = document?.actor;
  const spiritToken = sourceTokenForActor(spirit);
  const target = tokenDocument(targetToken);
  if (!workflow || !spiritToken || !target || !ditem) return false;
  const amount = incomingDamage(ditem);
  const native = nativeCombat();
  const valid=({program="npc.protect.target"}={})=>{
    const live=!!(native&&target.parent===globalThis.canvas?.scene&&target.parent?.tokens?.get(target.id)===target
      &&spiritToken.parent===target.parent&&spiritToken.parent.tokens.get(spiritToken.id)===spiritToken
      &&spiritToken.actor===spirit&&spirit.items.get(document.id)===document);
    return npc.runSync(program,{amount,current:incomingDamage(ditem),aborted:!!workflow.aborted,same:sameToken(spiritToken,target),
      ally:!!isAlly(spiritToken,target),native:!!native,live,transferred:!!ditem.mfLilaTransfer,...spiritCoverage(spiritToken,target)});
  };
  let receipt, deferred=false, queue;
  try {
    return await npc.run("npc.protect", {
      amount,
      transfer:Boolean(workflow.workflowOptions?.khuzoeDamageTransfer),
      unreducible:Boolean(workflow.workflowOptions?.khuzoeUnreducible)
    }, {
      "reaction.ready":({program})=>canReact(spirit,program),
      "target.valid":valid,
      "event.claim":()=>{
        if (!native) return true;
        const seen=protectionOffers.get(ditem)??new Set();
        if (seen.has(spirit.uuid)) return false;
        seen.add(spirit.uuid);
        protectionOffers.set(ditem,seen);
        return true;
      },
      "reaction.offer":async ({amount})=>native ? Boolean(await offer(workflow,spirit,{
        heading:document.name,accept:"Proteggi",entries:[{title:"Assorbi "+amount+" danni al posto di "+target.name,value:true}]
      })) : true===await toolkit().utils.dialogUtils.confirm(
        document.name,
        `<p><strong>${escapeHtml(target.name)}</strong> sta per subire <strong>${amount}</strong> danni. Farli subire interamente allo Spirito?</p>`,
        {userId:ownerUserId(spirit)}
      ),
      "reaction.reserve":async ()=>{
        receipt=await reserveResources(spirit,{reaction:true,workflow});
        return Boolean(receipt);
      },
      "damage.prevent":({amount})=>{
        // Last live check after payment. Prepare the queue before changing
        // damage. Prevent and enqueue run synchronously in the same turn.
        if (!valid() || !isConscious(spirit)) return false;
        queue=workflowSpiritTransferQueue(workflow,{create:true});
        if (!Array.isArray(queue) || !Object.isExtensible(queue)) return false;
        if (Array.isArray(ditem.damageDetail)) adjustAppliedDamage(ditem,-amount);
        else toolkit().utils.workflowUtils.negateDamageItemDamage(ditem);
        return true;
      },
      "damage.defer":({amount})=>{
        queue.push({status:"pending",item:document,spirit,spiritToken,protectedTarget:target,ditem,amount,receipt});
        deferred=true;
      }
    });
  } finally {
    if (receipt && !deferred) await refundResources(receipt);
  }
}

export async function resolveQueuedNpcDamageTransfers({workflow} = {}) {
  const queue = workflowSpiritTransferQueue(workflow);
  if (!queue?.length) return;
  for (const entry of queue) {
    if (entry.status !== "pending") continue;
    entry.status = "processing";
    const native=nativeCombat();
    const status=await npc.run("npc.transfer",{
      amount:entry.amount,native:!!native,applied:!native||!!entry.ditem?.applied,included:!!workflow.damageList?.includes(entry.ditem),conscious:!native||isConscious(entry.spirit)
    },{
      "damage.pure":async ({recipient,amount})=>{
        const isSource=recipient==="source";
        const token=isSource?entry.spiritToken:entry.protectedTarget;
        const actor=isSource?entry.spirit:entry.protectedTarget.actor;
        try {
          if (!native) return Boolean(await applyResolvedDamage(actor,amount,{sourceItem:entry.item,token}));
          if (token?.parent?.tokens?.get(token.id)!==token || token.actor!==actor) return false;
          const {pure}=await import("./mf-lila-damage.mjs");
          return Boolean(await pure(actor,amount,workflow));
        } catch (error) {
          console.error(MODULE_TITLE+" | Protettore Spirituale · "+recipient,error);
          return false;
        }
      },
      "resource.commit":async ()=>{
        entry.status="applied";
        if (native) await commitResources(entry.receipt);
      },
      "resource.refund":async ()=>{await refundResources(entry.receipt);}
    });
    entry.status=status;
    if (status==="applied") {
      await createChat(entry.item, `<p>Lo Spirito subisce <strong>${entry.amount}</strong> danni al posto di <strong>${escapeHtml(entry.protectedTarget.name)}</strong>.</p>`, entry.spirit);
    } else if (status==="restored") {
      khuzoeLog.warn(`${entry.item.name}: trasferimento non riuscito; il danno è stato applicato al bersaglio originale.`);
    } else if (status==="failed") {
      khuzoeLog.error(`${entry.item.name}: impossibile applicare il danno. Controlla la console.`);
    }
  }
}

function healingFeatures(actor) {
  const active=values(actor.effects).filter(e=>!e.disabled&&!e.isSuppressed&&e.active!==false&&!e.duration?.expired);
  const flag=actor.flags?.["midi-qol"]?.grants?.max?.damage?.heal;
  return {maximumFlag:typeof flag==="object"?null:flag??null,
    effects:active.map(e=>e.flags?.cat?.identifier??null),expanded:active.map(e=>e.flags?.[MODULE_ID]?.expandedSpell?.identifier??null)};
}
async function radiantExplosion(item,scene=globalThis.canvas?.scene) {
  return withDocumentLock(item,"radiant-explosion",async()=>{
    const state=structuredClone(item.flags?.[MODULE_ID]?.radiantExplosion??{});
    state.completed??=[];
    const field="flags."+MODULE_ID+".radiantExplosion";
    const write=async()=>{await updateDocumentSafely(item,{[field]:state});};
    const native=!!nativeCombat(),restored=[],completed=new Set(state.completed);
    const ports={
      "program.run":({program,input})=>npc.run(program,input,ports),
      "dice.roll":async({formula})=>Number((await rollFormula(formula,item.actor)).total),
      "checkpoint.write":async({total})=>{state.total=total;await write();},
      "target.each":async({program,input,includeInactiveSource})=>{
        const targets=eligibleAuraTargets(scene,{includeInactiveSource,sourceActor:item.actor});
        for(const target of targets){
          const actor=target.actor,key=actor.uuid??actor.id,hp=actor.system?.attributes?.hp;
          const sameActor=actor===item.actor||actor.uuid===item.actor.uuid||Boolean(actor.id&&actor.id===item.actor.id);
          const gained=await npc.run(program,{
            ...input,sameActor,completed:completed.has(key),native,wounded:!native,hp:hp?.value??null,hpMax:hp?.effectiveMax??hp?.max??null,
            ...native?healingFeatures(actor):{}
          },{
            "healing.grant":async({amount,formula})=>{
              if(!native)return applyHealing(item,target,amount,{maximizeFormula:formula});
              // Use the recipient’s native immunity and effective HP calculation.
              const before=hp.value;
              await actor.applyDamage([{type:"healing",value:amount}]);
              return actor.system.attributes.hp.value-before;
            },
            "checkpoint.complete":async()=>{
              completed.add(key);state.completed.push(key);await write();
            }
          });
          if(native&&gained>0)restored.push(escapeHtml(target.name)+" +"+gained);
        }
        return restored.length;
      },
      "checkpoint.finish":async({triggered})=>{await updateDocumentSafely(item,{[field+".triggered"]:triggered});},
      "healing.summary":({formula,total})=>createChat(item,"<p>"+formula+" · <strong>"+total+" PF</strong></p><p>"+restored.join(" · ")+"</p>")
    };
    await npc.run("npc.burst.apply",{native,triggered:!!state.triggered,total:Number.isFinite(state.total)?state.total:null},ports);
  });
}

async function detectRadiantExplosion({document, item} = {}) {
  if (nativeCombat()) return; // the primary GM reacts to committed HP changes
  const feature = document?.documentName === "Item" ? document : item;
  if(!feature?.actor||!npc.runSync("npc.burst.trigger",{hp:Number(feature.actor.system?.attributes?.hp?.value??1),
    hasExplosion:true,native:false,saved:false,dead:false}).explode)return;
  return radiantExplosion(feature);
}

// A manual template can share all the features of the actual summon.
// Only the primary GM may retire the disposable actor created for this cast.
export async function finishSpirit(actor) {
  const explosion=actorItem(actor,NPC_IDS.spiritExplosion);
  if (!explosion || !nativeCombat() || !npcMaintenanceWriter()) return;
  const manager=toolkit().lib?.constants?.summons;
  const record=manager?.getSummonData?.(actor);
  const owner=actor.flags?.[MODULE_ID]?.npcSummonerUuid;
  const summoned=owner && record?.ownerUuid===owner && record.actor===actor &&
    record.source?.startsWith(owner+".Item.") && actor.flags?.[MODULE_ID]?.summonedByKhuzoe?.source===record.source;
  if (!summoned) {
    if (sourceTokenForActor(actor)) await radiantExplosion(explosion);
    return;
  }
  return withDocumentLock({uuid:owner},"mf-spirit",async()=>{
    const lifecycle=()=>npc.runSync("npc.spirit.retire",{
      unchanged:game.actors.get(actor.id)===actor&&manager.getSummonData(actor)?.source===record.source,
      hp:Number(actor.system.attributes.hp.value),dead:!!actor.statuses?.has("dead"),triggered:!!explosion.flags?.[MODULE_ID]?.radiantExplosion?.triggered});
    if (!lifecycle().ready) return;
    const scene=values(game.scenes).find(s=>values(s.tokens).some(t=>t.actorId===actor.id));
    if (!scene || !auraApi({notify:true})) return;
    await radiantExplosion(explosion,scene);
    if(lifecycle().retire)await manager.deleteSummon(record);
  });
}

export async function handleHomebrewNpcActorUpdate(actor, changes) {
  await reconcileImpenetrableEgo(actor);
  if (nativeCombat() && !npcMaintenanceWriter()) return;
  if (!foundry.utils.hasProperty(changes ?? {}, "system.attributes.hp.value")) return;
  const hp = Number(actor.system?.attributes?.hp?.value ?? 0);
  const explosion = actorItem(actor, NPC_IDS.spiritExplosion);
  const outcome=npc.runSync("npc.burst.trigger",{hp,hasExplosion:!!explosion,native:!!nativeCombat(),
    saved:!!explosion?.flags?.[MODULE_ID]?.radiantExplosion,dead:!!actor.statuses?.has?.("dead")});
  if(outcome.explode)return nativeCombat()?finishSpirit(actor):radiantExplosion(explosion);
  if(outcome.reset)await updateDocumentSafely(explosion,{["flags."+MODULE_ID+".radiantExplosion"]:structuredClone(outcome.cleared)});
  if(outcome.dismiss)return dismissNpcSpirit(actor);
}

export async function dismissNpcSpirit(actor) {
  const summonFeature = actorItem(actor, NPC_IDS.nanissSummon);
  const manager = toolkit()?.lib?.constants?.summons;
  if (!summonFeature || !manager) return;
  return withDocumentLock(actor,"mf-spirit",async()=>{
    for (const summon of manager.getSummonsBySource(summonFeature)) await manager.deleteSummon(summon);
  });
}

export const receivesNanissHealing=(actor,target)=>targetInsideAuras(target,{sourceActor:actor});

function preserveExistingNpcItem(item, changes) {
  const sourceCat = structuredClone(changes?.flags?.cat ?? {});
  const current = item?.toObject?.() ?? null;
  if (!current) return;
  changes.name = current.name;
  changes.img = current.img;
  changes.system = structuredClone(current.system);
  changes.effects = structuredClone(current.effects ?? []);
  changes.flags = structuredClone(current.flags ?? {});
  changes.flags.cat = sourceCat;
}

function normalizeNpcActivityData(itemIdentifier, changes) {
  const activities = values(changes?.system?.activities);
  const profile=decide("npc.item",{dance:itemIdentifier===NPC_IDS.nanissDance,melee:itemIdentifier===NPC_IDS.psychicMelee,
    ranged:itemIdentifier===NPC_IDS.psychicRanged,brain:itemIdentifier===NPC_IDS.brainStorm});
  if (profile.activation) {
    for (const activity of activities) {
      activity.activation = {
        ...(activity.activation ?? {}),
        type: profile.activation,
        value: null,
        override: true
      };
    }
  }
  if (profile.attack) {
    const {feet,type,classification}=profile.attack;
    changes.system.range = {...(changes.system.range ?? {}), value: feet, units: "ft"};
    for (const activity of activities) {
      activity.attack ??= {};
      activity.attack.type = {value:type,classification};
      activity.range = {...(activity.range ?? {}), value: String(feet), units: "ft", override: true};
    }
  }
  if (profile.clearExtras) {
    for (const activity of activities) {
      for (const part of values(activity.damage?.parts)) part.bonus = "";
      activity.effects = [];
    }
  }
}

export function prepareHomebrewNpcItemUpdate(item, changes) {
  const updatedIdentifier = slug(changes?.system?.identifier ?? item?.system?.identifier);
  if (!HOME_BREW_NPC_IDENTIFIERS.has(updatedIdentifier)) return;
  if (changes?.flags?.cat?.automation?.source !== MODULE_ID) return;
  preserveExistingNpcItem(item, changes);
  normalizeNpcActivityData(updatedIdentifier, changes);
}

function registerItemMacro(api, identifier, roll = [], extras = {}) {
  return api.registerFnMacro({source: MODULE_ID, rules: RULES, identifier, roll, ...extras});
}

export function registerHomebrewNpcs(api) {
  const aura=encounters.runSync("aura.reinvigorate");
  const macros = [
    registerItemMacro(api, NPC_IDS.nanissAura, [{pass: "itemRollFinished", macro: refreshAuraFeature, priority: 50}]),
    registerItemMacro(api, NPC_IDS.nanissSummon, [
      {pass: "itemPreItemRoll", macro: prepareFeySpiritSummon, priority: 10},
      {pass: "itemRollFinished", macro: summonFeySpirit, priority: 50}
    ]),
    registerItemMacro(api, NPC_IDS.nanissDance, [
      {pass: "sceneOptionalBonusAttack", macro: provideEncouragingDanceBonus, priority: 50, canOverlap: true}
    ], {
      save: [{pass: "sceneOptionalBonus", macro: provideEncouragingDanceBonus, priority: 50, canOverlap: true}],
      check: [{pass: "sceneOptionalBonus", macro: provideEncouragingDanceBonus, priority: 50, canOverlap: true}],
      skill: [{pass: "sceneOptionalBonus", macro: provideEncouragingDanceBonus, priority: 50, canOverlap: true}]
    }),
    registerItemMacro(api, NPC_IDS.nanissMultiattack, [{pass: "itemRollFinished", macro: executeNpcMultiattack, priority: 50}]),
    registerItemMacro(api, NPC_IDS.purifyingStrike, [{pass: "itemRollFinished", macro: handlePurifyingStrike, priority: 80}]),
    registerItemMacro(api, NPC_IDS.spiritAura, [{pass: "itemRollFinished", macro: refreshAuraFeature, priority: 50}]),
    registerItemMacro(api, NPC_IDS.spiritExplosion, [{pass: "targetDamageComplete", macro: detectRadiantExplosion, priority: 200}]),
    registerItemMacro(api, NPC_IDS.spiritProtector, [], {aura: [{
      pass: "update", priority: 50, distance: aura.area.distance, dispositions: [aura.targets.relation],
      macro: ({document}) => document ? ({effectData: {
        name: "Protettore Spirituale", img: document.img, type: "base", showIcon: 0,
        system: {changes: []},
        flags: {cat: {macros: {roll: [macroReference("khuzoe-spiritual-protector-target")]}},
          [MODULE_ID]: {protectorItemUuid: document.uuid}}
      }}) : undefined
    }]}),
    registerItemMacro(api, "khuzoe-spiritual-protector-target", [{
      pass: "targetDamageFlatReductions", priority: 250,
      macro: async context => {
        const uuid = context.document?.flags?.[MODULE_ID]?.protectorItemUuid;
        if (!uuid) return;
        const feature = await fromUuid(uuid);
        if (feature) await useSpiritualProtector({...context, document: feature, targetToken: context.targetToken ?? context.sourceToken});
      }
    }]),
    registerItemMacro(api, NPC_IDS.spiritMultiattack, [{pass: "itemRollFinished", macro: executeNpcMultiattack, priority: 50}]),
    registerItemMacro(api, NPC_IDS.energeticStrike, [{pass: "itemRollFinished", macro: handleEnergeticStrike, priority: 80}]),
    registerItemMacro(api, NPC_IDS.elathelMultiattack, [{pass: "itemRollFinished", macro: executeNpcMultiattack, priority: 50}]),
    registerItemMacro(api, NPC_IDS.psychicMelee, [{pass: "itemRollFinished", macro: handlePsychicStrike, priority: 80}]),
    registerItemMacro(api, NPC_IDS.psychicRanged, [{pass: "itemRollFinished", macro: handlePsychicStrike, priority: 80}]),
    registerItemMacro(api, NPC_IDS.brainStorm, [{pass: "itemRollFinished", macro: finishBrainStorm, priority: 80}]),
    registerItemMacro(api, NPC_IDS.impenetrableEgo, [], {
      save: [
        {pass: "actorBonus", macro: impenetrableEgoSaveBonus, priority: 50},
        {pass: "actorSituational", macro: impenetrableEgoAdvantage, priority: 50}
      ]
    }),
    registerItemMacro(api, NPC_IDS.appeal, [
      {pass: "sceneAttackRollConfig", macro: appealToFervent, priority: 10, canOverlap: true}
    ]),
    api.registerFnMacro({
      source: MODULE_ID,
      rules: RULES,
      identifier: EFFECT_IDS.brainPoison,
      combat: [{pass: "actorTurnEnd", macro: repeatBrainStormSave, priority: 50}]
    })
  ];
  return {macros, automations: HOME_BREW_NPC_AUTOMATIONS.map(data => api.registerAutomation(data))};
}
