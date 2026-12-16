import {khuzoeLog} from "./diagnostics.mjs";
import {preserveItem} from "./runtime/compatibility.mjs";
import {keyForItem, reviewed} from "./runtime/migration-signatures.mjs";
const MODULE_ID = "khuzoe-automations";
const SELECTOR = '[data-khuzoe-action="sheet-automations"]';
export const countLabel = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

// The header and the confirmation must agree on which Items can be updated.
export function automationPlan(actor, {getSupportedAutomation, isCurrent}) {
  const pending = [], candidates = [], preserved = [];
  const counts = {total: 0, missing: 0, outdated: 0, current: 0, candidates: 0, preserved: 0};
  for (const item of actor?.items?.values?.() ?? actor?.items ?? []) {
    const automation = getSupportedAutomation(item);
    const profile = reviewed[keyForItem(item)];
    // Integrated rules with only default Midi settings need no link. Keep
    // the stricter protection for any actual compendium replacement.
    if (!automation && (!profile || profile.model)) continue;
    const protectedItem = preserveItem(item, {ignoreMidiDefaults: !automation});
    if (!automation && !protectedItem) continue;
    counts.total++;
    if (item.flags?.[MODULE_ID]?.compatibility) counts.current++;
    else if (protectedItem) {
      if (profile && item.uuid && item.toObject && !item.flags?.[MODULE_ID]?.manualOnly) {
        candidates.push({item, automation});
        counts.candidates++;
      } else {
        preserved.push({item, automation});
        counts.preserved++;
      }
    } else if (isCurrent(item, automation)) counts.current++;
    else {
      pending.push({item, automation});
      if (item.flags?.cat?.automation?.source === MODULE_ID) counts.outdated++;
      else counts.missing++;
    }
  }
  return {counts, pending, candidates, preserved};
}

export function automationStatus(actor, options) {
  const {counts} = automationPlan(actor, options);
  const state = !counts.total ? "empty" : counts.missing ? "missing" : counts.outdated ? "outdated"
    : counts.candidates ? "check" : counts.preserved ? "preserved" : "current";
  const details = [
    counts.missing ? `${counts.missing} da applicare` : "",
    counts.outdated ? `${counts.outdated} da aggiornare` : "",
    counts.candidates ? `${counts.candidates} da verificare` : "",
    counts.current ? countLabel(counts.current, "aggiornata", "aggiornate") : "",
    counts.preserved ? countLabel(counts.preserved, "protetta", "protette") : ""
  ].filter(Boolean).join(" · ");
  return {...counts, state, label: `Khuzoe Automations — ${details || "nessuna capacità supportata"}`};
}

// Only report the outcome of an explicit click. Routine game diagnostics
// remain in the console.
export function reportAutomationResult(level, message) {
  const notifications = globalThis.ui?.notifications;
  if (typeof notifications?.[level] === "function") notifications[level](message);
  else khuzoeLog[level](message);
}

function isActorSheet(app) {
  const classes = [
    globalThis.foundry?.applications?.sheets?.ActorSheetV2,
    globalThis.foundry?.appv1?.sheets?.ActorSheet
  ];
  return classes.some(cls => typeof cls === "function" && app instanceof cls);
}

// Match by embedded Item ID, including when a character has two identically
// named features. Both the current and legacy dnd5e sheets use these rows.
export function paintFallbackNotices(root, actor, fallbackNotice) {
  if (!fallbackNotice || !root?.querySelectorAll) return;
  for (const row of root.querySelectorAll(".item[data-item-id]")) {
    const name = row.querySelector(".item-name");
    if (!name) continue;
    const item = actor.items?.get?.(row.dataset.itemId) ?? actor.items?.find?.(i => i.id === row.dataset.itemId);
    const message = item && fallbackNotice(item);
    let badge = name.querySelector(".khz-edition-warning");
    if (!message) {
      badge?.remove();
      continue;
    }
    if (!badge) {
      badge = name.ownerDocument.createElement("span");
      badge.className = "khz-edition-warning";
      badge.textContent = "!";
      badge.setAttribute("role", "img");
      badge.tabIndex = 0;
      // The parent is a roll button. Inspecting the warning must never roll.
      for (const event of ["pointerdown", "mousedown", "click", "dblclick", "keydown", "keyup"]) {
        badge.addEventListener(event, e => e.stopPropagation());
      }
      name.insertBefore(badge, name.querySelector(":scope > .tags"));
    }
    badge.dataset.tooltip = message;
    badge.title = message;
    badge.setAttribute("aria-label", message);
  }
}

