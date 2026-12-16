import {khuzoeLog} from "../diagnostics.mjs";
// Game limits are hints. A cancelled action, failed save or missing permission
// is still authoritative. Never discard a selected recipient to meet a rule.
import {executionId, trace} from "../automation-runtime.mjs";

const seen = new WeakMap();
let showHints = false;
export function registerHints(scope) {
  const change = value => {showHints = value === true;};
  game.settings.register(scope, "targetHints", {
    name:"Suggerimenti sui bersagli", scope:"client", config:false, type:Boolean, default:false,
    hint:"Registra nella console il numero consigliato. Il lancio prosegue su tutti i bersagli.",
    onChange:change
  });
  change(game.settings.get(scope,"targetHints"));
}

export function advise(workflow, count, maximum) {
  if (!workflow || !Number.isSafeInteger(maximum) || maximum < 1 || count <= maximum || seen.has(workflow)) return;
  seen.set(workflow, true);
  trace(executionId(workflow), "Bersagli", "selezione mantenuta", {target:count, maximum});
  if (showHints) khuzoeLog.info(`Selezionati ${count} bersagli, consigliati ${maximum}. Lancio confermato.`);
}

// Only for independent, already isolated writes. Avoid flooding a remote GM
// with simultaneous socket requests when a whole scene is selected.
export async function independent(list, run) {
  let index = 0;
  async function next() {
    while (index < list.length) {
      const current = index++;
      await run(list[current], current);
    }
  }
  await Promise.all(Array.from({length:Math.min(6,list.length)}, next));
}
