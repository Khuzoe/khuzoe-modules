import { paintTogether } from "./visual-batch.mjs";
import { cssImageUrl } from "./artwork.mjs";
import { isCheckRollType } from "./check-speaker.mjs";
import { damageByType } from "./damage.mjs";

const hidden = '[hidden], [aria-hidden="true"], [data-concealed], .hidden, .secret:not(.revealed), .secret-roll, [style*="display: none"], [style*="display:none"]';

function rollType(message) {
  return message?.flags?.dnd5e?.roll?.type ?? message?.rolls?.[0]?.options?.rollType;
}

function speakerKey(message) {
  const { scene, token, actor } = message.speaker ?? {};
  if (scene && token) return `Scene.${scene}.Token.${token}`;
  const midi = message.flags?.["midi-qol"];
  return actor ? `Actor.${actor}` : midi?.attackingTokenUuid || midi?.sourceActorUuid;
}

function targetSet(entries) {
  if (!Array.isArray(entries) || !entries.length) return;
  const ids = entries.map(entry => typeof entry === "string" ? entry : entry?.uuid);
  if (ids.some(id => !id)) return;
  return [...new Set(ids.map(id => id.replace(/^(Scene\.[^.]+\.Token\.[^.]+)\.Actor\.[^.]+$/, "$1")))].sort();
}

function recordedTargets(message) {
  const midi = message.flags?.["midi-qol"];
  return targetSet(midi?.targets) ?? targetSet(midi?.targetUuids) ?? targetSet(message.flags?.dnd5e?.targets);
}

function audience(message) {
  const recipients = [...(message.whisper ?? [])].sort();
  // The author is also an implicit recipient of a whisper.
  return [!!message.blind, recipients, message.blind || recipients.length ? message.author?.id : null];
}

// A public copy can compare two attacks without publishing any token UUIDs.
export function reducedAttackGroup(message, placedTargets) {
  const actor = speakerKey(message);
  const recorded = recordedTargets(message);
  const placed = targetSet(placedTargets);
  const hasTokens = recorded?.every(id => id.startsWith("Scene."));
  if (!hasTokens && recorded && placed && placed.length < recorded.length) return null;
  const targets = hasTokens ? recorded : placed ?? recorded;
  if (!actor || !targets) return null;
  return opaqueKey(JSON.stringify([actor, targets, audience(message)]));
}

export function opaqueKey(value) {
  let hash = 14695981039346656037n;
  for (let i = 0; i < value.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 1099511628211n);
  return hash.toString(36);
}

// Public summaries carry only an opaque identity. Linked tokens can share a
// character; two unlinked creatures created from one sheet remain distinct.
export function actorSignature(message) {
  let actor = message.flags?.["midi-qol"]?.attackingTokenUuid || speakerKey(message);
  if (!actor) actor = message.getAssociatedActor?.()?.uuid;
  if (!actor) return null;
  const token = /^Scene\.([^.]+)\.Token\.([^.]+)(?:\.Actor\.[^.]+)?$/.exec(actor);
  if (token) {
    const doc = game.scenes?.get(token[1])?.tokens?.get(token[2]);
    const id = doc?.actorId ?? message.speaker?.actor;
    actor = doc?.actorLink && id ? `Actor.${id}` : `Scene.${token[1]}.Token.${token[2]}`;
  }
  return opaqueKey(actor);
}

export function isActorAction(message, element) {
  const dnd = message.flags?.dnd5e;
  const ic = globalThis.CONST?.CHAT_MESSAGE_STYLES?.IC;
  return !!(rollType(message) || message.rolls?.length || dnd?.activity || dnd?.item
    || message.flags?.["midi-qol"]?.attackRoll || (ic != null && message.style === ic)
    || element.querySelector(".chat-card, .rest-card"));
}

