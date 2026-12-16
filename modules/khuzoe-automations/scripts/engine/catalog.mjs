// The order of steps inside one event is significant. CAT still determines
// priority relative to other modules. Cost and effect lifetimes are independent.
const spell = (identifier, events) => ({identifier, rules: "2014", type: "spell", events});
const finish = (...steps) => ({finish: steps});
const reaction = targets => ({targets, action: "spendReaction"});
const effect = (targets, kind, seconds, changes, options = {}) => ({
  targets, action: "effect", params: {kind, seconds, changes, ...options}
});

export const pilotRules = [
  {
    identifier: "lay-on-hands", rules: "2014", type: "feat",
    events: {
      beforeUse: [{action: "chooseLayOnHands"}],
      finish: [{targets: "chosen", cost: "selectedUses", action: "healOrCleanse"}]
    }
  },
  spell("aid", finish({
    targets: "distinctActors", suggested: 3, isolate: true, action: "raiseMaximum",
    params: {baseLevel: 2, base: 5, perLevel: 5, seconds: 28800}
  })),
  spell("arms-of-hadar", finish(reaction("failedSaves"))),
  spell("beacon-of-hope", finish(effect("targets", "beacon", 60, [
    {field: "wisdomSaveAdvantage", value: "1", type: "override"},
    {field: "deathSaveAdvantage", value: "1", type: "override"}
  ], {concentration: true}))),
  spell("chill-touch", finish(effect("hitTargets", "chill-touch", 6, [
    {field: "immunity", value: "healing"}
  ], {state: {casterUuid: "$caster", undead: "$undead"}, expires: "turnStartSource"}))),
  spell("destructive-wave", {
    damageBonus: [{action: "chooseBonusDamage", params: {formula: "5d6", types: ["radiant", "necrotic"]}}],
    finish: [{targets: "failedSaves", action: "condition", params: {status: "prone"}}]
  }),
  spell("disintegrate", finish({
    targets: "damageEntries", when: "lethalToCharacter", action: "confirmedCondition", params: {status: "dead"}
  })),
  spell("faerie-fire", finish(
    {when: "allSaved", action: "endConcentration"},
    effect("failedSaves", "outlined", 60, [
      {field: "opacity", value: "1", type: "override"},
      {field: "dimLight", feet: 10, type: "upgrade"}
    ], {concentration: true})
  )),
  spell("fly", finish(effect("targets", "flight", 600, [
    {field: "flightSpeed", value: "60", type: "upgrade"}
  ], {concentration: true, state: {speed: 60}}))),
  spell("heroism", finish(effect("targets", "heroism", 60, [
    {field: "conditionImmunity", value: "frightened"}
  ], {concentration: true, state: {amount: "$abilityModifier"}}))),
  spell("mass-cure-wounds", {prepare: [{action: "adviseTargets", params: {maximum: 6}}]}),
  spell("shocking-grasp", finish(reaction("hitTargets"))),
  spell("thunderwave", finish({targets: "failedSaves", action: "push", params: {feet: 10}})),
  spell("toll-the-dead", {prepare: [{when: "anyWounded", action: "changeDamageDie", params: {faces: 12}}]}),
  {
    identifier: "colpo-energico", rules: "2014", type: "weapon",
    // The spirit's multiattack is a real attack, even though its activity is synthetic.
    allowInternal: true,
    events: finish({targets: "hitTargets", limit: 1, action: "temporaryFromDamage"})
  }
];
