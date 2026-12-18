import { CATEGORY_FLAG, CATEGORY_NAME_LIMIT, ID, makeMatcher, readCategories } from "./model.mjs";

const canEdit = sheet => sheet.isEditable && sheet.actor.isOwner && !sheet.actor.limited;

// Edit a detached copy. A single flag update publishes the order, labels and
// assignments together without touching the embedded items or their sort order.
export class CategoryDraft {
  constructor(actor) {
    this.groups = readCategories(actor);
    this.original = JSON.stringify(this.groups);
  }

  validate(name, current, none) {
    const key = name.trim().toLowerCase();
    if (!key) return "Category.Missing";
    if (key === none.toLowerCase() || this.groups.some(g => g !== current && g.name.toLowerCase() === key)) {
      return "Category.Duplicate";
    }
  }

  toggle(group, id) {
    const previous = this.groups.find(g => g.items.includes(id));
    if (previous) previous.items.splice(previous.items.indexOf(id), 1);
    if (previous !== group) group.items.push(id);
  }

  async save(sheet) {
    if (!canEdit(sheet)) return "ReadOnly";
    const actor = sheet.actor;
    if (JSON.stringify(readCategories(actor)) !== this.original) return "Category.Conflict";
    if (JSON.stringify(this.groups) === this.original) return;
    const value = this.groups.map(({ id, name, items }) => ({
      id, name, items: items.filter(item => actor.items.has(item) && actor.items.get(item).type !== "spell")
    }));
    await actor.setFlag(ID, CATEGORY_FLAG, value);
  }
}

export async function organizeActions(sheet, view, tr) {
  const template = await foundry.applications.handlebars.getTemplate(`modules/${ID}/templates/categories.hbs`);
  if (!canEdit(sheet) || !view.model || !sheet.element?.isConnected || sheet.element.querySelector(".kcs-organizer")) return;
  const draft = new CategoryDraft(sheet.actor);
  const groups = draft.groups;
  // Only the original can move. Its legendary shortcut stays under the crown.
  const actions = view.model.lists.find(l => l.id === "actions").groups.flatMap(g => g.rows)
    .filter(entry => !entry.shortcut).sort(view.model.sort)
    .map(entry => entry.display);
  const none = tr(sheet.actor.type === "npc" ? "Category.Automatic" : "Category.None");
  const dialog = sheet.element.ownerDocument.createElement("dialog");
  dialog.className = "kcs-organizer";
  dialog.ariaLabel = tr("Category.Organize");
  dialog.innerHTML = template({ actions, none, max: CATEGORY_NAME_LIMIT, actorName: sheet.actor.name });
  const find = selector => dialog.querySelector(selector);
  const folders = find(".kcs-org-folders");
  const prototype = find("template").content.firstElementChild;
  const newName = find("[data-new]");
  const rename = find("[data-rename]");
  const search = find("[type=search]");
  const message = find("[role=alert]");
  const rows = Array.from(dialog.querySelectorAll("[data-item]"), button => ({
    button, label: button.querySelector("small")
  }));
  let selected = groups[0], saving = false;

  function filter() {
    const matches = makeMatcher(search.value);
    let count = 0;
    rows.forEach(({ button }, index) => {
      button.hidden = !matches(actions[index].search);
      if (!button.hidden) count++;
    });
    find(".kcs-org-empty").hidden = !!count;
  }

  function refresh() {
    const assigned = new Map(), counts = new Map();
    for (const group of groups) for (const item of group.items) assigned.set(item, group);
    for (const { button, label } of rows) {
      const current = assigned.get(button.dataset.item);
      counts.set(current, (counts.get(current) ?? 0) + 1);
      const pressed = String(!!current && current === selected);
      if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
      if (button.disabled !== !selected) button.disabled = !selected;
      const name = current?.name ?? none;
      if (label.textContent !== name) label.textContent = name;
    }
    groups.forEach((g, index) => {
      const button = folders.children[index];
      button.setAttribute("aria-pressed", String(g === selected));
      button.querySelector("span").textContent = g.name;
      button.querySelector("small").textContent = counts.get(g) ?? 0;
    });
    find(".kcs-org-none small").textContent = counts.get(undefined) ?? 0;
  }

  function select(group) {
    selected = group;
    const index = groups.indexOf(group);
    dialog.classList.toggle("has-category", !!group);
    rename.value = group?.name ?? "";
    find('[data-command="up"]').disabled = index <= 0;
    find('[data-command="down"]').disabled = index === groups.length - 1;
    while (folders.childElementCount < groups.length) folders.append(prototype.cloneNode(true));
    while (folders.childElementCount > groups.length) folders.lastElementChild.remove();
    refresh();
    folders.children[index]?.scrollIntoView({ block: "nearest" });
  }

  function valid(input, group) {
    const error = draft.validate(input.value, group, none);
    message.textContent = error ? tr(error) : "";
    if (error) input.focus();
    return !error;
  }

  function add() {
    if (!valid(newName)) return false;
    const group = { id: foundry.utils.randomID(), name: newName.value.trim(), items: [] };
    groups.push(group);
    newName.value = "";
    select(group);
    newName.focus();
    return true;
  }

  async function save() {
    if (newName.value.trim() && !add()) return;
    saving = true;
    dialog.inert = true;
    try {
      const error = await draft.save(sheet);
      if (error) message.textContent = tr(error);
      else dialog.close();
    } catch (error) {
      console.error("Khuzoe Character Sheet |", error);
      message.textContent = tr("Failed");
    } finally {
      saving = false;
      dialog.inert = false;
    }
  }

  // This dialog is a child of the sheet frame so an unrelated Actor render
  // can replace the play pane without dismissing an unsaved draft.
  dialog.addEventListener("change", event => event.stopPropagation());
  dialog.addEventListener("input", event => {
    event.stopPropagation();
    if (event.target === search) return filter();
    message.textContent = "";
    if (event.target === rename && selected && !draft.validate(rename.value, selected, none)) {
      selected.name = rename.value.trim();
      refresh();
    }
  });
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (!saving) dialog.close();
    } else if (event.key === "Enter" && event.target.matches("input") && !event.isComposing) {
      event.preventDefault();
      if (event.target === newName) find('[data-command="add"]').click();
      else if (event.target === rename && valid(rename, selected)) search.focus();
    }
  });
  dialog.addEventListener("click", event => {
    event.stopPropagation();
    const button = event.target.closest("button");
    if (!button || button.disabled || saving) return;
    const command = button.dataset.command;
    if (command === "cancel") return dialog.close();
    const index = groups.indexOf(selected);
    if (command === "delete") {
      groups.splice(index, 1);
      message.textContent = "";
      return select(groups[Math.min(index, groups.length - 1)]);
    }
    if (selected && !valid(rename, selected)) return;
    switch (command) {
      case "save": return save();
      case "add": return add();
      case "select": return select(groups[Array.from(folders.children).indexOf(button)]);
      case "up": case "down":
        groups.splice(index, 1);
        groups.splice(index + (command === "up" ? -1 : 1), 0, selected);
        return select(selected);
      case "assign":
        draft.toggle(selected, button.dataset.item);
        return refresh();
    }
  });
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  select(selected);
  filter();
  sheet.element.append(dialog);
  dialog.showModal();
}
