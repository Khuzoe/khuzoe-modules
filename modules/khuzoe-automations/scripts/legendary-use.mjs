import {escape as escapeHtml, scope} from "./runtime/provider.mjs";

// This field is part of the NPC export format. Keep the same data path for
// existing sheets, including worlds where the sync module isn't running.
const legendaryUse = item => item.flags?.["cripta-wiki-sync"]?.legendaryUse;
const pendingUses = new WeakSet();
const filterObservers = new WeakMap();

function ownedNpcItem(item) {
    return item?.actor?.type === "npc" && item.isOwner && !item.actor.pack && !item.pack;
}

function isSourceActivity(activity) {
    // Cast and Forward delegate use to a different activity with its own activation.
    const type = activity.activation.type;
    return !activity.isRider && !["cast", "forward"].includes(activity.type)
        && !["legendary", "mythic"].includes(type)
        && !CONFIG.DND5E.activityActivationTypes[type]?.passive;
}

function sourceActivities(item) {
    return (item.system.activities?.contents ?? []).filter(isSourceActivity);
}

function availableUse(item) {
    const flag = legendaryUse(item);
    if (!Number.isSafeInteger(flag?.cost) || flag.cost < 1 || !ownedNpcItem(item)) return null;
    const activities = item.system.activities;
    const activity = activities?.get ? activities.get(flag.activityId)
        : activities?.contents?.find(a => a.id === flag.activityId);
    return activity?.canUse && isSourceActivity(activity) ? { activity, cost: flag.cost } : null;
}

function canConfigure(item) {
    return ownedNpcItem(item) && Boolean(legendaryUse(item) || item.system.activities?.contents?.some(isSourceActivity));
}

function costLabel(cost) {
    return cost === 1 ? "1 azione leggendaria" : `${cost} azioni leggendarie`;
}

export async function useLegendaryActivity(item, { event, sheet } = {}) {
    if (!ownedNpcItem(item)) return;
    const use = availableUse(item);
    if (!use) {
        ui.notifications.warn("Scegli di nuovo l’attività da usare come azione leggendaria.");
        return;
    }
    const { activity, cost } = use;
    const actor = item.actor;
    if (pendingUses.has(actor)) return;

    // D&D5e and Midi-QOL resolve the roll, chat buttons and item uses by the original IDs.
    // Override activation only on the unsaved copy used for this roll.
    const path = `system.activities.${activity.id}`;
    const changes = {
        [`${path}.activation.type`]: "legendary",
        [`${path}.activation.value`]: cost,
        [`${path}.activation.override`]: true
    };
    const targets = activity.toObject().consumption.targets;
    const otherTargets = targets.filter(t => t.type !== "attribute" || t.target !== "resources.legact.value");
    if (otherTargets.length !== targets.length) changes[`${path}.consumption.targets`] = otherTargets;

    pendingUses.add(actor);
    try {
        const rollItem = item.clone(changes, { keepId: true });
        return await rollItem.system.activities.get(activity.id).use({ event }, { options: { sheet } });
    } finally {
        pendingUses.delete(actor);
    }
}

async function configureLegendaryUse(item) {
    if (!ownedNpcItem(item)) return;
    const choices = sourceActivities(item);
    const previous = legendaryUse(item);
    const buttons = [];
    let content = "";
    if (choices.length) {
        const options = choices.map(activity => {
            const selected = activity.id === previous?.activityId ? " selected" : "";
            return `<option value="${escapeHtml(activity.id)}"${selected}>${escapeHtml(activity.name || item.name)}</option>`;
        });
        const cost = Number.isSafeInteger(previous?.cost) && previous.cost > 0 ? previous.cost : 1;
        content = `<div class="form-group"><label>Attività da usare</label><div class="form-fields">
            <select name="activityId" aria-label="Attività da usare">${options.join("")}</select></div></div>
            <div class="form-group"><label>Costo in azioni leggendarie</label><div class="form-fields">
            <input name="cost" type="number" aria-label="Costo in azioni leggendarie" min="1" step="1" value="${cost}" required></div></div>`;
        buttons.push({
            action: "save", label: "Salva", default: true,
            callback: (_event, button) => ({
                activityId: button.form.elements.activityId.value,
                cost: button.form.elements.cost.valueAsNumber
            })
        });
    } else {
        content = "<p>L’attività configurata non è più disponibile.</p>";
    }
    if (previous) buttons.push({ action: "remove", label: "Disattiva uso leggendario" });
    if (!buttons.length) return;
    const result = await foundry.applications.api.DialogV2.wait({
        window: { title: `Uso leggendario · ${item.name}` }, content, buttons
    });
    item = item.actor.items.get(item.id);
    if (!result || !ownedNpcItem(item)) return;
    if (result === "remove") return item.update({"flags.cripta-wiki-sync.-=legendaryUse": null});
    if (!Number.isSafeInteger(result.cost) || result.cost < 1) {
        return ui.notifications.warn("Il costo deve essere un numero intero maggiore di zero.");
    }
    if (!sourceActivities(item).some(activity => activity.id === result.activityId)) {
        return ui.notifications.warn("L’attività selezionata non è più disponibile.");
    }
    return item.update({"flags.cripta-wiki-sync.legendaryUse": result});
}

