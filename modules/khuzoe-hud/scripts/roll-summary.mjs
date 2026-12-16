import {paintTogether} from "./visual-batch.mjs";
import {bindRollDetails} from "./native-chat.mjs";
const hidden = '[hidden], [aria-hidden="true"], [data-concealed], .secret-roll, .secret:not(.revealed), [style*="display: none"], [style*="display:none"]';
const visibility = ["class", "style", "hidden", "aria-hidden", "data-concealed"];

// Group positions and artwork share the style attribute with real visibility
// changes. Only Foundry's and other modules' declarations can conceal a roll.
export function externalRowStyle(row) {
  let result = "";
  for (const name of row.style) {
    if (!name.startsWith("--khhud-")) result += `${name}:${row.style.getPropertyValue(name)}!${row.style.getPropertyPriority(name)};`;
  }
  return result;
}

// Ignore grouping order, artwork variables and the border joining a receipt.
// Other class/style mutations can change what this client is allowed to see.
export function rowMutationFilter(row) {
  const classes = () => [...row.classList].filter(name => name !== "khhud-joined-next").join(" ");
  let lastStyle = externalRowStyle(row), lastClasses = classes();
  return records => {
    let ignoreStyle, ignoreClass;
    for (const record of records) {
      if (record.target !== row) continue;
      if (record.attributeName === "style" && ignoreStyle === undefined) {
        const style = externalRowStyle(row);
        ignoreStyle = style === lastStyle;
        lastStyle = style;
      } else if (record.attributeName === "class" && ignoreClass === undefined) {
        const current = classes();
        ignoreClass = current === lastClasses;
        lastClasses = current;
      }
    }
    if (!ignoreStyle && !ignoreClass) return records;
    return records.filter(r => r.target !== row || !(ignoreStyle && r.attributeName === "style" || ignoreClass && r.attributeName === "class"));
  };
}

export function prepareAttackControls(content, message) {
  const attack = message.flags?.dnd5e?.activity?.type === "attack" || message.flags?.["midi-qol"]?.attackRoll;
  for (const panel of content.querySelectorAll(".card-buttons")) {
    const actions = panel.querySelectorAll(':scope > button:is([data-action="rollAttack"], [data-action="rollDamage"]), :scope > :is(.midi-qol-attack-buttons, .midi-qol-damage-buttons) > button');
    if (!actions.length) continue;
    if (!attack && !panel.querySelector('.midi-qol-attack-roll .dice-total, button[data-action="rollAttack"]')) continue;
    panel.setAttribute("data-khhud-roll-controls", "");
    for (const button of actions) {
      // Keep the native text as the accessible name, including Midi's Critical
      // variant. Icon-only advantage/critical alternatives have native tooltips.
      const label = button.textContent.trim();
      if (label && !button.hasAttribute("data-tooltip") && (!button.title || button.hasAttribute("data-khhud-roll-title"))) {
        button.title = label;
        button.setAttribute("data-khhud-roll-title", "");
      }
    }
  }
}

export function nativeDamageMessage(message) {
  const type = message.flags?.dnd5e?.roll?.type;
  if (type) return type === "damage" || type === "healing";
  if (message.flags?.["midi-qol"]?.attackRoll || message.flags?.dnd5e?.activity?.type === "attack") return false;
  const DamageRoll = CONFIG.Dice?.DamageRoll;
  return !!(DamageRoll && message.rolls?.length && message.rolls.every(roll => roll instanceof DamageRoll));
}

function mayShowDie(message, roll) {
  if (!message?.isContentVisible || roll.closest(hidden)) return false;
  if (roll.closest(".midi-damage-roll, .midi-other-damage-roll, .midi-bonus-damage-roll, .midi-qol-damage-roll, .midi-qol-other-damage-roll, .midi-qol-bonus-damage-roll, .khhud-roll")
    || nativeDamageMessage(message)) return false;
  if (game.user.isGM || !message.author?.isGM || !game.modules.get("midi-qol")?.active) return true;
  const type = message.flags?.dnd5e?.roll?.type;
  const attack = type === "attack" || roll.closest(".midi-attack-roll, .midi-qol-attack-roll");
  if (!attack) return true;
  const settings = globalThis.MidiQOL?.configSettings?.();
  return !!settings && (settings.gmAttackDisplay ?? "full") === "full";
}

// Only nearby rolls watch Midi for changes. Re-read the current viewer's dice
// when returning to a roll that may have changed while off screen.
let nearChat;
function updateNearbyDice(entries) {
  // Visibility reads may resolve layout. Read every arriving die before
  // changing any badges in this intersection delivery.
  const writes = [];
  for (const { target, isIntersecting } of entries) {
    const die = target.querySelector(":scope > khhud-kept-die");
    if (!die?.isConnected) continue;
    if (isIntersecting) die.activate(writes);
    else if (die.observer) writes.push(() => die.suspend());
  }
  for (const write of writes) write();
}

