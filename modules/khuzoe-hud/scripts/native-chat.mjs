import {targetMedia} from "./target-media.mjs";
import {bindSaveDetails} from "./save-details.mjs";

const scope = "khuzoe-automations";
const state = message => message?.flags?.[scope];
const visible = doc => !!doc?.isContentVisible && doc.visible !== false;
const typeOf = doc => doc?.flags?.dnd5e?.roll?.type ?? doc?.rolls?.[0]?.options?.rollType;
const hidden = '[hidden], [aria-hidden=true], [data-concealed], .secret-roll, .secret:not(.revealed), .hidden, .dsn-hide, .khhud-reduced-duplicate, [style*="display: none"], [style*="display:none"]';
const unavailable = el => !el || el.closest(game.user.isGM ? hidden : hidden + ", .gm-only");
const label = (it, en) => game.i18n.lang === "it" ? it : en;
function node(tag, name, text) {
  const el = document.createElement(tag);
  el.className = name;
  if (text != null) el.textContent = text;
  return el;
}

export function nativeReport(doc) {
  const flags = state(doc), report = flags?.combatReport;
  if (!visible(doc) || !flags?.receipt || report?.version !== 1 || !Array.isArray(report.entries) ||
      !doc.whisper?.length || !doc.whisper.every(id => id === doc.author?.id || game.users.get(id)?.isGM) ||
      !(game.user.isGM || doc.isAuthor)) return;
  return report;
}

export function linkedRoll(parent, child) {
  if (!visible(parent) || !visible(child) || !parent.id || child.id === parent.id || state(child)?.actionOrigin !== parent.id) return;
  const type = typeOf(child);
  if (type === "save" && state(child).saveTarget) return "save";
  if (child.author?.id !== parent.author?.id || child.flags?.dnd5e?.originatingMessage !== parent.id) return;
  if (type === "attack") return "attack";
  if (["damage","healing"].includes(type)) return "damage";
}

export function attackResult(source) {
  if (!visible(source)) return;
  const own = state(source)?.attackResult;
  if (own) return own;
  const rolls = globalThis.dnd5e?.registry?.messages?.get(source.id,"attack");
  if (!rolls?.length) return;
  const last = rolls.at(-1);
  if (linkedRoll(source,last) === "attack") return state(last)?.attackResult;
}

// Use exactly the viewer's roll markup. Never reconstruct a formula from a
// concealed Roll or copy application controls onto another message.
const boundRolls = new WeakSet();
export function bindRollDetails(copy) {
  if(boundRolls.has(copy))return;
  const total=copy.querySelector(".dice-total");
  if (!total || !copy.querySelector(".dice-formula, .dice-tooltip, .dice-tooltip-collapser")) return;
  boundRolls.add(copy);
  copy.removeAttribute("data-action");
  copy.setAttribute("role","button");
  copy.tabIndex=0;
  copy.setAttribute("aria-expanded",String(copy.classList.contains("expanded")));
  copy.title=label("Mostra o nascondi formula e dadi","Show or hide formula and dice");
  const toggle=event=>{
    if(event.target.closest("a, button, input, select, [contenteditable=true]"))return;
    if(event.type==="keydown"&&(event.repeat||!["Enter"," "].includes(event.key)))return;
    event.preventDefault();
    event.stopPropagation();
    copy.setAttribute("aria-expanded",String(copy.classList.toggle("expanded")));
  };
  copy.addEventListener("click",toggle);
  copy.addEventListener("keydown",toggle);
}
function copyRoll(roll, type) {
  const copy = roll.cloneNode(true);
  for (const extra of copy.querySelectorAll(".khhud-token-echo, [data-action], damage-application, .targets-tray")) {
    if (extra.dataset.action === "expandRoll" || extra.matches(".dice-total, .dice-result, .dice-tooltip-collapser")) extra.removeAttribute("data-action");
    else extra.remove();
  }
  copy.removeAttribute("data-action");
  for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
  copy.removeAttribute("id");
  copy.classList.add("midi-" + type + "-roll");
  return copy;
}