export function actorGroupKey(message, element) {
  if (!message?.isContentVisible || message.visible === false || element.matches(hidden)) return;
  const flags = message.flags ?? {};
  if (flags["midi-qol"]?.undoDamage || (!game.user.isGM && element.matches(".gm-only"))) return;
  const reduced = flags["khuzoe-hud"]?.reduced;
  if (reduced && !message.author?.isGM) return;
  if (!reduced && !isActorAction(message, element)) return;
  const actor = reduced ? reduced.actorGroup || (reduced.attackGroup && `legacy:${reduced.attackGroup}`) : actorSignature(message);
  if (actor) return JSON.stringify([actor, audience(message)]);
}

function isAttack(message, element) {
  return !!message.flags?.["khuzoe-hud"]?.reduced?.attack || rollType(message) === "attack"
    || ["attack", "midiAttack"].includes(message.flags?.dnd5e?.activity?.type) || !!message.flags?.["midi-qol"]?.attackRoll
    || (!rollType(message) && !message.flags?.dnd5e?.activity?.type
      && !!element.querySelector(".midi-qol-attack-roll .dice-total, .card-buttons button[data-action='rollAttack']"));
}

export function attackGroupKey(message, element, compactRows) {
  if (!message?.isContentVisible || message.visible === false || element.matches(hidden) || !isAttack(message, element)) return;
  const flags = message.flags ?? {};
  const reduced = flags["khuzoe-hud"]?.reduced;
  const viewers = audience(message);
  if (reduced) {
    if (message.author?.isGM && reduced.attack && reduced.attackGroup) return JSON.stringify(["reduced", viewers, reduced.attackGroup]);
    return;
  }
  const midi = flags["midi-qol"];
  const actor = speakerKey(message);
  if (!actor || midi?.undoDamage) return;
  const recorded = recordedTargets(message);
  if (game.user.isGM && recorded?.every(id => id.startsWith("Scene."))) return JSON.stringify(["attack", viewers, actor, recorded]);
  const rows = compactRows ?? [...element.querySelectorAll(".targets-tray li.target[data-id], .targets-tray li.target[data-uuid]")];
  if (rows.some(row => row.closest(game.user.isGM ? hidden : `${hidden}, .gm-only`))) return;
  const ids = rows.map(row => row.dataset.id && message.speaker?.scene
    ? `Scene.${message.speaker.scene}.Token.${row.dataset.id}` : row.dataset.uuid);
  const targets = targetSet(ids) ?? (game.user.isGM ? recorded : null);
  if (targets && (!recorded || targets.length >= recorded.length)) return JSON.stringify(["attack", viewers, actor, targets]);
}

const attackButton = '.card-buttons button[data-action="rollAttack"]';
const damageButton = '.card-buttons button[data-action="rollDamage"]';
const attackTargets = ".midi-qol-hits-display li.target, .targets-tray li.target[data-miss], .khhud-public-tray li.khhud-public-target";
const controlNames = ["attack", "damage", "targets"];

export function activitySignature(message) {
  const flags = message.flags ?? {};
  const activity = flags.dnd5e?.activity;
  const item = flags.dnd5e?.item;
  const itemId = item?.uuid || flags["midi-qol"]?.itemUuid || item?.id;
  const id = activity?.uuid || flags["midi-qol"]?.activityUuid || message.getAssociatedActivity?.()?.uuid
    || (itemId && activity?.id && JSON.stringify([itemId, activity.id]));
  return id ? opaqueKey(id) : null;
}

