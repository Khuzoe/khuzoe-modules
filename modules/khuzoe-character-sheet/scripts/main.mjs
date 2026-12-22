import "../../khuzoe-ui/scripts/ui.mjs";
import { ID, biographyModel, buildModel, pages } from "./model.mjs";
import { changeEffect, changeHp, itemAction, legendaryUses } from "./actions.mjs";
import { organizeActions } from "./categories.mjs";
import { SheetView } from "./view.mjs";
import { resourceUpdate } from "./updates.mjs";

const localize = key => game.i18n.localize(key);
const tr = key => localize("KCS." + key);
const PANE = `modules/${ID}/templates/pane.hbs`;
const EXTENSIONS = "khuzoe-dnd5e-extensions";
const genieSetting = () => game.khuzoeDnd5eExtensions?.settings?.DEFAULT_GENIE_VULNERABILITY;

function sheetFor(Native, npc) {
  // Keep the system's actual sheet and lifecycle. In particular advancement,
  // drag and drop, token configuration, form submission and limited access remain native.
  return class KhuzoeSheet extends Native {
    static DEFAULT_OPTIONS = {
      classes: ["khuzoe-character-sheet"],
      position: { width: 960, height: 800 },
      actions: { kcs: KhuzoeSheet.#handle }
    };

    static PARTS = {
      ...Native.PARTS,
      khuzoe: {
        template: `modules/${ID}/templates/sheet.hbs`,
        templates: [PANE],
        scrollable: ["", ...pages.map(([key]) => `[data-pane="${key}"]`)]
      }
    };

    #view = new SheetView();
    #busy = new Set();

    #context;
    #changes;
    #advanced = false;

    get title() {
      if (this.actor.limited) return super.title;
      return tr(npc ? "NPC" : "Character") + " · " + (this.actor.name || this.actor.id);
    }

    _configureRenderParts(options) {
      const parts = super._configureRenderParts(options);
      if (this.actor.limited) return parts;
      // Both play and edit use the same pane tree and native form lifecycle.
      return { warnings: parts.warnings, tabs: parts.tabs, khuzoe: parts.khuzoe };
    }

    _configureRenderOptions(options) {
      const view = this.#view.model;
      this.#changes = view && this.#context && !this.isEditMode && !this.actor.limited
        && this.#context.itemCount === this.actor.items.size
        && view.hp.value > 0 && this.actor.system.attributes.hp.value > 0
        && !this.#context.warnings?.length && !this.actor._preparationWarnings?.length
        && view.editable === this.isEditable && this.#context.isGM === game.user.isGM
        && this.#context.lang === game.i18n.lang && this.#context.userId === game.user.id
        && this.#context.owner === this.actor.isOwner && this.parts.khuzoe?.isConnected
        ? resourceUpdate(options) : null;
      if (!this.isEditable || !this.actor.isOwner || this.actor.limited) options.mode = Native.MODES.PLAY;
      // Translate requests for native sub-parts into the visible layout.
      const requested = options.parts;
      const result = super._configureRenderOptions(options);
      if (requested) options.parts = Object.keys(this._configureRenderParts(options));
      const request = typeof options.tab === "string" ? options.tab : options.tab?.primary;
      if (request === "details") this.#view.page = "overview";
      else if (npc && request === "features") this.#view.page = "actions";
      else if (pages.some(([key]) => key === request)) this.#view.page = request;
      return result;
    }

    async _prepareItems(context) {
      const previous = this.#context;
      if (this.#changes && previous?.items?.every(item => this.actor.items.get(item.id) === item)) {
        // Only a resource value changed. Let the system rebuild the spellbook
        // (including temporary slots) from the same prepared embedded documents.
        context.items = previous.items;
        context.itemCategories = previous.itemCategories;
        context.itemContext = previous.itemContext;
        return;
      }
      this.#changes = null;
      return super._prepareItems(context);
    }

    async _prepareFavorites(...args) {
      // The integrated view reads item favorites directly.
      return this.actor.limited ? super._prepareFavorites(...args) : [];
    }

    _prepareSubmitData(event, form, formData, updateData) {
      // Mounted panes share a single form. A change must never resubmit a
      // different pane's values, an unedited base stat or the derived portrait.
      // Keep native parsing (including fractional CR), flag removal and validation.
      if (!this.actor.limited && this.isEditMode) {
        const field = event?.target;
        if (updateData) formData = { object:{} };
        else if (event?.type === "submit" && field === form && !event.submitter) {
          // The system file picker dispatches a form submit after replacing
          // the image. Token portraits on synthetic actors update separately.
          const art = form.querySelector(".kcs-portrait [data-edit]");
          if (art) formData = { object:{ [art.dataset.edit]:art.getAttribute("src") } };
        } else if (event?.type === "change" && field?.name && field.closest(".kcs-screen")
          && Object.hasOwn(formData.object, field.name)) {
          formData = { object:{ [field.name]:formData.object[field.name] } };
        }
      }
      return super._prepareSubmitData(event, form, formData, updateData);
    }

    _processFormData(event, form, formData) {
      const data = super._processFormData(event, form, formData);
      // 5e always adds video[data-edit], even to an unrelated change.
      const { portrait } = this.#view.model ?? {};
      if (this.isEditMode && portrait?.isVideo && !Object.hasOwn(formData.object,portrait.path)) {
        // Token artwork is the sole token field in the integrated form.
        if (portrait.path === "prototypeToken.texture.src") delete data.prototypeToken;
        if (portrait.path === "token.texture.src") delete data.token;
        if (portrait.path === "img") delete data.img;
      }
      return data;
    }

    async _prepareContext(options) {
      let context = await super._prepareContext(options);
      if (this.actor.limited) {
        this.#context = this.#changes = null;
        return context;
      }
      if (this.#changes) {
        if (this.#view.canUpdate(context, this.#changes) && !context.warnings?.length) options.parts = [];
        else {
          // Editor preparation mutates the item categories. Don't feed a
          // cached, already grouped collection to the system a second time.
          this.#changes = null;
          context = await super._prepareContext(options);
        }
      }
      this.#context = {
        ...context, owner: this.actor.isOwner, isGM: game.user.isGM, userId: game.user.id,
        lang: game.i18n.lang, itemCount: this.actor.items.size
      };
      return context;
    }

    async _preparePartContext(id, context, options) {
      if (id !== "khuzoe") return super._preparePartContext(id, context, options);
      const parts = {};
      // The inventory's capacity calculations are used only by the native UI.
      // Preserve callbacks for add-ons that customize the prepared context.
      const hooked = Hooks.events?.["dnd5e.prepareSheetContext"]?.length;
      const required = ["header", "sidebar"];
      if (!npc) required.push("details");
      if (hooked) required.push("inventory","features");
      required.push("spells", "effects");
      for (const key of required) {
        // The character editor removes attached subclasses from its input.
        // Keep the play list complete even when preparing extra hook contexts.
        const source = key === "features" && context.itemCategories.subclasses
          ? { ...context, itemCategories:{ ...context.itemCategories, subclasses:context.itemCategories.subclasses.slice() } }
          : context;
        parts[key] = await super._preparePartContext(key, source, options);
      }
      if (this.#view.page === "biography") {
        // NPC edit fields read the source directly and need no enriched HTML.
        parts.biography = npc && this.isEditMode && !hooked ? {}
          : await super._preparePartContext("biography", context, options);
      }
      const part = await super._preparePartContext(id, context, options);
      const genie = genieSetting();
      part.kcs = context.kcs = buildModel(this.actor, context, parts, {
        config: CONFIG.DND5E, typeLabels: CONFIG.Item.typeLabels, editable: this.isEditable,
        editing: this.isEditMode && this.isEditable && this.actor.isOwner,
        lang: game.i18n.lang, isGM: game.user.isGM, tr, localize,
        legendaryUses: npc ? legendaryUses() : null,
        metricWeight: game.settings.get("dnd5e", "metricWeightUnits"),
        defaultGenie: !!genie && game.settings.get(EXTENSIONS, genie),
        inventoryLink: !this.actor.pack && !!game.khuzoeInventory?.open,
        barLink: !this.actor.pack && !!game.khuzoeMonsterHud?.configure
      });
      return part;
    }

    _prepareSkillsTools(context, property) {
      const entries = super._prepareSkillsTools(context, property);
      // The NPC sidebar filters untrained skills. Reuse its complete roll data.
      if (npc && property === "skills" && !this.actor.limited) context.kcsSkills = entries;
      return entries;
    }

    async _renderHTML(context, options) {
      const html = await super._renderHTML(context, options);
      if (html.khuzoe) {
        const render = await foundry.applications.handlebars.getTemplate(PANE);
        this.#view.mount(html.khuzoe, {
          kcs: context.kcs, partId: this.id + "-khuzoe", rollableClass: context.rollableClass,
          system: context.system
        }, render, wrapper => this.#bindPane(wrapper));
        if (context.kcs.editing) html.khuzoe.addEventListener("change", event => {
          if (event.target.matches("[data-quantity]")) KhuzoeSheet.#handle.call(this, event, event.target);
        });
      }
      return html;
    }

    #bindPane(wrapper) {
      if (!this.isEditable) {
        for (const field of wrapper.querySelectorAll("input,button,textarea,select")) {
          field.disabled = !field.classList.contains("always-interactive");
        }
        for (const block of wrapper.querySelectorAll("secret-block")) block.revealable = false;
      } else {
        for (const input of wrapper.querySelectorAll("input")) input.addEventListener("focus", input.select);
      }
      for (const title of wrapper.querySelectorAll(".item-tooltip")) this._applyItemTooltips(title);
      this._dragDrop.bind(wrapper);
    }

    async #showBiography(root) {
      const model = this.#view.model;
      if (!model || !this.#context) return;
      if (model.editing) {
        // The native level selectors require the normal 5e render lifecycle.
        this.#view.page = "biography";
        return this.render({});
      }
      const biography = await super._preparePartContext("biography", { ...this.#context }, { parts: ["biography"] });
      // Enriching links may take a round-trip. Never insert an obsolete
      // biography after a render, close or permission change.
      if (this.#view.model !== model || !root.isConnected || this.actor.limited
        || this.#context?.owner !== this.actor.isOwner) return;
      Object.assign(model, biographyModel(biography, localize));
      this.#view.select(root, "biography");
    }

    async #loadAdvanced(panel) {
      if (!panel.open || !this.#view.model?.editing || panel.dataset.loaded) return;
      panel.dataset.loaded = "true";
      try {
        const [part, template] = await Promise.all([
          super._preparePartContext("specialTraits", { ...this.#context }, {parts:["specialTraits"]}),
          foundry.applications.handlebars.getTemplate(Native.PARTS.specialTraits.template)
        ]);
        if (!panel.isConnected || !this.#view.model?.editing || !this.actor.isOwner || this.actor.limited) return;
        const container = panel.querySelector(".kcs-special");
        container.innerHTML = template(part, { allowProtoMethodsByDefault:true, allowProtoPropertiesByDefault:true });
        container.firstElementChild?.classList.remove("tab");
      } catch (error) {
        delete panel.dataset.loaded;
        console.error("Khuzoe Character Sheet |", error);
        ui.notifications.error(tr("Failed"));
      }
    }

    async _renderFrame(options) {
      const frame = await super._renderFrame(options);
      const toggle = frame.ownerDocument.createElement("button");
      toggle.type = "button";
      toggle.className = "kcs-switch";
      toggle.dataset.action = "kcs";
      toggle.dataset.kcs = "mode";
      for (const name of ["pointerdown", "dblclick"]) toggle.addEventListener(name, e => e.stopPropagation());
      frame.querySelector(".window-header [data-action=toggleControls]").before(toggle);
      return frame;
    }

    _replaceHTML(result, content, options) {
      if (this.#changes) {
        this.#view.update(this.parts.khuzoe, this.#context, this.#changes);
        return;
      }
      const limited = !!this.actor.limited;
      const switched = !options.isFirstRender && limited !== this.element.classList.contains("limited");
      if (limited || !this.isEditable || !this.actor.isOwner) this.element.querySelector(".kcs-organizer")?.remove();
      if (limited) {
        this.#view.clear();
        this.#view.hp = null;
        this.#view.filters.clear();
      }
      if (switched) {
        content.replaceChildren();
        for (const id of Object.keys(this.parts)) delete this.parts[id];
      }
      this.element.classList.toggle("limited", limited);
      this.element.classList.toggle("kcs-play", !limited);
      this.element.classList.toggle("kcs-edit", !limited && this.isEditMode);
      super._replaceHTML(result, content, options);
      if (limited && switched) {
        // D&D normally wraps the limited biography only on first render.
        this._renderContainers({}, options);
        const tab = content.querySelector(".tab-body");
        if (!tab) return;
        const body = content.ownerDocument.createElement("div");
        const main = content.ownerDocument.createElement("div");
        body.className = "sheet-body";
        main.className = "main-content";
        main.dataset.containerId = "main";
        tab.after(body);
        body.append(main);
        main.append(tab);
      }
    }

    async _onRender(context, options) {
      // The DOM and its listeners are still mounted for resource-only updates.
      // Foundry continues to dispatch the normal preRender/render hooks.
      if (this.#changes) return;
      await super._onRender(context, options);
      const toggle = this.element.querySelector(".kcs-switch");
      toggle.hidden = this.actor.limited || !this.isEditable || !this.actor.isOwner;
      toggle.innerHTML = this.isEditMode ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-solid fa-pen"></i>';
      toggle.append(tr(this.isEditMode ? "Done" : "Edit"));
      toggle.setAttribute("aria-pressed", String(this.isEditMode));
      if (!context.kcs?.editing) this.#advanced = false;
      const panel = this.element.querySelector(".kcs-advanced");
      if (panel) {
        panel.addEventListener("toggle", () => {
          if (!panel.isConnected) return;
          this.#advanced = panel.open;
          this.#loadAdvanced(panel);
        });
        panel.open = this.#advanced;
      }
    }

    _renderAttunement(context, options) {
      if (options.parts.includes("inventory")) super._renderAttunement(context, options);
    }

    _renderCreateInventory() {
      if (this.parts.inventory) super._renderCreateInventory();
    }

    _renderSpellbook(context, options) {
      if (options.parts.includes("spells")) super._renderSpellbook(context, options);
    }

    _toggleDeathTray(open) {
      if (!this.actor.limited) this._deathTrayOpen = open ?? !this._deathTrayOpen;
    }

    _tearDown(options) {
      this.#context = this.#changes = null;
      this.element?.querySelector(".kcs-organizer")?.remove();
      this.#view.clear();
      return super._tearDown(options);
    }

    static async #handle(event, target) {
      const op = target.dataset.kcs;
      const key = op === "quantity" ? op + ":" + target.closest("[data-item-id]")?.dataset.itemId : op;
      if (this.actor.limited || target.disabled || this.#busy.has(key)) return;
      try {
        this.#busy.add(key);
        await this.#execute(event, target, op);
      } catch (error) {
        console.error("Khuzoe Character Sheet |", error);
        ui.notifications.error(tr("Failed"));
      } finally {
        this.#busy.delete(key);
      }
    }

    async #execute(event, target, op) {
      const view = this.#view;
      const root = this.element.querySelector(".kcs-screen");
      const data = target.dataset;
      const actor = this.actor;
      const id = target.closest("[data-item-id]")?.dataset.itemId;
      if (op === "page") {
        if (data.page === "biography" && !view.model?.facts) return this.#showBiography(root);
        return view.select(root, data.page);
      }
      if (op === "filter") return view.toggleFilter(target.closest("[data-pane]"), data.filter);
      if (op === "collapse") return view.toggleCategory(target);
      if (op === "open") return itemAction(this, op, id, event);
      if (op === "openEffect") return changeEffect(this, target, true);
      if (!this.isEditable || !actor.isOwner) return;

      switch (op) {
        case "mode": {
          if (this.isEditMode) {
            if (!this.element.checkValidity()) return this.element.reportValidity();
            return this.render({ mode: Native.MODES.PLAY });
          }
          view.hp = null;
          return this.render({ mode: Native.MODES.EDIT });
        }
        case "hp": return view.health(root, view.hp == null ? "" : null);
        case "damage": case "heal": case "temp": {
          const field = root.querySelector("[data-amount]");
          if (!field.value) return field.focus();
          if (!field.reportValidity()) return;
          const amount = field.value;
          view.health(root, null);
          return changeHp(actor, op, amount);
        }
        case "inspire":
          if (!npc) return actor.update({ "system.attributes.inspiration": !actor.system.attributes.inspiration });
          break;
        case "lair": {
          const lair = actor.system.resources?.lair;
          if (npc && lair?.value) return actor.update({ "system.resources.lair.inside": !lair.inside });
          break;
        }
        case "inventory": return game.khuzoeInventory?.open(actor);
        case "categories": return organizeActions(this, view, tr);
        case "quantity":
          if (!this.isEditMode || !target.reportValidity()) return;
          return itemAction(this, op, id, event);
        case "delete":
          if (this.isEditMode) return itemAction(this, op, id, event);
          break;
        case "bar": return game.khuzoeMonsterHud?.configure(actor.token ?? { actor, actorOnly: true });
        case "new":
          this.changeTab(view.page === "actions" ? "features" : view.page, "primary", { updatePosition: false });
          return this._addDocument(event, target);
        case "condition":
          if (CONFIG.DND5E.conditionTypes[data.condition]) return actor.toggleStatusEffect(data.condition);
          break;
        case "toggleEffect": return changeEffect(this, target, false);
        case "slot": {
          const slot = actor.system.spells[data.slot];
          const n = Number(data.n);
          if (!Object.hasOwn(actor.system.spells, data.slot) || !slot || !Number.isInteger(n)
            || n < 1 || n > Math.max(slot.value ?? 0, slot.override ?? slot.max ?? 0)) return;
          return actor.update({ [`system.spells.${data.slot}.value`]: slot.value === n ? n - 1 : n });
        }
        case "configureLegendary": case "useLegendary":
        case "favorite": case "prepare": case "equip": case "attune": case "use":
          return itemAction(this, op, id, event);
      }
    }
  };
}

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") return;
  const { CharacterActorSheet, NPCActorSheet } = game.dnd5e.applications.actor;
  // Named classes retain the saved sheet ID for PCs and give NPCs their own
  // native sheet chain, including tab layouts, configuration and drop handlers.
  const sheets = new Map();
  if (NPCActorSheet) sheets.set("npc", class KhuzoeNPCSheet extends sheetFor(NPCActorSheet, true) {});
  sheets.set("character", class KhuzoeCharacterSheet extends sheetFor(CharacterActorSheet, false) {});
  for (const [type, Sheet] of sheets) {
    foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, ID, Sheet, {
      types: [type], label: type === "npc" ? "Khuzoe NPC Sheet" : "Khuzoe Character Sheet", makeDefault: true
    });
  }

  const refreshGenie = setting => {
    if (setting.key !== EXTENSIONS + "." + genieSetting()) return;
    for (const Sheet of sheets.values()) for (const sheet of Sheet.instances()) {
      if (sheet.parts.khuzoe) sheet.render({});
    }
  };
  Hooks.on("createSetting", refreshGenie);
  Hooks.on("updateSetting", refreshGenie);
  Hooks.on("deleteSetting", refreshGenie);

  // The sheet menu and Action Bar share the same window, including while
  // Foundry is still rendering it and it hasn't entered actor.apps yet.
  const openingKhuzoe = new WeakMap(), openingNative = new WeakMap();
  const canOpen = actor => sheets.has(actor?.type) && !actor.limited
    && (actor.isOwner || actor.testUserPermission(game.user, "OBSERVER"));
  async function show(actor, native) {
    if (!canOpen(actor)) return;
    const opening = native ? openingNative : openingKhuzoe;
    if (opening.has(actor)) return opening.get(actor);
    const Sheet = native ? (actor.type === "npc" ? NPCActorSheet : CharacterActorSheet) : sheets.get(actor.type);
    // Both Khuzoe sheets extend the native one, so instanceof is ambiguous.
    const existing = Object.values(actor.apps).find(app => app.constructor === Sheet);
    if (existing?.rendered) {
      existing.bringToFront();
      if (existing.minimized) await existing.maximize();
      return existing;
    }
    // Reuse the configured instance without changing the actor's sheet flag.
    const app = existing ?? (actor._getSheetClass?.() === Sheet ? actor.sheet : new Sheet({document:actor}));
    const rendering = app.render({ force:true });
    opening.set(actor, rendering);
    try { return await rendering; }
    finally { opening.delete(actor); }
  }
  game.khuzoeCharacterSheet = Object.freeze({ canOpen, open:actor=>show(actor, false) });

  Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
    const actor = sheet.actor;
    if (!canOpen(actor)) return;
    const native = sheet instanceof sheets.get(actor.type);
    controls.unshift({
      action: ID, label: native ? "KCS.OpenNative" : "KCS.OpenSheet",
      icon: native ? "fa-solid fa-book-open" : "fa-solid fa-user-shield",
      onClick: async () => {
        if (!sheet.isVisible) return;
        const target = await show(actor, native);
        if (target?.rendered && sheet.rendered && target !== sheet) await sheet.close();
        return target;
      }
    });
  });
});