function targetInfo(uuid) {
  if (typeof uuid !== "string" || !/^Scene\.\w+\.Token\.\w+$/.test(uuid)) return;
  const token = fromUuidSync(uuid,{strict:false});
  if (!token || (!game.user.isGM && (token.hidden || token.object?.isVisible === false))) return;
  return token;
}

function targetRow(token, passed, badge, outcome, name = token.name) {
  const row = node("li","target midi-qol-target-select");
  if (token.id) row.dataset.id = token.id;
  if (token.uuid) row.dataset.uuid = token.uuid;
  row.tabIndex = 0;
  if (typeof passed === "boolean") row.classList.add(passed ? "success" : "failure");
  const img = token.texture?.src;
  if (img) row.append(targetMedia(img,"khhud-target-portrait"));
  row.append(node("span","name",name));
  if (badge) row.append(badge);
  row.title = [name,outcome].filter(Boolean).join(" · ");
  row.setAttribute("aria-label",row.title);
  row.addEventListener("mouseenter",() => token.object?._onHoverIn?.(new MouseEvent("mouseover"),{hoverOutOthers:false}));
  row.addEventListener("mouseleave",() => token.object?._onHoverOut?.(new MouseEvent("mouseout")));
  return row;
}

function addHitTargets(group, doc, row) {
  const result = state(doc)?.attackResult;
  if (!Array.isArray(result?.hits)) return;
  const targets = new Map();
  for (const el of row.querySelectorAll(".targets-tray li.target")) {
    for (const id of [el.dataset.uuid, el.dataset.id]) if (id && !targets.has(id)) targets.set(id,el);
  }
  for (const {uuid,hit} of result.hits) {
    const token = targetInfo(uuid);
    if (!token) continue;
    const outcome = hit ? label("Colpito","Hit") : label("Mancato","Miss");
    const original = targets.get(uuid) ?? targets.get(token.id);
    const ac = original?.querySelector(".ac");
    const target = targetRow(token,hit,!unavailable(ac) && ac.cloneNode(true),outcome);
    target.classList.add("midi-qol-hit-class");
    target.dataset.miss = String(!hit);
    group.append(target);
  }
}

function saveRow(token, doc, roll) {
  const total = roll.querySelector(".dice-total");
  const value = [...total.childNodes].find(n => n.nodeType === 3 && /^[-+−]?\d+$/.test(n.textContent.trim()))?.textContent.trim();
  if (!value) return;
  const passed = total.matches(".success,.critical") ? true : total.matches(".failure,.fumble") ? false : doc.rolls?.[0]?.isSuccess;
  const tag = node("span","midi-qol-save-indicators");
  const badge = node("span","midi-qol-save-total",value);
  const panel = node("span","midi-qol-save-tooltip");
  const detail = copyRoll(roll,"save");
  detail.classList.add("expanded");
  panel.append(detail);
  badge.append(panel); tag.append(badge);
  const outcome = typeof passed === "boolean" ? passed ? label("Superato","Success") : label("Fallito","Failure") : "";
  const target = targetRow(token,passed,tag,[value,outcome].filter(Boolean).join(" · "));
  target.classList.add("midi-qol-save-class");
  bindSaveDetails(target);
  return target;
}

function tray(kind,list) {
  const region = node("div","midi-qol-" + kind + "-display");
  region.append(list);
  return region;
}

