import {scope} from "./provider.mjs";

// Only an active Khuzoe workflow may append to its own public usage card.
// D&D5e still builds, prompts, evaluates and consumes the original rolls.
// Keep the HP ledger on its existing GM + author document.
const active = new Map();
const publicData = data => !!data && !data.blind && !data.whisper?.length;
const publicMode = mode => mode === "public" || mode === "publicroll";
const current = (card,kind) => card?.flags?.[scope]?.compact?.[kind];
const busy = new Set();

export function registerCompactChat() {
  game.settings.register(scope, "compactAttacks", {
    name: game.i18n.lang === "it" ? "Raggruppa i tiri degli attacchi pubblici" : "Combine public attack rolls",
    hint: game.i18n.lang === "it"
      ? "Aggiunge attacco e danni alla carta dell’azione. I PF restano in una ricevuta privata. Vale per le nuove azioni."
      : "Append attack and damage to the action card. HP stays in a private receipt. Applies to new actions.",
    scope:"world", config:true, type:Boolean, default:true
  });
}

export async function rollForChat(workflow, method, run) {
  const id = workflow.itemCardId;
  const kind = method === "rollAttack" ? "attack" : "damage";
  if (!id || workflow.activity.type !== "attack" || active.has(id) ||
      (kind === "attack" ? workflow.phase !== "attacking" : workflow.phase !== "rolling") ||
      !game.modules.get("khuzoe-hud")?.active || !game.settings.get(scope, "compactAttacks")) return run();
  let supported = false;
  Hooks.callAll(scope + ".compactChat", version => { if (version === 1) supported = true; });
  if (!supported) return run();
  active.set(id, {workflow,kind});
  try { return await run(); }
  finally { active.delete(id); }
}

function eligible(rolls, config, message) {
  if (!active.size || !rolls?.length || config.evaluate === false || message?.create === false ||
      !message?.data || config.subject?.type !== "attack") return;
  const data = foundry.utils.expandObject(message.data);
  const id = data.flags?.[scope]?.actionOrigin;
  const task = active.get(id);
  if (!task || busy.has(id) || id !== data.flags.dnd5e?.originatingMessage) return;
  const {workflow:w,kind} = task;
  const clicked = config.event?.target?.closest?.("[data-message-id]")?.dataset.messageId;
  if (clicked && clicked !== id || w.done || w.aborted || w.itemCardId !== id ||
      config.subject.id !== w.activity.id || config.subject.item?.id !== w.item.id ||
      data.flags.dnd5e.roll?.type !== kind || w.token?.document?.hidden) return;
  const card = game.messages.get(id);
  if (!card?.isAuthor || !card.isContentVisible || !card.visible || card.type !== "usage" ||
      card.flags?.dnd5e?.activity?.type !== "attack" || card.flags.dnd5e.activity.id !== w.activity.id ||
      card.flags.dnd5e.item?.id !== w.item.id || !card.content?.includes("activation-card") ||
      !publicData(card) || !publicData(data) || current(card,kind) ||
      card.flags?.["khuzoe-hud"]?.reducedId || card.flags?.["midi-qol"] ||
      card.canUserModify?.(game.user,"update") === false) return;
  // Respect the final visibility selected in the dialog, including overrides
  // on individual rolls. A private result must never reach the public card.
  const mode = message.rollMode ?? rolls[0]?.options?.rollMode ?? CONFIG.Dice.BasicRoll.getMessageMode();
  if (!publicMode(mode) || message.messageMode && !publicMode(message.messageMode) ||
      data.flags?.["dice-so-nice"] || data.flags?.core?.RollTable || data.content ||
      rolls.some(r => !r?._evaluated || !Number.isFinite(r.total) ||
        r.options?.rollMode && !publicMode(r.options.rollMode))) return;
  if (kind === "attack") {
    // Ammo and mastery can need their own registry entry or item snapshot.
    if (rolls.length !== 1 || card.rolls.length || w.attackRollCount ||
        !(rolls[0] instanceof CONFIG.Dice.D20Roll) || rolls[0].options.ammunition ||
        rolls[0].options.mastery || rolls[0].options.attackMode?.startsWith("thrown")) return;
  } else if (current(card,"attack") !== w.id || card.rolls.length !== 1 ||
      !rolls.every(r => r instanceof CONFIG.Dice.DamageRoll)) return;
  return {card,kind,w};
}

function publicRoll(roll) {
  const data = roll.toJSON();
  // Never publish the computed AC/DC, target objects or private HP data.
  const options = {};
  for (const key of ["rollType","type","properties","critical","criticalSuccess","criticalFailure",
    "isCritical","advantageMode","attackMode","elvenAccuracy","halflingLucky","reliableTalent"]) {
    const value = data.options?.[key];
    if (["number","boolean","string"].includes(typeof value)) options[key] = value;
    else if (key === "properties" && Array.isArray(value)) options[key] = value.filter(x => typeof x === "string");
  }
  return JSON.stringify({...data,options});
}

// Foundry applies rollMode after preparing the document. Whisper recipients
// alone are cleared by a public default. Use the source audience both before
// the dialog and at post time, even when cards cannot be compacted.
export function inheritAudience(source, message) {
  if (!source?.blind && !source?.whisper?.length) return;
  const mode = message.rollMode;
  const self = !source.blind && (mode === "self" || mode === "selfroll");
  const blind = source.blind || mode === "blind" || mode === "blindroll";
  message.rollMode = blind ? "blind" : self ? "self" : "gm";
  message.data ??= {};
  message.data.blind = blind;
  message.data.whisper = self ? [game.user.id] : [...(source.whisper ?? [])];
}

function protectRoll(config, message) {
  if (!message || config?.subject?.type !== "attack") return;
  const data = message.data;
  const id = data?.["flags."+scope+".actionOrigin"] ?? data?.flags?.[scope]?.actionOrigin ??
    config.event?.target?.closest?.("[data-message-id]")?.dataset?.messageId;
  if (!id) return;
  const source = game.messages.get(id);
  const flags = source?.flags?.dnd5e;
  if (source?.type === "usage" && flags?.activity?.id === config.subject.id &&
      flags?.item?.id === config.subject.item?.id) inheritAudience(source, message);
}

// Intercept only the final post stage, after optional modifiers. Fall back to
// the system's native post using these very rolls. Never execute the action twice.
export async function postToCard(wrapped, rolls, config, ...args) {
  protectRoll(config, args[0]);
  let target;
  try { target = eligible(rolls,config,args[0]); }
  catch (error) { console.warn("Khuzoe | Chat standard",error); }
  if (!target) return wrapped(rolls,config,...args);
  const {card,kind,w} = target;
  const id = card.id;
  busy.add(id);
  let committed = false;
  try {
    const previous = card.toObject().rolls;
    const updated = await card.update({
      rolls: [...previous, ...rolls.map(publicRoll)],
      ["flags."+scope+".compact."+kind]: w.id
    });
    committed = current(updated,kind) === w.id;
  } catch (error) {
    console.warn("Khuzoe | Aggiornamento carta",error);
  } finally { busy.delete(id); }
  if (!committed && current(game.messages.get(id),kind) !== w.id) return wrapped(rolls,config,...args);
  args[0].document = card;
  for (const roll of rolls) roll.parent = card;
  return card;
}
