import { canPrepare, isUnknown } from "./model.mjs";

export const legendaryUses = () => game.modules.get("khuzoe-automations")?.api?.legendaryUses;

export function changeHp(actor, operation, input) {
  const amount = Number(input);
  if (!Number.isSafeInteger(amount) || amount <= 0 || !actor.isOwner) return;
  if (operation === "damage") return actor.applyDamage(amount);
  if (operation === "heal") return actor.applyDamage(-amount);
  if (operation === "temp") return actor.applyTempHP(amount);
}

export async function itemAction(sheet, action, id, event) {
  const { actor } = sheet;
  const item = actor.items.get(id);
  if (!item || actor.limited) return;
  if (action === "open") {
    const edit = sheet.isEditMode && sheet.isEditable && actor.isOwner && item.isOwner && !isUnknown(item, game.user.isGM);
    const child = item.sheet;
    return sheet._renderChild(child, edit && child?.constructor.MODES ? { mode:child.constructor.MODES.EDIT } : {});
  }
  if (!sheet.isEditable || !actor.isOwner || !item.isOwner || isUnknown(item, game.user.isGM)) return;

  switch (action) {
    case "configureLegendary":
      if (actor.type === "npc" && !actor.pack && item.type !== "spell" && sheet.isEditMode) {
        return legendaryUses()?.configure(item);
      }
      break;
    case "useLegendary": {
      if (actor.type !== "npc" || actor.pack || item.type === "spell" || (item.system.quantity ?? 1) <= 0) return;
      // Automations resolves the latest flag and lets 5e consume the cost.
      // Never fall back to rolling the ordinary item when a shortcut expires.
      const api = legendaryUses();
      if (!api) return ui.notifications.warn(game.i18n.localize("KCS.Unavailable"));
      return api.use(item, { event, sheet });
    }
    case "quantity": {
      const value = event.target.valueAsNumber;
      if (sheet.isEditMode && "quantity" in item.system && Number.isSafeInteger(value) && value >= 0) {
        return item.update({ "system.quantity":value });
      }
      break;
    }
    case "delete":
      if (sheet.isEditMode) return item.deleteDialog({ sheet });
      break;
    case "favorite": {
      if (!actor.system.hasFavorite) return;
      const uuid = item.getRelativeUUID(actor);
      if (actor.system.hasFavorite(uuid)) return actor.system.removeFavorite(uuid);
      return actor.system.addFavorite({ type: "item", id: uuid });
    }
    case "equip":
      if ("equipped" in item.system) return item.update({ "system.equipped": !item.system.equipped });
      break;
    case "attune":
      if (item.system.attunement) return item.update({ "system.attuned": !item.system.attuned });
      break;
    case "prepare":
      if (canPrepare(item, CONFIG.DND5E)) return item.update({ "system.prepared": Number(!item.system.prepared) });
      break;
    case "use": {
      if ((item.system.quantity ?? 1) <= 0) return;
      if (item.type === "spell" && item.system.level && item.system.canPrepare && item.system.prepared === 0) return;
      const bar = game.khuzoeMonsterHud?.inventory;
      if (bar?.inspectItem && bar.useAction) {
        const option = await bar.inspectItem(item);
        if (!sheet.isEditable || actor.items.get(id) !== item) return;
        if (option.blocked || option.passive) return ui.notifications.warn(game.i18n.localize("KCS." + (option.blocked || "Unavailable")));
        return bar.useAction(option, event);
      }
      return item.use({ event }, { options: { sheet } });
    }
  }
}

export function changeEffect(sheet, element, open) {
  const { actor } = sheet;
  const { parent, effectId } = element.closest("[data-effect-id]").dataset;
  const effects = parent ? actor.items.get(parent)?.effects : actor.effects;
  const effect = effects?.get(effectId);
  if (!effect || actor.limited) return;
  if (open) return sheet._renderChild(effect.sheet);
  if (!sheet.isEditable || !effect.isOwner || effect.isSuppressed || actor.concentration.effects.has(effect)) return;
  return effect.update({ disabled: !effect.disabled });
}
