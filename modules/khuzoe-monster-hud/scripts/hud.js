import {
  ABILITIES,
  FLAGS,
  MODULE_ID,
  QUICK_SKILLS,
  SETTINGS
} from "./constants.js";
import {
  actionOption,
  automaticQuickActions,
  collectActionOptions,
  configurationActor,
  resolveConfiguredActions,
  resolveReference,
  spellGroups,
  useAction
} from "./action-service.js";
import { MonsterHudConfig } from "./config-app.js";
import {actionList, consumeOne, filteredActions, inspectItem, inventoryItems, runStandard, simpleStack, timings} from "./bar-model.js";
import {actionPanel, barFooter, inventoryPanel, legendaryControls, sheetButton, standardPanel, timingRail, VIEWS} from "./bar-view.js";
import { normalizeConfig, referencesMatch } from "./model.js";
import {
  getTurnUsage,
  groupUsage,
  recordGroupUse,
  resetTurnUsage
} from "./turn-tracker.js";

export class MonsterHudController {
  #root = null;
  #docked = false;
  #view = "actions";
  #timing = "";
  #assigned = null;
  #menu = "";
  #token = null;
  #actor = null;
  #revision = 0;
  #selected = null;
  #undo = null;
  #consuming = false;
  #running = new Set();
  #resize = () => this.#applySafePosition();
  #frame = null;
  #lastMarkup = null;
  #layoutFrame = null;
  #layoutObserver = null;
  #mutationObserver = null;
  #pinnedTokenId = "";
  #collapsed = false;
  #spellsOpen = false;
  #actions = new Map();
  #groups = new Map();
  #pendingUsage = null;
  #manualPosition = null;
  #dragState = null;
  #boundDragMove = event => this.#onDragMove(event);
  #boundDragEnd = event => this.#onDragEnd(event);

