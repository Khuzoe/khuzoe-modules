import {ID,tr} from "./stats.mjs";

const art="ve-art__btn-scene";

// Store only exceptions to the defaults. Tool names can repeat across layers.
export function iconKey(layer,tool) {
  return [layer,tool].filter(value=>value!==undefined).map(encodeURIComponent).join("/");
}
export function iconVisible(exceptions,layer,tool) {
  return ((tool ?? layer)!==art)!==exceptions.has(iconKey(layer,tool));
}
export function iconChoices() {
  return new Set(game.settings.get(ID,"sceneIcons") ?? []);
}

function el(tag,cls,text) {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (text) node.textContent=text;
  return node;
}

function action(label,cls) {
  const button=el("button",cls,label);
  button.type="button";
  return button;
}

// Only list categories and tools that Foundry made available to this user.
export function iconEditor(controls,save) {
  const root=el("div","kts-icon-editor"),list=el("div","kts-icon-options");
  root.setAttribute("role","group");
  root.setAttribute("aria-label",tr("chooseIcons"));
  root.append(el("strong",null,tr("chooseIcons")),list);
  const draft=iconChoices(),defaults=new Set(),inputs=[];
  function choice(layer,tool,title,icon) {
    const label=el("label"),box=el("input");
    box.type="checkbox";
    const key=iconKey(layer,tool);
    box.defaultChecked=iconVisible(defaults,layer,tool);
    box.checked=iconVisible(draft,layer,tool);
    box.addEventListener("change",()=>{
      if (box.checked===box.defaultChecked) draft.delete(key);
      else draft.add(key);
    });
    inputs.push(box);
    const glyph=el("i",icon);
    glyph.setAttribute("aria-hidden","true");
    label.append(box,glyph,el("span",null,title));
    return label;
  }

  for (const button of controls.querySelectorAll("button.layer[data-control]")) {
    const id=button.dataset.control;
    const layer=globalThis.ui?.controls?.controls?.[id];
    const title=button.getAttribute("aria-label") || id;
    const row=el("div","kts-icon-category");
    row.append(choice(id,undefined,title,layer?.icon || "fa-solid fa-layer-group"));
    list.append(row);
    const tools=Object.values(layer?.tools ?? {}).filter(t=>t.visible!==false)
      .sort((a,b)=>(a.order ?? 0)-(b.order ?? 0));
    if (!tools.length) continue;
    const group=el("div","kts-icon-children");
    group.hidden=true;
    const expand=action(null,"kts-icon-expand");
    expand.setAttribute("aria-label",title);
    expand.setAttribute("aria-expanded","false");
    expand.append(el("i","fa-solid fa-chevron-down"));
    expand.addEventListener("click",()=>{
      group.hidden=!group.hidden;
      expand.setAttribute("aria-expanded",String(!group.hidden));
    });
    row.append(expand);
    for (const tool of tools) {
      const label=tool.title && game.i18n.localize(tool.title);
      group.append(choice(id,tool.name,label || tool.name,tool.icon));
    }
    list.append(group);
  }

  const footer=el("div","kts-icon-actions");
  const reset=action(tr("defaultIcons")),apply=action(tr("saveIcons"),"kts-save-icons");
  reset.addEventListener("click",()=>{
    draft.clear();
    for (const box of inputs) box.checked=box.defaultChecked;
  });
  apply.addEventListener("click",async()=>{
    apply.disabled=true;
    try {
      await game.settings.set(ID,"sceneIcons",Array.from(draft));
      save(root);
    } catch (error) {
      console.error(ID,error);
      ui.notifications.error(tr("iconsFailed"));
    } finally { apply.disabled=false; }
  });
  footer.append(reset,apply);
  root.append(footer);
  return root;
}
