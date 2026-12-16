import {BarLayer,barHidden} from "./bar-layer.mjs";
import {clearEstimate,clearEstimates,estimateBottom,estimateClearance,refreshEstimate,zoomEstimates} from "./health-estimate.mjs";
import {iconCorners} from "./effects.mjs";
import {mapVitals} from "./party.mjs";
import {clamp, healthBarIds, healthPaint, partyMemberUuid} from "./stats.mjs";

const states = new Map(), nativeBars = new Map(), dirty = new Set();
let frame = 0, wholeScene = false, foreground;
let zoomTimer=0;
const sharpen=new Set();
const ZOOM_IDLE_MS=75, ZOOM_BUDGET_MS=2;
const MAX_BAR_SHARE=.205;
const barReference=token=>Math.min(token.w,token.h,canvas.dimensions.size);

// Thickness follows zoom, with the same line weight for nearby small and large tokens.
function barHeight(reference) {
  const t=clamp((reference-50)/38,0,1), detail=t*t*(3-2*t);
  const thin=Math.min(reference*.15,clamp(reference*.102,2.1,6.75));
  const limit=reference*MAX_BAR_SHARE, full=clamp(limit,16,18);
  return Math.min(thin+(full-thin)*detail,limit);
}

// A row can gain one extra column if the icons keep at least 82% of their usual size.
// Only a stack taller than the token needs a denser grid to keep every icon on the token.
function iconGrid(count,width,height,preferred) {
  const gutter=.08;
  const capacity=size=>Math.max(1,Math.floor((width/size+gutter)/(1+gutter)));
  const fit=(span,slots)=>span/(slots+(slots-1)*gutter);
  const first=Math.min(count,capacity(preferred)+1,capacity(preferred*.82));
  let columns=first, size=0;
  for (let c=first;c<=count;c++) {
    const across=Math.min(preferred,fit(width,c)), up=fit(height,Math.ceil(count/c));
    const candidate=Math.min(across,up);
    if (candidate>size) {size=candidate;columns=c;}
    if (across<=up) break;
  }
  return {columns,size,step:size*(1+gutter)};
}

// Foundry replaces the background when it redraws a token's effects. Key the
// row by that graphic so a pending redraw can never move the previous icons.
const iconRows=new WeakMap();
function alignIcons(token,bottom) {
  const row=iconRows.get(token.effects?.bg);
  if (!row?.icons.length || row.plate.destroyed || row.plate.y===bottom) return;
  row.plate.y=bottom;
  for (let i=0;i<row.icons.length;i++) {
    const icon=row.icons[i];
    if (!icon.destroyed && icon.parent===token.effects) icon.y=bottom+row.offsets[i];
  }
}

