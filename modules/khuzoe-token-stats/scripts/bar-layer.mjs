import {onMap} from "./stats.mjs";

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
    surface.hidden=true;
    this.host.append(surface);
    return anchor;
  }

  present() {
    const {view,renderer,stage}=this.app;
    if (!this.entries.size || renderer.renderTexture.current || renderer.lastObjectRendered!==stage) return;
    const rect=view.getBoundingClientRect(), sx=rect.width/renderer.screen.width, sy=rect.height/renderer.screen.height;
    for (const [anchor,entry] of this.entries) {
      const {surface,token}=entry;
      if (entry.seen!==this.frame || !onMap(token) || !sx || !sy || !anchor.worldAlpha) {
        if (!surface.hidden) surface.hidden=true;
        continue;
      }
      const m=anchor.worldTransform, ex=anchor.texture.orig.width/surface.width, ey=anchor.texture.orig.height/surface.height;
      const x=rect.left+m.tx*sx, y=rect.top+m.ty*sy;
      const ax=m.a*anchor.texture.orig.width*sx, bx=m.c*anchor.texture.orig.height*sx;
      const ay=m.b*anchor.texture.orig.width*sy, by=m.d*anchor.texture.orig.height*sy;
      if (x+Math.max(0,ax)+Math.max(0,bx)<=rect.left || x+Math.min(0,ax)+Math.min(0,bx)>=rect.right
          || y+Math.max(0,ay)+Math.max(0,by)<=rect.top || y+Math.min(0,ay)+Math.min(0,by)>=rect.bottom) {
        if (!surface.hidden) surface.hidden=true;
        continue;
      }
      const transform=`matrix(${m.a*ex*sx},${m.b*ex*sy},${m.c*ey*sx},${m.d*ey*sy},${x},${y})`;
      if (entry.transform!==transform) { surface.style.transform=transform; entry.transform=transform; }
      if (entry.alpha!==anchor.worldAlpha) { surface.style.opacity=anchor.worldAlpha; entry.alpha=anchor.worldAlpha; }
      if (surface.hidden) surface.hidden=false;
    }
  }

  remove(anchor) {
    this.entries.get(anchor)?.surface.remove();
    this.entries.delete(anchor);
    if (!anchor.destroyed) anchor.destroy();
  }

  destroy() {
    this.app.renderer.off("prerender",this.before);
    this.app.renderer.off("postrender",this.after);
    for (const anchor of this.entries.keys()) this.remove(anchor);
    this.host.remove();
  }
}
