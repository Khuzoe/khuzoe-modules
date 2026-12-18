import { healthModel } from "./model.mjs";
import { sameSlots } from "./updates.mjs";
import { ItemList, progressive } from "./item-list.mjs";

// UI state belongs to this sheet instance. A document update may replace its
// subtree, so keep the selected page, query and scroll independently of it.
export class SheetView {
  page = "overview";
  filters = new Map();
  hp = null;
  #panes = new Map();
  #lists = new Map();
  #render;
  #bind;
  #data;

  clear() {
    for (const list of this.#lists.values()) list.destroy();
    this.#panes.clear();
    this.#lists.clear();
    this.#render = this.#bind = this.#data = undefined;
  }

  get model() {
    return this.#data?.kcs;
  }

  state(key) {
    if (!this.filters.has(key)) this.filters.set(key, { query: "", filter: "" });
    return this.filters.get(key);
  }

  mount(root, data, render, bind) {
    this.clear();
    this.#data = data;
    this.#render = render;
    this.#bind = bind;
    this.select(root, this.page, false);
    this.health(root, this.hp, false);
    if (data.kcs.editing) root.addEventListener("focusout", event => {
      // Flush rich text while it is still attached to the native form, even
      // when the user clicks Done or another tab without pressing Ctrl+S.
      const editor = event.target.closest("prose-mirror");
      if (editor && !editor.contains(event.relatedTarget) && editor.isDirty()) editor.save();
    });
    root.addEventListener("input", event => {
      const input = event.target;
      if (input.matches("[data-amount]")) this.hp = input.value;
      if (input.type !== "search") return;
      const pane = input.closest("[data-pane]");
      const state = this.state(pane.dataset.pane);
      state.query = input.value;
      this.filter(pane, state);
    });
    root.addEventListener("change", event => {
      if (event.target.matches("[data-amount],[data-quantity],.level-selector,input[type=search]")) event.stopPropagation();
    });
    root.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target.matches("input") && !event.isComposing) {
        event.preventDefault();
        if (event.target.matches("[name],[data-quantity]")) event.target.blur();
      }
      if (event.key === "Escape" && this.hp != null) {
        event.preventDefault();
        event.stopPropagation();
        this.health(root, null);
      } else if (event.key === "Escape" && event.target.type === "search" && event.target.value) {
        event.stopPropagation();
      }
    });
  }

  // Build each pane on first visit. Lists share item rows, but each owns
  // its display order and filter.
  #createPane(root, key, bind) {
    const { kcs } = this.#data;
    const list = kcs.lists.find(l => l.id === key);
    const deferred = list && progressive(list);
    if (list) for (const group of list.groups) group.rows.sort(kcs.sort);
    const wrapper = root.ownerDocument.createElement("div");
    wrapper.innerHTML = this.#render({
      ...this.#data, overview: key === "overview", biography: key === "biography", effects: key === "effects",
      lists: list ? [list] : [], deferred
    }, { allowProtoMethodsByDefault: true, allowProtoPropertiesByDefault: true });
    const pane = wrapper.firstElementChild;
    if (list) {
      const state = this.state(key);
      if (state.filter === "legendary" && !list.hasLegendary) state.filter = "";
      const render = deferred ? (batch, initial) => {
        const container = pane.ownerDocument.createElement("div");
        container.innerHTML = this.#render({ batch:batch.map(entry => entry.display) });
        if (!initial) this.#bind(container);
        return Array.from(container.children);
      } : null;
      this.#lists.set(pane, new ItemList(root, pane, list.groups, render));
      pane.querySelector("input[type=search]").value = state.query;
      if (deferred || state.query || state.filter || state.collapsed?.size || !list.count) this.filter(pane, state, true);
    }
    // Newly inserted panes need the same tooltips, drag sources and permissions
    // as the initial pane. Bind the detached wrapper to avoid nested drop targets.
    if (bind) this.#bind(wrapper);
    this.#panes.set(key, pane);
    root.querySelector(".kcs-main").append(pane);
    return pane;
  }

  select(root, key, reset = true) {
    if (!this.model?.pages.some(p => p.key === key)) return;
    if (reset) root.scrollTop = 0;
    const prior = this.#panes.get(this.page);
    const pane = this.#panes.get(key) ?? this.#createPane(root, key, reset);
    if (prior && prior !== pane) prior.hidden = true;
    if (pane.hidden) pane.hidden = false;
    this.page = key;
    for (const button of root.querySelectorAll(".kcs-nav button")) {
      const pressed = String(button.dataset.page === key);
      if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
    }
  }

  toggleFilter(pane, key) {
    const state = this.state(pane.dataset.pane);
    state.filter = state.filter === key ? "" : key;
    this.filter(pane, state);
  }

  toggleCategory(header) {
    const pane = header.closest("[data-pane]");
    this.#lists.get(pane)?.toggle(header, this.state(pane.dataset.pane));
  }

  filter(pane, state, initial = false) {
    const count = this.#lists.get(pane).filter(state, initial);
    for (const btn of pane.querySelectorAll("[data-filter]")) {
      const pressed = String(btn.dataset.filter === state.filter);
      if (btn.getAttribute("aria-pressed") !== pressed) btn.setAttribute("aria-pressed", pressed);
    }
    const empty = pane.querySelector(".kcs-no-results");
    if (empty.hidden !== !!count) empty.hidden = !!count;
    const counter = pane.querySelector(".kcs-count");
    if (counter.textContent !== String(count)) counter.textContent = count;
  }

  canUpdate(context, changes) {
    const { hp } = context.system.attributes;
    const max = hp.effectiveMax ?? hp.max ?? 0;
    // At zero HP the death saves, effects and controls can all change together.
    return this.model && hp.value > 0 && this.model.hp.value > 0 && this.model.hp.max === max
      && (!changes.has("slots") || sameSlots(this.model.slots, context.spellbook));
  }

  update(root, context, changes) {
    const { attributes } = context.system;
    this.#data.system = context.system;
    if (changes.has("hp")) {
      const hp = this.model.hp = healthModel(attributes.hp);
      const button = root.querySelector(".kcs-hp");
      button.querySelector("strong").firstChild.nodeValue = hp.value + " ";
      const temporary = button.querySelector("b");
      temporary.hidden = !hp.temp;
      temporary.textContent = "+" + (hp.temp ?? "");
      const meter = button.querySelector(".kcs-track");
      meter.setAttribute("aria-valuenow", hp.value);
      meter.firstElementChild.style.width = hp.pct + "%";
    }
    if (changes.has("inspiration") && !this.model.npc) {
      const active = this.model.inspiration = !!attributes.inspiration;
      const button = root.querySelector(".kcs-inspire");
      button.setAttribute("aria-pressed", String(active));
      button.querySelector("i").className = (active ? "fa-solid" : "fa-regular") + " fa-sun-bright";
    }
    if (changes.has("slots")) {
      for (const slot of this.model.slots) slot.pips = context.spellbook[slot.key].pips;
      for (const button of this.#panes.get("spells")?.querySelectorAll("[data-slot]") ?? []) {
        const {slot, n} = button.dataset;
        const pip = context.spellbook[slot].pips[n - 1];
        button.title = pip.label;
        button.setAttribute("aria-pressed", String(pip.filled));
        button.querySelector("i").className = (pip.filled ? "fa-solid" : "fa-regular") + " fa-diamond";
      }
    }
  }

  health(root, value, focus = true) {
    const panel = root.querySelector(".kcs-health-tools");
    if (!panel) {
      this.hp = null;
      return;
    }
    this.hp = value;
    const trigger = root.querySelector('[data-kcs="hp"]');
    trigger.setAttribute("aria-expanded", String(value != null));
    panel.hidden = value == null;
    const input = panel.querySelector("input");
    input.disabled = panel.hidden;
    input.value = value ?? "";
    if (focus) (panel.hidden ? trigger : input).focus();
  }
}
