import { readHistoryRows } from "./history-cards.mjs";

const scope = "khuzoe-hud";
const flags = message => message?.flags?.[scope] ?? {};
const idOf = ref => typeof ref === "string" ? ref.replace(/^ChatMessage\./, "") : ref?.id;
const messageOf = ref => game.messages.get(idOf(ref));

function sourceId(ref) {
  const doc = messageOf(ref);
  return idOf(doc?.flags?.dnd5e?.originatingMessage ?? flags(doc).sourceMessageId ?? ref);
}

export function concentrationLink(message) {
  const state = flags(message);
  const request = state.concentrationRequest;
  return state.concentrationSource ?? (request && flags(messageOf(request)).concentrationSource);
}

function wrap(target, object, method, fn) {
  const original = object?.[method];
  if (typeof original !== "function") return;
  if (globalThis.libWrapper?.register) {
    libWrapper.register(scope, `${target}.${method}`, fn, "WRAPPER");
  } else {
    object[method] = function(...args) { return fn.call(this, original.bind(this), ...args); };
  }
}

export function registerConcentration() {
  const nativeUpdates = new WeakMap();
  const committed = new WeakMap();
  const challenges = new WeakMap();
  const pendingSources = new WeakMap();
  const dispatched = new Map();
  const waiting = new Map();
  let creatingChallenge;
  function persistLink(roll, id) {
    if (!roll.canUserModify(game.user, "update")) return;
    roll.setFlag(scope, "concentrationSource", id).catch(error => console.warn("Khuzoe HUD | Concentration roll", error));
  }
  // A fast roll can finish before the initiating client has tagged the prompt.
  // The elected GM (or the author when alone) completes the durable link.
  Hooks.on("createChatMessage", roll => {
    const state = flags(roll);
    if (!state.concentrationRequest || state.concentrationSource || (game.users.activeGM ?? roll.author)?.id !== game.user.id) return;
    const id = concentrationLink(roll);
    if (id) return persistLink(roll, id);
    const requestId = state.concentrationRequest;
    if (!waiting.has(requestId)) {
      const rolls = new Set();
      waiting.set(requestId, rolls);
      setTimeout(() => { if (waiting.get(requestId) === rolls) waiting.delete(requestId); }, 30000);
    }
    waiting.get(requestId).add(roll.id);
  });
  Hooks.on("deleteChatMessage", doc => {
    waiting.delete(doc.id);
    const id = flags(doc).concentrationRequest;
    const entries = waiting.get(id);
    if (entries?.delete(doc.id) && !entries.size) waiting.delete(id);
  });
  Hooks.on("dnd5e.preApplyDamage", (_actor, amount, updates, options) => {
    const ref = options?.originatingMessage ?? options?.khuzoeConcentrationSource;
    if (!ref) return;
    const id = sourceId(ref);
    if (id && amount > 0 && updates) nativeUpdates.set(updates, id);
  });
  Hooks.on("ready", () => {
    const wrapActor = (name, fn) => wrap("CONFIG.Actor.documentClass.prototype", CONFIG.Actor.documentClass.prototype, name, fn);
    // D&D5e passes the exact update delta, but drops its originatingMessage
    // option at Actor.update. Carry only the ID through the database operation.
    wrapActor("update", function(wrapped, changes, options, ...rest) {
      const id = nativeUpdates.get(changes);
      return wrapped(changes, id ? { ...options, khuzoeConcentrationSource: id } : options, ...rest);
    });
    wrapActor("challengeConcentration", function(wrapped, ...args) {
      const challenge = {};
      const previous = creatingChallenge;
      creatingChallenge = challenge;
      try { challenge.result = wrapped(...args); }
      finally { creatingChallenge = previous; }
      challenges.set(this, challenge);
      // onUpdateHP emits damageActor immediately after starting this challenge.
      // A manual challenge never carries over into a later damage operation.
      queueMicrotask(() => { if (challenges.get(this) === challenge) challenges.delete(this); });
      return challenge.result;
    });
    // Midi creates its automatic prompt synchronously inside challengeConcentration.
    // By the next microtask damageActor has identified the exact HP operation.
    wrap("CONFIG.ChatMessage.documentClass", CONFIG.ChatMessage?.documentClass, "create", function(wrapped, data, ...rest) {
      const challenge = creatingChallenge;
      if (!challenge || !data?.content?.includes('data-type="midi-concentration"')) return wrapped(data, ...rest);
      return Promise.resolve().then(() => {
        if (challenge.source) {
          const tagged = { ...data.flags?.[scope], concentrationSource: challenge.source };
          data = { ...data, flags: { ...data.flags, [scope]: tagged } };
        }
        return wrapped(data, ...rest);
      });
    });
    wrapActor("rollConcentration", function(wrapped, config = {}, dialog = {}, message = {}) {
      // Match Midi's RPC at entry, before it suppresses message creation in
      // D&D5e, opens the dialog, and ultimately publishes the roll itself.
      if (config.legacy === false && !config.event && message.create === true && message.rollMode === "gm") {
        const key = `${this.uuid}:${config.target}`;
        const entries = dispatched.get(key);
        if (entries?.size === 1) {
          const [id] = entries;
          foundry.utils.setProperty(message, `data.flags.${scope}.concentrationRequest`, id);
        }
        dispatched.delete(key);
      }
      return wrapped(config, dialog, message);
    });
  });
  Hooks.on("updateActor", (_actor, changes, options, userId) => {
    const id = options?.khuzoeConcentrationSource ?? options?.khuzoeReducedSource;
    if (id && userId === game.user.id) committed.set(changes, id);
  });
  Hooks.on("dnd5e.damageActor", (actor, _loss, changes, userId) => {
    const challenge = challenges.get(actor);
    const id = committed.get(changes);
    if (!challenge || !id || userId !== game.user.id) return;
    challenge.source = id;
    challenges.delete(actor);
    Promise.resolve(challenge.result).then(request => {
      if (!request || flags(request).concentrationSource === id) return;
      // Redrawing an automatic prompt before Midi has claimed it could open
      // the same save dialog twice. Persist the link after its dispatch.
      if (request.content?.includes('data-type="midi-concentration"') && !request.flags?.["midi-qol"]?.concentrationRolled) {
        pendingSources.set(request, id);
        return;
      }
      return request.setFlag(scope, "concentrationSource", id);
    })
      .catch(error => console.warn("Khuzoe HUD | Concentration request", error));
  });
  // Midi marks a particular request as dispatched before asking its chosen
  // owner to roll. Its socket forwards actor and DC but omits the request UUID.
  Hooks.on("updateChatMessage", (request, changes, _options, userId) => {
    const source = changes.flags?.[scope]?.concentrationSource;
    if (source && waiting.has(request.id)) {
      for (const id of waiting.get(request.id)) {
        const roll = game.messages.get(id);
        if (roll && !flags(roll).concentrationSource) persistLink(roll, source);
      }
      waiting.delete(request.id);
    }
    if (changes.flags?.["midi-qol"]?.concentrationRolled !== true || !request.isContentVisible) return;
    if (!request.content?.includes('data-type="midi-concentration"')) return;
    const pendingSource = pendingSources.get(request);
    if (pendingSource) {
      pendingSources.delete(request);
      request.setFlag(scope, "concentrationSource", pendingSource).catch(error => console.warn("Khuzoe HUD | Concentration request", error));
    }
    const dc = Number(/\bdata-dc="(\d+)"/.exec(request.content)?.[1]);
    const actor = request.getAssociatedActor?.();
    if (!actor || !Number.isFinite(dc)) return;
    const owner = globalThis.MidiQOL?.playerForActor?.(actor);
    if ((owner?.active ? owner.id : userId) !== game.user.id) return;
    const key = `${actor.uuid}:${dc}`;
    const entries = dispatched.get(key) ?? new Set();
    dispatched.set(key, entries);
    entries.add(request.id);
    setTimeout(() => {
      entries.delete(request.id);
      if (!entries.size && dispatched.get(key) === entries) dispatched.delete(key);
    }, 15000);
  });
  Hooks.on("dnd5e.preRollConcentration", (config, _dialog, message) => {
    const card = config.event?.target?.closest?.(".chat-message[data-message-id]");
    const explicit = card?.dataset.messageId ?? config.midiOptions?.itemCardUuid ?? config.workflow?.itemCardUuid
      ?? config.originatingMessage ?? message.data?.flags?.dnd5e?.originatingMessage;
    const ref = explicit && messageOf(explicit);
    let request = messageOf(message.data?.flags?.[scope]?.concentrationRequest);
    let source;
    if (ref?.content?.includes('data-action="concentration"')) request = ref;
    else if (explicit) source = sourceId(explicit);
    if (!source && !request) return;
    if (request) foundry.utils.setProperty(message, `data.flags.${scope}.concentrationRequest`, request.id);
    source ??= flags(request).concentrationSource;
    if (source) foundry.utils.setProperty(message, `data.flags.${scope}.concentrationSource`, source);
  });
}

