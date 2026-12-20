import {plans as events} from "./blocks/spells.mjs";
import {plans as legacy} from "./blocks/legacy-spells.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {runSyntheticActivityData} from "./activity-compat.mjs";
import {sceneCreatureChoices} from "./movement-compat.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";

const MODULE = "khuzoe-automations";
const values = collection => Array.from(collection?.values?.() ?? collection ?? []);
const doc = token => token?.document ?? token;
const active = effect => !effect.disabled && !effect.isSuppressed && effect.active !== false;
const state = effect => effect.flags?.[MODULE]?.expandedSpell ?? (effect.flags?.cat?.identifier === "khuzoe-death-ward" ? {identifier: "death-ward"} : {});
const hasSpell = (actor, identifiers) => values(actor?.effects).some(effect => active(effect) && identifiers.includes(state(effect).identifier));
const outlined = actor => hasSpell(actor, ["faerie-fire", "branding-smite"]);

/** Remove only the named source; retain Bless, prone, flanking and player choices. */
export function removeRollModifierSources(tracker, type, sources) {
  const sourceSet=type==="ADV"?tracker?.advantage:tracker?.disadvantage;
  if(sourceSet instanceof Set){for(const id of sources)sourceSet.delete(id);return;}
  if (!tracker?.toJSON || !tracker.restore) return;
  const data = structuredClone(tracker.toJSON());
  const entries = data.attribution?.[type] ?? {};
  const removed = sources.filter(source => Object.hasOwn(entries, source));
  if (!removed.length) return;
  for (const source of removed) delete entries[source];
  const key = type === "ADV" ? "advantage" : "disadvantage";
  data[key].active = Boolean(Object.keys(entries).length || data[key].override);
  for (const field of ["legacyAttribution", "advReminderAttribution"]) {
    data[field] = (data[field] ?? []).filter(entry => !removed.some(source => entry === `${type}:${source}`));
  }
  tracker.restore(data);
}

function seesOutline(observer, target) {
  if (!observer?.actor || observer.actor.statuses?.has?.("blinded")) return false;
  const object = observer.object ?? observer;
  const targetObject = target?.object ?? target;
  if (!object.checkCollision || !targetObject.center) return false;
  return !object.checkCollision(targetObject.center, {type: "sight", mode: "any"});
}

function penetratesMoil(observer, target) {
  const sense = Number(observer?.actor?.system?.attributes?.senses?.ranges?.blindsight ?? 0);
  return sense > 0 && tokenDistanceFeet(observer, target) <= sense;
}

export async function applySpellSightRules(workflow) {
  const source = doc(workflow?.token), target = doc(values(workflow?.targets)[0]);
  if (!source || !target) return;
  const tracker = workflow.attackRollModifierTracker;
  const ports={
    "roll.remove":({type,sources})=>removeRollModifierSources(tracker,type,sources),
    "roll.advantage":({source=MODULE,label})=>{tracker?.advantage?.add(source,label);},
    "roll.disadvantage":({source,label})=>{tracker?.disadvantage?.add(source,label);},
    "choice.confirm":({prompt})=>toolkit().utils.dialogUtils.confirm(workflow.item.name,prompt,
      {userId:toolkit().utils.queryUtils.firstOwner(workflow.actor,true)})
  };
  const attacker=outlined(source.actor),defender=outlined(target.actor);
  if(attacker||defender)events.runSync("spell.proc.faerie-fire",{
    target:defender,source:attacker,faerie:hasSpell(target.actor,["faerie-fire"]),
    seesTarget:defender&&seesOutline(source,target),seesSource:attacker&&seesOutline(target,source)
  },ports);
  const a=hasSpell(source.actor,["shadow-of-moil"]),b=hasSpell(target.actor,["shadow-of-moil"]);
  if(a||b)events.runSync("spell.proc.shadow-of-moil.sight",{
    target:b,source:a,seesSource:a&&penetratesMoil(target,source),seesTarget:b&&penetratesMoil(source,target)
  },ports);
  if(workflow.item?.system?.identifier==="khuzoe-shadow-blade-weapon")
    await events.run("spell.proc.shadow-blade",{},ports);
}

const bladeState=weapon=>events.runSync("spell.proc.shadow-blade.recall",{
  equipped:!!weapon.system.equipped,quantity:weapon.system.quantity==null?null:Number(weapon.system.quantity)
});
export function checkShadowBladeQuantity(activity) {
  if(activity?.item?.system?.identifier==="khuzoe-shadow-blade-weapon"&&bladeState(activity.item).unavailable){
    khuzoeLog.warn("Shadow Blade: richiama prima la lama con un’azione bonus.");
    return false;
  }
}

