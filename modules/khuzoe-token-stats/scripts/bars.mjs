import {BarLayer} from "./bar-layer.mjs";
import {iconCorners} from "./effects.mjs";
import {barAccess, clamp, healthBarIds, healthPaint, hitPoints, mayShowTokenHP} from "./stats.mjs";

const states = new Map(), nativeBars = new Map(), dirty = new Set();
let frame = 0, wholeScene = false, foreground;

// Thickness follows zoom, with the same line weight for nearby small and large tokens.
function barHeight(reference, tokenHeight) {
  const t=clamp((reference-50)/38,0,1), detail=t*t*(3-2*t);
  const thin=Math.min(reference*.15,clamp(reference*.102,2.1,6.75));
  const full=clamp(reference*.205,16,18);
  return Math.min(thin+(full-thin)*detail,tokenHeight*.3);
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

export function positionEffectIcons(token) {
  const effects=token.effects;
  if (!effects?.bg || effects.bg.destroyed) return;
  const icons=effects.children.filter(s=>s instanceof PIXI.Sprite && s!==effects.overlay && s.visible && s.renderable);
  const pinned=icons.filter(s=>iconCorners.has(s));
  const bg=effects.bg.clear();
  const bottom=states.get(token)?.sprite.y ?? token.h;
  if (!icons.length || token.w<=0 || bottom<=0) return;
  const scale=canvas.dimensions.uiScale, inset=Math.min(1.5*scale,token.w*.04,bottom*.04);
  const width=token.w-2*inset, height=bottom-2*inset, preferred=20*scale;
  const cornerSize=Math.min(preferred,(width-inset)/2,height*.45);
  const reserved=pinned.length ? cornerSize+inset : 0;
  bg.beginFill(0x15171b,.72);
  function place(icon,x,y,size) {
    const stroke=Math.min(scale,size*.07), radius=Math.min(3*scale,size*.18);
    icon.width=icon.height=size;
    icon.position.set(x+icon.anchor.x*size,y+icon.anchor.y*size);
    bg.lineStyle(stroke,0x101115,.9).drawRoundedRect(x+stroke/2,y+stroke/2,size-stroke,size-stroke,radius);
  }
  for (const icon of pinned) {
    place(icon,iconCorners.get(icon)==="left" ? inset : token.w-inset-cornerSize,inset,cornerSize);
  }
  const regular=pinned.length ? icons.filter(s=>!iconCorners.has(s)) : icons;
  if (regular.length) {
    const {columns,size,step}=iconGrid(regular.length,width,height-reserved,preferred);
    for (const [i,icon] of regular.entries()) {
      const column=i%columns, row=Math.floor(i/columns);
      place(icon,inset+column*step,bottom-inset-size-row*step,size);
    }
  }
  bg.endFill();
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

function paintBar(ctx, width, height, reference, hp, exact) {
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
  const numberPainted=exact && opacity>0 && paintLabel(ctx,width,height,hp,opacity);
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
  dirty.delete(token);
  setHiddenBars(token,[]);
  removeOverlay(token,restoreIcons);
}

function hideNonPartyHP(token) {
  if (mayShowTokenHP(token)) return false;
  setHiddenBars(token,healthBarIds(token.document,{includeHPFields:true}));
  removeOverlay(token);
  return true;
}

function draw(token) {
  if (hideNonPartyHP(token)) return;
  const hp=hitPoints(token.actor), access=hp && barAccess(token);
  if (!access || !token.mesh?.texture?.valid) { removeBar(token); return; }
  const width=token.w, zoom=canvas.stage.scale.x;
  if (!(zoom>0 && width>0 && token.h>0)) { removeBar(token); return; }
  const state=states.get(token) ?? create(token);
  setHiddenBars(token,access.ids);
  const screenW=width*zoom, reference=Math.min(width,token.h,canvas.dimensions.size)*zoom;
  const height=barHeight(reference,token.h*zoom), worldH=height/zoom;
  const sprite=state.sprite;
  const layoutChanged=sprite.width!==width || sprite.y!==token.h-worldH;
  sprite.position.set(0,token.h-worldH);
  const density=Math.min(Math.max(window.devicePixelRatio || 1,2),3,1024/screenW);
  const bw=Math.max(1,Math.ceil(screenW*density)), bh=Math.max(1,Math.ceil(height*density));
  const key=[bw,bh,screenW.toFixed(2),height.toFixed(2),reference.toFixed(2),hp.current,hp.max,hp.temp,access.exact].join("/");
  if (key!==state.key) {
    const surface=state.surface;
    if (surface.width!==bw) surface.width=bw;
    if (surface.height!==bh) surface.height=bh;
    const ctx=surface.getContext("2d");
    ctx.setTransform(bw/screenW,0,0,bh/height,0,0); ctx.clearRect(0,0,screenW,height);
    state.numberPainted=paintBar(ctx,screenW,height,reference,hp,access.exact);
    state.key=key;
  }
  sprite.width=width; sprite.height=worldH;
  if (layoutChanged) positionEffectIcons(token);
}

function flush() {
  frame=0;
  if (!canvas.ready) return;
  const work=wholeScene ? canvas.tokens.placeables : [...dirty];
  dirty.clear(); wholeScene=false;
  for (const token of work) {
    try { draw(token); }
    catch (error) { removeBar(token); console.warn("Khuzoe Token Stats | Token",token.id,error); }
  }
}

export function refreshBar(token) {
  if (token) {
    if (token.isPreview || hideNonPartyHP(token)) return;
    dirty.add(token);
  } else wholeScene=true;
  if (!frame) frame=requestAnimationFrame(flush);
}

export function clearBars() {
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
    if (state.surface.hidden) continue;
    const {token,sprite}=state, x=p.x-token.x-sprite.x, y=p.y-token.y-sprite.y;
    const pad=Math.min(sprite.y,Math.max(0,minTarget-sprite.height));
    if (x>=0 && x<sprite.width && y>=-pad && y<sprite.height) hit=state;
  }
  if (!hit || !barAccess(hit.token)?.exact) return null;
  const hp=hitPoints(hit.token.actor);
  return hp && (!hit.numberPainted || hp.temp) ? {name:hit.token.name,...hp} : null;
}
