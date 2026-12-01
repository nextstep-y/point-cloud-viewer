// Photogrammetry often captures only the upper surface. Test the edges of a
// coherent plateau against observed surroundings, even when terrain under it
// is missing or the terrain filter kept the upper surface.
const directions=[[-1,0],[1,0],[0,-1],[0,1]];

function exteriorDrop({low,width,height,cell},x,y,dx,dy,level,maxDistance) {
  let previous=level, previousStep=0;
  let abrupt=false, lowerSamples=0;
  for(let step=1;step<=maxDistance;step++){
    const u=x+dx*step,v=y+dy*step;
    if(u<0||u>=width||v<0||v>=height)break;
    const z=low[v*width+u];
    if(!Number.isFinite(z))continue;
    if(previous-z>=Math.max(1.5,(step-previousStep)*cell*.45))abrupt=true;
    if(abrupt&&level-z>=3)lowerSamples++;
    else lowerSamples=0;
    if(lowerSamples>=2)return true;
    previous=z;
    previousStep=step;
  }
  return false;
}

export function findFlatRoofs(grid) {
  const upper=scanRoofSurfaces(grid,grid.high);
  // Roof equipment can hide the flat slab in the upper returns. Scan the
  // lowest observed surface separately, requiring a measured drop beyond it.
  const lower=scanRoofSurfaces(grid,grid.low,true);
  return {upper,lower,edges:recoverRoofEdges(grid,upper,lower)};
}

function scanRoofSurfaces(grid,surface,lower=false) {
  const {low,high,color,width,height,cell}=grid;
  const size=high.length;
  const roof=new Float32Array(size).fill(NaN);
  const visited=new Uint8Array(size);
  const queue=new Int32Array(size);
  const planeStep=Math.min(.65,.23*cell);
  const maxGap=Math.max(2,Math.ceil(14/cell));
  const within=(x,y)=>x>=0&&x<width&&y>=0&&y<height;

  function hasDrop(x,y,dx,dy,z) {
    for(let step=1;step<=maxGap;step++){
      const u=x+dx*step,v=y+dy*step;
      if(!within(u,v))return false;
      const j=v*width+u;
      if(!Number.isFinite(surface[j]))continue;
      // Require an abrupt height break at the first observed surface. This
      // rules out ramps with observations between the two levels.
      return z-surface[j]>=Math.max(2,step*cell*.4);
    }
    return false;
  }

  const exteriorDistance=Math.max(2,Math.ceil(23/cell));

  function hasExteriorSupport(cells,tail,xMin,xMax,yMin,yMax) {
    const rowEdges=new Int32Array((yMax-yMin+1)*2).fill(-1);
    const colEdges=new Int32Array((xMax-xMin+1)*2).fill(-1);
    for(let i=0;i<tail;i++){
      const j=cells[i],x=j%width,y=Math.floor(j/width);
      const row=2*(y-yMin), col=2*(x-xMin);
      if(rowEdges[row]<0||j<rowEdges[row])rowEdges[row]=j;
      if(j>rowEdges[row+1])rowEdges[row+1]=j;
      if(colEdges[col]<0||j<colEdges[col])colEdges[col]=j;
      if(j>colEdges[col+1])colEdges[col+1]=j;
    }
    const supported=[0,0,0,0];
    for(const [direction,edge] of [rowEdges,colEdges].entries()){
      for(let i=0;i<edge.length;i++){
        const j=edge[i];
        if(j<0)continue;
        const side=2*direction+i%2;
        const [dx,dy]=directions[side];
        if(exteriorDrop(grid,j%width,Math.floor(j/width),dx,dy,surface[j],exteriorDistance))supported[side]++;
      }
    }
    return supported.filter(n=>n>=4).length>=2&&supported.reduce((sum,n)=>sum+n,0)>=16;
  }

  for(let start=0;start<size;start++){
    if(visited[start]||!Number.isFinite(surface[start]))continue;
    visited[start]=1;
    queue[0]=start;
    let head=0,tail=1,edgeCount=0,dropCount=0,smooth=0,vegetation=0;
    let xMin=width,xMax=0,yMin=height,yMax=0,zMin=Infinity,zMax=-Infinity;
    const edges=[0,0,0,0],drops=[0,0,0,0];
    while(head<tail){
      const i=queue[head++],x=i%width,y=Math.floor(i/width),z=surface[i];
      xMin=Math.min(xMin,x);xMax=Math.max(xMax,x);
      yMin=Math.min(yMin,y);yMax=Math.max(yMax,y);
      zMin=Math.min(zMin,z);zMax=Math.max(zMax,z);
      if(high[i]-low[i]<=.65)smooth++;
      if(color[i]===1)vegetation++;
      for(let side=0;side<directions.length;side++){
        const [dx,dy]=directions[side],u=x+dx,v=y+dy;
        if(!within(u,v))continue;
        const j=v*width+u;
        if(Math.abs(z-surface[j])<=planeStep){
          if(!visited[j]){visited[j]=1;queue[tail++]=j;}
          continue;
        }
        edges[side]++;
        edgeCount++;
        if(hasDrop(x,y,dx,dy,z)){
          drops[side]++;
          dropCount++;
        }
      }
    }

    const cols=xMax-xMin+1,rows=yMax-yMin+1;
    const narrow=Math.min(cols,rows)*cell,wide=Math.max(cols,rows)*cell;
    const area=tail*cell*cell, fill=tail/(cols*rows);
    if(area<20||area>8500||narrow<3||wide/narrow>5||fill<.38)continue;
    if(zMax-zMin>Math.min(2.4,Math.max(.85,.026*wide))||
       (!lower&&smooth/tail<.60)||vegetation/tail>(lower?.20:.25))continue;
    const supportedSides=drops.filter((n,side)=>n>=Math.max(2,edges[side]*.20)).length;
    const visibleEdges=supportedSides>=3&&dropCount/Math.max(1,edgeCount)>=.30;
    const canCheckExterior=lower
      ? area>=40&&narrow>=4&&fill>=.44
      : area>=90&&narrow>=6&&smooth/tail>=.72;
    const observedExterior=canCheckExterior&&hasExteriorSupport(queue,tail,xMin,xMax,yMin,yMax);
    if(lower?!observedExterior:!visibleEdges&&!observedExterior)continue;
    for(let i=0;i<tail;i++){
      const j=queue[i];
      roof[j]=lower||high[j]-low[j]<=.65?low[j]:high[j];
    }
  }
  // Recover roof-level returns next to the verified surface where rooftop
  // equipment or parapets interrupted segmentation of the upper returns.
  const radius=Math.ceil(3/cell);
  const extension=roof.slice();
  for(let i=0;i<size;i++){
    if(!Number.isFinite(roof[i]))continue;
    const x=i%width,y=Math.floor(i/width);
    for(let dy=-radius;dy<=radius;dy++){
      for(let dx=-radius;dx<=radius;dx++){
        if((dx*dx+dy*dy)*cell*cell>9||!within(x+dx,y+dy))continue;
        const j=(y+dy)*width+x+dx;
        if(Number.isFinite(extension[j]))continue;
        if(Math.abs(low[j]-roof[i])<=.60)extension[j]=low[j];
      }
    }
  }
  return extension;
}

