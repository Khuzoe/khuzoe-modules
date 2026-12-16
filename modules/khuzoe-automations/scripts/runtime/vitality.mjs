import {primary,scope,values} from "./provider.mjs";
import {serialize} from "./combat-core.mjs";

const pending = new WeakMap();
const report = error => console.warn("Khuzoe | Risoluzione dei danni", error);

export async function maintainFocus(actor, config, effects, source) {
  const active = () => effects.filter(e => actor.concentration?.effects?.has(e));
  if (!active().length) return;
  let roll;
  if (actor.system.attributes.hp.value > 0) {
    const data = source ? {"flags.khuzoe-hud.concentrationSource":source} : {};
    const rolls = await actor.rollConcentration({target:config.dc ?? 10,legacy:false,
      ...(config.ability ? {ability:config.ability} : {})}, {configure:false}, {create:true,data});
    roll = rolls?.[0] ?? rolls;
    if (!Number.isFinite(roll?.total)) throw Error("Tiro di concentrazione non disponibile");
    if (roll.total >= (config.dc ?? 10)) return roll;
  }
  // Another spell may already have replaced this one during the roll.
  for (const effect of active()) await actor.endConcentration(effect);
  return roll;
}

export async function updateDefeat(actor) {
  if (actor.type !== "npc" || actor.isPolymorphed || actor.pack || !actor.isOwner) return;
  const hp = actor.system?.attributes?.hp;
  if (!(hp?.max > 0) || !Number.isFinite(hp.value)) return;
  const auto = values(actor.effects).find(e => e.flags?.[scope]?.defeatAtZero && e.statuses?.has("dead"));
  if (hp.value > 0) {
    if (auto) await auto.delete();
    return;
  }
  if (auto || actor.statuses?.has("dead") || values(actor.effects).some(e=>e.statuses?.has("dead"))) return;
  const effect = await CONFIG.ActiveEffect.documentClass.fromStatusEffect("dead", {parent:actor});
  const data = effect.toObject();
  data.flags ??= {};
  (data.flags.core ??= {}).overlay = true;
  (data.flags[scope] ??= {}).defeatAtZero = true;
  if (actor.system.attributes.hp.value <= 0 && !actor.statuses?.has("dead"))
    await actor.createEmbeddedDocuments("ActiveEffect", [data], {keepId:true});
}

export function installVitality() {
  const sources = new WeakMap();
  Hooks.on("updateActor", (a, change, options, userId) => {
    if (options?.khuzoeConcentrationSource && userId === game.user.id) sources.set(change, options.khuzoeConcentrationSource);
    if (a.type !== "npc" || !primary() || a.isPolymorphed) return;
    if (change.system?.attributes?.hp?.value == null && change["system.attributes.hp.value"] == null) return;
    void serialize("defeat:"+a.uuid, () => updateDefeat(a)).catch(report);
  });
  // System 5.3 dispatches damageActor synchronously after challengeConcentration
  // on the initiating client. Match that pair only, leaving manual requests alone.
  Hooks.on("dnd5e.damageActor", (actor, loss, changes, userId) => {
    const call = pending.get(actor);
    if (userId !== game.user.id || !call || !(loss.total < 0)) return;
    call.damage = true;
    call.source = sources.get(changes);
    pending.delete(actor);
  });
  libWrapper.register(scope, "CONFIG.Actor.documentClass.prototype.challengeConcentration", function(wrapped,config={},...args) {
    const effects = values(this.concentration?.effects);
    if (!effects.length || !this.isOwner) return wrapped(config,...args);
    const call = {};
    pending.set(this,call);
    return Promise.resolve().then(async () => {
      if (pending.get(this) === call) pending.delete(this);
      if (!call.damage) return wrapped(config,...args);
      try {
        await serialize("concentration:"+this.uuid, () => maintainFocus(this,config,effects,call.source));
      } catch (error) {
        report(error);
        if (error.message === "Tiro di concentrazione non disponibile") return wrapped(config,...args);
      }
      return null;
    });
  }, "MIXED");
}
