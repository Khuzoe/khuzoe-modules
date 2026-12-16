import {khuzoeLog} from "../diagnostics.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {createEffect, removeConcentrationIfNoFailedSave} from "../expanded-spells-2014.mjs";
import {distanceInScene} from "../movement-compat.mjs";

const paths = Object.freeze({
  wisdomSaveAdvantage: "flags.midi-qol.advantage.ability.save.wis",
  deathSaveAdvantage: "flags.midi-qol.advantage.deathSave",
  immunity: "system.traits.di.value",
  conditionImmunity: "system.traits.ci.value",
  opacity: "ATL.alpha",
  dimLight: "ATL.light.dim",
  flightSpeed: "system.attributes.movement.fly"
});

const bindings = {
  $caster: ({workflow}) => workflow.actor?.uuid,
  $abilityModifier: ({workflow}) => Number(workflow.activity?.abilityMod ?? workflow.actor?.system?.attributes?.spell?.mod ?? 0),
  $undead: ({target}) => String(toolkit().utils.actorUtils.typeOrRace(target.actor) ?? "").toLowerCase() === "undead"
};

function validate({kind, seconds, changes, state = {}, concentration, expires}) {
  if (!kind || typeof kind !== "string" || !Number.isSafeInteger(seconds) || seconds <= 0
    || (concentration !== undefined && typeof concentration !== "boolean")
    || (expires !== undefined && expires !== "turnStartSource")
    || !Array.isArray(changes) || !changes.length) throw Error("Durata o effetto DAE non valido");
  for (const change of changes) {
    const {field, value, type = "add", feet} = change;
    if (!Object.hasOwn(paths, field) || !["add", "override", "upgrade"].includes(type)
      || Object.keys(change).some(k => !["field", "value", "type", "feet"].includes(k))
      || (feet === undefined ? typeof value !== "string" : !Number.isFinite(feet) || feet <= 0 || value !== undefined)) {
      throw Error("Modifica DAE non supportata · " + field);
    }
  }
  for (const [key, value] of Object.entries(state)) {
    if (!["amount", "speed", "casterUuid", "undead"].includes(key)
      || !(Number.isFinite(value) || Object.hasOwn(bindings, value))) throw Error("Stato effetto non valido · " + key);
  }
}

// Reuse the same CAT handler, DAE flags and dependencies as pre-engine effects.
// Already active documents therefore retain their turn and deletion callbacks.
async function apply(context, {kind, seconds, changes, state = {}, expires, concentration}) {
  const {item, target, rule} = context;
  const properties = Object.fromEntries(Object.entries(state).map(([key, value]) =>
    [key, Object.hasOwn(bindings, value) ? bindings[value](context) : value]));
  const effectChanges = changes.map(({field, type = "add", value, feet}) => ({
    key: paths[field], type, priority: 20, value: feet == null ? value : String(distanceInScene(feet, target))
  }));
  const created = await createEffect(target.actor, item, {
    identifier: rule.identifier, state: {kind, ...properties}, effectChanges, seconds,
    concentrationItem: concentration ? item : undefined, specialDuration: expires ? [expires] : []
  });
  if (!created.length) {
    context.partial();
    khuzoeLog.warn(`${item.name} · Effetto assente sul bersaglio ${context.index}.`);
  }
}

export const daeActions = {
  effect: {targets: ["targets", "hitTargets", "failedSaves"], fields: ["kind", "seconds", "changes", "state", "concentration", "expires"], validate, run: apply},
  endConcentration: {run: ({workflow, item}) => removeConcentrationIfNoFailedSave(workflow, item)}
};