function recoverRoofEdges(grid,upper,lower) {
  const {low,color,width,height,cell}=grid;
  const edges=new Float32Array(low.length).fill(NaN);
  const search=Math.ceil(4/cell), steps=Math.ceil(14/cell);
  const offsets=[];
  for(let dy=-search;dy<=search;dy++)for(let dx=-search;dx<=search;dx++){
    const distance=Math.hypot(dx,dy)*cell;
    if(distance>0&&distance<=4)offsets.push({dx,dy,distance});
  }
  // Use only the existing roof surfaces as seeds. Edge returns never seed
  // further growth, so a roof mask cannot travel down a ramp into terrain.
  for(let i=0;i<low.length;i++){
    const z=low[i];
    if(!Number.isFinite(z)||color[i]===1||
       Math.abs(upper[i]-z)<=.60||Math.abs(lower[i]-z)<=.60)continue;
    const x=i%width,y=Math.floor(i/width);
    let support=0, adjacent=false;
    for(const {dx,dy,distance} of offsets){
      const u=x+dx,v=y+dy;
      if(u<0||u>=width||v<0||v>=height)continue;
      const j=v*width+u,a=upper[j]-z,b=lower[j]-z;
      if((a>=-.55&&a<=1.85)||(b>=-.55&&b<=1.85)){
        support++;
        if(distance<=3.1)adjacent=true;
        if(support>=3&&adjacent)break;
      }
    }
    if(support>=3&&adjacent&&directions.some(([dx,dy])=>exteriorDrop(grid,x,y,dx,dy,z,steps))){
      edges[i]=z;
    }
  }
  return edges;
}
