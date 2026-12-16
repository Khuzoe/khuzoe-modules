// Convex solids, face-local UV frames and rigid rotations. No model files.
const TAU = 2*Math.PI;
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const mul = (a,s) => a.map(v=>v*s);
const len = a => Math.sqrt(dot(a,a));
const unit = a => mul(a,1/len(a));
const avg = points => [0,1,2].map(i=>points.reduce((s,p)=>s+p[i],0)/points.length);
const models = new Map();

// Coplanar vertices are gathered once so the d12 has twelve pentagons.
function hull(points) {
  const found = new Map();
  for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) for(let k=j+1;k<points.length;k++){
    const a=points[i], b=points[j], c=points[k];
    let n=cross(sub(b,a),sub(c,a));
    if(len(n)<1e-7) continue;
    n=unit(n);
    if(dot(n,a)<0)n=mul(n,-1);
    const dist=dot(n,a),ids=[];
    let outer=true;
    for(let p=0;p<points.length;p++){
      const delta=dot(points[p],n)-dist;
      if(delta>1e-6){outer=false;break}
      if(Math.abs(delta)<1e-6)ids.push(p);
    }
    const key=ids.join("/");
    if(outer && !found.has(key))found.set(key,{n,dist,vertices:ids.map(p=>points[p])});
  }
  return [...found.values()];
}
function vertices(sides) {
  if(sides===4)return [[1,1,1],[-1,-1,1],[1,-1,-1],[-1,1,-1]];
  if(sides===6)return Array.from({length:8},(_,i)=>[i&1?1:-1,i&2?1:-1,i&4?1:-1]);
  if(sides===8)return [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  if(sides===20){
    const phi=(1+Math.sqrt(5))/2, v=[];
    for(const a of [-1,1])for(const b of [-phi,phi])v.push([0,a,b],[b,0,a],[a,b,0]);
    return v;
  }
  if(sides===10 || sides===12){
    // Dual of a pentagonal antiprism, or of an icosahedron.
    const source=sides===12?vertices(20):Array.from({length:10},(_,i)=>[Math.cos(i*TAU/10),Math.sin(i*TAU/10),i%2 ? .77 : -.77]);
    return hull(source).map(f=>mul(f.n,1/f.dist));
  }
  throw new RangeError("Dado non supportato");
}
export function shape(sides) {
  if(models.has(sides))return models.get(sides);
  const pts=vertices(sides);
  const radius=Math.max(...pts.map(len));
  const faces=hull(pts.map(p=>mul(p,1/radius)));
  const free=new Set(Array.from({length:sides},(_,i)=>i+1));
  for (const f of faces) {
    if(!f.value){
      const value=free.values().next().value;
      f.value=value;free.delete(value);
      const opposite=faces.find(o=>dot(f.n,o.n)<-.99999);
      if(opposite){opposite.value=sides+1-value;free.delete(opposite.value)}
    }
    const center=avg(f.vertices);
    let u=unit(sub(f.vertices[0],center)),v=cross(f.n,u);
    const angle=p=>Math.atan2(dot(sub(p,center),v),dot(sub(p,center),u));
    f.vertices.sort((a,b)=>angle(a)-angle(b));
    // Keep an edge horizontal on the resting face. Orient kites by their long axis.
    v=sides===10 ? unit(sub(f.vertices.reduce((a,b)=>len(a)>len(b)?a:b),center))
      : unit(sub(avg(f.vertices.slice(0,2)),center));
    u=unit(cross(v,f.n));
    const poly=f.vertices.map(p=>[dot(sub(p,center),u),dot(sub(p,center),v)]);
    const inradius=Math.min(...poly.map(([x,y],i)=>{
      const [a,b]=poly[(i+1)%poly.length];
      return Math.abs(x*b-y*a)/Math.hypot(a-x,b-y);
    }));
    Object.assign(f,{center,u,v,poly,inradius});
  }
  const model=faces.sort((a,b)=>a.value-b.value);
  models.set(sides,model);
  return model;
}
export function rotate(axis,angle){
  const [x,y,z]=unit(axis),c=Math.cos(angle),s=Math.sin(angle),t=1-c;
  return [[t*x*x+c,t*x*y-s*z,t*x*z+s*y],[t*x*y+s*z,t*y*y+c,t*y*z-s*x],[t*x*z-s*y,t*y*z+s*x,t*z*z+c]];
}
export function product(a,b){
  return a.map(row=>[0,1,2].map(i=>row[0]*b[0][i]+row[1]*b[1][i]+row[2]*b[2][i]));
}
export function resting(sides,result,twist=0) {
  const f=shape(sides)[result-1];
  if(!f)throw new RangeError("Faccia assente");
  return product(rotate([0,0,1],twist),[f.u,f.v,f.n]);
}
// Local time within a single hop. The two velocities change only at impact.
export function flight(t,height=1,drag=.08){
  const u=Math.min(1,Math.max(0,t)),left=1-u;
  return {z:4*height*u*left,travel:left*(1-drag*u),spin:left*(1-.5*drag*u)};
}

// Work backwards from Foundry's result. Each impact changes angular velocity,
// never the orientation. Screen +y is down, +z points towards the viewer.
function leg(x,y,toX,toY,end,angle,twist,height,drag){
  const dx=x-toX,dy=y-toY;
  const axis=dx||dy?[-dy,dx,twist*Math.hypot(dx,dy)]:[0,1,0];
  const start=product(rotate(axis,angle),end);
  return {toX,toY,dx,dy,axis,angle,height,drag,start,end};
}
const supports=new Map();
function underside(points,matrix){
  let depth=0;
  for(let i=0;i<points.length;i++)depth=Math.max(depth,-dot(matrix[2],points[i]));
  return depth;
}

export function planThrow(sides,end,dx,dy,size,random=Math.random){
  const range=(a,b)=>a+(b-a)*random();
  const first=range(.345,.385),land=first+range(.23,.255),rock=range(.875,.905);
  const distance=Math.hypot(dx,dy),nx=distance?dx/distance:1,ny=distance?dy/distance:0;
  const bend=range(-.34,.34),c=Math.cos(bend),s=Math.sin(bend);
  // A larger roll covers more ground. Leave enough room on narrow screens.
  const rollAngle=range(3.9,4.7);
  const radius=size*({4:.315,6:.35,8:.36,10:.375,12:.4,20:.41}[sides]);
  const run=Math.min(distance*.33,rollAngle*radius);
  const roll=leg(run*(c*nx-s*ny),run*(s*nx+c*ny),0,0,end,rollAngle,range(-.1,.1),0,.51);
  const offset=range(-.09,.09)*distance;
  const along=run+(distance-run)*range(.33,.39);
  const height=range(.68,.94);
  const hop=leg(along*nx-offset*ny,along*ny+offset*nx,roll.dx,roll.dy,roll.start,
    range(4.65,5.55),range(-.4,.4),height*((land-first)/first)**2,.16);
  const entry=leg(dx,dy,hop.toX+hop.dx,hop.toY+hop.dy,hop.start,
    range(7.85,9.7),range(-.95,.95),height,.08);
  if(!supports.has(sides))supports.set(sides,[...new Set(shape(sides).flatMap(f=>f.vertices))]);
  const points=supports.get(sides);
  const depth=underside(points,end);
  return {first,land,rock,entry,hop,roll,points,depth,end};
}

// Input is elapsed time divided by the original throw duration. Preserve
// the two hops and most of the roll. Gradually stretch just the last 22%
// into 32%, matching the previous speed exactly at the join.
export function settleTime(elapsed){
  if(elapsed<=.78)return elapsed;
  if(elapsed>=1.10)return 1;
  const u=(elapsed-.78)/.32;
  return elapsed-.10*u*u;
}
export function poseAt(plan,t){
  const {first,land,rock,entry,hop,roll,end}=plan;
  if(t>=1)return {x:0,y:0,z:0,matrix:end};
  if(t<land){
    const part=t<first?entry:hop;
    const u=t<first?t/first:(t-first)/(land-first);
    const {z,travel,spin}=flight(u,part.height,part.drag);
    const matrix=product(rotate(part.axis,part.angle*spin),part.end);
    return {x:part.toX+part.dx*travel,y:part.toY+part.dy*travel,z,matrix};
  }
  // The axis is transverse to the last leg. Keep travel and angle coupled,
  // then carry the residual velocity into a small, damped rock past centre.
  const u=(t-land)/(rock-land);
  let left;
  if(t<rock)left=(1-u)*(1-roll.drag*u);
  else{
    const v=(t-rock)/(1-rock);
    left=-(1-roll.drag)*(1-rock)/(rock-land)*v*(1-v)**2*(1-1.6*v);
  }
  const matrix=product(rotate(roll.axis,roll.angle*left),end);
  // Lift the centre slightly as a corner rolls underneath the solid.
  const z=.42*(underside(plan.points,matrix)-plan.depth)*Math.min(1,u*7);
  return {x:roll.dx*left,y:roll.dy*left,z,matrix};
}
