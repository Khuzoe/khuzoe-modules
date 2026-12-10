export const defaultBase = Object.freeze({kind: "base", x: .5, y: .96});

function bodyBase(alpha, width, height) {
  const xs=[], ys=[];
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] >= 128) { xs.push(i%width+.5); ys.push(Math.floor(i/width)+.5); }
  }
  if (!xs.length) return defaultBase;
  function quantile(counts, target) {
    let total = 0;
    for (let i = 0; i < counts.length; i++) if ((total += counts[i]) >= target) return i;
    return counts.length - 1;
  }
  const offset=Math.ceil(Math.hypot(width,height))+1, bases=[];
  // Store lower-body anchors for eight directions so rotating or flipping the token never requires another scan.
  for (let j=0;j<8;j++) {
    const dx=Math.sin(j*Math.PI/4),dy=Math.cos(j*Math.PI/4);
    const rows=new Uint32Array(2*offset+1),columns=new Uint32Array(rows.length);
    for (let i=0;i<xs.length;i++) rows[offset+Math.floor(xs[i]*dx+ys[i]*dy)]++;
    const start=quantile(rows,xs.length*.73), bottom=quantile(rows,xs.length*.984);
    let area=0;
    for (let i=0;i<xs.length;i++) {
      const bin=offset+Math.floor(xs[i]*dx+ys[i]*dy);
      if (bin<start || bin>bottom) continue;
      columns[offset+Math.floor(xs[i]*dy-ys[i]*dx)]++;area++;
    }
    const u=quantile(columns,area/2)-offset+.5, v=bottom-offset+.5;
    bases.push({x:(u*dy+v*dx)/width,y:(v*dy-u*dx)/height});
  }
  return {kind:"base",...bases[0],bases};
}

// Fit the circular rim from independent sectors. Spikes, shadows and chains can extend below it.
function fitRim(alpha, width, height) {
  const mask = new Uint8Array(alpha.length);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    let count = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (alpha[(y+j)*width+x+i] >= 128) count++;
    }
    mask[y*width+x] = Number(count >= 5);
  }
  const xs = [], ys = [];
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    const k = y*width+x;
    if (!mask[k] || (mask[k-1] && mask[k+1] && mask[k-width] && mask[k+width])) continue;
    xs.push(x+.5); ys.push(y+.5);
    minX = Math.min(minX,x); minY = Math.min(minY,y); maxX = Math.max(maxX,x); maxY = Math.max(maxY,y);
  }
  if (xs.length < 35) return null;
  const minR = Math.max(12, Math.min(maxX-minX,maxY-minY)*.18);
  const maxR = .65*Math.hypot(maxX-minX,maxY-minY), stride = Math.max(1, Math.floor(xs.length/2200));
  const bins = new Uint8Array(72);
  let seed = 81471, best, bestScore = 0;
  function pick() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return Math.floor(seed*xs.length/4294967296);
  }
  for (let run = 0; run < 2400; run++) {
    const a=pick(), b=pick(), c=pick();
    const dx=xs[b]-xs[a], dy=ys[b]-ys[a], ex=xs[c]-xs[a], ey=ys[c]-ys[a];
    const det=2*(dx*ey-dy*ex);
    if (Math.abs(det)<.01) continue;
    const ab=dx*dx+dy*dy, ac=ex*ex+ey*ey;
    const ox=(ab*ey-ac*dy)/det, oy=(dx*ac-ex*ab)/det;
    const cx=xs[a]+ox, cy=ys[a]+oy, r=Math.hypot(ox,oy);
    if (r<minR || r>maxR || cx<minX || cx>maxX || cy<minY || cy>maxY) continue;
    const tol=Math.max(1.12,.008*r), low=(r-tol)**2, high=(r+tol)**2;
    bins.fill(0);
    let score=0;
    for (let j=0; j<xs.length; j+=stride) {
      const px=xs[j]-cx, py=ys[j]-cy, d=px*px+py*py;
      if (d<low || d>high) continue;
      const bin=Math.floor((Math.atan2(py,px)+Math.PI)*72/(2*Math.PI))%72;
      if (bins[bin]<5) score += ++bins[bin]===2 ? 3 : 1;
    }
    if (score>bestScore) { bestScore=score; best={cx,cy,r}; }
  }
  if (!best) return null;
  let {cx,cy,r}=best;
  for (let pass=0; pass<5; pass++) {
    const near=[], tol=Math.max(.85,1.35-pass*.12,r*.006);
    let mx=0,my=0;
    for (let j=0;j<xs.length;j++) {
      if (Math.abs(Math.hypot(xs[j]-cx,ys[j]-cy)-r)>tol) continue;
      near.push(j); mx+=xs[j]; my+=ys[j];
    }
    if (near.length<18) return null;
    mx/=near.length; my/=near.length;
    let xx=0,yy=0,xy=0,ux=0,uy=0;
    for (const j of near) {
      const x=xs[j]-mx,y=ys[j]-my,sq=x*x+y*y;
      xx+=x*x; yy+=y*y; xy+=x*y; ux+=x*sq*.5; uy+=y*sq*.5;
    }
    const det=xx*yy-xy*xy;
    if (det<=0) return null;
    const ox=(ux*yy-uy*xy)/det, oy=(xx*uy-xy*ux)/det;
    cx=mx+ox; cy=my+oy; r=Math.sqrt((xx+yy)/near.length+ox*ox+oy*oy);
  }
  const at=(x,y)=>x>=0&&y>=0&&x<width&&y<height&&mask[Math.floor(y)*width+Math.floor(x)];
  const octants=new Uint8Array(8), gap=Math.max(1.65,r*.013);
  let covered=0, inside=0, bottom=0;
  for (let j=0;j<180;j++) {
    const a=j*Math.PI/90,dx=Math.cos(a),dy=Math.sin(a);
    if (at(cx+(r-2*gap)*dx,cy+(r-2*gap)*dy)) inside++;
    if (at(cx+(r-gap)*dx,cy+(r-gap)*dy) && !at(cx+(r+gap)*dx,cy+(r+gap)*dy)) {
      octants[Math.floor(j*8/180)]++; covered++;
      if (j>=23&&j<=67) bottom++;
    }
  }
  if (covered<80 || inside<120 || bottom<8 || octants.filter(n=>n>=5).length<5) return null;
  return {kind:"ring", x:cx/width, y:cy/height, r:r/Math.min(width,height)};
}

export function analyzeAlpha(alpha, width, height) {
  return fitRim(alpha,width,height) ?? bodyBase(alpha,width,height);
}