export function positionEffectIcons(token) {
  const effects=token.effects;
  if (!effects?.bg || effects.bg.destroyed) return;
  const bg=effects.bg.clear();
  const previous=iconRows.get(bg);
  if (previous) {
    previous.icons.length=0;
    previous.plate.y=0;
    if (previous.plate!==bg) previous.plate.clear();
  }
  const icons=effects.children.filter(s=>s instanceof PIXI.Sprite && s!==effects.overlay && s.visible && s.renderable);
  if (!icons.length || token.w<=0 || token.h<=0) return;
  // Automations adds this transient sprite after or before our effects wrapper.
  for (const sprite of icons) if (sprite.khuzoeReaction) iconCorners.set(sprite,"left");
  const pinned=icons.filter(s=>iconCorners.has(s));
  const state=states.get(token);
  const bottom=state?.sprite.y ?? estimateBottom(token);
  // Fit the grid once against the tallest possible bar or estimate. The same
  // rows then fit at every zoom, including after a native refresh mid-gesture.
  const room=token.h-(state ? barReference(token)*MAX_BAR_SHARE : estimateClearance(token));
  const scale=canvas.dimensions.uiScale, inset=Math.min(1.5*scale,token.w*.04,room*.04);
  const width=token.w-2*inset, height=room-2*inset, preferred=20*scale;
  const cornerSize=Math.min(preferred,(width-inset)/2,height*.45);
  const reserved=pinned.length ? cornerSize+inset : 0;
  function place(plate,icon,x,y,size) {
    const stroke=Math.min(scale,size*.07), radius=Math.min(3*scale,size*.18);
    const offset=y+icon.anchor.y*size;
    icon.width=icon.height=size;
    icon.position.set(x+icon.anchor.x*size,plate.y+offset);
    plate.lineStyle(stroke,0x101115,.9).drawRoundedRect(x+stroke/2,y+stroke/2,size-stroke,size-stroke,radius);
    return offset;
  }
  if (pinned.length) {
    bg.beginFill(0x15171b,.72);
    for (const icon of pinned) {
      place(bg,icon,iconCorners.get(icon)==="left" ? inset : token.w-inset-cornerSize,inset,cornerSize);
    }
    bg.endFill();
  }
  const regular=pinned.length ? icons.filter(s=>!iconCorners.has(s)) : icons;
  if (regular.length) {
    // Keep the native sprite list intact. Only mixed rows need a separate
    // moving background under the fixed reaction and concentration corners.
    let plate=previous?.plate ?? bg;
    if (pinned.length && plate===bg) {
      plate=bg.addChild(new PIXI.Graphics());
      bg.once("destroyed",()=>plate.destroy());
    }
    plate.y=bottom;
    plate.beginFill(0x15171b,.72);
    const offsets=[];
    const {columns,size,step}=iconGrid(regular.length,width,height-reserved,preferred);
    for (const [i,icon] of regular.entries()) {
      const column=i%columns, row=Math.floor(i/columns);
      const y=-inset-size-row*step;
      offsets.push(place(plate,icon,inset+column*step,y,size));
    }
    plate.endFill();
    iconRows.set(bg,{plate,icons:regular,offsets});
  }
}

function paintLabel(ctx, width, height, hp, opacity) {
  const font=size=>`700 ${size}px "Bahnschrift SemiCondensed","Arial Narrow","Segoe UI",sans-serif`;
  const size=clamp(height-2,10,15);
  ctx.font=font(size);
  const available=width-Math.max(4,height*.85);
  let label=hp.current+" / "+hp.max;
  if (ctx.measureText(label).width>available) label=hp.current+"/"+hp.max;
  let metrics=ctx.measureText(label);
  const room=height-3;
  const fit=Math.min(available/metrics.width,room/(metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent));
  if (fit<1) {
    ctx.font=font(Math.max(10,Math.floor(size*fit)));
    metrics=ctx.measureText(label);
    if (metrics.width>available || metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent>room) return false;
  }
  const baseline=(height+metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)/2;
  ctx.globalAlpha=opacity;ctx.textAlign="center";ctx.lineJoin="round";
  ctx.strokeStyle="#161b20";ctx.lineWidth=2;ctx.fillStyle="#fffdfa";
  ctx.strokeText(label,width/2,baseline);ctx.fillText(label,width/2,baseline);
  return opacity>=.75;
}

function paintBar(ctx, width, height, reference, hp) {
  const {color,life,shield}=healthPaint(hp);
  const rim=Math.min(.95,height*.12,width*.12);
  const radius=Math.min(width,height)/2;
  ctx.save();
  ctx.beginPath();ctx.roundRect(0,0,width,height,radius);ctx.fillStyle="#262524";ctx.fill();
  ctx.beginPath();
  ctx.roundRect(rim,rim,width-2*rim,height-2*rim,radius-rim);
  ctx.clip();
  const fillWidth=width-2*rim, lifeEnd=rim+life*fillWidth;
  ctx.fillStyle=`color-mix(in srgb,#303239 88%,${color})`;
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle=color;ctx.fillRect(rim,0,life*fillWidth,height);
  if (shield>0) {
    ctx.fillStyle="#20baf5";ctx.fillRect(lifeEnd,0,shield*fillWidth,height);
  }
  if (height>6) {
    const sheen=ctx.createLinearGradient(0,rim,0,height-rim);
    sheen.addColorStop(0,"rgba(255,255,255,.18)");sheen.addColorStop(.42,"rgba(255,255,255,0)");
    sheen.addColorStop(1,"rgba(0,0,0,.12)");ctx.fillStyle=sheen;ctx.fillRect(0,0,width,height);
  }
  const opacity=clamp((reference-68)/10,0,1);
  const numberPainted=opacity>0 && paintLabel(ctx,width,height,hp,opacity);
  ctx.restore();
  return numberPainted;
}