// A usage card keeps its original HTML. The dnd5e damage renderer replaces
// every .dice-roll, so insert the attack only after that renderer finishes.
// Use the actual dice terms, including discarded faces, without evaluating.
function compactDice(roll, kind) {
  const block = node("div","dice-roll midi-" + kind + "-roll");
  const result = node("div","dice-result");
  const formula = node("div","dice-formula",roll.formula);
  const collapsible = node("div","dice-tooltip-collapser");
  const tooltip = node("div","dice-tooltip");
  for (const die of roll.dice ?? []) {
    const data = die.getTooltipData?.();
    if (!data) continue;
    const part = node("section","tooltip-part"), dice = node("div","dice");
    const list = node("ol","dice-rolls");
    for (const face of data.rolls) list.append(node("li","roll " + face.classes,face.result));
    const total = node("div","total");
    total.append(node("span","label",data.flavor || data.formula),node("span","value",data.total));
    dice.append(list,total);
    part.append(dice);
    tooltip.append(part);
  }
  collapsible.append(tooltip);
  const total = node("h4","dice-total",roll.total);
  if (roll.isCritical) total.classList.add("critical");
  if (roll.isFumble) total.classList.add("fumble");
  result.append(formula,collapsible,total);
  block.append(result);
  return block;
}

function rollPart(kind, title, rolls, styled) {
  const part = node("div","midi-qol-" + kind + "-roll");
  part.append(node("div","midi-roll-label",title));
  for (const roll of rolls) {
    if (styled) bindRollDetails(roll);
    else roll.dataset.action = "expandRoll";
    part.append(roll);
  }
  return part;
}

const attackSources = new WeakMap();
export function drawCompactAttack(message, html, styled) {
  const compact = state(message)?.compact;
  if (!compact?.attack || !visible(message) || message.type !== "usage" ||
      !message.rolls?.length || message.blind || message.whisper?.length) return;
  const content = html.querySelector(".message-content");
  const card = content?.querySelector(".chat-card.activation-card");
  if (!card || card.querySelector(".khhud-compact-attack")) return;
  const buttons = card.querySelector(":scope > .card-buttons");
  const results = node("div","midi-results khhud-native-results khhud-compact-attack");
  const [attack,...damage] = message.rolls;
  const heading = attack.isCritical ? label("Critico","Critical hit") :
    attack.isFumble ? label("Fallimento critico","Fumble") : label("Attacco","Attack");
  results.append(rollPart("attack",heading,[compactDice(attack,"attack")],styled));
  const source = message._source?.rolls?.[0];
  if (typeof source === "string") attackSources.set(results,{source,id:compact.attack});
  if (damage.length && compact.damage === compact.attack) {
    const native = content.querySelector(":scope > .dice-roll");
    const rolls = native ? [copyRoll(native,"damage")] : damage.map(r => compactDice(r,"damage"));
    results.append(rollPart("damage",label("Danni","Damage"),rolls,styled));
    native?.remove();
    // HP and undo belong to the separate, access-controlled receipt.
    if (styled) content.querySelector(":scope > damage-application")?.remove();
  }
  showCompactHits(message, html, results);
  // D&D5e can also append its pre-reaction evaluation after this projection.
  // Mark only compact attacks so a late native tray cannot duplicate the HUD.
  content.dataset.khhudCompactAttack = "";
  for (const tray of content.querySelectorAll(":scope > .targets-tray")) tray.remove();
  if (buttons && !unavailable(buttons)) {
    buttons.dataset.khhudRollControls = "";
    buttons.prepend(results);
  } else card.append(results);
  return results;
}

// Only the append-only, public workflow generated by compact-chat.mjs. A
// replacement roll, changed audience or unknown flag needs native enrichment.
export function compactAppend(message, change) {
  const flags = change?.flags?.[scope], patch = flags?.compact;
  const compact = state(message)?.compact;
  if (!patch || !compact?.attack || typeof compact.attack !== "string" ||
      !Object.keys(change).every(k => ["_id","_stats","rolls","flags"].includes(k)) ||
      Object.keys(change.flags).length !== 1 || Object.keys(flags).length !== 1 ||
      Object.keys(patch).length !== 1 || !Array.isArray(change.rolls) ||
      !visible(message) || message.type !== "usage" || message.blind || message.whisper?.length ||
      message.flags?.dnd5e?.activity?.type !== "attack" || message.flags.dnd5e.roll?.damageOnSave ||
      message.flags["midi-qol"] || message.flags["khuzoe-hud"]?.reducedId) return;
  const [attack,...damage] = message.rolls;
  if (!(attack instanceof CONFIG.Dice.D20Roll) || change.rolls.length !== message.rolls.length ||
      message.rolls.some(r => !r._evaluated || !Number.isFinite(r.total) ||
        r.options?.rollMode && !["public","publicroll"].includes(r.options.rollMode))) return;
  if (patch.attack === compact.attack && !damage.length && !compact.damage) return "attack";
  if (patch.damage === compact.attack && compact.damage === compact.attack && damage.length &&
      damage.every(r => r instanceof CONFIG.Dice.DamageRoll)) return "damage";
}

