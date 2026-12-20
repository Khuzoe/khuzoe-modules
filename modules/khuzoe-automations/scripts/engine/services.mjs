import {plans as resourcePlans} from "../blocks/resources.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {advise, independent} from "./targets.mjs";
import {CANCEL, REJECTED} from "./core.mjs";
import {midiActions, targets, conditions} from "./midi.mjs";
import {daeActions} from "./dae.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {reserveResources, refundResources, commitResources} from "../resource-transactions.mjs";
import {prepareLayOnHands, takeLayOnHandsChoice, resolveLayOnHandsChoice} from "../paladin.mjs";
import {applyOrUpgradeAid} from "../spells-2014.mjs";
import {grantStrikeHP} from "../homebrew-npcs.mjs";
import {whenDamageApplied} from "../damage-adjustment.mjs";
import {trace} from "../automation-runtime.mjs";

// Reserve only after dialogs and revalidation. A failed commit is ambiguous:
// never re-run the action or credit a second refund after it has succeeded.
async function selectedUses({workflow, item, target, stopped, key, partial}, run) {
  const receipt = await reserveResources(item.actor, {item, amount: target.amount, workflow});
  if (!receipt) {
    partial();
    trace(key, "Motore · usi", "spesa rifiutata");
    return;
  }
  let applied = false;
  try {
    if (!stopped()) applied = await run() === true;
  } finally {
    if (applied) await commitResources(receipt);
    else { partial(); await refundResources(receipt); }
  }
}

const actions = {
  ...midiActions,
  ...daeActions,
  chooseLayOnHands: {
    async run({workflow, item}) {
      if (await prepareLayOnHands({workflow, item})) return CANCEL;
    }
  },
  healOrCleanse: {
    targets: ["chosen"], payable: true,
    run: ({item, target}) => resolveLayOnHandsChoice(item, target)
  },
  raiseMaximum: {
    targets: ["distinctActors"],
    fields: ["baseLevel", "base", "perLevel", "seconds"],
    validate: ({baseLevel, base, perLevel, seconds}) => {
      if (![baseLevel, base, perLevel, seconds].every(x => Number.isSafeInteger(x) && x > 0)) throw Error("Bonus PF non valido");
    },
    async run({workflow, item, target, key, index, stopped}, {baseLevel, base, perLevel, seconds}) {
      const level = Number(workflow.castData?.castLevel ?? workflow.workflowOptions?.castData?.castLevel ?? item.system?.level);
      const amount = resourcePlans.runSync("resource.scale",{level:Number.isFinite(level)?level:baseLevel,base,baseLevel,perLevel});
      const actor = target.actor;
      const applied = await withDocumentLock(actor, "aid", () =>
        stopped() || applyOrUpgradeAid(actor, item, amount, key, index, seconds));
      if (!applied) return REJECTED;
    }
  },
  temporaryFromDamage: {
    targets: ["hitTargets"],
    run: ({workflow, item, target}) => whenDamageApplied(workflow, target, "Colpo Energico",
      applied => grantStrikeHP(applied, target, item))
  }
};

export const services = {
  actions, conditions, advise, independent, costs: {selectedUses},
  targets: {...targets, chosen: ({workflow, item}) => {
    const choice = takeLayOnHandsChoice(workflow, item);
    return choice ? [choice].flat() : [];
  }},
  failure({item, index, key}, error) {
    trace(key, "Motore", "bersaglio non aggiornato", {target: index});
    if (error) console.warn("Khuzoe | Applicazione parziale", error);
    khuzoeLog.warn(`${item.name} · Verifica PF ed effetto sul bersaglio ${index}.`);
  }
};