function setHiddenBars(token, ids) {
  const targets=ids.map(id=>token.bars?.[id]);
  const suppressed=nativeBars.get(token) ?? new Set();
  for (const bar of suppressed) {
    if (!bar.destroyed && targets.includes(bar)) continue;
    if (!bar.destroyed) bar.renderable=true;
    suppressed.delete(bar);
  }
  for (const bar of targets) {
    if (bar?.renderable && !bar.destroyed) {bar.renderable=false;suppressed.add(bar);}
  }
  if (suppressed.size) nativeBars.set(token,suppressed);
  else nativeBars.delete(token);
}

function create(token) {
  const surface=document.createElement("canvas");
  surface.width=surface.height=2;
  foreground ??= new BarLayer(canvas.app);
  const sprite=foreground.attach(token,surface);
  const state={token,surface,sprite,key:""};
  states.set(token,state);
  return state;
}

function removeOverlay(token,restoreIcons=true) {
  const state=states.get(token);
  if (!state) return;
  states.delete(token);
  foreground.remove(state.sprite);
  if (restoreIcons && !token.destroyed && token.effects?.bg && !token.effects.bg.destroyed) {
    token.renderFlags.set({refreshEffects:true});
  }
}

export function removeBar(token,restoreIcons=true) {
  clearEstimate(token);
  dirty.delete(token);
  sharpen.delete(token);
  setHiddenBars(token,[]);
  removeOverlay(token,restoreIcons);
}

function hideNonPartyHP(token) {
  const member=game.user.isGM || partyMemberUuid(token);
  if (member) {
    clearEstimate(token);
    return false;
  }
  setHiddenBars(token,healthBarIds(token.document,{includeHPFields:true}));
  removeOverlay(token);
  refreshEstimate(token,member);
  return true;
}

// Geometry follows the camera immediately. Only the bitmap is deferred.
function setHeight(state,zoom,reference) {
  const {token,sprite}=state;
  const height=barHeight(reference), worldH=height/zoom;
  const top=token.h-worldH;
  if (sprite.y!==top) {
    sprite.position.set(0,top);
    alignIcons(token,top);
  }
  if (sprite.height!==worldH) sprite.height=worldH;
  return height;
}

function draw(token) {
  if (hideNonPartyHP(token)) return;
  const hp=mapVitals(token);
  if (!hp || !token.mesh?.texture?.valid) { removeBar(token); return; }
  const width=token.w, zoom=canvas.stage.scale.x;
  if (!(zoom>0 && width>0 && token.h>0)) { removeBar(token); return; }
  const state=states.get(token) ?? create(token);
  setHiddenBars(token,healthBarIds(token.document));
  const screenW=width*zoom, reference=barReference(token)*zoom;
  const height=setHeight(state,zoom,reference);
  const sprite=state.sprite;
  const layoutChanged=state.width!==width || state.height!==token.h;
  sprite.width=width;
  const density=Math.min(Math.max(window.devicePixelRatio || 1,2),3,1024/screenW);
  const bw=Math.max(1,Math.ceil(screenW*density)), bh=Math.max(1,Math.ceil(height*density));
  const key=[bw,bh,screenW.toFixed(2),height.toFixed(2),reference.toFixed(2),hp.current,hp.max,hp.temp].join("/");
  if (key!==state.key) {
    const surface=state.surface;
    const resized=surface.width!==bw || surface.height!==bh;
    if (surface.width!==bw) surface.width=bw;
    if (surface.height!==bh) surface.height=bh;
    const ctx=surface.getContext("2d");
    ctx.setTransform(bw/screenW,0,0,bh/height,0,0); ctx.clearRect(0,0,screenW,height);
    state.numberPainted=paintBar(ctx,screenW,height,reference,hp);
    state.key=key;
    if (resized) foreground.syncBitmap(sprite);
  }
  if (layoutChanged) {
    state.width=width;
    state.height=token.h;
    positionEffectIcons(token);
  }
}