// Keep the original application buttons, focus, expanded d20, art and custom
// elements. D&D5e replaces every .dice-roll when combining damage types, so
// let it work off-screen and transfer only its viewer-specific breakdown.
export function appendCompactRoll(message, row, kind) {
  const content = row.querySelector(".message-content[data-khhud-activity]");
  const card = content?.querySelector(".chat-card.activation-card");
  if (unavailable(card) || unavailable(card.querySelector(".card-header")) ||
      row.matches(".deleting, .khhud-reduced-duplicate") ||
      content.querySelector(":scope > .dice-roll, .khhud-native-results:not(.khhud-compact-attack)")) return false;
  const current = card.querySelector(".khhud-compact-attack");
  if (kind === "attack") {
    if (current) return false;
    const results = drawCompactAttack(message, row, true);
    if (!results) return false;
    results.dataset.khhudProjected = "attack";
    return true;
  }
  const base = attackSources.get(current);
  if (!base || base.id !== state(message).compact.attack || base.source !== message._source?.rolls?.[0] ||
      unavailable(current) || current.querySelector(".midi-qol-damage-roll") ||
      typeof message._enrichDamageTooltip !== "function") return false;
  const scratch = node("div","");
  scratch.append(node("div","message-content"));
  message._enrichDamageTooltip(message.rolls.slice(1),scratch);
  const native = scratch.querySelector(".message-content > .dice-roll");
  if (unavailable(native) || !native.querySelector(".dice-total")) return false;
  const block = rollPart("damage",label("Danni","Damage"),[copyRoll(native,"damage")],true);
  current.append(block);
  current.dataset.khhudProjected = "damage";
  return true;
}

// A compact card deliberately omits public hits when dnd5e hides results.
// Use the original target names for the GM until the matching private report
// arrives. Never infer a hit from AC or consult the viewer's live selection.
export function compactTargets(message, report) {
  if (!game.user.isGM || !visible(message) || message.blind || message.whisper?.length ||
      !state(message)?.compact?.attack || state(message)?.attackResult?.hits?.length) return [];
  const entries = report?.source === message.id ? report?.entries : null;
  const targets = Array.isArray(entries) && entries.length ? entries : message.flags.dnd5e?.targets;
  if (!Array.isArray(targets)) return [];
  return targets.flatMap(t => {
    const name = typeof t?.name === "string" && t.name.trim();
    if (!name) return [];
    const uuid = typeof t.uuid === "string" ? t.uuid : "";
    const img = targets !== entries && typeof t.img === "string" ? t.img : "";
    const hit = targets === entries && typeof t.hit === "boolean" ? t.hit : undefined;
    return [{name, uuid, img, hit}];
  });
}

