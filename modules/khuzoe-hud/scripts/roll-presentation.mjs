import {chatRow} from "./virtual-log.mjs";
import {appendCompactRoll,compactAppend,showCompactHits} from "./native-chat.mjs";

// A chat action can await a dialog or Midi's own dice animation. Dice So Nice
// can also animate rolls appended by another client after the action returns.
const actions = new WeakMap();
const waiting = new WeakMap();

function rolling(message) {
  return actions.has(message) || (message._dice3danimating && game.dice3d
    && !game.dice3d.messageHookDisabled && !game.settings.get("dice-so-nice", "immediatelyDisplayChatMessages"));
}

export function pendingRoll(message) {
  if (!rolling(message)) return;
  if (!waiting.has(message)) waiting.set(message, Promise.withResolvers());
  return waiting.get(message).promise;
}

const reveals = new WeakMap();
function diceOnly(message) {
  if (!message._dice3danimating || !game.dice3d || game.dice3d.messageHookDisabled ||
      game.settings.get("dice-so-nice","immediatelyDisplayChatMessages")) return;
  let task = reveals.get(message);
  if (!task) {
    task = Promise.withResolvers();
    reveals.set(message,task);
    task.timer = setTimeout(() => reveal(message),6000);
  }
  return task.promise;
}
function reveal(message) {
  const task = reveals.get(message);
  if (!task) return;
  clearTimeout(task.timer);
  reveals.delete(message);
  task.resolve();
}

function release(message) {
  waiting.get(message)?.resolve();
  waiting.delete(message);
}

function finish(message) {
  if (message && waiting.has(message) && !rolling(message)) release(message);
}

async function duringRoll(message, roll) {
  if (!message?.isContentVisible) return roll();
  actions.set(message, (actions.get(message) ?? 0) + 1);
  try {
    return await roll();
  } finally {
    const count = actions.get(message) - 1;
    if (count) actions.set(message, count);
    else actions.delete(message);
    finish(message);
  }
}

function trackWorkflowRoll(wrapped, ...args) {
  const message = args[0]?.workflow?.chatCard;
  if (!message) return wrapped(...args);
  return duringRoll(message, () => wrapped(...args));
}

function wrapActions() {
  // D&D5e and Midi can register the same document class under multiple IDs.
  const classes = new Map();
  for (const [id, { documentClass }] of Object.entries(CONFIG.DND5E.activityTypes)) {
    if (documentClass && !classes.has(documentClass)) classes.set(documentClass, id);
  }
  const handlers = new Set(Array.from(classes.keys(), type => type.metadata?.usage?.actions));
  for (const handler of handlers) {
    if (!handler || Object.isFrozen(handler)) continue;
    for (const [name, action] of Object.entries(handler)) {
      if (!/^roll[A-Z]/.test(name) || typeof action !== "function") continue;
      handler[name] = function(...args) {
        return duringRoll(args[2], () => action.apply(this, args));
      };
    }
  }
  // Auto-rolls initiated from a sheet also update an existing Midi usage card.
  if (!game.modules?.get("midi-qol")?.active) return;
  for (const [type, id] of classes) {
    const key = /^[\w$-]+$/.test(id) ? `.${id}` : `[${JSON.stringify(id)}]`;
    for (const name of ["rollAttack", "rollDamage", "rollFormula"]) {
      const roll = type.prototype?.[name];
      if (typeof roll !== "function") continue;
      if (globalThis.libWrapper?.register) {
        const target = `CONFIG.DND5E.activityTypes${key}.documentClass.prototype.${name}`;
        globalThis.libWrapper.register("khuzoe-hud", target, trackWorkflowRoll, "WRAPPER");
      } else {
        type.prototype[name] = function(...args) {
          return trackWorkflowRoll(roll.bind(this), ...args);
        };
      }
    }
  }
}

// Delay only roll presentation. Audience, identity, visibility flags, and
// explicitly requested redraws must always go through Foundry immediately.
const rollFields = new Set(["_id", "_stats", "rolls", "content", "flags", "style"]);
const midiFields = new Set(["type", "attackRoll", "attackRollCount", "d20AttackRoll", "attackTotal", "damageRoll",
  "damageRollCount", "damageRolls", "damageTotal", "otherDamageTotal", "bonusDamageTotal", "damageDetail",
  "otherDamageDetail", "bonusDamageDetail", "isHit", "isHitEC", "isCritical", "isFumble", "targets", "targetUuids",
  "hitTargetUuids", "hitECTargetUuids", "currentAction", "damageList", "saveAttribution", "saveDisplayData"]);