function redraw(token) {
  try { draw(token); }
  catch (error) { removeBar(token); console.warn("Khuzoe Token Stats | Token",token.id,error); }
}

// PIXI already scales the anchor with the token on each frame. Keep the
// previous bitmap during the gesture, then restore exact text, size and
// resolution. HP changes, visibility changes and new tokens always go first.
export function scheduleZoom() {
  clearTimeout(zoomTimer);
  sharpen.clear();
  const zoom=canvas.stage.scale.x;
  if (!(zoom>0)) return;
  zoomEstimates(zoom,alignIcons);
  if (!states.size) return;
  for (const state of states.values()) {
    const {token,sprite}=state;
    if (token.destroyed || sprite.destroyed || token.h<=0) continue;
    setHeight(state,zoom,barReference(token)*zoom);
  }
  zoomTimer=setTimeout(()=>{
    zoomTimer=0;
    if (!globalThis.canvas?.ready) return;
    for (const token of states.keys()) sharpen.add(token);
    if (sharpen.size && !frame) frame=requestAnimationFrame(flush);
  },ZOOM_IDLE_MS);
}

function flush() {
  frame=0;
  if (!canvas.ready) return;
  if (wholeScene) sharpen.clear();
  const work=wholeScene ? canvas.tokens.placeables : [...dirty];
  dirty.clear(); wholeScene=false;
  for (const token of work) {
    sharpen.delete(token);
    redraw(token);
  }
  if (!sharpen.size) return;
  const deadline=performance.now()+ZOOM_BUDGET_MS;
  for (const token of sharpen) {
    sharpen.delete(token);
    if (states.has(token)) redraw(token);
    if (performance.now()>=deadline) break;
  }
  if (sharpen.size && !frame) frame=requestAnimationFrame(flush);
}

export function refreshBar(token) {
  if (token) {
    if (token.isPreview || hideNonPartyHP(token)) return;
    dirty.add(token);
  } else wholeScene=true;
  if (!frame) frame=requestAnimationFrame(flush);
}

export function clearBars() {
  clearEstimates();
  clearTimeout(zoomTimer);zoomTimer=0;sharpen.clear();
  cancelAnimationFrame(frame); frame=0; wholeScene=false;
  for (const token of new Set([...states.keys(),...nativeBars.keys()])) removeBar(token);
  foreground?.destroy(); foreground=null;
  dirty.clear();
}

export function readoutAt(event) {
  if (!canvas.ready || canvas.activeLayer!==canvas.tokens) return null;
  const p=canvas.canvasCoordinatesFromClient({x:event.clientX,y:event.clientY});
  const minTarget=6/canvas.stage.scale.y;
  let hit;
  // At low zoom, extend the hover target upward within the token's footprint.
  for (const state of states.values()) {
    if (barHidden(state.surface)) continue;
    const {token,sprite}=state, x=p.x-token.x-sprite.x, y=p.y-token.y-sprite.y;
    const pad=Math.min(sprite.y,Math.max(0,minTarget-sprite.height));
    if (x>=0 && x<sprite.width && y>=-pad && y<sprite.height) hit=state;
  }
  if (!hit) return null;
  const hp=mapVitals(hit.token);
  if (!hp || (hit.numberPainted && !hp.temp)) return null;
  return {name:hit.token.name,current:hp.current,max:hp.max,temp:hp.temp};
}
