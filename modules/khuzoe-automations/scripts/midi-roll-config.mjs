const MODULE = "khuzoe-automations";
const SUPPORTED_FACES = new Set([4, 6, 8, 10, 12, 20]);
const policies = new WeakMap();
let installed = false;

export function validateMidiRollConfig(config, activities) {
  const object = value => value && typeof value === "object" && !Array.isArray(value);
  if (!object(config) || (config.version !== undefined && config.version !== 1)
    || Object.keys(config).some(key => !["version", "activities"].includes(key))
    || !object(config.activities) || Object.keys(config.activities).length > 32) throw new Error("Configurazione tiri non valida.");
  for (const [id, rule] of Object.entries(config.activities)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ["__proto__", "constructor", "prototype"].includes(id)
      || (activities && !Object.hasOwn(activities, id)) || !object(rule)
      || Object.keys(rule).some(key => !["enabled", "attackMaxChance", "damageMaxChance"].includes(key))
      || (rule.enabled !== undefined && typeof rule.enabled !== "boolean")) throw new Error("Attività o configurazione tiri non valida.");
    for (const field of ["attackMaxChance", "damageMaxChance"]) {
      const value = rule[field];
      if (value !== undefined && value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100)) {
        throw new Error("Le probabilità devono essere comprese tra 0 e 100.");
      }
    }
    if (activities && rule.attackMaxChance != null && activities[id].type !== "attack") throw new Error("La probabilità del d20 richiede un'attività di attacco.");
    if (activities && rule.damageMaxChance != null && !["attack", "save", "damage"].includes(activities[id].type)) throw new Error("La probabilità dei danni richiede un'attività con danni.");
  }
  return config;
}

/** One uniform draw, before keep/drop, rerolls, critical detection and animation. */
export function midiFace(faces, percentage, uniform) {
  const p = percentage / 100;
  if (uniform < p || p === 1) return faces;
  return Math.min(faces - 1, 1 + Math.floor((uniform - p) / (1 - p) * (faces - 1)));
}

function incomingLowChance(config, message, kind) {
  // Midi can split a selection into one workflow per target. Without Midi,
  // D&D5e stores the original selection as Actor UUIDs on the roll message.
  const workflow = config.workflow;
  let targets = workflow?.targets ?? message?.data?.flags?.dnd5e?.targets ?? globalThis.game?.user?.targets ?? [];
  if (kind === "damage" && config.subject.type === "attack" && (workflow?.hitTargets?.size || workflow?.hitTargetsEC?.size)) {
    targets = [...(workflow.hitTargets ?? []), ...(workflow.hitTargetsEC ?? [])];
  } else if (!workflow?.targets?.size && config.subject.target?.affects?.type === "self" && !config.subject.target?.template?.type) {
    // Native D&D5e message targets describe the user's selection, even for a self activity.
    targets = [{actor: config.subject.actor ?? config.subject.item.actor ?? workflow?.actor}];
  }
  const field = kind === "attack" ? "incomingAttackLowChance" : "incomingDamageLowChance";
  let sharedChance;
  for (const target of targets) {
    const actor = target?.actor ?? (target?.uuid && globalThis.fromUuidSync?.(target.uuid, {strict: false}));
    const chance = (actor?._source?.flags ?? actor?.flags)?.[MODULE]?.midiRollConfig?.[field];
    if (!Number.isFinite(chance) || chance < 0 || chance > 100) return;
    if (sharedChance !== undefined && sharedChance !== chance) return;
    sharedChance = chance;
  }
  return sharedChance;
}

function incomingFace(faces, lowFaces, lowChance, maxChance, uniform) {
  const low = lowChance / 100;
  if (uniform < low || low === 1) return Math.min(lowFaces, 1 + Math.floor(uniform / low * lowFaces));
  const upperFaces = faces - lowFaces;
  if (maxChance == null || upperFaces === 1) {
    return Math.min(faces, lowFaces + 1 + Math.floor((uniform - low) / (1 - low) * upperFaces));
  }
  const maximum = Math.min(maxChance / 100, 1 - low);
  if (maximum > 0 && uniform >= 1 - maximum) return faces;
  return Math.min(faces - 1, lowFaces + 1 + Math.floor((uniform - low) / (1 - maximum - low) * (upperFaces - 1)));
}

export function configureMidiRolls(rolls, config, kind, message) {
  const activity = config?.subject;
  if (!activity?.item || !activity.id) return;
  // Read only the stored Item configuration, not derived Active Effect overrides.
  const settings = (activity.item._source?.flags ?? activity.item.flags)?.[MODULE]?.midiRollConfig;
  if (kind === "attack" && activity.type !== "attack") return;
  if (kind === "damage" && !["attack", "save", "damage"].includes(activity.type)) return;
  let rule;
  if (settings) {
    try { rule = validateMidiRollConfig(settings).activities[activity.id]; } catch { /* Ignore malformed item settings. */ }
  }
  const chance = rule?.enabled === true ? rule[kind === "attack" ? "attackMaxChance" : "damageMaxChance"] : undefined;
  const lowChance = incomingLowChance(config, message, kind);
  for (const roll of kind === "attack" ? rolls.slice(0, 1) : rolls) {
    if (!roll || roll._evaluated) continue;
    const healing = kind === "damage" && Object.hasOwn(globalThis.CONFIG?.DND5E?.healingTypes ?? {}, roll.options?.type);
    const incoming = healing ? undefined : lowChance;
    if (chance != null || incoming != null) policies.set(roll, {kind, chance, lowChance: incoming});
  }
}

export function midiMapRandomFace(wrapped, uniform) {
  const root = this._root;
  const policy = root && policies.get(root);
  if (!policy || !Number.isInteger(this.faces) || this.faces < 2) return wrapped(uniform);
  if (policy.kind === "attack" && (this.faces !== 20 || root.dice.find(die => die.faces === 20) !== this)) return wrapped(uniform);
  const maxChance = SUPPORTED_FACES.has(this.faces) ? policy.chance : undefined;
  if (policy.lowChance != null) {
    const lowFaces = policy.kind === "attack" ? 7 : Math.floor(this.faces / 2);
    return incomingFace(this.faces, lowFaces, policy.lowChance, maxChance, uniform);
  }
  return maxChance == null ? wrapped(uniform) : midiFace(this.faces, maxChance, uniform);
}

export function midiClone(wrapped, ...args) {
  const clone = wrapped(...args);
  const policy = policies.get(this);
  if (policy) policies.set(clone, policy);
  return clone;
}

export function registerMidiRollConfig() {
  if (installed || !globalThis.libWrapper) return;
  // WeakMaps keep configuration out of serialized Rolls and chat messages.
  libWrapper.register(MODULE, "foundry.dice.terms.Die.prototype.mapRandomFace", midiMapRandomFace, "MIXED");
  libWrapper.register(MODULE, "foundry.dice.Roll.prototype.clone", midiClone, "WRAPPER");
  Hooks.on("dnd5e.postAttackRollConfiguration", (rolls, config, dialog, message) => { configureMidiRolls(rolls, config, "attack", message); });
  Hooks.on("dnd5e.postDamageRollConfiguration", (rolls, config, dialog, message) => { configureMidiRolls(rolls, config, "damage", message); });
  const module = game.modules.get(MODULE);
  module.api ??= {};
  module.api.midiRollConfig = {version: 1, validate: validateMidiRollConfig};
  installed = true;
}