function addMenuOptions(item, options) {
    if (!canConfigure(item)) return;
    const use = availableUse(item);
    if (use) options.push({
        name: `Usa come azione leggendaria (${costLabel(use.cost)})`,
        icon: '<i class="fa-solid fa-dice-d20 fa-fw"></i>',
        callback: () => useLegendaryActivity(item, { sheet: item.actor.sheet })
    });
    options.push({
        name: "Configura uso leggendario", icon: '<i class="fa-solid fa-crown fa-fw"></i>',
        callback: () => configureLegendaryUse(item)
    });
}

function addShortcut(list, sheet, item, cost) {
    const row = list.ownerDocument.createElement("li");
    row.className = "khz-legendary-shortcut";
    row.innerHTML = `<button type="button" class="unbutton always-interactive">
        <img class="gold-icon" alt=""><span class="name-stacked">
        <span class="title"></span><span class="subtitle"></span></span><i class="fa-solid fa-dice-d20" aria-hidden="true"></i></button>`;
    const button = row.firstElementChild;
    button.setAttribute("aria-label", `Usa ${item.name} come azione leggendaria, costo ${cost}`);
    button.querySelector("img").src = item.img;
    button.querySelector(".title").textContent = item.name;
    button.querySelector(".subtitle").textContent = costLabel(cost);
    button.addEventListener("click", event => useLegendaryActivity(sheet.actor.items.get(item.id), { event, sheet }));
    list.append(row);
    return row;
}

function disconnectFilters(sheet) {
    filterObservers.get(sheet)?.disconnect();
    filterObservers.delete(sheet);
}

function renderLegendaryUses(sheet, element) {
    disconnectFilters(sheet);
    if (sheet.actor?.type !== "npc") return;
    const features = element.querySelector('[data-item-list="features"]');
    if (!features) return;
    const heading = game.i18n.localize(CONFIG.DND5E.activityActivationTypes.legendary.header);
    const section = Array.from(features.querySelectorAll(".items-section"))
        .find(node => node.querySelector(".items-header h3")?.textContent.trim() === heading);
    const list = section?.querySelector(".item-list");
    if (!list) return;
    const previousRows = list.querySelectorAll(".khz-legendary-shortcut");
    previousRows.forEach(row => row.remove());
    const rows = new Map();
    for (const item of sheet.actor.items) {
        const use = availableUse(item);
        if (use) rows.set(addShortcut(list, sheet, item, use.cost), item);
    }
    const controls = element.querySelector('item-list-controls[for="features"]');
    const syncFilters = () => {
        const { name, properties } = controls?.state ?? {};
        let visible = false;
        for (const [row, item] of rows) {
            const matchesTypes = !properties?.size || (properties.has("legendary") && [...properties].every(type =>
                type === "legendary" || item.system.activities.contents.some(a => a.activation.type === type)));
            row.hidden = !matchesTypes || Boolean(name && !item.name.toLocaleLowerCase(game.i18n.lang).includes(name));
            if (!row.hidden) visible = true;
        }
        const hidden = !visible && !controls?.keepEmpty && !list.querySelector(".item:not([hidden])");
        if (section.hidden !== hidden) section.hidden = hidden;
    };
    if (!rows.size) {
        if (previousRows.length) syncFilters();
        return;
    }
    syncFilters();
    // Native list filtering updates section/entry visibility, even when it finds no ordinary rows.
    const observer = new MutationObserver(syncFilters);
    observer.observe(section, { attributes: true, attributeFilter: ["hidden"] });
    const nativeRow = features.querySelector(".item[data-entry-id]");
    if (nativeRow) observer.observe(nativeRow, { attributes: true, attributeFilter: ["hidden"] });
    filterObservers.set(sheet, observer);
}

export function registerLegendaryUses() {
    // Alternative sheets render their own rows. Share validation, the editor
    // and the guarded roll with the native shortcuts, without relying on DOM hooks.
    const module = game.modules.get(scope);
    if (module) module.api = { ...module.api, legendaryUses: {
        get: availableUse, canConfigure, configure: configureLegendaryUse, use: useLegendaryActivity
    }};
    Hooks.on("dnd5e.getItemContextOptions", addMenuOptions);
    Hooks.on("renderActorSheetV2", renderLegendaryUses);
    Hooks.on("closeActorSheetV2", disconnectFilters);
}
