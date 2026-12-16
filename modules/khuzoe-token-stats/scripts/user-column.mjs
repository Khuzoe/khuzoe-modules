import {placeWidget} from "../../khuzoe-ui/scripts/ui.mjs";
import {ID,tr} from "./stats.mjs";

// Foundry mounts the Players menu once, with a fixed, cursor-relative popover.
// Keep its real row as the target so permission predicates and extension hooks
// see exactly the same user as they would in the standard list.
function openUserMenu(event) {
  const view=event.target.closest(".kts-user[data-user],.camera-view[data-user]");
  if (!view || event.defaultPrevented || event.target.closest("button, input, select, .control-bar, .user-controls")) return;
  const row=Array.from(document.querySelectorAll("#players .player[data-user-id]"))
    .find(element=>element.dataset.userId===view.dataset.user);
  if (!row) return;
  event.preventDefault();
  event.stopPropagation();
  const box=view.getBoundingClientRect();
  const {MouseEvent}=row.ownerDocument.defaultView;
  row.dispatchEvent(new MouseEvent("contextmenu",{
    bubbles:true,cancelable:true,button:2,view:row.ownerDocument.defaultView,
    clientX:event.clientX || Math.max(1,box.left+box.width/2),
    clientY:event.clientY || Math.max(1,box.top+box.height/2),
    ctrlKey:event.ctrlKey,shiftKey:event.shiftKey,altKey:event.altKey,metaKey:event.metaKey
  }));
}

const QUERY=ID+".performance";
const clean=value=>Number.isFinite(value) && value>=0 && value<100000 ? Math.round(value) : null;

function localPerformance() {
  const values=globalThis.canvas?.ready && canvas.fps?.values;
  const fps=values?.length ? values.reduce((n,value)=>n+value,0)/values.length : null;
  return {fps:clean(fps),ping:clean(game.time?.averageLatency)};
}

// Use Foundry's authenticated, transient user queries. No document updates,
// stored measurements or fabricated values for clients that cannot respond.
export function registerPerformance() {
  CONFIG.queries[QUERY]=()=>game.settings.get(ID,"compactPlayers") ? localPerformance() : null;
}

function display(row,stats) {
  for (const [field,key,unit] of [[row.fps,"fps"," FPS"],[row.ping,"ping"," ms"]]) {
    const value=clean(stats?.[key]);
    const text=value===null ? "—" : value+unit;
    if (field.textContent===text) continue;
    if (field.firstChild) field.firstChild.data=text;
    else field.textContent=text;
    field.classList.toggle("kts-poor",value!==null && (key==="fps" ? value<20 : value>250));
  }
}

function createRow(id) {
  const node=document.createElement("li");
  node.className="kts-user";
  node.tabIndex=0;
  node.dataset.user=id;
  node.setAttribute("aria-haspopup","menu");
  const dot=document.createElement("i");
  dot.setAttribute("aria-hidden","true");
  const name=document.createElement("span"), fps=document.createElement("span"), ping=document.createElement("span");
  node.append(dot,name,fps,ping);
  const row={node,dot,name,fps,ping,next:0};
  display(row,null);
  return row;
}

export class UserColumn {
  rows=new Map();

  mount(dock) {
    if (this.dock!==dock) {
      this.dock?.removeEventListener("contextmenu",openUserMenu);
      this.clear();
      this.dock=dock;
      dock?.addEventListener("contextmenu",openUserMenu);
    }
    document.body.classList.toggle("kts-hide-av",game.settings.get(ID,"hideAVControls"));
    if (!dock || !game.settings.get(ID,"compactPlayers")) {
      this.clear();
      return;
    }
    if (!this.list) {
      this.list=document.createElement("ul");
      this.list.id=ID+"-users";
      this.list.className="plain";
      this.list.setAttribute("aria-label",tr("users"));
      this.list.addEventListener("keydown",event=>{
        if (event.key==="ContextMenu" || (event.shiftKey && event.key==="F10") || event.key==="Enter") openUserMenu(event);
      });
      this.timer=setInterval(()=>this.refreshStats(),2000);
    }
    dock.classList.add("kts-compact");
    placeWidget(dock,"users",this.list);
    this.refreshUsers();
  }

  refreshUsers() {
    if (!this.list) return;
    const users=Array.from(game.users.values()).filter(u=>u.active || u.id===game.user.id);
    users.sort((a,b)=>Number(b.id===game.user.id)-Number(a.id===game.user.id) || a.name.localeCompare(b.name));
    const active=new Set(users.map(u=>u.id));
    for (const [id,row] of this.rows) {
      if (active.has(id)) continue;
      row.node.remove();
      this.rows.delete(id);
    }
    users.forEach((user,index)=>{
      let row=this.rows.get(user.id);
      if (!row) this.rows.set(user.id,row=createRow(user.id));
      row.user=user;
      const color=user.color?.css ?? String(user.color ?? "");
      if (row.color!==color) {
        row.dot.style.backgroundColor=color;
        row.color=color;
      }
      if (row.name.textContent!==user.name) row.name.textContent=user.name;
      const before=this.list.children[index];
      if (before!==row.node) this.list.insertBefore(row.node,before ?? null);
    });
    this.refreshStats();
  }

  refreshStats() {
    if (document.hidden) return;
    const now=Date.now();
    const canQuery=game.user.hasPermission("QUERY_USER");
    for (const row of this.rows.values()) {
      if (row.user.id===game.user.id) display(row,localPerformance());
      else if (!canQuery) display(row,null);
      else if (now>=row.next && !row.pending && row.user.active) this.requestStats(row);
    }
  }

  async requestStats(row) {
    row.pending=true;
    try {
      const stats=await row.user.query(QUERY,{}, {timeout:3000});
      if (this.rows.get(row.user.id)===row && game.user.hasPermission("QUERY_USER")) display(row,stats);
      row.next=Date.now()+10000;
    } catch {
      display(row,null);
      row.next=Date.now()+30000;
    } finally { row.pending=false; }
  }

  clear() {
    clearInterval(this.timer);
    this.list?.remove();
    this.rows.clear();
    this.list=null;
    this.dock?.classList.remove("kts-compact");
  }

  destroy() {
    this.dock?.removeEventListener("contextmenu",openUserMenu);
    this.clear();
    this.dock=null;
    document.body.classList.remove("kts-hide-av");
  }
}
