import {paintTogether} from "./visual-batch.mjs";
import {targetMedia, animatedToken, speakerVideo, upgradePortrait} from "./target-media.mjs";
import {wrapMethod} from "./wrap-method.mjs";
import {drawCompactAttack,nativeReport} from "./native-chat.mjs";
import { damageTypes, hpChange, indexReceiptDamage } from "./damage.mjs";
import { cssImageUrl } from "./artwork.mjs";
import { registerChatComposer } from "./chat-composer.mjs";
import { trackInlineVisibility } from "./inline-visibility.mjs";
import { registerItemSharing } from "./share-item.mjs";
import { registerChatStartup } from "./chat-startup.mjs";
import { registerCheckSpeakers } from "./check-speaker.mjs";
import { bindSaveDetails } from "./save-details.mjs";
import { registerConcentration } from "./concentration.mjs";
import { bindReceiptReversal, syncReceiptState } from "./receipt-reversal.mjs";
import { addTokenLayer, themeFromSpeaker } from "./message-theme.mjs";
import { addCardDeleteOption, registerChatHistory, syncReceiptPalette, watchReceiptGroups } from "./receipt-groups.mjs";
import { nativeDamageMessage, prepareAttackControls, prepareRollSummary, registerRollSummary, rowMutationFilter } from "./roll-summary.mjs";
import { isHiddenChatCopy, registerReducedCards } from "./reduced-cards.mjs";
import { registerAttackRetries } from "./attack-retry.mjs";
import { registerRollPresentation } from "./roll-presentation.mjs";
import { attachWikiBanner, registerWikiBanners, sharedWikiCover, wikiActorForSummary } from "./wiki-banner.mjs";

const tr = key => game.i18n.localize(`KHUZOE_HUD.${key}`);
const number = value => value.toLocaleString(game.i18n.lang, { maximumFractionDigits: 3 });
const signed = value => (value < 0 ? "−" : "+") + number(Math.abs(value));
const receiptRows = ".midi-qol-dmg-row[data-actor-uuid], .midi-qol-dmg-row-classic[data-actor-uuid]";
const midiRolls = ".dice-roll:is(.midi-damage-roll, .midi-other-damage-roll, .midi-bonus-damage-roll)";
const hidden = '[hidden], [aria-hidden="true"], .secret-roll, [style*="display: none"], [style*="display:none"]';
const sourceSummary = ".chat-card > .card-header > header.summary";
const concealedArt = `${hidden}, [data-concealed], .hidden, .secret:not(.revealed), .gm-only`;

// A card can contain several damage rolls or target breakdowns. Share one
// viewport subscription per rendered card and release it when Foundry removes it.
const damageGroups = new WeakMap();
const reflectionLifetime = 60_000;
let visibleDamage;
function updateVisibleDamage(entries) {
  for (const { target, isIntersecting } of entries) {
    const group = damageGroups.get(target);
    if (!group) continue;
    clearTimeout(group.timer);
    const remaining = group.expires - Date.now();
    const reflect = isIntersecting && remaining > 0;
    target.toggleAttribute("data-khhud-reflect", reflect);
    if (reflect) group.timer = setTimeout(() => {
      target.removeAttribute("data-khhud-reflect");
      visibleDamage.unobserve(target);
    }, remaining);
    else if (remaining <= 0) visibleDamage.unobserve(target);
  }
}

class DamageTypesElement extends HTMLElement {
  connectedCallback() {
    this.card = this.closest(".chat-message");
    if (!this.card) return;
    let group = damageGroups.get(this.card);
    if (!group) {
      const timestamp = game.messages.get(this.card.dataset.messageId)?.timestamp;
      const now = Date.now();
      const expires = (Number.isFinite(timestamp) ? Math.min(timestamp, now) : now) + reflectionLifetime;
      damageGroups.set(this.card, group = { count: 0, expires, timer: null });
      if (expires > now) visibleDamage.observe(this.card);
    }
    group.count++;
  }

  disconnectedCallback() {
    if (!this.card) return;
    const group = damageGroups.get(this.card);
    if (--group.count === 0) {
      clearTimeout(group.timer);
      visibleDamage.unobserve(this.card);
      damageGroups.delete(this.card);
      this.card.removeAttribute("data-khhud-reflect");
    }
    this.card = null;
  }
}

function node(tag, cls, text) {
  const element = document.createElement(tag);
  element.className = cls;
  if (text !== undefined) element.textContent = text;
  return element;
}

// Keep the published textContent intact for activity matching and receipt artwork.
function omitAbilityNotes(label) {
  const text = label?.firstChild;
  if (text?.nodeType !== Node.TEXT_NODE || text.nextSibling || !text.data.includes("(")) return;
  const name = text.data;
  const parts = document.createDocumentFragment();
  let depth = 0, start = 0, end = 0;
  for (const match of name.matchAll(/[()]/g)) {
    if (match[0] === "(") {
      if (depth === 0) start = match.index;
      depth++;
    } else if (depth && --depth === 0) {
      const after = match.index + 1;
      if (after === name.length || /[\s.,:;!?]/u.test(name[after])) {
        while (start > end && /\s/u.test(name[start - 1])) start--;
      }
      parts.append(name.slice(end, start), node("span", "khhud-ability-note", name.slice(start, after)));
      end = after;
    }
  }
  if (end) {
    parts.append(name.slice(end));
    label.replaceChildren(parts);
  }
}

function damageBadge(label, icon, amount, reasons = [], color, before) {
  const badge = node("span", "khhud-badge");
  const accent = color?.css ?? color;
  if (typeof accent === "string" && CSS.supports("color", accent)) badge.style.setProperty("--khhud-type-color", accent);
  if (icon) {
    const image = node("img", "khhud-type-icon");
    image.src = icon;
    image.alt = "";
    const emblem = node("span", "khhud-emblem");
    emblem.append(image);
    badge.append(emblem);
  }
  const description = node("span", "khhud-type");
  description.append(node("span", "khhud-type-name", label));
  if (reasons.length) description.append(node("span", "khhud-reasons", reasons.join(" · ")));
  const value = node("span", "khhud-value");
  if (before !== undefined) value.append(node("span", "khhud-before", `${before} → `));
  value.append(node("strong", "khhud-amount", amount));
  badge.append(description, value);
  return badge;
}

function sourceArtwork(message, summary, forPlayerReceipt = false) {
  const title = summary?.querySelector(".name-stacked > .title");
  if (!title || title.closest(hidden) || title.closest(".secret:not(.revealed)")
    || title.querySelector(`${hidden}, .secret:not(.revealed)`)) return;
  const gmView = game.user.isGM && !forPlayerReceipt;
  if (!gmView && (title.closest(concealedArt) || title.querySelector(concealedArt))) return;
  const name = title.textContent.trim();
  if (!name) return;
  const image = summary.querySelector("img.gold-icon");
  const nativeIcon = image && !image.closest(concealedArt)
    ? image.dataset.khhudOriginalIcon ?? image.getAttribute("src") : undefined;
  const activity = nativeIcon && message.getAssociatedActivity?.();
  // An item can have several activities, including unidentified or GM-only ones.
  const named = activity?.name && (name === activity.name || name.endsWith(`: ${activity.name}`));
  const mayUseArt = activity && (gmView || (activity.canConfigure !== false
    && activity.item?.system?.identified !== false && (named || (!forPlayerReceipt && activity.item?.isOwner))));
  return { name, nativeIcon, icon: (mayUseArt && activity._source?.img) || nativeIcon };
}

