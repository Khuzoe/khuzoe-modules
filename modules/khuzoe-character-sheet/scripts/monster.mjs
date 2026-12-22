import { measureLabel, sheetLabel } from "./labels.mjs";

const formatXP = new Intl.NumberFormat("it-IT", {useGrouping:"always"}).format;

// The NPC sheet puts the portrait in the header and movement/skills in
// the sidebar. Read the derived resources to include any lair adjustment.
export function monsterData(actor, context, sidebar, {config, tr, localize}, speedText) {
  const { details, traits, resources } = actor.system;
  const type = details.type;
  const creature = type && ((!type.swarm && !type.subtype && !type.custom && sheetLabel("creature", type.value))
    || actor.constructor.formatCreatureType?.(type) || type.custom
    || localize(config.creatureTypes?.[type.value]?.label ?? type.value ?? ""));
  const cr = ({0.125:"⅛",0.25:"¼",0.5:"½"})[details.cr] ?? details.cr ?? "—";
  const speeds = Array.isArray(sidebar.speed) ? sidebar.speed : [sidebar.speed].filter(Boolean);
  const movement = speeds.map(s => s.value == null ? s.label :
    [measureLabel("movement", s, config.movementTypes), speedText(s.value)].filter(Boolean).join(" ")).join(" · ");
  const profile = [
    {label:tr("Monster.Type"), value:creature, icon:"dragon"},
    {label:tr("Monster.Size"), value:sheetLabel("size", traits?.size) ?? config.actorSizes?.[traits?.size]?.label, icon:"up-right-and-down-left-from-center"},
    {label:tr("Monster.Alignment"), value:details.alignment, icon:"scale-balanced"},
    {label:tr("Speed"), value:movement, icon:"person-running"},
    {label:tr("Monster.Habitat"), value:sidebar.habitat?.map(h => h.label).join(" · "), icon:"mountain-sun"}
  ];
  const legendary = [];
  for (const key of ["legact","legres"]) {
    const r = resources?.[key];
    if (!r?.max) continue;
    const value = r.value ?? Math.max(0, r.max - (r.spent ?? 0));
    legendary.push({key, label:tr("Monster." + key), icon:key === "legact" ? "crown" : "shield",
      value, max:r.max, pips:Array.from({length:r.max}, (_,i) => ({n:r.max-i-1, index:i+1, filled:i < value}))});
  }
  const lair = resources?.lair;
  // D&D 5e already factors in the lair when preparing the NPC's reward.
  const xp = details.cr == null ? null : details.xp?.value
    ?? actor.getCRExp?.(details.cr + (lair?.value && lair.inside ? 1 : 0));
  return { npc:true, creature, cr, xpAward:Number.isFinite(xp) ? formatXP(xp) : null,
    profile, legendary, speedInfo:speeds.find(s => s.value != null),
    lair:context.modernRules && lair?.value ? lair : null,
    lairInitiative: !context.modernRules && lair?.initiative };
}
