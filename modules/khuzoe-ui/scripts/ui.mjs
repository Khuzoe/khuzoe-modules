// Imported by the widgets themselves. A module script is evaluated once per
// URL. The document check also covers Foundry loading it as an enabled library.
export function installTheme(doc=globalThis.document) {
  if (!doc?.head || doc.getElementById("khuzoe-ui-theme")) return;
  const link=doc.createElement("link");
  link.id="khuzoe-ui-theme";
  link.rel="stylesheet";
  link.href=new URL("../styles/theme.css",import.meta.url).href;
  doc.head.append(link);
}
installTheme();

// Foundry may render a dock several times for one change. Reassigning even
// identical text or ARIA attributes can replace nodes and wake DOM observers.
export function setIfChanged(node,key,value) {
  if (node[key]!==value) node[key]=value;
}

export function setAttributeIfChanged(node,key,value) {
  const text=String(value);
  if (node.getAttribute(key)!==text) node.setAttribute(key,text);
}

// Mounted on renders only. No polling, MutationObserver or canvas listeners.
// These are existing DOM nodes with their own Foundry handlers and ownership.
const below=["combat","party","clock","settings"];
const anchors={
  combat:"#khuzoe-token-stats-combat", party:"#khuzoe-token-stats-party",
  clock:"#khuzoe-calendar-clock",
  settings:"#khuzoe-token-stats-settings"
};

export function leftColumn(doc=globalThis.document, fallback=null) {
  const cameras=doc.querySelector("#camera-views.vertical.left:not(.minimized,[hidden])");
  return {cameras,host:cameras ?? doc.getElementById("ui-left-column-1") ?? fallback};
}

export function placeWidget(host,slot,node,next=null) {
  if (!host || !node) return;
  let before=next?.parentElement===host ? next : null;
  if (slot==="scenes" || slot==="users") {
    // Foundry can recreate navigation and cameras in either order.
    const scenes=slot==="users" && host.querySelector(":scope > #khuzoe-token-stats-scenes");
    const anchor=scenes || host.querySelector(":scope > .scrollable");
    before=anchor ? anchor.nextElementSibling : host.firstElementChild;
    if (before===node) return;
  } else {
    const index=below.indexOf(slot);
    if (index<0) throw new RangeError("Unknown Khuzoe widget "+slot);
    for (let i=index+1;i<below.length && !before;i++) before=host.querySelector(":scope > "+anchors[below[i]]);
    before ??= host.querySelector(":scope > .user-controls") ?? host.querySelector(":scope > #players");
    if (node.parentElement===host && node.nextElementSibling===before) return;
  }
  host.insertBefore(node,before);
}

// A top-mounted menu grows toward the bottom edge of the viewport.
export function panelBounds({top,bottom,right,width},viewport,preferred=260,downTo=null) {
  const room=viewport-right-10;
  const stacked=room<180;
  const available=downTo===null ? (stacked ? top : bottom) : downTo-(stacked ? bottom : top);
  return {
    [downTo===null ? "above" : "below"]:stacked,
    width:Math.max(0,Math.min(preferred,stacked ? width : room)),
    height:Math.max(0,available-12)
  };
}

export function glyph(name) {
  const node=document.createElement("i");
  node.className="fa-solid fa-"+name;
  node.setAttribute("aria-hidden","true");
  return node;
}

// Foundry 14 inserts _id before invoking updateToken. A mixed update (hidden,
// name, ownership, level, flags, actor, etc.) must take the normal path.
const movementKeys=new Set(["x","y","elevation","rotation","_movementHistory"]);
export function motionOnly(changes) {
  if (!changes) return false;
  let moved=false;
  for (const key of Object.keys(changes)) {
    if (key==="_id") continue;
    if (!movementKeys.has(key)) return false;
    moved=true;
  }
  return moved;
}