class KeptDie extends HTMLElement {
  connectedCallback() {
    this.total = this.parentElement;
    this.removeAttribute("data-value");
    this.removeAttribute("data-shape");
    this.removeAttribute("aria-label");
    nearChat.observe(this.total);
  }

  disconnectedCallback() {
    nearChat.unobserve(this.total);
    this.suspend();
  }

  suspend() {
    this.readBadge = null;
    this.observer?.disconnect();
    this.observer = null;
    this.removeAttribute("data-value");
    this.removeAttribute("data-shape");
    this.removeAttribute("aria-label");
  }

  activate(writes) {
    if (this.observer) return;
    const roll = this.total.closest(".dice-roll");
    if (!roll) return;
    const entry = roll.closest(".chat-message");
    const message = this.message ?? (entry?.dataset.messageId && game.messages.get(entry.dataset.messageId));
    const read = () => {
      let best;
      let shape;
      const numericTotal = Array.from(this.total.childNodes).some(child => child.nodeType === Node.TEXT_NODE
        && /^[+−-]?\d+(?:[.,]\d+)?$/.test(child.textContent.trim()));
      if (numericTotal && mayShowDie(message, roll)) {
        // Separate modifiers (e.g. Bless) and extra damage terms stay in the
        // breakdown. Foundry identifies discarded and rerolled faces itself.
        const list = roll.querySelector(".dice-tooltip .dice-rolls:has(> .roll)");
        const tooltip = list?.closest(".dice-tooltip");
        if (list && !list.closest(hidden) && tooltip.style.height !== "0px"
          && tooltip.style.maxHeight !== "0px" && list.checkVisibility({visibilityProperty: true, opacityProperty: true})) {
          for (const die of list.children) {
            if (!die.matches(".roll:not(.discarded, .rerolled)") || die.closest(hidden)) continue;
            const sides = [...die.classList].find(cls => /^d\d+$/.test(cls));
            const value = die.textContent.trim();
            if (!sides || !/^\d+$/.test(value) || !die.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
            if (best === undefined || +value < best) { best = +value; shape = sides; }
          }
        }
      }
      return { best, shape };
    };
    const paint = ({ best, shape }) => {
      if (best === undefined) {
        this.removeAttribute("data-value");
        this.removeAttribute("data-shape");
        this.removeAttribute("aria-label");
      } else if (this.dataset.shape !== shape || this.dataset.value !== String(best)) {
        this.dataset.shape = shape;
        this.dataset.value = best;
        this.setAttribute("role", "img");
        this.setAttribute("aria-label", `${shape} · ${best}`);
      }
    };
    this.readBadge = batch => {
      const value = read();
      batch.push(() => paint(value));
    };
    this.readBadge(writes);
    const filter = entry && rowMutationFilter(entry);
    this.observer = new MutationObserver(records => {
      if (filter && !filter(records).length) return;
      paintTogether(this, batch => this.readBadge?.(batch));
    });
    this.observer.observe(roll, {childList: true, subtree: true, characterData: true, attributeFilter: visibility});
    // Also respect a concealment applied to a containing Midi section.
    for (let parent = roll.parentElement; parent && entry?.contains(parent); parent = parent.parentElement) {
      this.observer.observe(parent, {attributeFilter: visibility});
    }
  }
}

export function registerRollSummary() {
  nearChat = new IntersectionObserver(updateNearbyDice, { rootMargin: "900px 180px 180px", scrollMargin: "900px 180px 180px" });
  customElements.define("khhud-kept-die", KeptDie);
}

export function prepareRollSummary(roll, message) {
  if(message?.isContentVisible && !roll.closest(hidden) && !roll.closest(".midi-results, .midi-qol-save-tooltip") &&
      !roll.hasAttribute("data-action") && !roll.querySelector('[data-action="expandRoll"]')) bindRollDetails(roll);
  // Older Midi receipts could embed the reason as plain HTML, without an
  // attribution class. Leave formulas, dice and numeric modifiers intact.
  for (const part of roll.querySelectorAll(".dice-tooltip > .tooltip-part:not(.midi-attribution, .constant, :has(.dice, .dice-rolls, .dice-formula))")) {
    if (!part.hidden && /^(ADV|DIS|DISADV|NOADV|NODIS|CRIT|NOCRIT|FUMBLE|NOFUMBLE|VANTAGGIO|SVANTAGGIO)\s*:/i.test(part.textContent.trim())) part.hidden = true;
  }
  const total = roll.querySelector(":scope > .dice-result > .dice-total");
  if (!total || total.querySelector(":scope > khhud-kept-die") || !mayShowDie(message, roll)
    || !roll.querySelector(".dice-tooltip .dice-rolls > .roll")) return;
  const badge = document.createElement("khhud-kept-die");
  badge.message = message;
  total.insertBefore(badge, total.firstElementChild);
}