function attackParts(message, el, ability) {
  const state = message.flags?.["khuzoe-hud"];
  const reduced = state?.reduced;
  const identity = ability || (reduced?.title && JSON.stringify([reduced.title, reduced.icon]));
  const concealed = game.user.isGM ? hidden : `${hidden}, .gm-only`;
  const visible = node => node && !node.closest(concealed);
  // Private compact trays deliberately have no data-miss. Use their exact
  // identities even if D&D5e appends another evaluation after rendering.
  const compact = message.flags?.["khuzoe-automations"]?.compact?.attack && el.querySelector(".khhud-compact-targets");
  const rows = compact ? [...compact.querySelectorAll("li.target")] : [...el.querySelectorAll(attackTargets)];
  const ids = rows.map(row => row.dataset.id || row.dataset.uuid || (!compact && row.querySelector(".name")?.textContent));
  const result = el.querySelector(".midi-qol-attack-roll .dice-total, .midi-attack-roll .dice-total")
    ?? (rollType(message) === "attack" && el.querySelector(".message-content > .dice-roll .dice-total"));
  const attackRolled = reduced ? Number.isFinite(reduced.attack?.total) : visible(result) && !!result.textContent.trim();
  const damage = el.querySelector(":is(.midi-qol-damage-roll, .midi-qol-other-damage-roll, .midi-qol-bonus-damage-roll) .dice-total");
  const targets = reduced?.targets ?? Object.values(state?.outcomes ?? {});
  const outcome = Number.isFinite(reduced?.rolledDamage) || !!damage?.textContent.trim()
    || targets.some(t => t.hp || t.temp || Number.isFinite(t.save) || typeof t.passed === "boolean")
    || !!el.querySelector(".midi-qol-saves-display li[data-id], .khhud-concentration")
    || (!reduced && !!damageByType(message).size);
  const rolled = attackRolled || visible(damage);
  return { identity, group: attackGroupKey(message, el, compact ? rows : undefined), compact: !!compact, attackRolled, outcome, rolled,
    attack: visible(el.querySelector(attackButton)), damage: visible(el.querySelector(damageButton)),
    targets: rows.length && rows.every(visible) && ids.every(Boolean) ? JSON.stringify(ids.sort()) : null };
}

function refreshNearbyBanner(el) {
  const marker = el.querySelector("khhud-wiki-banner");
  if (marker?.nearChat) queueMicrotask(() => marker.refresh());
}

function activitySections(members, kept, parts) {
  // Native damage rolls sometimes carry only the originating message ID.
  // Resolve it within this visible actor/audience run.
  const abilities = new Map(members.map(el => [el.dataset.messageId, parts.get(el).ability]));
  const sections = new Map();
  const unresolved = new Set();
  function add(el) {
    const { ability, origin, banner } = parts.get(el);
    if (!ability && origin && !abilities.has(origin)) unresolved.add(origin);
    const id = ability || abilities.get(origin) || el;
    const section = sections.get(id) ?? { rows: [], hasBanner: false };
    // Map iteration follows insertion order. Reinsert the section at its latest use.
    sections.delete(id);
    sections.set(id, section);
    if (banner && !section.hasBanner && el.hasAttribute("data-khhud-repeat-ability")) refreshNearbyBanner(el);
    el.toggleAttribute("data-khhud-repeat-ability", section.hasBanner);
    section.hasBanner ||= banner;
    section.rows.push(el);
    return section.rows;
  }
  for (const el of kept) add(el);
  const ordered = Array.from(sections.values()).flatMap(section => section.rows);
  function append(el) {
    abilities.set(el.dataset.messageId, parts.get(el).ability);
    const block = add(el);
    let firstChanged = ordered.length;
    if (block.length > 1 && ordered.at(-1) !== block.at(-2)) {
      firstChanged = ordered.indexOf(block[0]);
      ordered.splice(firstChanged, block.length - 1);
      for (let i = 0; i < block.length - 1; i++) ordered.push(block[i]);
    }
    ordered.push(el);
    return firstChanged;
  }
  return { ordered, unresolved, append };
}

function setAttackCount(el, count) {
  const badge = el.querySelector(".khhud-target-count");
  if (!badge) return;
  const label = game.i18n.localize(count === 1 ? "KHUZOE_HUD.History.AttackOne" : "KHUZOE_HUD.History.AttackMany");
  const text = count + " " + label;
  if (badge.textContent !== text) badge.textContent = text;
}