export function createAutomationToolbar({getSupportedAutomation, isCurrent, canManage, applyAll, fallbackNotice}) {
  const sheets = new Map();
  const busyActors = new Set();
  const actorKey = actor => actor.uuid ?? actor;
  const actorOf = app => app.actor ?? app.document ?? app.object;

  function paint(app, button, root) {
    const actor = actorOf(app);
    paintFallbackNotices(root, actor, fallbackNotice);
    const status = automationStatus(actor, {getSupportedAutomation, isCurrent});
    const busy = busyActors.has(actorKey(actor));
    const permitted = canManage(actor);
    const label = busy ? "Khuzoe Automations — applicazione in corso…"
      : status.label + (!permitted ? ". Serve il proprietario del personaggio o il GM."
        : status.candidates ? ". Clicca per verificare e applicare le automazioni compatibili."
        : status.missing || status.outdated ? ". Clicca per applicare o aggiornare."
        : status.preserved ? ". Clicca per vedere le voci protette." : "");
    button.dataset.khuzoeState = status.state;
    button.dataset.tooltip = label;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-busy", String(busy));
    button.disabled = busy || !permitted || !status.total;
    button.querySelector(".khz-automation-symbol").className = busy
      ? "khz-automation-symbol fa-solid fa-spinner fa-spin"
      : "khz-automation-symbol fa-solid fa-wand-magic-sparkles";
    button.querySelector(".khz-automation-status").textContent = {
      empty: "–", missing: "!", outdated: "↑", check: "?", preserved: "i", current: "✓"
    }[status.state];
  }

  function refresh(actor) {
    if (!actor) return;
    for (const [app, {button, root}] of sheets) {
      if (!button.isConnected) { sheets.delete(app); continue; }
      if (actorKey(actorOf(app)) === actorKey(actor)) paint(app, button, root);
    }
  }

  function render(app, html) {
    if (!isActorSheet(app)) return;
    const actor = actorOf(app);
    if (actor?.documentName !== "Actor") return;
    const element = app.element;
    const root = element?.querySelector ? element : element?.[0] ?? html?.[0] ?? html;
    const header = root?.querySelector?.(".window-header");
    if (!header) return paintFallbackNotices(root, actor, fallbackNotice);
    let button = header.querySelector(SELECTOR);
    if (!button) {
      button = header.ownerDocument.createElement("button");
      button.type = "button";
      button.className = "header-control khz-automation-control";
      button.dataset.khuzoeAction = "sheet-automations";
      button.innerHTML = '<i class="khz-automation-symbol fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>'
        + '<span class="khz-automation-status" aria-hidden="true"></span>';
      // Direct header child: D&D5e moves registered header controls into its
      // ellipsis menu. This shortcut remains visible without altering that menu.
      const controls = header.querySelector('[data-action="toggleControls"], [data-action="close"], .close');
      header.insertBefore(button, controls);
      for (const event of ["pointerdown", "mousedown", "dblclick"]) {
        button.addEventListener(event, e => e.stopPropagation());
      }
      button.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        const currentActor = actorOf(app);
        const key = actorKey(currentActor);
        if (busyActors.has(key) || !canManage(currentActor)) return;
        busyActors.add(key);
        try {
          refresh(currentActor);
          await applyAll(currentActor, app, button);
        } catch (error) {
          console.error("Khuzoe Automations | Applicazione dalla scheda non riuscita.", error);
          reportAutomationResult("error", "Khuzoe Automations · Applicazione non riuscita. Controlla la console.");
        } finally {
          busyActors.delete(key);
          refresh(currentActor);
        }
      });
    }
    sheets.set(app, {button, root});
    paint(app, button, root);
  }

  return {render, refresh, close: app => sheets.delete(app)};
}
