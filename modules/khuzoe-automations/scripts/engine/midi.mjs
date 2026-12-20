import {plans as resourcePlans} from "../blocks/resources.mjs";
import {combat as combatService} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {advise} from "./targets.mjs";
import {effectiveMaximum} from "../automation-runtime.mjs";
import {damageTarget, whenDamageApplied} from "../damage-adjustment.mjs";
import {chooseDamageType, replaceWorkflowActivity} from "../expanded-spells-2014.mjs";
import {slideTokenFeet} from "../movement-compat.mjs";

const values = data => Array.from(data?.contents ?? data?.values?.() ?? Object.values(data ?? {}));
const tokenDoc = token => token?.document ?? token;
function tokens(workflow, group) {
  return values(workflow[group]).map(tokenDoc).filter(t => t?.actor);
}

export const targets = {
  cast: () => [null],
  targets: ({workflow}) => tokens(workflow, "targets"),
  failedSaves: ({workflow}) => tokens(workflow, "failedSaves"),
  hitTargets: ({workflow}) => tokens(workflow, "hitTargets"),
  distinctActors: ({workflow}) => [...new Map(tokens(workflow, "targets").map(t => [t.actor.uuid ?? t.actor, t])).values()],
  damageEntries: ({workflow}) => values(workflow.damageList).map(entry => ({entry, token: damageTarget(workflow, entry)}))
};

export const conditions = {
  anyWounded: context => targets.targets(context).some(token => {
    const hp = token.actor.system?.attributes?.hp;
    return hp && Number(hp.value ?? 0) < effectiveMaximum(hp);
  }),
  allSaved: context => targets.failedSaves(context).length === 0,
  lethalToCharacter: ({target: {token, entry}}) => token?.actor?.type === "character"
    && entry?.isHit !== false && entry?.wasHit !== false && Number(entry?.newHP ?? 1) <= 0
};

const applyCondition = (actor, status) => toolkit().utils.actorUtils.applyConditions(actor, [status]);
const statusOptions = {fields: ["status"], validate: ({status}) => {
  if (!["dead", "prone"].includes(status)) throw Error("Condizione non supportata");
}};

export const midiActions = {
  spendReaction: {targets: ["failedSaves", "hitTargets"], run: ({target}) => combatService()?.setReactionUsed?.(target.actor)},
  condition: {...statusOptions, targets: ["targets", "hitTargets", "failedSaves"], run: ({target}, {status}) => applyCondition(target.actor, status)},
  confirmedCondition: {...statusOptions, targets: ["damageEntries"], run: ({workflow, target: {entry, token}}, {status}) =>
    whenDamageApplied(workflow, token, "Disintegrate", async () => {
      if (entry.oldHP <= 0 || token.actor.system?.attributes?.hp?.value !== 0) return;
      await applyCondition(token.actor, status);
    }, entry)
  },
  adviseTargets: {
    fields: ["maximum"],
    validate: ({maximum}) => { if (!Number.isSafeInteger(maximum) || maximum <= 0) throw Error("Numero di bersagli non valido"); },
    run: (context, {maximum}) => advise(context.workflow, context.workflow.targets?.size ?? targets.targets(context).length, maximum)
  },
  changeDamageDie: {
    fields: ["faces"],
    validate: ({faces}) => { if (![4, 6, 8, 10, 12, 20].includes(faces)) throw Error("Dado non valido"); },
    run: ({workflow}, {faces}) => replaceWorkflowActivity(workflow, activity => {
      const part = activity.damage?.parts?.[0];
      if (!part) return;
      part.custom = {enabled: false, formula: ""};
      part.denomination = faces;
    })
  },
  chooseBonusDamage: {
    fields: ["formula", "types"],
    validate: ({formula, types}) => {
      if (!/^[1-9]\d?d(?:4|6|8|10|12|20)$/.test(formula) || !Array.isArray(types) || !types.length
        || !types.every(type => typeof type === "string" && /^[a-z]+$/.test(type))) throw Error("Danno aggiuntivo non valido");
    },
    async run({workflow, item, stopped}, {formula, types}) {
      return resourcePlans.run("resource.element",{types,formula},{
        "choice.pick":({options})=>chooseDamageType(item,options),
        "damage.addDice":({formula,type})=>{if(!stopped())return toolkit().utils.workflowUtils.bonusDamage(workflow,formula,{damageType:type});}
      });
    }
  },
  push: {
    targets: ["hitTargets", "failedSaves"], fields: ["feet"],
    validate: ({feet}) => { if (!Number.isFinite(feet) || feet <= 0) throw Error("Distanza non valida"); },
    run({workflow, target, item}, {feet}) {
      const sourceToken = tokenDoc(workflow.token ?? toolkit().utils.actorUtils.getFirstToken(workflow.actor));
      if (sourceToken) return slideTokenFeet(target, {sourceToken, item: item ?? workflow.item, distance: feet});
    }
  }
};