function setArtwork(image, icon, fallback) {
  image.addEventListener("error", () => {
    if (fallback && fallback !== icon) setArtwork(image, fallback);
    else image.hidden = true;
  }, { once: true });
  image.src = icon;
}

function styleBanner(header, art, image) {
  header.classList.add("khhud-source", "khhud-banner");
  omitAbilityNotes(header.querySelector(".name-stacked > .title, .khhud-source-name"));
  addTokenLayer(header, "khhud-portrait-band");
  // The action and its rolls inherit the same published art. A receipt owns only its banner.
  const surface = () => header.closest(".chat-card") ?? header;
  if (!art.icon) {
    surface().style.removeProperty("--khhud-ability-art");
    header.removeAttribute("data-khhud-ability-art");
    return;
  }
  const artwork = image ?? new Image();
  artwork.classList.add("khhud-ability-image");
  if (!image) {
    artwork.alt = "";
    header.prepend(artwork);
  }
  const updateArt = () => {
    const artURL = artwork.hidden ? "" : cssImageUrl(artwork.src);
    const owner = surface();
    if (owner.style.getPropertyValue("--khhud-ability-art") !== artURL) owner.style.setProperty("--khhud-ability-art", artURL);
    // Keep this decorative state outside the roll observers' visibility attributes.
    header.toggleAttribute("data-khhud-ability-art", !!artURL && artwork.complete && artwork.naturalWidth > 0);
    if (artwork.naturalHeight) header.style.setProperty("--khhud-icon-ratio", String(artwork.naturalWidth / artwork.naturalHeight));
  };
  if (!image || art.icon !== art.nativeIcon) {
    if (image) image.dataset.khhudOriginalIcon = art.nativeIcon;
    setArtwork(artwork, art.icon, art.nativeIcon);
  }
  artwork.addEventListener("load", updateArt);
  artwork.addEventListener("error", updateArt);
  updateArt();
  return artwork;
}

function styleActivitySource(message, content) {
  const summary = content.querySelector(sourceSummary);
  if (!summary || summary.classList.contains("khhud-banner")) return;
  const art = sourceArtwork(message, summary);
  if (!art) return;
  styleBanner(summary, art, summary.querySelector("img.gold-icon"));
  attachWikiBanner(summary, message.getAssociatedActor?.(), message, () => !summary.closest(concealedArt));
  addTokenLayer(summary.closest(".chat-card"), "khhud-card-wash");
  summary.parentElement.classList.remove("collapsible", "collapsed");
}

function compactSaveLabels(content) {
  if (!game.i18n.has("KHUZOE_HUD.SavePromptDC", false)) return;
  for (const button of content.querySelectorAll('.card-buttons button[data-action="rollSave"][data-ability]')) {
    const ability = CONFIG.DND5E.abilities?.[button.dataset.ability]?.label;
    if (!ability) continue;
    const data = { ability, dc: button.dataset.dc };
    // Rewrite only the system's original prompts. Its two spans retain control
    // of DC visibility, including when the GM changes the challenge setting.
    for (const [selector, original, compact] of [
      [".visible-dc", "DND5E.SavingThrowDC", "SavePromptDC"],
      [".hidden-dc", "DND5E.SavePromptTitle", "SavePrompt"]
    ]) {
      const span = button.querySelector(selector);
      if (!span || span.childElementCount || span.textContent.trim() !== game.i18n.format(original, data)) continue;
      span.textContent = game.i18n.format(`KHUZOE_HUD.${compact}`, data);
    }
  }
}

// Foundry constructs a page of chat history off-DOM, then prepends it in one
// operation. Resolve the source after that insertion, when its own card exists.
let visibleSources;
function updateVisibleSources(entries) {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting || !target.isConnected || target.closest(".khhud-grouped-receipt")) continue;
    target.remove();
    target.render?.();
  }
}

class ReceiptSource extends HTMLElement {
  connectedCallback() { visibleSources.observe(this); }
  disconnectedCallback() { visibleSources.unobserve(this); }
}
const pendingSources = new WeakMap();

function receiptSourceId(message) {
  return nativeReport(message)?.source ?? message.flags?.["khuzoe-hud"]?.sourceMessageId ?? message.flags?.dnd5e?.originatingMessage;
}

// Midi creates the player receipt on the GM client. Publish only the image
// intended for that card, independently of access to the underlying roll.
function publishReceiptIcon(message) {
  if (!message.flags?.["midi-qol"]?.playerDamageCard || !game.user.isGM) return;
  const id = receiptSourceId(message);
  const source = id && game.messages.get(id);
  if (!source?.isContentVisible || source.blind || source.flags?.["midi-qol"]?.undoDamage || !source.content) return;
  const item = source.getAssociatedItem?.();
  if (!item || item.system?.identified === false) return;
  const template = document.createElement("template");
  template.innerHTML = source.content;
  const art = sourceArtwork(source, template.content.querySelector(sourceSummary), true);
  if (art?.icon) message.updateSource({ "flags.khuzoe-hud.receiptIcon": art.icon });
}

function receiptBanner(shell, art) {
  const header = node("header", "khhud-source");
  header.append(node("strong", "khhud-source-name", art.name));
  const artwork = styleBanner(header, art);
  shell.prepend(header);
  return { header, artwork };
}