// Keep the D&D5e layout and the same open tray while damage or a private
// receipt arrives. Handle the toggle here so a portrait click never folds it.
function compactTray(results, list, privateRow) {
  let tray = results.querySelector(":scope > .khhud-compact-targets");
  if (!list.childElementCount) { tray?.remove(); return; }
  if (!tray) {
    tray = node("div","card-tray targets-tray collapsible collapsed khhud-compact-targets");
    const header = node("label","roboto-upper");
    header.tabIndex = 0;
    header.setAttribute("role","button");
    header.setAttribute("aria-expanded","false");
    header.append(node("i","fa-solid fa-bullseye"),node("span","khhud-target-summary"),
      node("span","khhud-target-count","1 " + game.i18n.localize("KHUZOE_HUD.History.AttackOne")),
      node("i","fa-solid fa-caret-down"));
    for (const icon of header.querySelectorAll("i")) icon.setAttribute("aria-hidden","true");
    const content = node("div","collapsible-content");
    content.inert = true;
    const toggle = event => {
      event.preventDefault();
      event.stopPropagation();
      content.inert = tray.classList.toggle("collapsed");
      header.setAttribute("aria-expanded",String(!content.inert));
      const popout = tray.closest(".chat-popout");
      if (popout) popout.style.height = "";
    };
    header.addEventListener("click",toggle);
    header.addEventListener("keydown",event => {
      if (!event.repeat && ["Enter"," "].includes(event.key)) toggle(event);
    });
    content.addEventListener("click",event => event.stopPropagation());
    tray.append(header,content);
    results.prepend(tray);
  }
  tray.classList.toggle("gm-only",privateRow);
  tray.classList.toggle("midi-qol-hits-display",!privateRow);
  const names = [...list.children].map(el => el.querySelector(".name")?.textContent).filter(Boolean);
  const summary = tray.querySelector(".khhud-target-summary");
  summary.textContent = names.join(" · ") || game.i18n.localize("DND5E.TargetPl");
  summary.title = summary.textContent;
  tray.lastElementChild.replaceChildren(list);
  return tray;
}

// A private report identifies a token, while the initial snapshot often
// identifies the actor. Resolve the latter only if exactly one linked token
// exists in the recorded scene. Never use the current user's selection.
function linkedTarget(message, uuid) {
  const id = /^Actor\.(\w+)$/.exec(uuid)?.[1];
  if (!id || !message.speaker?.scene) return;
  const scene = game.scenes?.get(message.speaker.scene);
  if (!scene) return;
  const tokens = game.actors?.get(id)?.getDependentTokens({scenes:scene, linked:true, concreteOnly:true});
  if (tokens?.length === 1) return tokens[0];
}

function snapshotArmor(ac) {
  if (ac !== null && !Number.isFinite(ac)) return;
  const badge = node("div","ac");
  badge.append(node("i","fas fa-shield-halved"),node("span","",ac ?? "∞"));
  return badge;
}

const privateTargets = new WeakMap();
export function syncCompactTargets(message, results, report) {
  const targets = compactTargets(message, report);
  const current = results.querySelector(":scope > .khhud-compact-targets.gm-only");
  if (!targets.length) { current?.remove(); return; }
  const key = JSON.stringify(targets);
  if (current && privateTargets.get(current) === key) return;
  const list = node("ul","unlist evaluation wrapper");
  const recorded = message.flags.dnd5e?.targets;
  const snapshots = new Map();
  if (Array.isArray(recorded)) for (const t of recorded) if (t?.uuid) snapshots.set(t.uuid,t);
  for (const {name,uuid,img,hit} of targets) {
    const tokenUuid = uuid.replace(/^(Scene\.\w+\.Token\.\w+)\.Actor\.\w+$/, "$1");
    const token = targetInfo(tokenUuid) ?? linkedTarget(message,uuid);
    const snapshot = snapshots.get(uuid) ?? (token?.actorLink ? snapshots.get("Actor." + token.actorId) : undefined);
    const outcome = hit === undefined ? "" : hit ? label("Colpito","Hit") : label("Mancato","Miss");
    const row = targetRow(token ?? {uuid,texture:{src:img}},hit,snapshotArmor(snapshot?.ac),outcome,name);
    list.append(row);
  }
  privateTargets.set(compactTray(results,list,true),key);
}

export function showCompactHits(message, html, results) {
  if (game.user.isGM && !state(message)?.attackResult?.hits?.length) {
    syncCompactTargets(message,results);
    return;
  }
  const hits = node("ul","unlist evaluation wrapper");
  if (game.user.isGM || game.settings.get("dnd5e","attackRollVisibility") !== "none") addHitTargets(hits,message,html);
  compactTray(results,hits,false);
}

