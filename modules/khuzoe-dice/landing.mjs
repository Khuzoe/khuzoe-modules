// Plan once per throw in units of one die. No contact solver in the draw loop.
// Percentiles occupy a single slot with two centres, tens always on the left.
const goldenAngle=Math.PI*(3-Math.sqrt(5));
export function landings(dice,layout,occupied=[],random=Math.random){
  const {size,width,height,midX,midY,level}=layout;
  if(size<=0)return {spots:[],evict:0};
  const W=width/size,H=height/size;
  const margin=.51;
  const cols=Math.floor((W-2*margin)/1.04)+1,rows=Math.floor((H-2*margin)/1.04)+1;
  const count=Math.min(dice.length,level.count,cols*rows);
  const items=[];
  let pairCount=0;
  for(let i=0;i<count;){
    const pair=!!dice[i].percent;
    if(pair && (i+1>=count||!dice[i+1].unit))break;
    if(pair && ++pairCount>Math.floor(cols/2)*rows)break;
    items.push({pair});
    i+=pair?2:1;
  }
  const requested=items.reduce((sum,g)=>sum+(g.pair?2:1),0);
  if(!requested)return {spots:[],evict:0};
  const cx=midX/size+(random()-.5)*.8,cy=midY/size+(random()-.5)*.52;
  const spots=[],used=occupied.map(p=>({x:p.x/size,y:p.y/size,pair:p.pair}));
  let evict=0;
  function release(){
    const group=occupied[evict].group;
    evict++;
    if(group&&occupied[evict]?.group===group)evict++;
  }
  while(occupied.length-evict+requested>level.count)release();
  function free(x,y,pair){
    if(x<margin||x>W-margin||y<margin||y>H-margin)return false;
    for(let i=evict;i<used.length;i++){
      const p=used[i],dx=x-p.x,dy=y-p.y,gap=pair||p.pair?1.19:1.04;
      if(dx*dx+dy*dy<gap*gap)return false;
    }
    return true;
  }
  function put(item,x,y,tilt){
    const {pair}=item;
    const dx=pair ? .515*Math.cos(tilt):0,dy=pair ? .515*Math.sin(tilt):0;
    for(const sign of pair?[-1,1]:[0]){
      const p={x:x+sign*dx,y:y+sign*dy,pair};
      used.push(p);
      spots.push({x:p.x*size,y:p.y*size,pair,group:item});
    }
  }
  // Sample an expanding ellipse. The orientation, separation and centre
  // vary independently between throws. Reserve larger footprints first.
  const order=items.slice().sort((a,b)=>Number(b.pair)-Number(a.pair));
  for(const item of order){
    const phase=random()*Math.PI*2,tilt=(random()-.5)*.31;
    const dx=item.pair ? .515*Math.cos(tilt):0,dy=item.pair ? .515*Math.sin(tilt):0;
    let placed=false;
    for(let j=0;j<90;j++){
      const a=phase+goldenAngle*j;
      const r=j===0?0:Math.sqrt(j)*(.38+random()*.16);
      const x=cx+Math.cos(a)*r*1.25,y=cy+Math.sin(a)*r*.91;
      if(!free(x-dx,y-dy,item.pair)||item.pair&&!free(x+dx,y+dy,true))continue;
      // Keep small handfuls from lining up. Relax this near a screen edge.
      if(j<22&&spots.length===2&&!spots[0].pair&&!item.pair){
        const p=used[used.length-2],q=used[used.length-1];
        const area=Math.abs((q.x-p.x)*(y-p.y)-(q.y-p.y)*(x-p.x));
        if(area<.52)continue;
      }
      put(item,x,y,tilt);placed=true;break;
    }
    if(!placed)break;
  }
  if(spots.length<requested){
    // On small or crowded screens use a compact staggered arrangement.
    // Keep previous results until a new die actually needs their space.
    const options=[];
    for(let j=0;j<rows;j++){
      const y=H/2+(j-(rows-1)/2)*1.04;
      const shift=(j%2?1:-1)*Math.min(.22,(W-2*margin-(cols-1)*1.04)/2);
      for(let i=0;i<cols;i++){
        const x=W/2+(i-(cols-1)/2)*1.04+shift;
        options.push({x,y,cost:(x-cx)**2+(y-cy)**2*1.4,column:i});
      }
    }
    options.sort((a,b)=>a.cost-b.cost);
    const fits=(p,x)=>{for(let k=evict;k<used.length;k++){
      const dx=x-used[k].x,dy=p.y-used[k].y;
      if(dx*dx+dy*dy<1.03**2)return false;
    }return true};
    do{
      used.length=occupied.length;spots.length=0;
      for(const item of order){
        const p=options.find(o=>item.pair
          ? o.column%2===0&&o.column+1<cols&&fits(o,o.x)&&fits(o,o.x+1.04)
          : fits(o,o.x));
        if(!p)break;
        put(item,p.x+(item.pair ? .52:0),p.y,0);
      }
      if(spots.length===requested||evict>=occupied.length)break;
      release();
    }while(true);
  }
  // Read results left to right without splitting a pair across the table.
  const byType=[[],[]];
  for(let i=0;i<spots.length;){
    const n=spots[i].pair?2:1;
    byType[n-1].push(spots.slice(i,i+n));i+=n;
  }
  for(const list of byType)list.sort((a,b)=>a[0].x-b[0].x);
  const ordered=[];
  for(const item of items){
    const slot=byType[Number(item.pair)].shift();if(!slot)break;
    ordered.push(...slot);
  }
  return {spots:ordered,evict};
}