  initialize() {
    this.#ensureRoot();
    this.#initializeLayoutObservers();
    globalThis.window?.addEventListener?.("resize", this.#resize);
    globalThis.window?.addEventListener?.("pointermove", this.#boundDragMove);
    globalThis.window?.addEventListener?.("pointerup", this.#boundDragEnd);
    globalThis.window?.addEventListener?.("pointercancel", this.#boundDragEnd);
    this.requestRender();
  }

  destroy() {
    this.#revision++;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    if (this.#layoutFrame) cancelAnimationFrame(this.#layoutFrame);
    this.#frame = this.#layoutFrame = this.#lastMarkup = null;
    this.#layoutObserver?.disconnect();
    this.#mutationObserver?.disconnect();
    globalThis.window?.removeEventListener?.("resize", this.#resize);
    globalThis.window?.removeEventListener?.("pointermove", this.#boundDragMove);
    globalThis.window?.removeEventListener?.("pointerup", this.#boundDragEnd);
    globalThis.window?.removeEventListener?.("pointercancel", this.#boundDragEnd);
    const portrait = this.#root?.querySelector?.("video.khmh-portrait");
    if (portrait) { portrait.pause(); portrait.removeAttribute("src"); portrait.load(); }
    this.#root?.remove();
    this.#root = null;
  }

  requestRender() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(async () => {
      this.#frame = null;
      try { await this.render(); }
      catch (error) {
        console.error("Khuzoe Action Bar | Render failed", error);
        if (this.#root) this.#root.hidden = true;
      }
    });
  }

  // Return false to hand the binding back to core. Empty/disabled slots must
  // never accidentally execute the personal macro underneath the active bar.
  shortcut(number) {
    const root = this.#root;
    if (!this.#docked || !root?.isConnected || root.hidden || root.dataset.view === "macros") return false;
    if (this.#token !== this.currentTokenDocument() || this.#actor !== this.#token?.actor
      || !this.#canDisplay(this.#token, this.#actor)) return true;
    if (root.checkVisibility && !root.checkVisibility({visibilityProperty:true})) return false;
    const button = root.querySelector(`[data-shortcut="${number}"]`);
    if (button && !button.disabled) button.click();
    return true;
  }

  #resetPanel() {
    this.#timing = "";
    this.#menu = "";
    this.#selected = null;
    this.#undo = null;
  }

  render() {
    const revision = ++this.#revision;
    const root = this.#ensureRoot();
    if (!root) return;
    const tokenDocument = this.currentTokenDocument();
    const previousPortrait = root.querySelector("video.khmh-portrait");
    const actor = tokenDocument?.actor;
    if (this.#token !== tokenDocument || this.#actor !== actor) {
      this.#token = tokenDocument;
      this.#actor = actor;
      this.#resetPanel();
      this.#view = "actions";
      this.#spellsOpen = false;
      this.#pendingUsage = null;
      root.hidden = true;
      this.#actions.clear();
      this.#groups.clear();
    }

    if (!this.#canDisplay(tokenDocument, actor)) {
      if (!root.hidden || root.firstChild) root.innerHTML = "";
      root.hidden = true;
      this.#lastMarkup = null;
      syncTokenPortrait(root, previousPortrait);
      this.#actions.clear();
      this.#groups.clear();
      return;
    }

    const configActor = configurationActor(tokenDocument);
    const config = normalizeConfig(configActor?.getFlag(MODULE_ID, FLAGS.CONFIG));
    if (this.#docked) return this.#renderDock(tokenDocument, actor, config, revision);
    const groupRefs = config.groups.flatMap(group => group.entries.map(entry => entry.ref));
    let quickRefs = config.quick;
    if (!quickRefs.length && config.autoQuick) {
      quickRefs = automaticQuickActions(actor).filter(reference => (
        !groupRefs.some(groupReference => referencesMatch(reference, groupReference))
      ));
    }

    const quick = resolveConfiguredActions(actor, quickRefs);
    const usage = getTurnUsage(tokenDocument);
    const groups = config.groups.map(group => this.#prepareGroup(actor, group, usage)).filter(group => group.actions.length);
    const spells = spellGroups(actor);
    const legendary = this.#legendaryResources(actor);
    const failedSave = this.#recentFailedSave(tokenDocument, actor);

    this.#actions.clear();
    this.#groups = new Map(groups.map(group => [group.id, group]));
    for (const action of quick) this.#actions.set(action.uiKey ?? action.key, action);
    for (const group of groups) {
      for (const action of group.actions) this.#actions.set(action.uiKey ?? action.key, action);
    }
    for (const spellGroup of spells) {
      for (const spell of spellGroup.spells) this.#actions.set(spell.uiKey ?? spell.key, spell);
    }

    root.hidden = false;
    if (!this.#dragState) this.#manualPosition = normalizePosition(configuredSetting(SETTINGS.POSITION, {}));
    root.dataset.anchor = this.#manualPosition ? "manual" : configuredSetting(SETTINGS.ANCHOR, "center");
    root.style.setProperty("--khmh-scale", String(configuredSetting(SETTINGS.SCALE, 1)));
    root.classList.toggle("is-collapsed", this.#collapsed);
    root.classList.toggle("is-spells-open", this.#spellsOpen);
    root.innerHTML = this.#renderHud({
      tokenDocument,
      actor,
      quick,
      groups,
      spells,
      legendary,
      failedSave,
      pinned: this.#pinnedTokenId === tokenDocument.id,
      canToggleName: Boolean(game.user?.isGM),
      nameRevealed: tokenDocument.displayName === (globalThis.CONST?.TOKEN_DISPLAY_MODES?.HOVER ?? 30)
    });
    syncTokenPortrait(root, previousPortrait);
    this.#applySafePosition();
    this.#observeLayout();
  }

  async #renderDock(token, actor, config, revision) {
    const root = this.#root;
    const view = this.#view;
    const timing = this.#timing;
    const menu = this.#menu;
    const actions = new Map();
    let hasMore = false;
    const renderAction = (action,index) => {
      actions.set(action.uiKey ?? action.key, action);
      return this.#renderAction(action,index);
    };
    let panel = "";
    let counters = "";
    if (view === "standard") panel = standardPanel(actor,menu);
    if (view === "inventory") {
      const owner=inventorySource(actor);
      const items = owner?inventoryItems(owner):[];
      const selected = items.includes(this.#selected) ? await inspectItem(this.#selected) : null;
      const undo = this.#undo;
      const reversible = undo && owner?.items.get(undo.item.id) === undo.item && undo.item.system.quantity === undo.quantity;
      panel = inventoryPanel(items,selected,reversible,this.#consuming);
    }
    if (view === "actions") {
      const data = filteredActions(await actionList(actor, config),timing);
      hasMore = !menu && data.more.length > 0 && (data.quick.length > 0 || data.spells.length > 0);
      panel = actionPanel({actor, data, menu, renderAction, timing});
      if (!menu) {
        const legendary = this.#legendaryResources(actor);
        const save = legendary.some(r=>r.key === "legres" && r.value) ? this.#recentFailedSave(token, actor) : null;
        counters = legendaryControls(legendary, save);
      }
    }
    // A compendium lookup can finish after the player selects another token.
    if (revision !== this.#revision || this.#view !== view || this.#menu !== menu
      || token !== this.currentTokenDocument() || token.actor !== actor || !this.#canDisplay(token,actor)) return;
    const footer = barFooter({token,view,hasMore,pinned:this.#pinnedTokenId === token.id,reveal:game.user.isGM,
      portrait:tokenPortrait(token.texture?.src || actor.img || "icons/svg/mystery-man.svg",actor.img),
      nameRevealed:token.displayName === (globalThis.CONST?.TOKEN_DISPLAY_MODES?.HOVER ?? 30)});
    this.#actions = actions;
    this.#groups.clear();
    const style = root.parentElement.style;
    const scale = String(configuredSetting(SETTINGS.SCALE,1));
    if (style.getPropertyValue("--khmh-scale") !== scale) style.setProperty("--khmh-scale",scale);
    const content=`<div class="khmh-panel">${panel}</div>`;
    const markup = sheetButton(actor) + (view === "macros" ? "" : view==="actions"
      ? `<div class="khmh-stage">${timingRail(timing)}${content}</div>` : content) + footer + counters;
    // Keep fresh action references even when all rendered text and icons match.
    const sameView = root.dataset.view === view && root.dataset.menu === menu && !root.hidden;
    if (sameView && root.firstChild && markup === this.#lastMarkup) return;
    const oldPortrait = root.querySelector("video.khmh-portrait");
    const scrollTop = sameView ? root.querySelector(".khmh-panel")?.scrollTop ?? 0 : 0;
    root.dataset.view = view;
    root.dataset.menu = menu;
    root.innerHTML = markup;
    this.#lastMarkup = markup;
    root.hidden = false;
    if (scrollTop && view !== "macros") root.querySelector(".khmh-panel").scrollTop = scrollTop;
    syncTokenPortrait(root,oldPortrait);
    this.#applySafePosition();
  }

  currentTokenDocument() {
    const sceneReady=globalThis.canvas?.ready;
    if (sceneReady && this.#pinnedTokenId) {
      const pinned = canvas.scene?.tokens?.get?.(this.#pinnedTokenId);
      if (pinned) return pinned;
      this.#pinnedTokenId = "";
    }

    const controlled = sceneReady?Array.from(canvas.tokens?.controlled ?? []):[];
    const selected = controlled.at(-1)?.document;
    if (selected) return selected;

    // A player's assigned character takes precedence over following other
    // combatants. Use a real linked token when possible, never select one.
    const pc=globalThis.game?.user?.character;
    if (pc && !game.user?.isGM && canUserAccessHudActor(pc,game.user) && !pc.pack && configuredSetting(SETTINGS.DOCKED,true)) {
      const visible=sceneReady?Array.from(canvas.tokens?.placeables??[]).filter(t=>t.actor?.isOwner&&!t.document?.hidden):[];
      const linked=(visible.find(t=>t.actor===pc)??visible.find(t=>t.actor.isPolymorphed&&inventorySource(t.actor)===pc))?.document;
      if(linked)return linked;
      // Stable identity lets the click and shortcut guards reject stale views.
      if(this.#assigned?.actor!==pc)this.#assigned={actor:pc,actorOnly:true};
      return this.#assigned;
    }

    if (sceneReady&&configuredSetting(SETTINGS.FOLLOW_COMBAT, false)) {
      const combatant = game.combat?.combatant;
      if (combatant?.sceneId === canvas.scene?.id || combatant?.token?.parent?.id === canvas.scene?.id) {
        return combatant.token ?? canvas.scene?.tokens?.get?.(combatant.tokenId) ?? null;
      }
    }
    return null;
  }

  async handlePostUseActivity(activity) {
    if (this.#docked) return;
    const tokenDocument = this.currentTokenDocument();
    const actor = tokenDocument?.actor;
    if (!actor || !activity?.item) return;
    const activityActor = activity.actor ?? activity.item.actor;
    if (activityActor?.uuid !== actor.uuid && activityActor?.id !== actor.id) return;

    const used = actionOption(activity.item, activity);
    const configActor = configurationActor(tokenDocument);
    const config = normalizeConfig(configActor?.getFlag(MODULE_ID, FLAGS.CONFIG));
    let group = null;

    if (this.#pendingUsage
      && Date.now() - this.#pendingUsage.at < 30_000
      && this.#pendingUsage.itemId === activity.item.id
      && (!this.#pendingUsage.activityId || this.#pendingUsage.activityId === activity.id)) {
      group = config.groups.find(candidate => candidate.id === this.#pendingUsage.groupId) ?? null;
    }
    this.#pendingUsage = null;

    if (!group) {
      const matches = config.groups.filter(candidate => candidate.entries.some(entry => (
        referencesMatch(entry.ref, used.ref)
      )));
      if (matches.length === 1) group = matches[0];
    }
    if (!group) return;

    const configuredEntry = group.entries.find(entry => referencesMatch(entry.ref, used.ref));
    await recordGroupUse(tokenDocument, group, configuredEntry?.ref ?? used.ref);
    this.requestRender();
  }

  #ensureRoot() {
    if (!globalThis.document?.body) return null;
    const host = configuredSetting(SETTINGS.DOCKED,true) && document.getElementById?.("hotbar");
    const docked = !!host;
    if (this.#root && this.#docked === docked && (docked || this.#root.isConnected)) {
      if (!this.#root.isConnected || (host && this.#root.parentElement !== host)) {
        (host || document.body).append(this.#root);
        this.#observeLayout();
      }
      return this.#root;
    }
    this.#root?.remove();
    this.#docked = docked;
    this.#lastMarkup = null;
    this.#root = document.createElement("aside");
    this.#root.id = "khuzoe-monster-hud";
    this.#root.hidden = true;
    if (docked) this.#root.dataset.docked = "true";
    this.#root.addEventListener("click", event => {
      event.stopPropagation();
      void this.#onClick(event).catch(error => {
        console.error("Khuzoe Monster HUD | Action failed.", error);
        ui.notifications.error(game.i18n.format("KHMH.Errors.ActionFailed", { message: error.message }));
      });
    });
    this.#root.addEventListener("contextmenu", event => this.#onContextMenu(event));
    this.#root.addEventListener("dragstart",event=>{
      const id=event.target.closest('[data-action="pick"]')?.dataset.itemId;
      if(!id)return;
      const owner=inventorySource(this.#actor),item=owner?.items?.get(id);
      if(this.#token!==this.currentTokenDocument()||!this.#canDisplay(this.#token,this.#actor)
        ||!owner?.isOwner||!item?.uuid||item.type!=="consumable"||!(item.system.quantity>0))return event.preventDefault();
      event.dataTransfer.effectAllowed="copyMove";
      event.dataTransfer.setData("text/plain",JSON.stringify({type:"Item",uuid:item.uuid,actorId:owner.id,itemId:id}));
    });
    this.#root.addEventListener("pointerdown", event => this.#onDragStart(event));
    this.#root.addEventListener("dblclick", event => this.#onHeaderDoubleClick(event));
    (host || document.body).append(this.#root);
    if (this.#mutationObserver || this.#layoutObserver) this.#observeLayout();
    return this.#root;
  }

  #canDisplay(tokenDocument, actor) {
    if (!tokenDocument) return false;
    return canUserAccessHudActor(actor, game.user);
  }

  #prepareGroup(actor, group, usage) {
    const measured = groupUsage(group, usage);
    const actions = group.entries.map(entry => {
      const option = resolveReference(actor, entry.ref);
      if (!option) return null;
      const used = measured.entryUsed(entry.ref);
      const total = group.mode === "shared" ? measured.total : entry.limit;
      const exhausted = group.mode === "shared" ? measured.exhausted : used >= entry.limit;
      return {
        ...option,
        uiKey: `${option.key}:group:${group.id}`,
        groupId: group.id,
        limit: entry.limit,
        used,
        total,
        remaining: group.mode === "shared" ? measured.remaining : Math.max(0, entry.limit - used),
        groupExhausted: exhausted
      };
    }).filter(Boolean);
    return { ...group, ...measured, actions };
  }

  #renderHud(context) {
    const portrait = context.tokenDocument.texture?.src || context.actor.img || "icons/svg/mystery-man.svg";
    const body = this.#collapsed ? "" : `
      ${context.groups.map(group => this.#renderGroup(group)).join("")}
      ${this.#renderQuickActions(context.quick)}
      ${this.#renderRolls(context.actor)}
      ${this.#renderSpellDrawer(context.spells)}
    `;

    return `
      <header class="khmh-header">
        <i class="khmh-drag-handle fa-solid fa-grip-lines" data-tooltip="KHMH.HUD.Drag"></i>
        ${sheetButton(context.actor)}
        ${tokenPortrait(portrait, context.actor.img)}
        <div class="khmh-identity">
          <strong>${escapeHtml(context.tokenDocument.name || context.actor.name)}</strong>
        </div>
        <div class="khmh-legendary">${this.#renderLegendary(context.legendary, context.failedSave)}</div>
        ${context.canToggleName ? `<button type="button" class="khmh-name-toggle ${context.nameRevealed ? "is-revealed" : ""}" data-action="toggleName" data-tooltip="${context.nameRevealed ? "KHMH.HUD.HideName" : "KHMH.HUD.RevealName"}" aria-label="${escapeAttribute(game.i18n.localize(context.nameRevealed ? "KHMH.HUD.HideName" : "KHMH.HUD.RevealName"))}">
          <i class="fa-solid ${context.nameRevealed ? "fa-eye-slash" : "fa-eye"}"></i>
        </button>` : ""}
        <nav class="khmh-header-actions">
          <button type="button" class="icon" data-action="pin" data-tooltip="KHMH.HUD.Pin">
            <i class="fa-solid ${context.pinned ? "fa-thumbtack-slash" : "fa-thumbtack"}"></i>
          </button>
          <button type="button" class="icon" data-action="config" data-tooltip="KHMH.HUD.Configure">
            <i class="fa-solid fa-gear"></i>
          </button>
          <button type="button" class="icon" data-action="collapse" data-tooltip="KHMH.HUD.Collapse">
            <i class="fa-solid ${this.#collapsed ? "fa-chevron-up" : "fa-chevron-down"}"></i>
          </button>
        </nav>
      </header>
      <div class="khmh-body">${body}</div>
    `;
  }

  #renderGroup(group) {
    const classes = ["khmh-multiattack"];
    if (group.exhausted) classes.push("is-exhausted");
    if (!group.active) classes.push("is-inactive");
    return `
      <section class="${classes.join(" ")}" data-group-id="${escapeAttribute(group.id)}">
        <header>
          <span><i class="fa-solid fa-layer-group"></i> ${escapeHtml(group.name)}</span>
          <span class="khmh-group-counter">${group.remaining}/${group.total}</span>
          <button type="button" class="icon" data-action="resetGroup" data-tooltip="KHMH.HUD.ResetTurn">
            <i class="fa-solid fa-rotate-left"></i>
          </button>
        </header>
        <div class="khmh-action-strip">
          ${group.actions.map(action => this.#renderAction(action)).join("")}
        </div>
      </section>
    `;
  }

  #renderQuickActions(actions) {
    if (!actions.length) return "";
    const ordinary = actions.filter(action => !action.legendary);
    const legendary = actions.filter(action => action.legendary);
    const separator = ordinary.length && legendary.length
      ? '<span class="khmh-action-separator" aria-hidden="true"></span>'
      : "";
    return `<section class="khmh-action-strip khmh-quick-actions" aria-label="${escapeHtml(localize("HUD.Quick"))}">
      ${ordinary.map(action => this.#renderAction(action)).join("")}
      ${separator}
      ${legendary.map(action => this.#renderAction(action)).join("")}
    </section>`;
  }

  #renderAction(action, index) {
    const exhausted = action.exhausted || action.groupExhausted || !action.canUse;
    const classes = ["khmh-action"];
    if (exhausted) classes.push("is-exhausted");
    if (action.legendary) classes.push("is-legendary");
    const badges = [];
    if (action.groupId) badges.push(`<span class="khmh-badge khmh-badge-group">${action.remaining}/${action.total}</span>`);
    if (action.cost) badges.push(`<span class="khmh-badge khmh-badge-cost">${action.cost}</span>`);
    if (action.uses.max) badges.push(`<span class="khmh-badge khmh-badge-uses">${action.uses.value}/${action.uses.max}</span>`);
    const numbered = Number.isInteger(index);
    const key = (index+1)%10;
    const hint = action.blocked ? `${action.label} · ${localize("Bar."+action.blocked)}` : action.label;
    return `
      <button type="button" class="${classes.join(" ")}" data-action="useAction" ${action.blocked ? "disabled" : ""}
        ${numbered ? `data-shortcut="${key}"` : ""}
        data-action-key="${escapeAttribute(action.uiKey ?? action.key)}" data-group-id="${escapeAttribute(action.groupId || "")}"
        data-tooltip-text="${escapeAttribute(hint)}" aria-label="${escapeAttribute(hint)}">
        ${numbered ? `<span class="khmh-number">${key}</span>` : ""}
        <img src="${escapeAttribute(action.img)}" alt="" draggable="false">
        <span class="khmh-action-label">${escapeHtml(action.label)}</span>
        ${badges.join("")}
      </button>
    `;
  }

  #renderRolls(actor) {
    const saves = ABILITIES.map(ability => {
      return `<button type="button" data-action="save" data-ability="${ability}" data-tooltip="${escapeAttribute(abilityLabel(ability))}">${escapeHtml(ability.toUpperCase())}</button>`;
    }).join("");
    const skills = QUICK_SKILLS.map(skill => {
      const label = CONFIG.DND5E.skills?.[skill.key]?.label ?? skill.key;
      return `<button type="button" data-action="skill" data-skill="${skill.key}" data-tooltip="${escapeAttribute(localizeMaybe(label))}"><i class="${skill.icon}"></i>${skill.short}</button>`;
    }).join("");
    const hasSpells = actor.items?.some?.(item => item.type === "spell");
    return `
      <section class="khmh-roll-strip">
        <div class="khmh-save-buttons">${saves}</div>
        <div class="khmh-skill-buttons">${skills}</div>
        ${hasSpells ? `<button type="button" class="khmh-spell-toggle" data-action="toggleSpells"><i class="fa-solid fa-wand-sparkles"></i>${escapeHtml(game.i18n.localize("KHMH.HUD.Spells"))}</button>` : ""}
      </section>
    `;
  }

  #renderSpellDrawer(groups) {
    if (!this.#spellsOpen || !groups.length) return "";
    return `<section class="khmh-spell-drawer">
      ${groups.map(group => `<div class="khmh-spell-level">
        <header><strong>${escapeHtml(group.label)}</strong>${group.slots ? `<span>${group.slots.value}/${group.slots.max}</span>` : ""}</header>
        <div>${group.spells.map(spell => this.#renderAction(spell)).join("")}</div>
      </div>`).join("")}
    </section>`;
  }

  #legendaryResources(actor) {
    const resources = actor.system?.resources ?? {};
    return ["legact", "legres"].map(key => {
      const resource = resources[key] ?? {};
      const max = Math.max(0, Number(resource.max) || 0);
      const value = Math.max(0, Number(resource.value ?? (max - Number(resource.spent ?? 0))) || 0);
      return { key, max, value };
    }).filter(resource => resource.max > 0);
  }

  #renderLegendary(resources, failedSave) {
    return resources.map(resource => {
      const labelKey = resource.key === "legact" ? "KHMH.HUD.LegendaryActions" : "KHMH.HUD.LegendaryResistances";
      const pips = Array.from({ length: resource.max }, (_, index) => {
        const number = index + 1;
        const filled = resource.value >= number;
        return `<button type="button" class="khmh-pip ${filled ? "is-filled" : ""}" data-action="resourcePip" data-resource="${resource.key}" data-index="${number}" aria-label="${escapeAttribute(game.i18n.localize(labelKey))}"></button>`;
      }).join("");
      const resist = resource.key === "legres" && failedSave && resource.value > 0
        ? `<button type="button" class="khmh-resist" data-action="resistSave" data-message-id="${failedSave.id}" data-tooltip="KHMH.HUD.ResistSave"><i class="fa-solid fa-dragon"></i></button>`
        : "";
      return `<div class="khmh-resource khmh-resource-${resource.key}" data-tooltip="${labelKey}"><span>${resource.key === "legact" ? "LA" : "LR"}</span>${pips}${resist}</div>`;
    }).join("");
  }

  #recentFailedSave(tokenDocument, actor) {
    const messages = (game.messages?.contents ?? []).slice(-30).reverse();
    return messages.find(message => {
      const roll = message.flags?.dnd5e?.roll;
      if (roll?.type !== "save" || roll.forceSuccess || !message.rolls?.length) return false;
      const associated = message.getAssociatedActor?.();
      if (associated?.uuid !== actor.uuid && associated?.id !== actor.id) return false;
      if (message.speaker?.token && message.speaker.token !== tokenDocument.id) return false;
      if (message.speaker?.scene && message.speaker.scene !== tokenDocument.parent?.id) return false;
      return message.rolls.every(candidate => candidate.isSuccess === false);
    }) ?? null;
  }

  async #onClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button || !this.#root?.contains(button)) return;
    const tokenDocument = this.currentTokenDocument();
    const actor = tokenDocument?.actor;
    if (button.disabled || tokenDocument !== this.#token || actor !== this.#actor || !this.#canDisplay(tokenDocument,actor)) return;

    switch (button.dataset.action) {
      case "timing": {
        const type=button.dataset.timing;
        if(!timings.includes(type)||this.#view!=="actions")return;
        this.#timing=this.#timing===type?"":type;
        this.#menu="";
        return this.render();
      }
      case "view":
        if (!VIEWS.includes(button.dataset.view)) return;
        this.#resetPanel();
        this.#view = button.dataset.view;
        return this.render();
      case "back":
        this.#menu = "";
        this.#selected = null;
        return this.render();
      case "more":
        this.#menu = "more";
        return this.render();
      case "sheet":
        return actor.sheet.render({force:true});
      case "khuzoeSheet":
        return game.khuzoeCharacterSheet?.open(actor);
      case "openInventory":
        return game.khuzoeInventory?.open(tokenDocument);
      case "pick": {
        const item = inventorySource(actor)?.items.get(button.dataset.itemId);
        if (item?.type !== "consumable") return;
        this.#selected = this.#selected === item ? null : item;
        return this.render();
      }
      case "useConsumable":
      case "undoConsume":
        return this.#consume(tokenDocument, event, button.dataset.action === "undoConsume");
      case "command": {
        const id = button.dataset.command;
        if (id === "skills" || id === "book") {
          this.#menu = id === "skills" ? "skills" : "spells";
          return this.render();
        }
        return this.#once(`${actor.uuid}:${id}`, () => runStandard(tokenDocument,id,event));
      }
      case "check":
        return actor.rollAbilityCheck({ability:button.dataset.ability, event});
      case "collapse":
        this.#collapsed = !this.#collapsed;
        return this.render();
      case "pin":
        if(tokenDocument.actorOnly)return;
        this.#pinnedTokenId = this.#pinnedTokenId ? "" : tokenDocument.id;
        return this.render();
      case "config":
        new MonsterHudConfig(tokenDocument, { onSave: () => this.requestRender() }).render({ force: true });
        return;
      case "toggleSpells":
        this.#spellsOpen = !this.#spellsOpen;
        return this.render();
      case "toggleName":
        await this.#toggleNameVisibility(tokenDocument);
        return;
      case "resetGroup":
        await resetTurnUsage(tokenDocument);
        this.requestRender();
        return;
      case "save":
        await actor.rollSavingThrow({ ability: button.dataset.ability, event });
        return;
      case "skill":
        await actor.rollSkill({ skill: button.dataset.skill, event });
        return;
      case "resourcePip":
      case "adjustResource":
        return this.#once(`${actor.uuid}:${button.dataset.resource}`,
          () => this.#setResource(actor, button, event.shiftKey));
      case "resistSave": {
        const message = game.messages?.get?.(button.dataset.messageId);
        if (message) await actor.system.resistSave(message);
        this.requestRender();
        return;
      }
      case "useAction":
        return this.#once(`${actor.uuid}:${button.dataset.actionKey}`,
          () => this.#useActionButton(tokenDocument, button, event));
    }
  }

  async #once(key, task) {
    if (this.#running.has(key)) return;
    this.#running.add(key);
    try { return await task(); }
    finally { this.#running.delete(key); this.requestRender(); }
  }

  async #consume(token, event, reverse) {
    if (this.#consuming) return;
    const actor = inventorySource(token.actor);
    if(!actor)return;
    this.#consuming = true;
    const item = reverse ? this.#undo?.item : this.#selected;
    const same = () => token === this.currentTokenDocument() && inventorySource(token.actor) === actor && this.#actor === token.actor
      && this.#canDisplay(token,token.actor) && item && actor.items.get(item.id) === item && item.type === "consumable";
    try {
      if (!same()) return;
      if (reverse) {
        const {quantity} = this.#undo;
        this.#undo = null;
        if (item.system.quantity === quantity) await item.update({"system.quantity":quantity+1});
        return;
      }
      const option = await inspectItem(item);
      if (!same() || this.#selected !== item || option.blocked || option.quantity <= 0) return;
      this.#undo = null;
      if (simpleStack(option)) {
        if (await consumeOne(item,option.quantity) && same() && this.#view === "inventory") {
          this.#undo = {item,quantity:option.quantity-1};
        }
      } else if (option.hasActivities) {
        await useAction(option,event);
      }
      if (this.#selected === item) this.#selected = null;
    } finally {
      this.#consuming = false;
      this.requestRender();
    }
  }

  async #useActionButton(tokenDocument, button, event) {
    const action = this.#actions.get(button.dataset.actionKey);
    if (!action || action.blocked || tokenDocument.actor.items.get(action.item.id) !== action.item) return;
    if (this.#docked && action.item.type === "consumable") {
      this.#resetPanel();
      this.#view = "inventory";
      this.#selected = action.item;
      return this.render();
    }
    if (this.#docked) {
      const current = await inspectItem(action.item);
      if (this.#actions.get(button.dataset.actionKey) !== action || this.currentTokenDocument() !== tokenDocument
        || !this.#canDisplay(tokenDocument,tokenDocument.actor)) return;
      if (action.followUp ? !current.granted.some(entry => entry.activity === action.activity)
        : current.blocked || current.passive || action.activity !== current.activity) return;
    }
    const group = button.dataset.groupId ? this.#groups.get(button.dataset.groupId) : null;
    if (group?.exhausted || action.groupExhausted) {
      ui.notifications.warn(game.i18n.localize("KHMH.Warnings.MultiattackSpent"));
    }
    if (action.exhausted || !action.canUse) {
      ui.notifications.warn(game.i18n.localize("KHMH.Warnings.ActionSpent"));
    }

    if (group) {
      this.#pendingUsage = {
        at: Date.now(),
        groupId: group.id,
        itemId: action.item.id,
        activityId: action.activity?.id ?? ""
      };
    }
    const pending = this.#pendingUsage;
    let result;
    let recordedByActivityHook = false;
    try {
      result = await useAction(action, event);
    } finally {
      recordedByActivityHook = Boolean(pending && this.#pendingUsage !== pending);
      if (this.#pendingUsage === pending) this.#pendingUsage = null;
    }
    // D&D5e emits postUseActivity synchronously before Item.use resolves. If
    // that hook consumed the pending marker it already recorded the use;
    // otherwise this covers Items without Activities.
    if (group && result && !action.hasActivities && !recordedByActivityHook) {
      await recordGroupUse(tokenDocument, group, action.ref);
    }
    this.requestRender();
  }

  async #setResource(actor, button, restore) {
    const {resource, index} = button.dataset;
    const pool = this.#legendaryResources(actor).find(r => r.key === resource);
    if (!pool) return;
    // The floating HUD selects a specific pip. Docked counters move one step.
    const remaining = index === undefined ? pool.value + (restore ? 1 : -1)
      : Number(index) - Number(button.classList.contains("is-filled"));
    if (remaining < 0 || remaining > pool.max || remaining === pool.value) return;
    await actor.update({ [`system.resources.${resource}.spent`]: pool.max - remaining });
  }

  async #toggleNameVisibility(tokenDocument) {
    if (!game.user?.isGM) return;
    const modes = globalThis.CONST?.TOKEN_DISPLAY_MODES;
    const hover = modes?.HOVER ?? 30;
    const ownerHover = modes?.OWNER_HOVER ?? 20;
    const displayName = tokenDocument.displayName === hover ? ownerHover : hover;
    // This is a GM edit. Wiki Sync ignores updates marked as its own commands.
    await tokenDocument.update({ displayName }, { khuzoeMonsterHud: true });
    this.requestRender();
  }

  #onDragStart(event) {
    if (event.button !== 0 || !event.target.closest(".khmh-header")) return;
    if (event.target.closest("button, input, select, textarea, a")) return;
    const rect = this.#root.getBoundingClientRect();
    this.#dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      moved: false
    };
    this.#root.classList.add("is-dragging");
    event.preventDefault();
  }

  #onDragMove(event) {
    const drag = this.#dragState;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 3) return;
    drag.moved = true;
    this.#setManualPosition(drag.left + deltaX, drag.top + deltaY);
    event.preventDefault();
  }

  #onDragEnd(event) {
    const drag = this.#dragState;
    if (!drag || event.pointerId !== drag.pointerId) return;
    this.#dragState = null;
    this.#root?.classList.remove("is-dragging");
    if (!drag.moved || !this.#manualPosition) return;
    void game.settings.set(MODULE_ID, SETTINGS.POSITION, this.#manualPosition).catch(error => {
      console.error("Khuzoe Monster HUD | Failed to store HUD position.", error);
    });
  }

  #onHeaderDoubleClick(event) {
    if (!event.target.closest(".khmh-header") || event.target.closest("button, input, select, textarea, a")) return;
    this.#manualPosition = null;
    this.#root.style.removeProperty("--khmh-manual-left");
    this.#root.style.removeProperty("--khmh-manual-top");
    void game.settings.set(MODULE_ID, SETTINGS.POSITION, {}).then(() => this.requestRender());
  }

  #setManualPosition(left, top) {
    const rect = this.#root?.getBoundingClientRect();
    if (!rect) return;
    const maximumLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maximumTop = Math.max(8, window.innerHeight - rect.height - 8);
    this.#manualPosition = {
      left: Math.round(Math.max(8, Math.min(maximumLeft, left))),
      top: Math.round(Math.max(8, Math.min(maximumTop, top)))
    };
    this.#root.dataset.anchor = "manual";
    this.#root.style.setProperty("--khmh-manual-left", `${this.#manualPosition.left}px`);
    this.#root.style.setProperty("--khmh-manual-top", `${this.#manualPosition.top}px`);
  }

  #onContextMenu(event) {
    if (this.#token !== this.currentTokenDocument() || this.#token?.actor !== this.#actor
      || !this.#canDisplay(this.#token, this.#actor)) return;
    const consumable = event.target.closest('[data-action="pick"]');
    if (consumable) {
      event.preventDefault();
      inventorySource(this.#actor)?.items.get(consumable.dataset.itemId)?.sheet?.render({force:true});
      return;
    }
    const button = event.target.closest('[data-action="useAction"]');
    if (!button) return;
    event.preventDefault();
    const action = this.#actions.get(button.dataset.actionKey);
    const sheet = action?.item?.sheet;
    if (!sheet?.render) return;
    const AppV2 = foundry.applications?.api?.ApplicationV2;
    if (AppV2 && sheet instanceof AppV2) sheet.render({ force: true });
    else sheet.render(true);
  }

  #queuePosition() {
    if (this.#layoutFrame || !this.#root || this.#root.hidden) return;
    this.#layoutFrame = requestAnimationFrame(() => {
      this.#layoutFrame = null;
      this.#applySafePosition();
    });
  }

  #initializeLayoutObservers() {
    if (typeof ResizeObserver === "function") this.#layoutObserver = new ResizeObserver(() => this.#queuePosition());
    if (typeof MutationObserver === "function") {
      this.#mutationObserver = new MutationObserver(changes => {
        if (changes.some(record => record.type === "childList")) this.#observeLayout();
        this.#queuePosition();
      });
    }
    this.#observeLayout();
  }

  #observeLayout() {
    this.#layoutObserver?.disconnect();
    this.#mutationObserver?.disconnect();
    // Observe the containers that can move the hotbar, never chat card or token descendants.
    const shells = this.#docked ? "#interface, #ui-middle, #ui-bottom"
      : "#interface, #ui-middle, #ui-bottom, #ui-left, #ui-left-column-1, #ui-right, #camera-views";
    for (const element of document.querySelectorAll(shells)) {
      this.#mutationObserver?.observe(element, {childList:true,attributeFilter:["class","style","hidden"]});
    }
    const docks = this.#docked ? "#ui-middle, #ui-bottom, #hotbar, #sidebar, #camera-views"
      : "#scene-controls, #players, #sidebar, #sidebar-content, #ui-middle, #ui-bottom, #hotbar, #khbb-root";
    for (const element of document.querySelectorAll(docks)) this.#layoutObserver?.observe(element);
  }

  #applySafePosition() {
    const root = this.#root;
    if (!root || root.hidden) return;
    if (this.#docked) {
      // The middle column can move when the sidebar or camera dock changes.
      // Measure in screen pixels and compensate in Foundry's scaled UI units.
      const host = root.parentElement;
      if (!host?.isConnected) return;
      const bounds = host.getBoundingClientRect();
      const delta = (window.innerWidth - bounds.left - bounds.right) / 2;
      if (bounds.width && Math.abs(delta) > .4) {
        const shift = parseFloat(host.style.getPropertyValue("--khmh-shift")) || 0;
        const scale = bounds.width / host.offsetWidth;
        host.style.setProperty("--khmh-shift", `${shift + delta / scale}px`);
      }
      return;
    }
    if (this.#manualPosition) {
      this.#setManualPosition(this.#manualPosition.left, this.#manualPosition.top);
      return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    let left = 12;
    let right = 12;
    let bottom = 12;

    for (const element of document.querySelectorAll("#scene-controls, #players")) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.left < width / 2) left = Math.max(left, rect.right + 12);
    }
    for (const element of document.querySelectorAll("#sidebar, #sidebar-content")) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.right > width / 2) right = Math.max(right, width - rect.left + 12);
    }
    for (const element of document.querySelectorAll("#hotbar, #khbb-root:not(.khbb-minimized)")) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.top > height / 2) bottom = Math.max(bottom, height - rect.top + 12);
    }

    root.style.setProperty("--khmh-safe-left", `${left}px`);
    root.style.setProperty("--khmh-safe-right", `${right}px`);
    root.style.setProperty("--khmh-safe-bottom", `${bottom}px`);
  }
}

function inventorySource(actor){
  return game.khuzoeInventory?.inventoryOwner?game.khuzoeInventory.inventoryOwner(actor):actor;
}

export function canUserAccessHudActor(actor, user) {
  if (!actor || !["npc", "character"].includes(actor.type)) return false;
  if (user?.isGM) return true;
  return Boolean(actor.isOwner);
}

function configuredSetting(key, fallback) {
  try {
    return game.settings.get(MODULE_ID, key) ?? fallback;
  } catch (_error) {
    return fallback;
  }
}

function abilityLabel(ability) {
  return localizeMaybe(CONFIG.DND5E.abilities?.[ability]?.label ?? ability);
}

function normalizePosition(value) {
  const left = Number(value?.left);
  const top = Number(value?.top);
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  return { left, top };
}

function localizeMaybe(value) {
  if (!value) return "";
  const localized = game.i18n.localize(value);
  return localized === value && !String(value).includes(".") ? value : localized;
}

function localize(key) {
  return game.i18n.localize(`KHMH.${key}`);
}

function isVisible(element) {
  if (!element || element.hidden) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
}

function tokenPortrait(src, fallback) {
  if (!/\.(?:webm|mp4|m4v|ogv)(?:[?#]|$)/i.test(src)) {
    return `<img class="khmh-portrait" src="${escapeAttribute(src)}" alt="">`;
  }
  const poster = game.video?.thumbs?.get?.(src) || fallback || "icons/svg/mystery-man.svg";
  return `<video class="khmh-portrait" data-token-src="${escapeAttribute(src)}" poster="${escapeAttribute(poster)}" muted loop playsinline preload="none" aria-hidden="true"></video>`;
}

function syncTokenPortrait(root, previous) {
  const next = root.querySelector("video.khmh-portrait");
  if (previous && previous.dataset.tokenSrc === next?.dataset.tokenSrc) {
    next.replaceWith(previous);
    if (previous.paused && previous.hasAttribute("src")) void previous.play().catch(() => {});
    return;
  }
  if (previous) {
    previous.pause();
    previous.removeAttribute("src");
    previous.load();
  }
  if (!next) return;
  const fallback = () => {
    const image = new Image();
    image.className = next.className;
    image.alt = "";
    image.onerror = () => { image.onerror = null; image.src = "icons/svg/mystery-man.svg"; };
    image.src = next.poster;
    next.replaceWith(image);
  };
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return fallback();
  next.muted = true;
  next.addEventListener("error", fallback, {once:true});
  next.src = next.dataset.tokenSrc;
  void next.play().catch(() => { if (next.isConnected && next.paused) fallback(); });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}