export function clearSeriesPresentation(el) {
  if (el.hasAttribute("data-khhud-attack-series")) setAttackCount(el,1);
  el.removeAttribute("data-khhud-obsolete-attack");
  el.removeAttribute("data-khhud-attack-series");
  el.removeAttribute("data-khhud-superseded");
  el.removeAttribute("data-khhud-series-light");
  el.removeAttribute("data-khhud-series-outline");
  el.removeAttribute("data-khhud-series-crop");
  el.removeAttribute("data-khhud-repeat-ability");
  el.style.removeProperty("--khhud-series-art");
  el.style.removeProperty("--khhud-series-fill");
}

// Keep the target heading on the first compact attack in a run. The latest
// eligible attack and damage buttons still belong to their original messages.
export function rollGroups(log, attached, setPosition, hasReceipt = () => false, onTailChange, moveCheckTail) {
  const keys = new WeakMap();
  const parts = new WeakMap();
  const checkSlots = new WeakMap();
  const checkAtSlot = new WeakMap();
  let active;
  let tailChecks;

  function readParts(el) {
    const message = game.messages.get(el.dataset.messageId);
    // A bulk deletion may remove the document before its chat row and
    // pending microtasks disappear on another client.
    if (!message) { parts.set(el, { ability: null, attack: null, banner: false }); return; }
    const reduced = message.flags?.["khuzoe-hud"]?.reduced;
    const ability = reduced ? reduced.activityGroup : activitySignature(message);
    const banner = el.querySelector(".chat-card > .description > .khhud-banner");
    parts.set(el, { ability, origin: message.flags?.dnd5e?.originatingMessage,
      banner: !!banner && !banner.closest(game.user.isGM ? hidden : `${hidden}, .gm-only`),
      attack: isAttack(message, el) ? attackParts(message, el, ability) : null });
  }
  function transparent(el) {
    if (el.classList.contains("khhud-virtual-row")) return false;
    return attached.has(el) || el.matches(".dsn-hide, .khhud-native-attached, .khhud-reduced-duplicate, .khhud-concentration-attached, [hidden], .hidden, [aria-hidden='true'], [style*='display: none'], [style*='display:none']");
  }
  function chronologicalNeighbor(el, direction) {
    let other = el?.[direction];
    while (other && transparent(other)) other = other[direction];
    return other;
  }
  function groupKeys(el) {
    if (!el || !el.dataset.messageId || el.classList.contains("khhud-virtual-row")) return;
    if (!keys.has(el)) {
      const doc = game.messages.get(el.dataset.messageId);
      if (!doc) return;
      const actor = actorGroupKey(doc, el);
      const checkAudience = actor && isCheckRollType(rollType(doc)) && !doc.flags?.["khuzoe-hud"]?.reduced
        ? JSON.stringify(audience(doc)) : null;
      keys.set(el, { actor, checkAudience });
    }
    return keys.get(el);
  }
  const key = el => groupKeys(el)?.actor;
  const slotOf = el => checkSlots.get(el) ?? el;
  const atSlot = el => checkAtSlot.get(el) ?? el;
  function neighbor(el, direction) {
    return atSlot(chronologicalNeighbor(slotOf(el), direction));
  }
  function assignSlot(el, slot) {
    if (el === slot) {
      checkSlots.delete(el);
      checkAtSlot.delete(slot);
    } else {
      checkSlots.set(el, slot);
      checkAtSlot.set(slot, el);
    }
  }

  // Reorder only uninterrupted checks with the same audience. The normal actor
  // grouping then walks these visual slots, including the actions at either edge.
  function orderChecks(candidates, dirty) {
    const visited = new Set();
    for (const candidate of candidates) {
      if (!candidate || visited.has(candidate)) continue;
      const viewers = !transparent(candidate) && groupKeys(candidate)?.checkAudience;
      if (!viewers) {
        if (checkSlots.delete(candidate)) dirty.add(candidate);
        checkAtSlot.delete(candidate);
        continue;
      }
      let first = candidate;
      let prev = chronologicalNeighbor(first, "previousElementSibling");
      while (groupKeys(prev)?.checkAudience === viewers) {
        first = prev;
        prev = chronologicalNeighbor(first, "previousElementSibling");
      }
      const slots = [];
      const byActor = new Map();
      let contiguousFrom = 0;
      for (let el = first; groupKeys(el)?.checkAudience === viewers; el = chronologicalNeighbor(el, "nextElementSibling")) {
        visited.add(el);
        if (slots.length && slots.at(-1) !== el.previousElementSibling) contiguousFrom = slots.length;
        slots.push(el);
        const actor = key(el);
        const checks = byActor.get(actor) ?? [];
        checks.push(el);
        // Move the entire actor group to its latest check, retaining roll order inside it.
        byActor.delete(actor);
        byActor.set(actor, checks);
      }
      let index = 0;
      for (const checks of byActor.values()) {
        for (const el of checks) {
          const slot = slots[index++];
          if (slotOf(el) !== slot) dirty.add(el);
          assignSlot(el, slot);
        }
      }
      // An action at the left edge can join a card after it moves. Keep that
      // case on the normal boundary-repair path.
      if (!slots.at(-1).nextElementSibling && !byActor.has(key(prev))) {
        tailChecks = { viewers, byActor, slots, contiguousFrom, series: new Map() };
      }
    }
  }

  function setSeams(el, before, after) {
    const promoted = !before && el.hasAttribute("data-khhud-roll-follow");
    el.toggleAttribute("data-khhud-roll-follow", before);
    el.toggleAttribute("data-khhud-roll-next", after);
    if (promoted) refreshNearbyBanner(el);
  }

  // A roll can be regrouped on attack, hit, damage and receipt. Its paper
  // colour only depends on the head's last damage colour or sender colour.
  // Cache it per head and read CSS once after the current writes, never once
  // for every follow-up. A newer series (or arriving cover) wins the frame.
  const leaves = new WeakMap();
  function paper(head, series) {
    const tone = head.style.getPropertyValue("--khhud-element-end") ||
      head.style.getPropertyValue("--khhud-element") || head.style.getPropertyValue("--khhud-sender-color");
    let entry = leaves.get(head);
    if (!entry || entry.tone !== tone) {
      entry = {tone};
      leaves.set(head, entry);
    }
    if (entry.fill === undefined) {
      paintTogether(head, writes => {
        if (leaves.get(head) !== entry || head.hasAttribute("data-khhud-roll-follow") ||
            !head.hasAttribute("data-khhud-roll-next")) return;
        const fill = getComputedStyle(head).getPropertyValue("--khhud-leaf").trim();
        writes.push(() => {
          if (leaves.get(head) !== entry || series.head !== head) return;
          entry.fill = fill;
          if (series.fill === fill) return;
          series.fill = fill;
          for (const row of series.sections.ordered) row.style.setProperty("--khhud-series-fill", fill);
        });
      }, entry);
    }
    return entry.fill ?? "";
  }

  function readSurface(series) {
    const head = series.sections.ordered[0];
    const texture = head.querySelector(":scope > .khhud-banner-texture[data-khhud-foot], :scope > .message-content > .khhud-banner-texture[data-khhud-foot]");
    if (texture?.dataset.khhudFoot) leaves.delete(head);
    const fill = texture?.dataset.khhudFoot || paper(head, series);
    const art = cssImageUrl(texture?.firstElementChild?.getAttribute("src"));
    const light = !!texture?.hasAttribute("data-khhud-light-body");
    const outline = !!texture?.hasAttribute("data-khhud-outline-body");
    if (series.head !== head || series.fill !== fill || series.art !== art || series.light !== light || series.outline !== outline) {
      series.head = head;
      series.fill = fill;
      series.art = art;
      series.light = light;
      series.outline = outline;
      return true;
    }
    return false;
  }

  function paintSurface(series, el, index) {
    if (series.art) {
      const direction = index % 2 ? "up" : "down";
      if (el.dataset.khhudSeriesCrop !== direction) el.dataset.khhudSeriesCrop = direction;
    } else el.removeAttribute("data-khhud-series-crop");
    if (el.style.getPropertyValue("--khhud-series-art") !== series.art) el.style.setProperty("--khhud-series-art", series.art);
    if (el.style.getPropertyValue("--khhud-series-fill") !== series.fill) el.style.setProperty("--khhud-series-fill", series.fill);
    el.toggleAttribute("data-khhud-series-light", series.light);
    el.toggleAttribute("data-khhud-series-outline", series.outline);
  }

  function present(series, firstChanged = 0, moved = false) {
    const { members, kept, sections: { ordered } } = series;
    const tail = ordered.at(-1);
    if (readSurface(series)) firstChanged = 0;
    if (series.anchor) {
      onTailChange?.(series.anchor.tail);
      if (firstChanged && ordered[firstChanged - 1] === series.anchor.tail) firstChanged--;
      series.anchor.tail = tail;
    } else {
      series.anchor = {
        tail,
        get head() { return series.head; },
        refreshSurface() {
          if (readSurface(series)) series.sections.ordered.forEach((row, index) => paintSurface(series, row, index));
        }
      };
    }
    for (let i = moved ? 0 : firstChanged; i < ordered.length; i++) {
      const el = ordered[i];
      setPosition(el, tail, slotOf(kept[i]), i === 0 ? members : undefined, series.anchor);
      if (i < firstChanged) continue;
      setSeams(el, i > 0, el !== tail);
      el.toggleAttribute("data-khhud-attack-series", !!parts.get(el).attack);
      paintSurface(series, el, i);
    }
  }

  function syncControls(series, appended) {
    const { kept } = series;
    const latest = series.controls ??= new Map();
    const changed = appended && new Set([appended]);
    let previous = appended && parts.get(kept.at(-2))?.attack;
    let heading = appended && series.targetHeading;
    for (let i = appended ? kept.length - 1 : 0; i < kept.length; i++) {
      const row = kept[i], info = parts.get(row), current = info.attack;
      info.superseded = 0;
      const sameGroup = current?.identity && current.identity === previous?.identity && current.group === previous?.group;
      if (!sameGroup) latest.clear();
      // A change of actor, audience, activity or target set starts a new heading.
      // Remember the head so appending another roll never scans the run.
      info.attackCount = 1;
      if (!current?.compact || !current.attackRolled || !current.identity || !current.group || !current.targets) heading = null;
      else if (heading && sameGroup && current.targets === previous.targets) {
        info.superseded |= 1 << controlNames.indexOf("targets");
        parts.get(heading).attackCount++;
        changed?.add(heading);
      } else heading = row;
      previous = current;
      if (!current?.identity || !current.group) continue;
      // Only the last holder of a control can change when a roll is appended.
      // Target trays are independent of whether an attack has already rolled.
      for (const [index, name] of controlNames.entries()) {
        if (!current[name] || (name === "targets" ? current.compact : !current.rolled)) continue;
        const id = name === "targets" ? current.targets : name;
        const holder = latest.get(id);
        if (holder) {
          parts.get(holder).superseded |= 1 << index;
          changed?.add(holder);
        }
        latest.set(id, row);
      }
    }
    series.targetHeading = heading;
    for (const row of changed || kept) {
      const info = parts.get(row);
      if (info.attack?.compact) setAttackCount(row,info.attackCount);
      const mask = info.superseded;
      const value = mask ? controlNames.filter((_, i) => mask & (1 << i)).join(" ") : undefined;
      if (row.dataset.khhudSuperseded === value) continue;
      if (value) row.dataset.khhudSuperseded = value;
      else row.removeAttribute("data-khhud-superseded");
    }
  }

  function appendCheck(el) {
    if (!tailChecks || tailChecks.slots.at(-1) !== el.previousElementSibling) return false;
    const { actor, checkAudience } = groupKeys(el);
    const { byActor, slots, series, viewers } = tailChecks;
    const checks = byActor.get(actor);
    const current = series.get(actor);
    if (checkAudience !== viewers || !current || current.sections.unresolved.has(el.dataset.messageId)) return false;
    const moved = actor !== key(el.previousElementSibling);
    if (moved) {
      // Other cards retain their members, controls, banner and seams. Only
      // their slots shift left to make room for the newly used actor at the end.
      let index = slots.indexOf(slotOf(checks[0]));
      let after = false;
      for (const [other, rows] of byActor) {
        if (other === actor) after = true;
        else if (after && rows.length > 1 && !series.has(other)) return false;
      }
      // The log can rotate existing CSS ranks only across consecutive DOM
      // siblings. An attached receipt or an unrevealed roll keeps its own rank.
      if (index >= tailChecks.contiguousFrom) moveCheckTail?.(slots, index, checks.length);
      after = false;
      for (const [other, rows] of byActor) {
        if (other === actor) { after = true; continue; }
        if (!after) continue;
        const card = series.get(other);
        for (let i = 0; i < rows.length; i++) {
          const slot = slots[index++];
          assignSlot(rows[i], slot);
          if (card) setPosition(card.sections.ordered[i], card.anchor.tail, slot, i === 0 ? card.members : undefined, card.anchor);
          else setPosition(rows[i], null, slot);
        }
      }
      for (const row of checks) assignSlot(row, slots[index++]);
      byActor.delete(actor);
      byActor.set(actor, checks);
    }
    slots.push(el);
    checks.push(el);
    readParts(el);
    current.members.push(el);
    // Resolve the head's colour before the browser has hundreds of new CSS
    // positions to process. A plain append shares the batched colour read.
    present(current, current.sections.append(el), moved);
    syncControls(current, el);
    active = current;
    return true;
  }

  return function update(changes, appended) {
    // Only the observer can distinguish a clean chronological append from a
    // replacement, a page, a late result or a deletion in the same mutation batch.
    if (appended?.dataset.messageId && appended.parentElement === log && !appended.nextElementSibling
      && !keys.has(appended) && !transparent(appended)) {
      const state = game.messages.get(appended.dataset.messageId)?.flags?.["khuzoe-hud"];
      if (!(state?.reduced ? state.reduced.retryOf : state?.retryOf)) {
        if (appendCheck(appended)) return;
        if (active && appended.previousElementSibling === active.anchor.tail
          && !active.sections.unresolved.has(appended.dataset.messageId) && key(appended) === active.key) {
          tailChecks = undefined;
          readParts(appended);
          active.members.push(appended);
          const firstChanged = active.sections.append(appended);
          present(active, firstChanged);
          syncControls(active, appended);
          return;
        }
      }
    }
    active = undefined;
    tailChecks = undefined;
    const dirty = new Set();
    const grouped = new Set();
    // D&D5e can post damage as its own ChatMessage. Its registry supplies
    // the ordered children without scanning chat history.
    const linked = new Map();
    function outcomes(id) {
      if (!linked.has(id)) {
        const attacks = new Set();
        let lastAttack;
        for (const child of globalThis.dnd5e?.registry?.messages?.get(id) ?? []) {
          if (!child.isContentVisible || child.visible === false || !child.rolls?.some(roll => Number.isFinite(roll.total))) continue;
          const type = rollType(child);
          if (type === "attack") lastAttack = child.id;
          else if (["damage", "healing", "save", "concentration"].includes(type)) attacks.add(lastAttack ?? id);
        }
        linked.set(id, attacks);
      }
      return linked.get(id);
    }
    for (const el of changes) {
      if (el?.nodeType !== 1 || el.parentElement !== log) continue;
      keys.delete(el);
      parts.delete(el);
      dirty.add(el);
      if (attached.has(el)) dirty.add(attached.get(el));
    }
    if (dirty.size === 1 && dirty.has(appended) && !appended.nextElementSibling) {
      const viewers = !transparent(appended) && groupKeys(appended)?.checkAudience;
      const prev = chronologicalNeighbor(appended, "previousElementSibling");
      if (viewers && groupKeys(prev)?.checkAudience === viewers && key(prev) !== key(appended)) orderChecks([appended], dirty);
    } else {
      const candidates = new Set(dirty);
      for (const el of dirty) {
        candidates.add(chronologicalNeighbor(el, "previousElementSibling"));
        candidates.add(chronologicalNeighbor(el, "nextElementSibling"));
      }
      orderChecks(candidates, dirty);
    }
    // A chronological boundary supplied by Foundry may be occupied by another check.
    for (const el of changes) if (el?.parentElement === log) dirty.add(atSlot(el));
    const rows = new Set(dirty);
    for (const el of dirty) {
      rows.add(neighbor(el, "previousElementSibling"));
      rows.add(neighbor(el, "nextElementSibling"));
    }
    for (const el of rows) {
      if (!el?.dataset.messageId || attached.has(el)) continue;
      const own = !transparent(el) && key(el);
      const before = !!own && key(neighbor(el, "previousElementSibling")) === own;
      const after = !!own && key(neighbor(el, "nextElementSibling")) === own;
      if (before || after) grouped.add(el);
      else {
        setPosition(el, null, slotOf(el));
        if (el.hasAttribute("data-khhud-roll-follow") || el.hasAttribute("data-khhud-roll-next")
          || el.hasAttribute("data-khhud-attack-series") || el.hasAttribute("data-khhud-obsolete-attack")) clearSeriesPresentation(el);
        setSeams(el, false, false);
      }
    }
    for (const member of grouped) {
      const group = key(member);
      let first = member;
      let previous = neighbor(first, "previousElementSibling");
      while (key(previous) === group) {
        first = previous;
        previous = neighbor(first, "previousElementSibling");
      }
      const members = [];
      for (let el = first; el && key(el) === group; el = neighbor(el, "nextElementSibling")) {
        grouped.delete(el);
        members.push(el);
        if (!parts.has(el)) readParts(el);
      }

      const retried = new Map();
      const kept = [];
      for (let i = members.length - 1; i >= 0; i--) {
        const el = members[i], { ability, attack } = parts.get(el);
        let obsolete = false;
        if (ability && attack?.attackRolled) {
          const doc = game.messages.get(el.dataset.messageId);
          const id = el.dataset.messageId, origin = doc?.flags?.dnd5e?.originatingMessage;
          if (retried.get(id) === ability && !attack.outcome && !hasReceipt(el)) {
            obsolete = !outcomes(id).size && !(origin && outcomes(origin).has(id));
          }
          const state = doc?.flags?.["khuzoe-hud"];
          const retryOf = state?.reduced ? state.reduced.retryOf : state?.retryOf;
          if (retryOf) retried.set(retryOf, ability);
        }
        el.toggleAttribute("data-khhud-obsolete-attack", obsolete);
        if (obsolete) {
          setPosition(el, null, slotOf(el));
          el.removeAttribute("data-khhud-superseded");
          el.removeAttribute("data-khhud-repeat-ability");
          el.toggleAttribute("data-khhud-roll-follow", true);
          el.removeAttribute("data-khhud-roll-next");
        } else kept.push(el);
      }
      kept.reverse();
      if (kept.length === 1) {
        const head = kept[0];
        clearSeriesPresentation(head);
        setSeams(head, false, false);
        setPosition(head, null, slotOf(head), members);
        continue;
      }
      const canExtend = !retried.size && kept.length === members.length;
      const series = { key: group, members, kept: canExtend ? members : kept, sections: activitySections(members, kept, parts) };
      present(series);
      syncControls(series);
      if (canExtend && !members.at(-1).nextElementSibling) active = series;
      const checks = tailChecks?.byActor.get(group);
      if (canExtend && checks?.length === members.length && checks[0] === members[0]) tailChecks.series.set(group, series);
    }
  };
}