export async function finishShadowBladeThrow(workflow) {
  if(workflow?.item?.system?.identifier!=="khuzoe-shadow-blade-weapon")return;
  const mode=workflow.attackMode??workflow.attackRoll?.options?.attackMode??"";
  await events.run("spell.proc.shadow-blade.throw",{aborted:!!workflow.aborted,thrown:mode.startsWith("thrown")},{
    "item.update":({equipped,quantity})=>updateDocumentSafely(workflow.item,{"system.equipped":equipped,"system.quantity":quantity})
  });
}

export async function breakCharmOnHarm(token, {workflow, damageItem} = {}) {
  const target = doc(token);
  if (!workflow || !(Number(damageItem?.hpDamage ?? 0) + Number(damageItem?.tempDamage ?? 0) > 0)) return;
  for (const effect of values(target?.actor?.effects)) {
    if (!active(effect) || state(effect).identifier !== "charm-person") continue;
    const source = await fromUuid(effect.origin);
    const caster = toolkit().utils.actorUtils.getFirstToken(source?.actor);
    const attacker = doc(workflow.token);
    if(!attacker||!caster)continue;
    await events.run("spell.proc.charm-person",{
      hp:Number(damageItem?.hpDamage??0),temporary:Number(damageItem?.tempDamage??0),
      caster:attacker.actor?.uuid===source.actor?.uuid,
      ally:!!(toolkit().utils.tokenUtils.isAlly?.(doc(caster),attacker)??(doc(caster).disposition===attacker.disposition))
    },{"effect.remove":()=>toolkit().utils.documentUtils.deleteDocument(effect)});
  }
}

const releases = new Map(legacy.forEvent("effect.options").map(id => [id.split(".")[1],id]));

export function enhanceSpellActions(app, section) {
  const actor = app?.document ?? app?.actor ?? app?.object;
  if (!actor?.isOwner || section.querySelector?.('[data-khuzoe-action="spell-release"]')) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.khuzoeAction = "spell-release";
  button.textContent = "Aiuta / termina un effetto";
  button.addEventListener("click", async event => {
    event.preventDefault();
    const source = doc(toolkit().utils.actorUtils.getFirstToken(actor));
    if (!source) return;
    const choices = [];
    for (const target of sceneCreatureChoices(source)) {
      for (const effect of values(target.actor.effects)) {
        if (!active(effect)) continue;
        const identifier = state(effect).identifier;
        const release = releases.get(identifier);
        if (release) {
          const option = legacy.runSync(release,{active:true,self:target.actor.uuid === actor.uuid});
          if (option) choices.push({target, effect, identifier, action:option.action,
            label:option.action ? `${target.name}: ${option.label}` : option.label});
        }
        if (target.actor.uuid === actor.uuid && identifier === "shadow-blade" && state(effect).itemUuid) {
          const weapon = await fromUuid(state(effect).itemUuid);
          if (weapon) {
            const {recall}=bladeState(weapon);
            choices.push({target, effect, weapon, recall, label: recall ? "Shadow Blade: richiama la lama (azione bonus)" : "Shadow Blade: lascia cadere la lama", action: recall ? "bonus" : false});
          }
        }
      }
    }
    if (!choices.length) return khuzoeLog.info("Nessun effetto pertinente sulla scena.");
    const selected = await toolkit().utils.dialogUtils.buttonDialog("Termina un effetto", "Scegli l’intervento da effettuare.",
      choices.map(choice => [choice.label, choice.effect.uuid]), {displayAsRows: true});
    const choice = choices.find(entry => entry.effect.uuid === selected);
    if (!choice) return;
    const useAction = async ({type,cost}) => {
      const activity = {_id: "KhzReleaseAct001", name: choice.label, type: "utility",
        activation: {type,value:cost,override:true}, consumption: {targets: [], spellSlot: false},
        duration: {units: "inst", override: true}, range: {units: "any", override: true},
        target: {override: true, prompt: false, affects: {type: "creature", count: "1"}, template: {}}, effects: []};
      const item = toolkit().utils.itemUtils.syntheticItem({name: choice.label, type: "feat",
        system: {identifier: "khuzoe-release-effect", activities: {[activity._id]: activity}}}, actor);
      const result = await runSyntheticActivityData(activity, item, [choice.target], {config: {consume: {action: true}}, options: {workflowOptions: {khuzoeManualTarget: true}}});
      return Boolean(result && !result.aborted);
    };
    if (choice.weapon) {
      if (choice.action && !await useAction({type:"bonus",cost:1})) return;
      await updateDocumentSafely(choice.weapon, {"system.equipped":choice.recall,"system.quantity":choice.recall ? 1 : 0});
      return;
    }
    await legacy.run("legacy."+choice.identifier+".end", {
      active:Boolean(active(choice.effect)), self:choice.target.actor.uuid === actor.uuid
    }, {
      "action.use":useAction,
      "effect.remove":() => toolkit().utils.documentUtils.deleteDocument(choice.effect)
    });
  });
  section.append(button);
}
