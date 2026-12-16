import {onMap} from "./stats.mjs";

// Changing [hidden] on a moving canvas invalidates unrelated :has([hidden])
// selectors in the page. These canvases live in an aria-hidden, inert overlay.
export const barHidden = surface => surface.style.display === "none" || surface.hidden === true;

// A token child supplies the actual rendered transform and visibility. Its small cached
// canvas is composited by the browser after the board, outside token filters and VFX.
export class BarLayer {
  constructor(app) {
    this.app=app;
    this.entries=new Map();
    this.frame=0;
    this.host=document.createElement("div");
    this.host.id="khuzoe-token-stats-bars";
    this.host.setAttribute("aria-hidden","true");
    // At the board's z-index, DOM order puts every bar above the map and below the HUD.
    app.view.after(this.host);
    // The board is fixed to the viewport. Camera motion changes PIXI's
    // transform, not the DOM rectangle. Reading layout after every pan forces
    // Chromium to flush unrelated style and layout changes before rendering.
    this.invalidate=()=>{this.viewport=null;};
    if (typeof ResizeObserver==="function") {
      this.resizeObserver=new ResizeObserver(this.invalidate);
      this.resizeObserver.observe(app.view);
    }
    app.view.ownerDocument?.defaultView?.addEventListener("resize",this.invalidate);
    app.view.ownerDocument?.addEventListener("fullscreenchange",this.invalidate);
    this.before=()=>{if (app.renderer.renderingToScreen) this.frame++;};
    this.after=()=>this.present();
    app.renderer.on("prerender",this.before);
    app.renderer.on("postrender",this.after);
  }

  attach(token,surface) {
    const anchor=new PIXI.Sprite(PIXI.Texture.EMPTY);
    anchor.name="khuzoe-token-stats";
    anchor.eventMode="none";
    const entry={token,surface,seen:-1};
    // The marker is visited only if Foundry actually renders this token and its ancestors.
    anchor._render=()=>{entry.seen=this.frame;};
    token.addChild(anchor);
    this.entries.set(anchor,entry);
    surface.style.display="none";
    this.host.append(surface);
    return anchor;
  }

  // A canvas changes its intrinsic display size as soon as its bitmap is
  // resized. Update the matrix in the same task, even if postrender already
  // ran. This prevents a frame at the previous bitmap's scale.
  syncBitmap(anchor,entry=this.entries.get(anchor)) {
    if (!entry?.viewport) return;
    const {surface,a,b,c,d,tx,ty,viewport}=entry;
    const {left,top,sx,sy}=viewport;
    entry.width=surface.width;entry.height=surface.height;
    const ex=anchor.texture.orig.width/entry.width, ey=anchor.texture.orig.height/entry.height;
    const transform=`matrix(${a*ex*sx},${b*ex*sy},${c*ey*sx},${d*ey*sy},${left+tx*sx},${top+ty*sy})`;
    if (entry.transform!==transform) {
      surface.style.transform=transform;
      entry.transform=transform;
    }
  }

  present() {
    const {view,renderer,stage}=this.app;
    if (!this.entries.size || renderer.renderTexture.current || renderer.lastObjectRendered!==stage) return;
    const {width,height}=renderer.screen;
    if (!this.viewport || this.viewport.width!==width || this.viewport.height!==height) {
      const rect=view.getBoundingClientRect();
      this.viewport={width,height,left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,
        sx:width ? rect.width/width : 0,sy:height ? rect.height/height : 0};
    }
    const rect=this.viewport,{sx,sy}=rect;
    for (const [anchor,entry] of this.entries) {
      const {surface,token}=entry;
      if (entry.seen!==this.frame || !onMap(token) || !sx || !sy || !anchor.worldAlpha) {
        if (surface.style.display!=="none") surface.style.display="none";
        continue;
      }
      const m=anchor.worldTransform;
      // Check visibility every frame, including after fog and layer changes.
      // Static tokens need no clipping, matrix formatting or CSS writes.
      if (!barHidden(surface) && entry.viewport===this.viewport && entry.alpha===anchor.worldAlpha &&
          entry.tx===m.tx && entry.ty===m.ty && entry.a===m.a && entry.b===m.b && entry.c===m.c && entry.d===m.d &&
          entry.width===surface.width && entry.height===surface.height) continue;
      const x=rect.left+m.tx*sx, y=rect.top+m.ty*sy;
      const ax=m.a*anchor.texture.orig.width*sx, bx=m.c*anchor.texture.orig.height*sx;
      const ay=m.b*anchor.texture.orig.width*sy, by=m.d*anchor.texture.orig.height*sy;
      if (x+Math.max(0,ax)+Math.max(0,bx)<=rect.left || x+Math.min(0,ax)+Math.min(0,bx)>=rect.right
          || y+Math.max(0,ay)+Math.max(0,by)<=rect.top || y+Math.min(0,ay)+Math.min(0,by)>=rect.bottom) {
        if (surface.style.display!=="none") surface.style.display="none";
        continue;
      }
      entry.viewport=this.viewport;
      entry.tx=m.tx;entry.ty=m.ty;entry.a=m.a;entry.b=m.b;entry.c=m.c;entry.d=m.d;
      this.syncBitmap(anchor,entry);
      if (entry.alpha!==anchor.worldAlpha) { surface.style.opacity=anchor.worldAlpha; entry.alpha=anchor.worldAlpha; }
      if (surface.style.display==="none") surface.style.display="";
    }
  }

  remove(anchor) {
    this.entries.get(anchor)?.surface.remove();
    this.entries.delete(anchor);
    if (!anchor.destroyed) anchor.destroy();
  }

  destroy() {
    this.resizeObserver?.disconnect();
    this.app.view.ownerDocument?.defaultView?.removeEventListener("resize",this.invalidate);
    this.app.view.ownerDocument?.removeEventListener("fullscreenchange",this.invalidate);
    this.app.renderer.off("prerender",this.before);
    this.app.renderer.off("postrender",this.after);
    for (const anchor of this.entries.keys()) this.remove(anchor);
    this.host.remove();
  }
}
