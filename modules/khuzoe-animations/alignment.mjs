// Frame coordinates are relative to the original media, excluding letterboxing.
const point=p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function validAnchors(ref){
  if(!ref||!point(ref.a)||!point(ref.b)||!Number.isFinite(ref.aspect)||ref.aspect<1/128||ref.aspect>128)return false;
  const {a,b,aspect}=ref;
  return Math.hypot((b.x-a.x)*aspect,b.y-a.y)>=.02*Math.max(1,aspect);
}
export function anchorMode(mode,part,hasImpact){
  if(mode==="effect"||mode==="none")return "";
  if(part==="start"||mode==="source"||part==="file"&&mode==="travel")return "start";
  if(part==="file"&&(mode==="range"||mode==="melee"||mode==="area"&&hasImpact))return "span";
  return "end";
}

// Match the local A→B axis to the scene ray. PIXI spriteRotation uses clockwise
// degrees in canvas coordinates. Keep the anchor itself fixed during rotation.
export function placement(ref,kind,from,to,scale,box,missRadius=0){
  if(!validAnchors(ref)||!kind||!pointInScene(from)||!pointInScene(to))return null;
  const {a,b,aspect}=ref,dx=b.x-a.x,dy=b.y-a.y;
  let x=to.x-from.x,y=to.y-from.y;
  const distance=Math.hypot(x,y);
  let width,height;
  if(kind==="span"&&distance>.001){
    // Offset a missed shot perpendicular to the ray, keeping A on the caster.
    if(missRadius>0){
      const offset=missRadius/distance;
      [x,y]=[x-y*offset,y+x*offset];
    }
    // Scale changes thickness. Solve for length after scaling, including for
    // diagonal and vertical artwork, so both endpoints always line up.
    const vertical=Math.abs(dy)>Math.abs(dx*aspect);
    width=aspect*(vertical?scale:1);height=vertical?1:scale;
    const factor=Math.hypot(x,y)/Math.hypot(dx*width,dy*height);
    width*=factor;height*=factor;
  }else{
    if(!box)return null;
    if(box.area){width=box.width*scale;height=box.height*scale}
    else{height=Math.min(box.width/aspect,box.height)*scale;width=height*aspect}
  }
  if(!(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0))return null;
  const angle=distance>.001?(Math.atan2(y,x)-Math.atan2(dy*height,dx*width))*180/Math.PI:0;
  return {pivot:kind==="end"?b:a,size:{width,height},angle:(angle+540)%360-180};
}
const pointInScene=p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y);