// Reconcile only the generated children. A late damage roll should not
// detach an already expanded attack, focus, tooltip or custom element.
function reconcile(parent, desired) {
  for (let i=0; i<desired.length; i++) {
    const current = parent.children[i];
    if (current !== desired[i]) parent.insertBefore(desired[i], current ?? null);
  }
  while (parent.childElementCount > desired.length) parent.lastElementChild.remove();
}

// A per-log index handles history, popouts and document replacements. Removing
// the parent must reveal the original rows again, without editing chat data.
export function nativeCards(byId, membership = () => {}, groups = new Map()) {
  const parents = new WeakMap(), watches = new WeakMap();
  const rendered = new WeakMap();
  function attach(row, joined) {
    if (row.classList.contains("khhud-native-attached") === joined) return;
    row.classList.toggle("khhud-native-attached",joined);
    membership(row,joined);
  }
  function visibleRolls(row) {
    return [...row.querySelectorAll(".message-content .dice-roll")].filter(roll => !unavailable(roll.querySelector(".dice-total")));
  }
  function draw(id) {
    const parent = byId.get(id), source = game.messages.get(id);
    const card = parent?.querySelector(".message-content .chat-card.activation-card");
    const children = groups.get(id);
    const old = card?.querySelector(".khhud-native-results:not(.khhud-compact-attack)");
    const previous = card?.querySelector("[data-khhud-generated]");
    function clear() {
      old?.remove();
      if (previous && !previous.childElementCount) previous.remove();
    }
    if (!children?.size) { clear(); return; }
    const display = visible(source) && !unavailable(card) && !unavailable(card.querySelector(".card-header"));
    const joined = new Set();
    const results = old ?? node("div","midi-results khhud-native-results");
    const parts = [], saves = [];
    if (display) {
      const hits = node("ul","evaluation wrapper");
      const slots = new Map();
      for (const row of children) {
        const doc = game.messages.get(row.dataset.messageId);
        const kind = linkedRoll(source,doc);
        const watch = watches.get(row);
        watch.consume(watch.observer.takeRecords());
        if (!kind || watch.masked) continue;
        const rolls = visibleRolls(row);
        watch.visible = rolls;
        if (!rolls.length) continue;
        const cached = rendered.get(row);
        const same = cached && cached.owner === old && cached.doc === doc && cached.kind === kind
          && cached.rolls.length === rolls.length && rolls.every((roll,i) => roll === cached.rolls[i]);
        if (kind === "save") {
          const token = rolls.length === 1 && targetInfo(state(doc)?.saveTarget);
          if (!token) continue;
          const name = token.name, img = token.texture?.src, passed = doc.rolls?.[0]?.isSuccess;
          let view;
          if (same && token === cached.token && name === cached.name && img === cached.img && passed === cached.passed) {
            view = cached.view;
          } else {
            view = saveRow(token,doc,rolls[0]);
            if (!view) continue;
            rendered.set(row,{owner:results,doc,kind,rolls,view,token,name,img,passed});
          }
          saves.push(view);
          joined.add(row);
          continue;
        }
        // Leave older rerolls separately accessible in history.
        slots.set(kind,{rolls,doc,row,block:same ? cached.view : null});
      }
      for (const kind of ["attack","damage"]) {
        const info = slots.get(kind);
        if (!info) continue;
        const {rolls,doc,row} = info;
        let block = info.block;
        if (!block) {
          block = node("div","midi-qol-" + kind + "-roll");
          const heading = kind === "attack" ? label("Attacco","Attack") :
            typeOf(doc) === "healing" ? label("Cure","Healing") : label("Danni","Damage");
          block.append(node("div","midi-roll-label",heading));
          const expanded = old && [...old.querySelectorAll(".dice-roll.expanded")].some(el => el.dataset.khhudRoll === doc.id);
          for (const roll of rolls) {
            const copy = copyRoll(roll,kind);
            copy.dataset.khhudRoll = doc.id;
            for (const badge of copy.querySelectorAll("khhud-kept-die")) badge.message = doc;
            if (expanded) copy.classList.add("expanded");
            bindRollDetails(copy);
            block.append(copy);
          }
          rendered.set(row,{owner:results,doc,kind,rolls,view:block});
        }
        if (kind === "attack") addHitTargets(hits,doc,row);
        joined.add(row);
        parts.push(block);
      }
      if (hits.childElementCount) parts.push(tray("hits",hits));
      if (saves.length) {
        const region = old?.querySelector(":scope > .midi-qol-saves-display") ?? tray("saves",node("ul","evaluation wrapper"));
        reconcile(region.firstElementChild, saves);
        parts.push(region);
      }
      if (parts.length) {
        let buttons = card.querySelector(":scope > .card-buttons");
        if (!buttons) {
          buttons = node("div","card-buttons");
          buttons.dataset.khhudGenerated = "";
          card.querySelector(".card-header").after(buttons);
        }
        if (slots.has("attack") && buttons.dataset.khhudRollControls === undefined) buttons.dataset.khhudRollControls = "";
        if (!unavailable(buttons)) {
          reconcile(results, parts);
          if (results.parentElement !== buttons) buttons.prepend(results);
        } else joined.clear();
      }
    }
    if (!joined.size) clear();
    for (const row of children) {
      if (!joined.has(row)) rendered.delete(row);
      attach(row,joined.has(row));
    }
  }
  return (added,removed) => {
    const dirty = new Set();
    for (const row of removed) {
      const id = parents.get(row);
      watches.get(row)?.observer.disconnect();
      watches.delete(row);
      rendered.delete(row);
      if (groups.has(row.dataset.messageId)) dirty.add(row.dataset.messageId);
      if (!id) continue;
      parents.delete(row); row.classList.remove("khhud-native-attached");
      const set = groups.get(id);
      set?.delete(row);
      if (!set?.size) groups.delete(id);
      dirty.add(id);
    }
    for (const row of added) {
      const key = row.dataset.messageId;
      if (groups.has(key)) dirty.add(key);
      const id = state(game.messages.get(key))?.actionOrigin;
      if (!id || id === key || typeof id !== "string") continue;
      if (!groups.has(id)) groups.set(id,new Set());
      groups.get(id).add(row); parents.set(row,id);
      dirty.add(id);
      // Invalidate copies when Foundry replaces or edits source markup.
      // Always recheck the document, row and token visibility before reuse.
      const watch = {
        masked: !!unavailable(row),
        consume(records) {
          if (records.some(r => r.target !== row || r.type !== "attributes")) rendered.delete(row);
          const before = this.masked;
          this.masked = !!unavailable(row);
          return before !== this.masked;
        }
      };
      watch.observer = new MutationObserver(records => {
        const changed = watch.consume(records);
        if (!row.isConnected) return;
        if (changed) return draw(id);
        // A dice module can conceal just the total inside an otherwise
        // visible message. Withdraw its copy immediately, also on replacement.
        if (watch.masked || !watch.visible || !records.some(r => r.type === "childList" ||
          (r.type === "attributes" && r.target !== row &&
            ["class","hidden","aria-hidden","data-concealed","style"].includes(r.attributeName)))) return;
        const now = visibleRolls(row);
        if (now.length !== watch.visible.length || now.some((roll,i) => roll !== watch.visible[i])) draw(id);
      });
      watches.set(row,watch);
      watch.observer.observe(row,{attributeFilter:["class","hidden","aria-hidden","data-concealed","style"],childList:true});
      const content = row.querySelector(".message-content");
      if (content) watch.observer.observe(content,{subtree:true,attributes:true,childList:true,characterData:true});
    }
    for (const id of dirty) draw(id);
    return [...dirty].map(id => byId.get(id)).filter(Boolean);
  };
}
