import {ID} from "./stats.mjs";

const groups={
  Harm:"bleeding blinded burning charmed cursed deafened diseased frightened grappled incapacitated paralyzed petrified poisoned prone restrained silenced stunned surprised flanked",
  Tactics:"burrowing concentrating coverHalf coverThreeQuarters coverTotal dodging ethereal flying hiding hovering invisible marked reaction",
  States:"dead dehydration exhaustion falling malnutrition sleeping stable suffocation transformed unconscious bloodied"
};
export const conditions=new Map(Object.entries(groups).flatMap(([group,ids])=>ids.split(" ").map(id=>[id,group])));
export const conditionIcon=id=>conditions.has(id) ? "modules/"+ID+"/assets/conditions/"+id+".webp" : null;

// Use stable D&D status identifiers, never rewrite the actor's effects.
// A spell can confer a condition while keeping its own illustrated icon.
export function effectCondition(effect,type) {
  const registry=globalThis.CONFIG?.statusEffects;
  if (!registry) return;
  for (const id of effect.statuses ?? []) {
    if (!conditions.has(id)) continue;
    // Bloodied lives outside CONFIG.statusEffects in D&D5e and is not a
    // selectable HUD control. Respect the system's choice to show its icon.
    const def=registry[id] ?? (id==="bloodied" ? CONFIG.DND5E?.bloodied : null)
      ?? (Array.isArray(registry) && registry.find(s=>s.id===id));
    if (!def || def.hud===false || (type && def.hud?.actorTypes?.includes(type)===false)) continue;
    if ((def._id && def._id===effect.id) || (def.img && def.img===effect.img)
        || (id==="exhaustion" && /\/exhaustion-\d+\.svg$/.test(effect.img))
        || (!effect.img && def.name && game.i18n.localize(def.name)===effect.name)) return id;
  }
}
export function displayedIcon(effect,type) {
  return conditionIcon(effectCondition(effect,type)) || effect.img || "icons/svg/aura.svg";
}

// Limit replacements to the stock system assets already visible in this row.
// The combatant list can contain separate entries for different spell images.
const systemIcon=/^(?:\.\/|\/)?systems\/dnd5e\/icons\/svg\/statuses\/([a-z-]+?)(?:-\d+)?\.svg(?:\?[^"]*)?$/;
export function trackerIcon(src) {
  const name=systemIcon.exec(src)?.[1];
  return name ? conditionIcon(name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())) : null;
}

export function decorateCombatEffects(root) {
  if (!root?.querySelectorAll) return;
  for (const list of root.querySelectorAll(".token-effects")) {
    for (const img of list.querySelectorAll("img.token-effect")) {
      const art=trackerIcon(img.getAttribute("src"));
      if (art) img.src=art;
    }
    const tip=list.dataset.tooltipHtml;
    if (!tip?.includes("systems/dnd5e/icons/svg/statuses/")) continue;
    const updated=tip.replace(/(<img\b[^>]*?\bsrc=")([^"]+)"/g,(match,head,src)=>{
      const art=trackerIcon(src);
      return art ? head+art+'"' : match;
    });
    if (updated!==tip) list.dataset.tooltipHtml=updated;
  }
}