// Only project details already visible to this viewer. Keep the original
// document for Midi, DSN, per-client opt-out, and paged-out parent cards.
export function concentrationRows(log, byId, attachedTo = new Map()) {
  const groups = new Map();
  const copies = new Map();
  const copyOrigins = new WeakMap();
  const keys = new WeakMap();
  const attached = "khhud-concentration-attached";
  const concealed = ".dsn-hide, .khhud-reduced-duplicate, .hidden, [hidden], [aria-hidden=true], [data-concealed], .secret:not(.revealed)";
  const label = () => game.i18n.localize("DND5E.Concentration");
  function info(el) {
    const doc = game.messages.get(el.dataset.messageId);
    const state = flags(doc);
    if (!doc?.isContentVisible || doc.visible === false || el.matches(concealed)) return;
    if (!el.checkVisibility({ visibilityProperty: true })) return;
    if (state.reduced && doc.author?.isGM) {
      const row = state.reduced.targets?.find(t => Number.isFinite(t.save));
      if (row) return { name: row.name, total: row.save, passed: row.passed, id: state.reducedFrom };
      return;
    }
    if (doc.rolls?.length) {
      const total = el.querySelector(".dice-roll .dice-total");
      if (!total || total.closest(concealed) || !total.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
      const text = [...total.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent.trim()).join("");
      if (!/^-?\d+$/.test(text)) return;
      const passed = total.matches(".success, .critical") ? true : total.matches(".failure, .fumble") ? false : null;
      const actions = [...el.querySelectorAll(".message-content button[data-action]")].filter(button =>
        !button.closest(concealed) && button.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      return { name: doc.alias, total: text, passed, id: doc.id, request: state.concentrationRequest, actions };
    }
    if (!doc.content?.includes('data-action="concentration"')) return;
    const button = el.querySelector('button[data-action="concentration"]:not([hidden], :disabled)');
    return { name: doc.alias, id: doc.id, prompt: true, dispatched: doc.flags?.["midi-qol"]?.concentrationRolled === true,
      button: button?.checkVisibility({ visibilityProperty: true }) ? button : null };
  }
  function refresh(key, touched) {
    const group = groups.get(key);
    if (!group) return;
    const previousHost = group.section?.closest(".chat-message");
    if (previousHost) touched.add(previousHost);
    group.section?.remove();
    group.section = null;
    const source = readHistoryRows(group.parents, () => [...group.parents].find(el => {
      const doc = game.messages.get(el.dataset.messageId);
      return el.parentElement === log && doc?.isContentVisible && doc.visible !== false && !el.matches(concealed)
        && el.checkVisibility({ visibilityProperty: true });
    }));
    const host = source?.querySelector(":scope > .message-content");
    const results = new Map(), resolved = new Set(), rows = [];
    for (const el of group.children) {
      el.classList.remove(attached);
      attachedTo.delete(el);
      touched.add(el);
    }
    if (!host) return;
    readHistoryRows(group.children, () => {
      for (const el of group.children) {
        const entry = info(el);
        if (!entry) continue;
        entry.messageId = el.dataset.messageId;
        rows.push(el);
        if (entry.request) resolved.add(entry.request);
        if (!results.has(entry.id) || entry.request) results.set(entry.id, entry);
      }
    });
    if (!rows.length) return;
    const section = document.createElement("section");
    section.className = "khhud-concentration";
    for (const entry of results.values()) {
      if (entry.prompt && (entry.dispatched || resolved.has(entry.id))) continue;
      const row = document.createElement("div");
      row.dataset.khhudConcentrationMessage = entry.messageId;
      const icon = document.createElement("dnd5e-icon");
      icon.setAttribute("src", "systems/dnd5e/icons/svg/statuses/concentrating.svg");
      icon.setAttribute("aria-label", label());
      const title = document.createElement("span");
      if (entry.name) {
        title.textContent = `– ${entry.name}`;
        title.title = entry.name;
      }
      const value = document.createElement(entry.button ? "button" : "strong");
      if (entry.button) {
        value.type = "button";
        value.textContent = game.i18n.localize("DND5E.Roll");
        value.addEventListener("click", () => entry.button.click());
      } else {
        value.textContent = entry.prompt ? "…" : entry.total;
        if (typeof entry.passed === "boolean") {
          value.dataset.khhudPassed = String(entry.passed);
          const outcome = game.i18n.localize(`KHUZOE_HUD.${entry.passed ? "SavePassed" : "SaveFailed"}`);
          value.setAttribute("aria-label", `${entry.total} · ${outcome}`);
        }
      }
      row.append(icon, title, value);
      section.append(row);
      // A failed save can offer legendary resistance. Delegate to its native
      // button so the system updates the saving throw, not the attack.
      for (const action of entry.actions ?? []) {
        const control = document.createElement("button");
        control.dataset.khhudConcentrationMessage = entry.messageId;
        control.type = "button";
        control.textContent = action.innerText.trim() || action.ariaLabel || action.title || game.i18n.localize("DND5E.Action");
        control.disabled = action.disabled;
        control.addEventListener("click", () => action.click());
        section.append(control);
      }
    }
    if (section.childElementCount) {
      host.append(section);
      group.section = section;
      touched.add(source);
    }
    for (const el of rows) {
      el.classList.add(attached);
      attachedTo.set(el, source);
    }
  }
  return (added, removed) => {
    const affected = new Set(), touched = new Set();
    for (const el of removed) {
      const key = keys.get(el);
      if (key) {
        groups.get(key)?.children.delete(el);
        el.classList.remove(attached);
        attachedTo.delete(el);
        keys.delete(el);
        affected.add(key);
      }
      const parent = copyOrigins.get(el) ?? el.dataset.messageId;
      if (copies.get(parent) === el) copies.delete(parent);
      if (groups.get(parent)?.parents.delete(el)) affected.add(parent);
    }
    for (const el of added) {
      const doc = game.messages.get(el.dataset.messageId);
      if (!doc) continue;
      const state = flags(doc);
      if (state.reducedFrom && doc.author?.isGM) {
        copies.set(state.reducedFrom, el);
        copyOrigins.set(el, state.reducedFrom);
      }
      const key = concentrationLink(doc) ?? (doc.author?.isGM && state.reduced?.concentrationSource);
      if (key && key !== doc.id) {
        if (!groups.has(key)) groups.set(key, { parents: new Set(), children: new Set() });
        const group = groups.get(key);
        group.children.add(el);
        keys.set(el, key);
        const privateRow = byId.get(key);
        if (privateRow) group.parents.add(privateRow);
        const copy = copies.get(key);
        if (copy) group.parents.add(copy);
        affected.add(key);
      }
      const parent = copyOrigins.get(el) ?? doc.id;
      if (groups.has(parent)) { groups.get(parent).parents.add(el); affected.add(parent); }
    }
    for (const key of affected) {
      refresh(key, touched);
      if (!groups.get(key)?.children.size) groups.delete(key);
    }
    return touched;
  };
}