function rollChange(change) {
  if (!change || !Object.keys(change).every(key => rollFields.has(key))) return false;
  return Object.entries(change.flags ?? {}).every(([scope, flags]) => {
    if (!flags) return false;
    if (scope === "khuzoe-automations") return Object.keys(flags).every(key => ["attackResult","compact"].includes(key));
    if (scope === "khuzoe-hud") return Object.keys(flags).every(key => ["childAttack", "reducedId", "outcomes"].includes(key));
    if (scope === "midi-qol") return Object.keys(flags).every(key => midiFields.has(key)
      || (key === "GMOnlyAttackRoll" && flags[key] === false));
    return scope === "dnd5e" && Object.keys(flags).every(key => key === "roll" || key === "targets");
  });
}

// Skip redraws only when every open log has an unloaded row, or when
// the only new data is the result after reactions. Leave all visibility,
// notification, content and ownership changes to Foundry.
function alreadyProjected(chat,message,change) {
  if (!message.visible || !message.isContentVisible || !rollChange(change)) return false;
  const rows = [chatRow(chat,message.id)];
  if (chat.popout?.rendered) rows.push(chatRow(chat.popout,message.id));
  if (rows.some(row => !row || row.classList.contains("deleting"))) return false;
  if (document.getElementById("chat-notifications")?.querySelector('.message[data-message-id="' + CSS.escape(message.id) + '"]')) return false;
  const live = rows.filter(row => !row.classList.contains("khhud-virtual-row"));
  const flags = change.flags?.["khuzoe-automations"];
  if (!live.length && (change.rolls || flags?.attackResult || flags?.compact)) return true;
  if (!live.length) return false;
  const kind = compactAppend(message,change);
  if (kind) return live.every(row => appendCompactRoll(message,row,kind));
  if (!flags?.attackResult || !message.flags?.["khuzoe-automations"]?.compact?.attack ||
      !Object.keys(change).every(k => ["_id","_stats","flags"].includes(k)) ||
      Object.keys(change.flags).length !== 1 || Object.keys(flags).length !== 1) return false;
  const parts = live.map(row => row.querySelector(".khhud-compact-attack"));
  if (parts.some(el => !el)) return false;
  live.forEach((row,i) => {
    showCompactHits(message,row,parts[i]);
    row.dispatchEvent(new Event("khhud-roll-targets-changed",{bubbles:true}));
  });
  return true;
}

export function registerRollPresentation() {
  Hooks.once("ready", () => {
    wrapActions();
    const chat = ui.chat;
    const update = chat.updateMessage.bind(chat);
    const tickets = new WeakMap();
    const queued = new WeakMap();
    Hooks.on("updateChatMessage", (message, change) => {
      const ticket = tickets.get(message);
      if (ticket) ticket.change = change;
    });
    chat.updateMessage = async function(message, options) {
      if (!actions.has(message) && !queued.has(message) && !(game.dice3d && message.isRoll) &&
          !message.flags?.["khuzoe-automations"]?.compact?.attack &&
          !chatRow(chat,message.id)?.classList.contains("khhud-virtual-row")) return update(message, options);
      const ticket = {};
      tickets.set(message, ticket);
      // v14 requests the redraw in _onUpdate, then synchronously dispatches
      // updateChatMessage. DSN marks the animation in that second step.
      await Promise.resolve();
      if (tickets.get(message) === ticket) tickets.delete(message);
      if (game.messages.get(message.id) !== message) return;
      const previous = queued.get(message);
      const notify = !!(options?.notify || previous?.notify);
      // Khuzoe can be awaiting somebody else's reaction. Keep the attack and
      // damage controls usable, regardless of the lifetime of the action.
      const compact = message.flags?.["khuzoe-automations"]?.compact?.attack;
      const delay = message.isContentVisible && rollChange(ticket.change) &&
        (compact ? diceOnly(message) : pendingRoll(message));
      if (!delay) {
        queued.delete(message);
        if (!notify && !previous) {
          try { if (alreadyProjected(chat,message,ticket.change)) return; }
          catch (error) { console.warn("Khuzoe HUD | Ripristino aggiornamento chat",error); }
        }
        return update(message, { ...options, notify });
      }
      if (previous) {
        previous.notify = notify;
        return previous.done;
      }
      const entry = { notify };
      queued.set(message, entry);
      entry.done = (async () => {
        let pending = delay;
        while (pending) {
          await pending;
          if (queued.get(message) !== entry || game.messages.get(message.id) !== message) return;
          pending = compact ? null : pendingRoll(message);
        }
        queued.delete(message);
        return update(message, { ...options, notify: entry.notify });
      })();
      return entry.done;
    };
  });
  Hooks.on("diceSoNiceRollComplete", id => {
    const message = game.messages.get(id);
    if (!message?._dice3danimating) reveal(message);
    finish(message);
  });
  Hooks.on("deleteChatMessage", message => { reveal(message); release(message); });
}