function showPlayerReceiptIcon(message, shell, html, icon) {
  if (!message.flags?.["midi-qol"]?.playerDamageCard || !message.isContentVisible) return;
  themeFromSpeaker(message, html);
  const name = tr("HPRecord");
  const decorate = header => attachWikiBanner(header, message.speaker?.actor && message.getAssociatedActor?.(), message);
  function showDamageIcon() {
    if (!message.isContentVisible || !showRollDetails(message)) return;
    const published = Array.from(shell.querySelectorAll(".khhud-badge .khhud-type-icon[src]"))
      .find(el => !el.closest(concealedArt) && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    if (!published) return;
    const type = published.closest(".khhud-badge").querySelector(".khhud-type-name").textContent;
    const { header, artwork } = receiptBanner(shell, { name, icon: published.src });
    decorate(header);
    header.classList.add("khhud-damage-symbol");
    header.title = game.i18n.format("KHUZOE_HUD.DamageTypeIcon", { type });
    artwork.addEventListener("error", () => header.remove(), { once: true });
  }
  if (icon) {
    const { header, artwork } = receiptBanner(shell, { name, icon });
    decorate(header);
    header.title = tr("AbilityIcon");
    artwork.addEventListener("error", () => {
      header.remove();
      showDamageIcon();
    }, { once: true });
  } else showDamageIcon();
}

async function addResultSource(message, shell, html) {
  const id = receiptSourceId(message);
  const source = id && game.messages.get(id);
  if (!message.isContentVisible) return;
  if (message.flags?.["midi-qol"]?.playerDamageCard && showRollDetails(message)) {
    // Use only damage colours already disclosed in this viewer's receipt.
    const colors = new Set();
    for (const badge of shell.querySelectorAll(".khhud-badge")) {
      if (badge.closest(concealedArt) || !badge.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const color = badge.style.getPropertyValue("--khhud-type-color");
      if (color) colors.add(color);
      if (colors.size === 2) break;
    }
    const [primary, secondary] = colors;
    if (primary) html.style.setProperty("--khhud-receipt-tone", primary);
    if (secondary) html.style.setProperty("--khhud-receipt-end", secondary);
  }
  if (!source?.isContentVisible || source.visible === false || source === message || source.flags?.["midi-qol"]?.undoDamage) {
    const icon = !source?.blind && message.flags?.["khuzoe-hud"]?.receiptIcon;
    return showPlayerReceiptIcon(message, shell, html, icon);
  }
  // Use the viewer's rendered item header, including any redactions, even for older chat history.
  const selector = `.chat-message[data-message-id="${CSS.escape(id)}"]`;
  let original = (html.closest(".chat-log") ?? document).querySelector(selector);
  if (!original) {
    if (!pendingSources.has(source)) pendingSources.set(source, Promise.resolve(source.renderHTML()).finally(() => pendingSources.delete(source)));
    try {
      original = await pendingSources.get(source);
    } catch {
      return showPlayerReceiptIcon(message, shell, html);
    }
  }
  if (!message.isContentVisible || html.classList.contains("khhud-grouped-receipt") || shell.querySelector(":scope > .khhud-source")) return;
  if (source !== game.messages.get(id) || !source.isContentVisible || source.visible === false || !original) {
    return showPlayerReceiptIcon(message, shell, html, !source.blind && message.flags?.["khuzoe-hud"]?.receiptIcon);
  }
  const art = sourceArtwork(source, original.querySelector(sourceSummary));
  if (!art) return showPlayerReceiptIcon(message, shell, html);
  const { header } = receiptBanner(shell, art);
  attachWikiBanner(header, source.getAssociatedActor?.(), message, () => source.isContentVisible);
  if (message.flags?.["midi-qol"]?.playerDamageCard) syncReceiptPalette(html, original);
  themeFromSpeaker(source, original, html);
}

function showRollDetails(message) {
  if (game.user.isGM || !message.author?.isGM || !game.modules.get("midi-qol")?.active) return true;
  const settings = globalThis.MidiQOL?.configSettings?.();
  return !!settings && (settings.gmDamageDisplay ?? "full") === "full";
}

function decorateRoll(roll) {
  if (roll.classList.contains("khhud-roll") || roll.closest(hidden)) return;
  const total = roll.querySelector(".dice-result > .dice-total");
  if (!total || !/^\d+(?:[.,]\d+)?$/.test(total.textContent.trim())) return;
  const inlineIcons = total.querySelectorAll(":scope > .midi-damage-type-icon[src]");
  const healingTypes = Object.values(CONFIG.DND5E.healingTypes ?? {});
  const types = Object.entries({ ...CONFIG.DND5E.damageTypes, ...CONFIG.DND5E.healingTypes });
  let typeCount = 0;
  let healingCount = 0;
  // Style the published subtotals in their own disclosure, alongside the dice that produced them.
  for (const part of roll.querySelectorAll(".dice-tooltip .tooltip-part .total")) {
    if (part.closest(concealedArt) || part.querySelector(concealedArt)) continue;
    const image = part.querySelector("img");
    const nativeLabel = part.querySelector(".label");
    const label = image?.alt || nativeLabel?.textContent.trim();
    const value = part.querySelector(".value");
    if (!label || !value?.textContent.trim()) continue;
    const icon = image?.getAttribute("src");
    const [kind, metadata] = types.find(([, type]) => type.label === label)
      ?? types.find(([, type]) => icon && type.icon === icon) ?? [];
    if (metadata && healingTypes.includes(metadata)) healingCount++;
    const badge = node("khhud-damage-types", "khhud-types khhud-badge khhud-roll-type");
    const color = metadata?.color?.css ?? metadata?.color;
    if (typeof color === "string" && CSS.supports("color", color)) badge.style.setProperty("--khhud-type-color", color);
    if (kind) badge.dataset.khhudKind = kind;
    part.before(badge);
    badge.append(part);
    if (!nativeLabel) value.before(node("span", "label", label));
    else if (!nativeLabel.childElementCount && nativeLabel.textContent !== label) nativeLabel.textContent = label;
    typeCount++;
    for (const inline of inlineIcons) {
      if (inline.getAttribute("src") === (icon ?? metadata?.icon)
        && (!inline.ariaLabel || inline.ariaLabel === label)) inline.classList.add("khhud-repeated-type");
    }
  }
  if (!typeCount) return;
  let key = "Roll";
  if (healingCount) key = healingCount === typeCount ? "HealingRoll" : "MixedRoll";
  total.dataset.khhudLabel = tr(key);
  roll.classList.add("khhud-roll");
}

function damageRollSelector(message) {
  if (!message.rolls?.length || !showRollDetails(message)) return;
  if (message.flags?.["khuzoe-automations"]?.compact?.damage) return ".khhud-compact-attack .midi-damage-roll";
  if (nativeDamageMessage(message)) return ".dice-roll";
  if (message.rolls.some(roll => ["otherDamage", "bonusDamage", "defaultDamage"]
    .includes(roll.options?.["midi-qol"]?.rollType))) return midiRolls;
}

// Take the accent colors from the visible breakdown. Midi can conceal or
// replace a roll independently of rendering the item header.
function themeFromRolls(message, html, content) {
  if (!html.isConnected) return readRollTheme(message, html, content)();
  paintTogether(html, writes => {
    if (html.contains(content) && message === game.messages.get(message.id))
      writes.push(readRollTheme(message, html, content));
  });
}

function readRollTheme(message, html, content) {
  const colors = [];
  let kind;
  if (message.isContentVisible && showRollDetails(message)) {
    for (const badge of content.querySelectorAll(".khhud-roll .khhud-roll-type")) {
      const part = badge.firstElementChild;
      if (!part || part.closest(concealedArt) || part.querySelector(concealedArt)
        || (part.isConnected && !part.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) continue;
      const color = badge.style.getPropertyValue("--khhud-type-color");
      kind ??= badge.dataset.khhudKind;
      if (color && !colors.includes(color)) colors.push(color);
      if (colors.length === 2 && kind) break;
    }
  }
  return () => paintRollTheme(html, colors, kind);
}

function paintRollTheme(html, colors, kind) {
  let paletteChanged = false;
  for (const [key, value] of [["--khhud-element", colors[0]], ["--khhud-element-end", colors[1]]]) {
    if (html.style.getPropertyValue(key) === (value ?? "")) continue;
    html.style.setProperty(key, value ?? "");
    paletteChanged = true;
  }
  if (paletteChanged && html.hasAttribute("data-khhud-roll-next") && !html.hasAttribute("data-khhud-roll-follow"))
    html.dispatchEvent(new Event("khhud-roll-surface-changed", { bubbles: true }));
  if (html.dataset.khhudElement !== kind) {
    if (kind) html.dataset.khhudElement = kind;
    else delete html.dataset.khhudElement;
  }
}

// Midi publishes the target image inside its result row. A native D&D5e attack
// instead records the portrait at roll time alongside the target's actor UUID.
const nativeTarget = ".targets-tray ul.evaluation > li.target[data-uuid][data-miss]";

function targetPortraitLookup(targets) {
  if (!targets?.length) return;
  let byUuid;
  return uuid => {
    if (!byUuid) {
      byUuid = new Map();
      for (const target of targets) if (!byUuid.has(target.uuid)) byUuid.set(target.uuid, target);
    }
    return byUuid.get(uuid);
  };
}

function addNativeTargetPortrait(row, findTarget) {
  if (row.querySelector("khhud-token-video") || row.closest(`${hidden}, [data-concealed], .secret:not(.revealed)`)) return;
  const target = findTarget(row.dataset.uuid);
  if (!target?.img) return;
  if (!game.user.isGM && !globalThis.fromUuidSync(target.uuid, { strict: false })?.testUserPermission?.(game.user, "OBSERVER")) return;
  const image = row.querySelector("img");
  if (image) { if (!image.closest(concealedArt)) upgradePortrait(image,target.img); }
  else row.prepend(targetMedia(target.img,"khhud-target-portrait"));
}

const targetRow = `${nativeTarget}, ul.evaluation > li.midi-qol-target-select`;
const targetTray = ".targets-tray:is(.collapsible, [data-khhud-empty-targets])";

function syncTargetTray(tray) {
  // The system can enrich a nested card after the initial HUD render.
  // Leave native-only attacks, saves and other cards alone.
  if (!tray.classList.contains("khhud-compact-targets") && tray.querySelector("ul.evaluation") &&
      tray.closest(".chat-message")?.querySelector(".khhud-compact-attack .khhud-compact-targets")) {
    tray.remove();
    return;
  }
  const label = tray.querySelector(":scope > label");
  if (!label) return;
  const empty = !tray.querySelector("li.target");
  const status = label.querySelector(".khhud-no-targets");
  if (empty && !status) label.append(node("span", "khhud-no-targets", tr("NoTargets")));
  else if (!empty) status?.remove();
  // D&D5e delegates clicks to the nearest .collapsible. Preserve its open/closed
  // preference and original label so a late Midi target can use the same control.
  tray.toggleAttribute("data-khhud-empty-targets", empty);
  tray.classList.toggle("collapsible", !empty);
}

function prepareTargets(root, findTarget) {
  bindSaveDetails(root);
  for (const tray of root.matches(targetTray) ? [root] : root.querySelectorAll(targetTray)) syncTargetTray(tray);
  const rows = root.matches(targetRow) ? [root] : root.querySelectorAll(targetRow);
  for (const row of rows) {
    if (!row.hasAttribute("tabindex")) row.tabIndex = 0;
    if (findTarget && row.matches(nativeTarget)) addNativeTargetPortrait(row, findTarget);
    const img = row.querySelector(":scope > img");
    if (img && !img.closest(game.user.isGM ? hidden + ", [data-concealed], .secret:not(.revealed)" : concealedArt)) upgradePortrait(img);
  }
}

const echoHost = ".dice-roll:not(.midi-results .dice-roll) > .dice-result";
function addTokenEchoes(root) {
  if (root.matches(echoHost)) addTokenLayer(root, "khhud-token-echo");
  if (root.firstElementChild) {
    for (const host of root.querySelectorAll(echoHost)) addTokenLayer(host, "khhud-token-echo");
  }
}

function decorateActivity(message, html, content) {
  if (content.firstElementChild?.matches(".turn-card, .rest-card")) {
    for (const label of content.querySelectorAll(".activities .activity .name-stacked > :is(.title, .subtitle)")) omitAbilityNotes(label);
  }
  addTokenEchoes(content);
  for (const roll of content.querySelectorAll(".dice-roll")) prepareRollSummary(roll, message);
  let selector = damageRollSelector(message);
  const targets = message.flags?.dnd5e?.targets;
  const hasTargets = Array.isArray(targets) && targets.length > 0;
  prepareTargets(content, targetPortraitLookup(targets));
  const dnd = message.flags?.dnd5e;
  const pendingItem = dnd?.roll && (dnd.item || dnd.originatingMessage);
  if (!selector && !hasTargets && !pendingItem && !content.querySelector(`${sourceSummary}, .midi-buttons, .card-buttons, ${targetTray}, .midi-qol-hits-display, .midi-qol-saves-display`)) return;
  styleActivitySource(message, content);
  compactSaveLabels(content);
  prepareAttackControls(content, message);
  if (selector) {
    content.querySelectorAll(selector).forEach(decorateRoll);
    themeFromRolls(message, html, content);
  }
  if (content.dataset.khhudActivity) return;
  content.dataset.khhudActivity = "true";
  // Only watch the action body. Foundry updates the header clock independently.
  // Our order and art properties do not affect roll visibility. Keep changes
  // from Foundry and other modules, including their CSS custom properties.
  const attack = ["attack", "midiAttack"].includes(dnd?.activity?.type) || dnd?.roll?.type === "attack"
    || message.flags?.["midi-qol"]?.attackRoll || content.querySelector(".midi-qol-attack-roll");
  const filterMutations = (selector || attack) && rowMutationFilter(html);
  const resultNodes = ".midi-qol-attack-roll, .midi-qol-damage-roll, .midi-qol-other-damage-roll, .midi-qol-bonus-damage-roll";
  const targetNodes = `.midi-qol-hits-display, .midi-qol-saves-display, .targets-tray, li.target, .card-buttons, .midi-qol-attack-buttons, .midi-qol-damage-buttons, button[data-action], ${resultNodes}, .dice-total`;
  const observer = new MutationObserver(mutations => {
    const records = filterMutations ? filterMutations(mutations) : mutations;
    if (!records.length) return;
    // The same live usage card may acquire damage after its original render.
    if (!selector && attack && message.flags?.["khuzoe-automations"]?.compact?.damage)
      selector = damageRollSelector(message);
    if (attack && html.isConnected && records.some(record => {
      if (record.type === "attributes") return record.target === html || record.target.matches(targetNodes);
      if (record.type === "characterData") return record.target.parentElement?.matches(".dice-total");
      if (record.target.matches(".dice-total") && [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 3)) return true;
      return [...record.addedNodes, ...record.removedNodes].some(el => el.nodeType === 1
        && (el.matches(targetNodes) || el.querySelector(targetNodes)));
    })) html.dispatchEvent(new Event("khhud-roll-targets-changed", { bubbles: true }));
    if (!message.isContentVisible || html.closest(hidden)) {
      if (selector) themeFromRolls(message, html, content);
      return;
    }
    const inserted = records.some(record => record.type === "childList"
      && Array.from(record.addedNodes).some(el => el.nodeType === 1 && !el.matches("khhud-kept-die, .khhud-types, .khhud-token-layer")));
    if (records.some(record => record.type === "childList" && (record.target.closest("button[data-action]")
      || [...record.addedNodes].some(el => el.nodeType === 1 && (el.matches("button[data-action]") || el.querySelector("button[data-action]")))))) {
      prepareAttackControls(content, message);
    }
    if (inserted) {
      styleActivitySource(message, content);
      compactSaveLabels(content);
    }
    const showDice = selector && showRollDetails(message);
    const findTarget = inserted && targetPortraitLookup(targets);
    for (const record of records) {
      if (record.type !== "childList") continue;
      const tray = record.target.closest(targetTray);
      if (tray) syncTargetTray(tray);
      for (const added of record.addedNodes) {
        if (added.nodeType !== 1 || added.matches("khhud-kept-die, .khhud-types, .khhud-token-layer")) continue;
        addTokenEchoes(added);
        if (added.matches(".dice-roll")) prepareRollSummary(added, message);
        else {
          const roll = added.closest(".dice-roll");
          if (roll) prepareRollSummary(roll, message);
          added.querySelectorAll(".dice-roll").forEach(child => prepareRollSummary(child, message));
        }
        if (added.firstElementChild || added.matches("li.target, .midi-qol-save-total, .midi-qol-save-tooltip")) prepareTargets(added, findTarget);
        if (showDice) {
          if (added.matches(selector)) decorateRoll(added);
          else added.querySelectorAll(selector).forEach(decorateRoll);
        }
      }
    }
    if (selector) themeFromRolls(message, html, content);
  });
  const visibility = ["class", "style", "hidden", "aria-hidden", "data-concealed"];
  observer.observe(content, {
    childList: true,
    characterData: !!attack,
    subtree: true,
    attributeFilter: selector || attack ? visibility : undefined
  });
  if (selector || attack) observer.observe(html, { attributeFilter: visibility });
}

function initialState(row, content, playerCard) {
  if (!playerCard && row.dataset.hpApplied === "true") return "Applied";
  const header = content.querySelector("#midi-qol-dmg-header")?.textContent.trim();
  if (header === game.i18n.localize("midi-qol.HPNotUpdated")) return "Pending";
  // Midi 14.0.11 omits damageWasApplied from the player template context.
  // Neither its false attribute nor a missing header proves manual application.
  return "Initial";
}

function targetName(row, actor) {
  const tooltipName = row.querySelector(".midi-qol-tooltiptext b")?.textContent.trim();
  if (tooltipName) return tooltipName;
  const tooltip = row.dataset.tooltip ?? row.querySelector("[data-tooltip]")?.dataset.tooltip;
  if (tooltip) {
    const template = document.createElement("template");
    template.innerHTML = tooltip;
    const name = template.content.querySelector("b")?.textContent.trim();
    if (name) return name;
  }
  return actor?.name || tr("Target");
}

function appendBreakdown(body, breakdown, ward) {
  const types = node("khhud-damage-types", "khhud-types");
  for (const { type, rolled, result, reasons } of breakdown) {
    const metadata = CONFIG.DND5E.damageTypes[type] ?? CONFIG.DND5E.healingTypes?.[type];
    const label = metadata?.label ?? (type === "none" ? tr("Untyped") : type);
    const amount = result === undefined ? `${tr("Rolled")} ${number(rolled)}` : number(result);
    const before = rolled !== undefined && result !== undefined && rolled !== result ? number(rolled) : undefined;
    const badge = damageBadge(label, metadata?.icon, amount, reasons.map(tr), metadata?.color, before);
    if (metadata) badge.dataset.khhudKind = type;
    types.append(badge);
  }
  if (types.childElementCount) body.append(types);
  if (Number.isFinite(ward) && ward > 0) {
    body.append(node("span", "khhud-ward", game.i18n.format("KHUZOE_HUD.Ward", { amount: number(ward) })));
  }
}

function targetSummary(entry, name, state, showTypes, row) {
  const hp = hpChange(entry.oldHP, entry.newHP);
  const temp = hpChange(entry.oldTempHP, entry.newTempHP);
  if (!hp && !temp) return null;
  const breakdown = showTypes ? damageTypes(entry) : [];
  const ward = showTypes && entry.calcDamageOptions?.khuzoeArcaneWard?.absorbed;
  const hasDetails = breakdown.length || (Number.isFinite(ward) && ward > 0);
  const card = node("div", "khhud-target");
  const header = node(hasDetails ? "button" : "div", "khhud-summary");
  const heading = node("span", "khhud-heading");
  const status = node("span", "khhud-state", tr(state));
  status.hidden = state !== "Pending";
  heading.append(node("strong", "khhud-name", name), status);
  header.append(heading);
  if (hasDetails) {
    header.type = "button";
    header.setAttribute("aria-expanded", "false");
    header.append(node("span", "khhud-chevron"));
    let body;
    header.addEventListener("click", () => {
      if (!body) {
        body = node("div", "khhud-body");
        appendBreakdown(body, breakdown, ward);
        body.hidden = true;
        card.append(body);
      }
      body.hidden = !body.hidden;
      header.setAttribute("aria-expanded", String(!body.hidden));
    });
  }

  const line = node("div", "khhud-record-line");
  const pools = node("span", "khhud-pools");
  for (const [pool, label] of [[hp, "HP"], [temp, "TempHP"]]) {
    if (!pool || (!pool.delta && label !== "HP")) continue;
    const values = node("span", "", `${number(pool.before)} → ${number(pool.after)}`);
    values.title = tr(label);
    if (label === "TempHP") {
      const shield = node("i", "fa-solid fa-shield-halved");
      shield.setAttribute("role", "img");
      shield.setAttribute("aria-label", tr(label));
      values.prepend(shield);
    }
    pools.append(values);
  }
  const numbers = node("span", "khhud-numbers");
  numbers.title = tr(state);
  if (hp?.delta || (hp && !temp?.delta)) {
    const amount = node("strong", hp.delta < 0 ? "khhud-loss" : hp.delta > 0 ? "khhud-gain" : "khhud-unchanged",
      hp.delta ? signed(hp.delta) : "0");
    amount.setAttribute("aria-label", hp.delta ? `${amount.textContent} ${tr("HP")}` : tr("NoChange"));
    numbers.append(amount);
  }
  if (temp?.delta) numbers.append(node("span", "khhud-temp", `${signed(temp.delta)} ${tr("TempHP")}`));
  line.append(numbers, pools);
  // Keep Midi's original buttons and default calculation in their native row
  // so its listeners work whether they bind before or after this decoration.
  const multiplier = row.querySelector('select[id^="dmg-multiplier-"]');
  if (multiplier) multiplier.hidden = true;
  const toolbar = row.querySelector(":scope > .midi-qol-dmg-controls");
  if (toolbar) line.append(toolbar);
  else {
    const controls = row.querySelectorAll('button[id^="apply-"], button[id^="reverse-"]');
    if (controls.length) {
      const actions = node("span", "midi-qol-dmg-controls");
      if (multiplier) actions.append(multiplier);
      for (const button of controls) {
        const key = button.id.startsWith("apply-") ? "DamageCardApplyHeader" : "DamageCardUndoHeader";
        button.title = game.i18n.localize(`midi-qol.${key}`);
        button.setAttribute("aria-label", button.title);
        button.querySelector("i[title]")?.removeAttribute("title");
        actions.append(button);
      }
      line.append(actions);
    }
  }
  card.append(header, line);
  return card;
}

// Match the existing ledger, but let Automations supply the permitted operations.
// A receipt without a live, author-owned change remains readable in history.
const receiptViews = new Map();
class NativeControls extends HTMLElement {
  connectedCallback() {
    if (!this.messageId || !this.refresh) return;
    let views = receiptViews.get(this.messageId);
    if (!views) receiptViews.set(this.messageId, views = new Set());
    views.add(this);
    this.refresh();
  }
  disconnectedCallback() {
    const views = receiptViews.get(this.messageId);
    if (views?.delete(this) && !views.size) receiptViews.delete(this.messageId);
  }
}

// One request per private report, including empty/read-only reports. Older
// versions of Automations expose only the per-target hook.
export function receiptPanel(message) {
  let panel;
  Hooks.callAll("khuzoe-automations.receiptPanel",message,lookup => {panel=lookup;});
  if (typeof panel === "function") return panel;
  return index => {
    let api;
    Hooks.callAll("khuzoe-automations.receiptControls",message,index,controls => {api=controls;});
    return api;
  };
}

function nativeControls(message,api,row) {
  if (!api) return;
  const actions=node("khhud-native-controls","midi-qol-dmg-controls khhud-native-controls");
  actions.messageId=message.id;
  const button=(icon,it,en)=>{
    const b=node("button","icon");
    b.type="button";
    b.title=game.i18n.lang==="it"?it:en;
    b.setAttribute("aria-label",b.title);
    b.append(node("i","fa-solid fa-"+icon));
    actions.append(b);
    return b;
  };
  const apply=button("check","Riapplica","Reapply");
  const undo=button("rotate-left","Annulla","Undo");
  function paint() {
    const {applied,busy}=api;
    if(row.dataset.hpApplied!==String(applied))row.dataset.hpApplied=String(applied);
    if(undo.disabled!==(busy||!applied))undo.disabled=busy||!applied;
    if(apply.disabled!==(busy||applied))apply.disabled=busy||applied;
    const state=row.querySelector(".khhud-state");
    if (state) {
      if(state.hidden!==applied)state.hidden=applied;
      const label=tr("Reversed");
      if(state.textContent!==label)state.textContent=label;
    }
  }
  for(const [b,fn] of [[undo,api.undo],[apply,api.apply]]) b.addEventListener("click",async ev=>{
    ev.preventDefault();ev.stopPropagation();
    if(b.disabled)return;
    const result=await fn();
    paint();
    if(!result){
      const state=row.querySelector(".khhud-state");
      if(state){state.hidden=false;state.textContent=game.i18n.lang==="it"?"PF invariati · verifica la scheda":"HP unchanged · check the sheet";}
    }
  });
  actions.refresh=paint;
  row.append(actions);
}

function decorateNativeReport(message,html,content,report) {
  const section=content.querySelector(".khuzoe-combat");
  if(!section||section.dataset.khhudControls)return;
  const fragment=document.createDocumentFragment();
  const controlAt=receiptPanel(message);
  for(const [index,entry] of report.entries.entries()) {
    if(!entry||typeof entry.name!=="string")return;
    const row=node("div","midi-qol-dmg-row");
    row.dataset.khhud="true";
    const token=typeof entry.uuid==="string"&&/^Scene\.\w+\.Token\.\w+$/.test(entry.uuid)
      ? fromUuidSync(entry.uuid,{strict:false}):null;
    const art=token&&(game.user.isGM||!token.hidden&&token.object?.isVisible!==false)&&token.texture?.src;
    const outcome=[typeof entry.hit==="boolean"?(entry.hit?tr("Hit"):tr("Miss")):null,
      typeof entry.passed==="boolean"?tr(entry.passed?"SavePassed":"SaveFailed"):null].filter(Boolean).join(" · ");
    nativeControls(message,controlAt(index),row);
    const card=targetSummary(entry,entry.name,"Initial",true,row)??node("div","khhud-target");
    if (!card.childElementCount) {
      const header=node("div","khhud-summary");
      const heading=node("span","khhud-heading");
      const state=node("span","khhud-state"); state.hidden=true;
      heading.append(node("strong","khhud-name",entry.name),state);
      header.append(heading);
      const line=node("div","khhud-record-line");
      if(Number.isFinite(entry.delta)){
        const value=node("strong",entry.delta<0?"khhud-loss":entry.delta>0?"khhud-gain":"khhud-unchanged",signed(entry.delta));
        line.append(value);
      }
      const buttons=row.querySelector(".khhud-native-controls");
      if(buttons)line.append(buttons);
      card.append(header,line);
    }
    if(outcome)card.querySelector(".khhud-heading").append(node("small","khhud-native-outcome",outcome));
    if(art){
      const holder=node("span","khhud-target-art");
      holder.append(targetMedia(art,"midi-qol-target-name"));card.prepend(holder);
    }
    row.append(card);
    fragment.append(row);
  }
  if(!fragment.childElementCount)return;
  html.classList.add("khhud-hp-message");
  html.classList.toggle("khhud-player-receipt",!game.user.isGM);
  section.classList.add("khhud-results","khhud-compact-record","khhud-native-report");
  section.dataset.khhudControls="true";
  section.replaceChildren(node("strong","khhud-native-title",report.title),fragment);
  themeFromSpeaker(message,html);
  if(receiptSourceId(message)){
    const marker=document.createElement("khhud-receipt-source");
    marker.render=()=>addResultSource(message,section,html).catch(error=>console.warn("Khuzoe HUD | Source",error));
    section.prepend(marker);
  }
}

function decorateResults(message, html, content, midi) {
  const rows = [...content.querySelectorAll(receiptRows)];
  const shell = content.querySelector(".midi-qol-damage-card, .xmidi-qol-flex-container");
  if (!shell) return;
  html.classList.add("khhud-hp-message");
  html.classList.toggle("khhud-player-receipt", !!midi.playerDamageCard);
  shell.classList.add("khhud-results");
  let findDamage;
  for (const row of rows) {
    if (row.dataset.khhud || row.closest(hidden)) continue;
    const portrait = row.querySelector("img.midi-qol-target-name");
    findDamage ??= indexReceiptDamage(midi.undoDamage);
    const match = findDamage(row.dataset.actorUuid, portrait?.id);
    if (!match) continue;
    const { entry, index } = match;
    const actor = globalThis.fromUuidSync(entry.actorUuid);
    if (!game.user.isGM && !actor?.isOwner) continue;
    const state = initialState(row, content, midi.playerDamageCard);
    const card = targetSummary(entry, targetName(row, actor), state, showRollDetails(message), row);
    if (!card) continue;
    row.dataset.khhud = "true";
    if (portrait?.getAttribute("src") && !portrait.closest(`${hidden}, .secret:not(.revealed)`)) {
      const art = node("span", "khhud-target-art");
      const tooltip = portrait.closest(".midi-qol-tooltip");
      if (row.dataset.tooltip && !portrait.hasAttribute("data-tooltip")) {
        portrait.dataset.tooltip = row.dataset.tooltip;
        row.removeAttribute("data-tooltip");
      }
      // Classic cards keep the portrait's tooltip inside the table cell.
      art.append(row.tagName === "TR" && tooltip && row.contains(tooltip) ? tooltip : portrait);
      upgradePortrait(portrait);
      card.prepend(art);
    }
    if (row.tagName === "TR") {
      const first = row.cells[0];
      first.prepend(card);
      for (const cell of [...row.cells].slice(1)) {
        if (cell.childElementCount || cell.textContent.trim()) continue;
        first.colSpan += cell.colSpan;
        cell.remove();
      }
    } else row.prepend(card);
    bindReceiptReversal(message, row, entry, index, state);
  }
  // Keep Midi's header and native disclosure on unfamiliar or partially decorated records.
  if (rows.length && rows.every(row => row.dataset.khhud) && !shell.querySelector(".midi-qol-dmg-row:not([data-khhud])")) {
    shell.classList.add("khhud-compact-record");
  }
  if (shell.dataset.khhudControls) return;
  shell.dataset.khhudControls = "true";
  if (receiptSourceId(message) || midi.playerDamageCard) {
    const render = () => addResultSource(message, shell, html).catch(error => console.warn("Khuzoe HUD | Source card", error));
    const defer = () => {
      if (shell.querySelector(":scope > khhud-receipt-source")) return;
      const placeholder = document.createElement("khhud-receipt-source");
      placeholder.render = render;
      shell.prepend(placeholder);
    };
    defer();
    if (midi.playerDamageCard) html.addEventListener("khhud-receipt-unlinked", () => {
      // The source may have been withdrawn, redacted, or paged out of this log.
      shell.querySelector(":scope > .khhud-source")?.remove();
      html.classList.remove("khhud-has-portrait", "khhud-token-subject");
      for (const key of ["--khhud-speaker-art", "--khhud-family-art", "--khhud-receipt-tone", "--khhud-receipt-end"]) html.style.removeProperty(key);
      defer();
    });
  }
  shell.addEventListener("click", event => {
    const control = event.target.closest("button");
    if (!["all-apply", "all-reverse"].includes(control?.id) || !html.matches(".khhud-grouped-receipt, .khhud-managed-reversal")) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    for (const row of rows) row.querySelector(`button[id^="${control.id.slice(4)}-"]`)?.click();
  }, { capture: true });
}

// A reduced card already contains the HP changes the GM published for each target.
// Keep separate targets and HP pools distinct, including reversals and temporary HP.
function publicDamage(reduced) {
  const { targets, attack, rolledDamage, missed } = reduced;
  const applied = targets.filter(target => target.hp || target.temp);
  const hasRoll = Number.isFinite(rolledDamage);
  const showRoll = attack && (hasRoll || !applied.length);
  let rollHeading;
  let rollLine;
  if (showRoll) {
    rollHeading = node("span", "khhud-public-label", tr(!hasRoll && missed ? "AppliedDamage" : "Roll"));
    rollLine = node("span", "khhud-public-result");
    rollLine.append(node("strong", "", hasRoll ? number(rolledDamage) : missed ? number(0) : "—"));
  }
  if (!applied.length) {
    if (!showRoll) return;
    const column = node("div", "khhud-public-damage");
    column.append(rollHeading, rollLine);
    return column;
  }
  const changes = applied.map(target => {
    const pools = [[target.hp, "HP"], [target.temp, "TempHP"]].filter(([pair]) => pair);
    const deltas = pools.map(([[before, after]]) => after - before);
    const loss = deltas.reduce((sum, n) => sum + Math.max(-n, 0), 0);
    const gain = deltas.reduce((sum, n) => sum + Math.max(n, 0), 0);
    return { name: target.name, pools, loss, gain };
  });
  const mixed = changes.some(change => change.gain > 0);
  const disclosure = node("details", "khhud-public-damage");
  const summary = node("summary", "");
  const breakdown = node("div", "khhud-public-breakdown");
  const appliedLabel = node("span", "khhud-public-label", tr(mixed ? "HPChange" : "AppliedDamage"));
  if (showRoll) {
    summary.append(rollHeading, rollLine);
    breakdown.append(appliedLabel);
  } else summary.append(appliedLabel);
  for (const { name, pools, loss, gain } of changes) {
    const line = node("span", "khhud-public-result");
    if (targets.length > 1) line.append(node("span", "khhud-public-target-name", name));
    if (loss || !gain) line.append(node("strong", "", mixed && loss ? signed(-loss) : number(loss)));
    if (gain) line.append(node("strong", "khhud-gain", signed(gain)));
    (showRoll ? breakdown : summary).append(line);
    const group = node("div", "khhud-public-pools");
    if (targets.length > 1) group.append(node("b", "", name));
    for (const [[before, after], label] of pools) {
      group.append(node("span", "", `${tr(label)} ${number(before)} → ${number(after)}`));
    }
    breakdown.append(group);
  }
  disclosure.append(summary, breakdown);
  return disclosure;
}

function publicTargets(reduced) {
  if (!reduced.targets.length) return node("span", "khhud-public-tray khhud-public-label", tr("NoTargets"));
  const tray = node("details", "khhud-public-tray");
  tray.open = true;
  tray.append(node("summary", "khhud-public-label", tr("Targets")));
  const list = node("ul", "evaluation wrapper");
  for (const target of reduced.targets) {
    const row = node("li", "target khhud-public-target");
    row.tabIndex = 0;
    const label = [target.name];
    if (target.img) {
      row.append(targetMedia(target.img,"khhud-target-portrait"));
    }
    row.append(node("span", "name", target.name));
    if (target.ac != null) {
      const ac = node("span", "ac", String(target.ac));
      ac.prepend(node("i", "fa-solid fa-shield-halved"));
      ac.ariaLabel = `${game.i18n.localize("DND5E.ArmorClass")} ${target.ac}`;
      row.append(ac);
    }
    if (reduced.saves && Number.isFinite(target.save)) {
      const result = node("strong", "khhud-public-save", number(target.save));
      result.setAttribute("aria-label", `${tr("ShortSave")} ${number(target.save)}`);
      label.push(result.getAttribute("aria-label"));
      row.append(result);
    }
    if (typeof target.passed === "boolean") {
      row.classList.add(target.passed ? "success" : "failure");
      const outcome = tr(target.passed ? "SavePassed" : "SaveFailed");
      row.append(node("span", "khhud-public-outcome", outcome));
      label.push(outcome);
    }
    row.title = label.filter(Boolean).join(" · ");
    list.append(row);
  }
  tray.append(list);
  return tray;
}

function renderReduced(message, html, content, reduced) {
  if (isHiddenChatCopy(message)) {
    html.classList.add("khhud-reduced-duplicate");
    return;
  }
  const card = node("div", "chat-card khhud-reduced-card");
  const description = node("div", "description card-header");
  const header = node("header", "summary");
  const title = reduced.title || tr(reduced.attack ? "AttackTotal" : "Save");
  header.append(node("strong", "khhud-source-name", title));
  description.append(header);
  card.append(description);
  content.replaceChildren(card);
  let image;
  if (reduced.icon) {
    image = node("img", "gold-icon");
    image.alt = "";
    image.src = reduced.icon;
    header.prepend(image);
  }
  styleBanner(header, { icon: reduced.icon, nativeIcon: reduced.icon }, image);
  const wikiActor = wikiActorForSummary(reduced.speaker);
  const cover = message.flags["khuzoe-hud"].cover;
  attachWikiBanner(header, wikiActor, message, undefined, cover?.actorId === reduced.speaker?.wikiActorId ? cover?.image : undefined);
  addTokenLayer(card, "khhud-card-wash");
  if (reduced.speaker?.img) {
    const url = URL.parse(reduced.speaker.img, document.baseURI);
    if (url) {
      speakerVideo(html,reduced.speaker.img);
      const thumb = animatedToken(url.href) ? game.video?.thumbs?.get?.(reduced.speaker.img) : url.href;
      html.style.setProperty("--khhud-speaker-art", cssImageUrl(thumb));
      html.classList.add("khhud-has-portrait");
    }
  }
  if (reduced.saves && !reduced.icon) {
    const avatar = wikiActor?.testUserPermission?.(game.user, "OBSERVER") && wikiActor.img;
    const image = avatar || reduced.speaker?.img;
    const src = animatedToken(image) ? game.video?.thumbs?.get?.(image) : image;
    if (src && !html.querySelector(":scope > .khhud-roll-avatar")) {
      const portrait = node("img", "khhud-roll-avatar");
      portrait.alt = "";
      portrait.loading = "lazy";
      setArtwork(portrait, src, animatedToken(reduced.speaker?.img) ? null : reduced.speaker?.img);
      html.append(portrait);
    }
  }
  const results = node("div", "khhud-public-results");
  if (reduced.attack) {
    const result = node("div", "khhud-public-attack");
    const line = node("span", "khhud-public-result");
    line.append(node("strong", "", number(reduced.attack.total)));
    if (reduced.attack.critical) line.append(node("span", "khhud-public-crit", tr("CriticalHit")));
    result.append(node("span", "khhud-public-label", tr("AttackTotal")), line);
    results.append(result);
  }
  const damage = publicDamage(reduced);
  if (damage) results.append(damage);
  if (results.childElementCount) card.append(results);
  card.append(publicTargets(reduced));
}

export function renderChatCard(message, html) {
  if (!message.isContentVisible || html.closest(hidden)) return;
  const content = html.querySelector(".message-content");
  if (!content) return;
  const report = nativeReport(message);
  if (report) return decorateNativeReport(message,html,content,report);
  const reduced = message.flags?.["khuzoe-hud"]?.reduced;
  if (reduced && message.author?.isGM) return renderReduced(message, html, content, reduced);
  const midi = message.flags?.["midi-qol"];
  if (Array.isArray(midi?.undoDamage)) {
    decorateResults(message, html, content, midi);
  }
  else {
    decorateActivity(message, html, content);
    themeFromSpeaker(message, html);
  }
}

function markChatMessage(_message, html) {
  html.classList.add("khhud-message");
  // Suppress inaccessible roll placeholders even when there is no public summary.
  if (!_message.isContentVisible && isHiddenChatCopy(_message)) html.classList.add("khhud-reduced-duplicate");
  // Foundry puts the viewer's message border color directly on the entry.
  const edge = html.style.borderLeftColor;
  if (html.style.getPropertyValue("--khhud-sender-color") !== edge) html.style.setProperty("--khhud-sender-color", edge);
  trackInlineVisibility(html);
}

// Midi forwards flagTags to both result cards. Store only the originating message ID.
function linkDamageReceipt(_token, { workflow, damageItem }) {
  const id = workflow?.itemCardId ?? /^ChatMessage\.([^.]+)$/.exec(workflow?.itemCardUuid)?.[1];
  if (!id) return;
  workflow.flagTags ??= {};
  workflow.flagTags["khuzoe-hud"] ??= {};
  workflow.flagTags["khuzoe-hud"].sourceMessageId = id;
  if (damageItem) {
    (damageItem.calcDamageOptions ??= {}).khuzoeConcentrationSource = id;
    (damageItem.updateOptions ??= {}).khuzoeConcentrationSource = id;
  }
}

function disableChatStyles() {
  const url = new URL("../styles/chat-cards.css", import.meta.url).href;
  const isHudStyle = href => new URL(href, document.baseURI).href.split(/[?#]/, 1)[0] === url;
  // v14 emits module styles as @imports in a shared sheet. Leave every other
  // module's rules and the enabled client's original cascade order intact.
  for (const sheet of document.styleSheets) {
    if (sheet.href) {
      if (isHudStyle(sheet.href)) sheet.disabled = true;
      continue;
    }
    for (const rule of sheet.cssRules) {
      if (rule.type === CSSRule.IMPORT_RULE && isHudStyle(rule.href)) rule.media.mediaText = "not all";
    }
  }
}

function registerCompactCards(styled) {
  const pending = new WeakMap();
  const compact = message => message.flags?.["khuzoe-automations"]?.compact?.attack;
  // UsageMessageData.getHTML starts enrichment without awaiting the artwork.
  // Synchronize this card only, without delaying other activity or chat events.
  Hooks.once("setup", () => {
    const prototype = CONFIG.ChatMessage.documentClass?.prototype;
    if (!prototype?._enrichChatCard) return;
    wrapMethod("CONFIG.ChatMessage.documentClass.prototype",prototype,"_enrichChatCard",
      function(next, html, ...args) {
        const result = next(html,...args);
        if (compact(this)) pending.set(html,result);
        return result;
      });
    if (styled) Hooks.on("khuzoe-automations.compactChat", ready => ready(1));
  });
  Hooks.on("dnd5e.renderChatMessage", (message,html) => {
    if (!compact(message)) {
      if (styled) renderChatCard(message,html);
      return;
    }
    const stamp = message._stats?.modifiedTime;
    const render = () => {
      if (!message.isContentVisible || message.visible === false || stamp !== message._stats?.modifiedTime) return;
      drawCompactAttack(message,html,styled);
      if (!styled) return;
      renderChatCard(message,html);
      if (html.isConnected) html.dispatchEvent(new Event("khhud-roll-targets-changed",{bubbles:true}));
    };
    const task = pending.get(html);
    pending.delete(html);
    if (!task?.then) return render();
    void task.catch(error => console.warn("Khuzoe HUD | Aspetto della carta",error))
      .then(render).catch(error => console.warn("Khuzoe HUD | Carta attacco",error));
  });
}

Hooks.once("init", () => {
  game.settings.register("khuzoe-hud", "enabled", {
    name: "KHUZOE_HUD.EnableClient",
    hint: "KHUZOE_HUD.EnableClientHint",
    scope: "client", config: true, type: Boolean, default: true, requiresReload: true
  });
  game.settings.register("khuzoe-hud", "virtualChat", {
    name: game.i18n.lang === "it" ? "Alleggerisci la cronologia della chat" : "Virtualize chat history",
    hint: game.i18n.lang === "it"
      ? "Mantieni in memoria le carte vicine e ricarica le altre mentre scorri. La cronologia resta completa."
      : "Render nearby cards and reload the others as you scroll. The full message history is preserved.",
    scope:"client", config:true, type:Boolean, default:true, requiresReload:true
  });
  if (!game.settings.get("khuzoe-hud", "enabled")) {
    registerCompactCards(false);
    Hooks.on("renderChatMessageHTML", (message, html) => {
      if (message.isRoll && message.isContentVisible === false && !game.user.isGM)
        html.style.setProperty("display", "none", "important");
    });
    disableChatStyles();
    return;
  }

  const nativeStyles = document.createElement("link");
  nativeStyles.rel = "stylesheet";
  nativeStyles.href = new URL("../styles/native-chat.css",import.meta.url).href;
  document.head.append(nativeStyles);
  customElements.define("khhud-native-controls", NativeControls);
  Hooks.on("khuzoe-automations.receiptState", id => {
    for (const control of receiptViews.get(id) ?? []) control.refresh();
  });
  registerWikiBanners();
  registerChatHistory();
  registerChatComposer();
  registerItemSharing();
  registerCheckSpeakers();
  registerConcentration();
  registerRollSummary();
  visibleDamage = new IntersectionObserver(updateVisibleDamage);
  visibleSources = new IntersectionObserver(updateVisibleSources, { rootMargin: "140px" });
  customElements.define("khhud-damage-types", DamageTypesElement);
  customElements.define("khhud-receipt-source", ReceiptSource);
  Hooks.on("renderChatMessageHTML", markChatMessage);
  registerCompactCards(true);
  Hooks.on("updateActor", syncReceiptState);
  Hooks.on("renderChatLog", watchReceiptGroups);
  registerChatStartup();
  Hooks.on("getChatMessageContextOptions", addCardDeleteOption);
  registerReducedCards(sharedWikiCover);
  registerAttackRetries();
  registerRollPresentation();
  Hooks.on("preCreateChatMessage", publishReceiptIcon);
  Hooks.on("midi-qol.preTargetDamageApplication", linkDamageReceipt);
});
