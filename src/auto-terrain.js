import { findFlatRoofs } from './flat-roofs.js';

// Estimate terrain from the lowest observations in each cell. Separable
// morphological openings remove elevated features without a reference surface.
function pass(input, width, height, radius, horizontal, minimise) {
  const rows = horizontal ? height : width;
  const length = horizontal ? width : height;
  const step = horizontal ? 1 : width;
  const output = new Float32Array(input.length);
  const queue = new Int32Array(length);
  const missing = minimise ? Infinity : -Infinity;
  for (let row = 0; row < rows; row++) {
    const start = horizontal ? row*width : row;
    let head = 0, tail = 0, end = 0;
    for (let col = 0; col < length; col++) {
      while (head < tail && queue[head] < col-radius) head++;
      for (; end < Math.min(length,col+radius+1); end++) {
        const value = input[start+end*step];
        if (!Number.isFinite(value)) continue;
        while (head < tail) {
          const previous = input[start+queue[tail-1]*step];
          if (minimise ? previous < value : previous > value) break;
          tail--;
        }
        queue[tail++] = end;
      }
      output[start+col*step] = head < tail ? input[start+queue[head]*step] : missing;
    }
  }
  return output;
}

function open(input,width,height,radius){
  const lo = pass(pass(input,width,height,radius,true,true),width,height,radius,false,true);
  return pass(pass(lo,width,height,radius,true,false),width,height,radius,false,false);
}

function rgbTone(r,g,b) {
  if (!(r || g || b)) return 0;
  if (g >= r*1.05 && g >= b*1.12) return 1;
  if (r >= b*1.075 && g >= b*1.025 && r <= g*1.6) return 2;
  if (b >= r*1.12 && b >= g*1.045) return 3;
  return 4;
}

export function autoTerrain(bounds,zOrigin,requestedCell=1) {
  const [minX,minY,maxX,maxY]=bounds;
  const maxCells=2_000_000;
  let cell=Math.max(requestedCell,Math.sqrt((maxX-minX)*(maxY-minY)/maxCells));
  let width=Math.floor((maxX-minX)/cell)+1, height=Math.floor((maxY-minY)/cell)+1;
  while (width*height>maxCells) {
    cell*=1.1;
    width=Math.floor((maxX-minX)/cell)+1;
    height=Math.floor((maxY-minY)/cell)+1;
  }
  const size=width*height;
  const low=new Float32Array(size).fill(Infinity);
  const high=new Float32Array(size).fill(-Infinity);
  const color=new Uint8Array(size);
  const second=new Float32Array(size).fill(Infinity);
  const samples=new Uint8Array(size);
  let terrain, objects, pileBase, flatRoofs;
  const index=(x,y)=>{
    const a=Math.floor((x-minX)/cell), b=Math.floor((y-minY)/cell);
    return a>=0&&a<width&&b>=0&&b<height?b*width+a:-1;
  };

  function estimateObjects(labels, forPile) {
    const eligible=new Uint8Array(size);
    const visited=new Uint8Array(size);
    const queue=new Int32Array(size);
    for (let i=0;i<size;i++){
      const h=high[i]-(forPile?pileBase[i]:terrain[i]);
      if(!Number.isFinite(low[i]))continue;
      if(forPile ? h>=.58&&h<=8&&color[i]===2&&high[i]-low[i]<=1.1 : h>=1.35&&h<=55)eligible[i]=1;
    }
    for(let start=0;start<size;start++){
      if(!eligible[start]||visited[start])continue;
      let tail=1, head=0, perimeter=0, shoulders=0, tan=0, green=0, blue=0, opaque=0;
      let colMin=width,rowMin=height,colMax=0,rowMax=0,peak=0,areaHigh=0,sumResidual=0,neighbors=0;
      let meanHeight=0,sumHeight2=0,stepEdges=0;
      queue[0]=start;visited[start]=1;
      while(head<tail){
        const i=queue[head++], col=i%width,row=Math.floor(i/width),h=high[i]-(forPile?pileBase[i]:terrain[i]);
        const tone=color[i];
        if(tone===1)green++;
        if(tone===2)tan++;
        if(tone===3)blue++;
        colMin=Math.min(colMin,col);colMax=Math.max(colMax,col);
        rowMin=Math.min(rowMin,row);rowMax=Math.max(rowMax,row);
        peak=Math.max(peak,h);
        meanHeight+=h;sumHeight2+=h*h;
        if(h>=2)areaHigh++;
        if(high[i]-low[i]<.45)opaque++;
        const adjacent=[col?i-1:-1,col+1<width?i+1:-1,row?i-width:-1,row+1<height?i+width:-1];
        for(const j of adjacent){
          if(j<0||!eligible[j]||Math.abs(high[i]-high[j])>2.2*cell){
            perimeter++;
            if(eligible[j]||j<0)continue;
            if(Number.isFinite(high[j])&&(h<1.65||Math.abs(high[i]-high[j])<.8*cell))shoulders++;
            if(Number.isFinite(high[j])&&high[i]-high[j]>=1.4)stepEdges++;
          }else{
            sumResidual+=Math.abs(high[i]-high[j]);neighbors++;
            if(!visited[j]){visited[j]=1;queue[tail++]=j;}
          }
        }
      }
      const cols=colMax-colMin+1,rows=rowMax-rowMin+1;
      const area=tail*cell*cell, compact=tail/(cols*rows), elongation=Math.max(cols/rows,rows/cols);
      const smoothness=sumResidual/Math.max(1,neighbors)/cell;
      const spread=Math.sqrt(Math.max(0,sumHeight2/tail-(meanHeight/tail)**2));
      const pile=area>=12&&area<=600&&peak>=1.25&&peak<=8&&elongation<=3.5&&compact>=.25&&
        tan/tail>=.50&&green/tail<.2&&blue/tail<.15&&
        shoulders/Math.max(1,perimeter)>=.15&&smoothness<=1.4&&spread>=.24;
      const roof=area>=16&&area<=2200&&peak>=2&&compact>=.40&&areaHigh/tail>=.50&&
        green/tail<.18&&opaque/tail>=.45&&
        (blue/tail>=.45||(stepEdges/Math.max(1,perimeter)>=.35&&smoothness<.24));
      const label=forPile?(pile?64:0):(roof?6:0);
      if(label)for(let j=0;j<tail;j++)labels[queue[j]]=label;
    }
    return labels;
  }

  return {
    cell,
    add(x,y,z,r,g,b) {
      const i=index(x,y);
      if(i<0)return;
      const value=z-zOrigin;
      if(value<low[i]){second[i]=low[i];low[i]=value;}
      else if(value<second[i])second[i]=value;
      if(value>high[i]){high[i]=value;color[i]=rgbTone(r,g,b);}
      if(samples[i]<255)samples[i]++;
    },
    finish() {
      let supported=0;
      for(let i=0;i<size;i++){
        if(!Number.isFinite(low[i]))continue;
        supported++;
        if(samples[i]>=4&&second[i]-low[i]>.22)low[i]=second[i];
      }
      if(!supported)throw new Error('The point cloud has no usable terrain observations.');
      terrain=low.slice();
      for(const [meters,drop] of [[2,.37],[5,.55],[10,.77],[18,1.15]]){
        const radius=Math.max(1,Math.round(meters/cell));
        const opened=open(low,width,height,radius);
        for(let i=0;i<size;i++){
          if(Number.isFinite(opened[i])&&low[i]-opened[i]>drop)terrain[i]=Math.min(terrain[i],opened[i]);
        }
      }
      objects=new Uint8Array(size);
      estimateObjects(objects,false);
      pileBase=open(high,width,height,Math.max(1,Math.round(7/cell)));
      estimateObjects(objects,true);
      flatRoofs=findFlatRoofs({low,high,color,width,height,cell});
      return {stableCells:supported,hasPiles:objects.includes(64)};
    },
    classify(x,y,z,r,g,b,tolerance) {
      const i=index(x,y);
      if(i<0||!Number.isFinite(terrain[i]))return 1;
      const h=z-zOrigin-terrain[i], top=high[i]-(z-zOrigin);
      const localZ=z-zOrigin;
      if(Math.abs(localZ-flatRoofs.upper[i])<=.7)return 6;
      if(h<-.45)return 1;
      if (objects[i]===64&&h>=.35&&top<=.85)return 64;
      if (objects[i]===6&&h>=1.4&&top<=.7)return 6;
      if(h<=tolerance){
        return Math.abs(localZ-flatRoofs.lower[i])<=.7||Math.abs(localZ-flatRoofs.edges[i])<=.7?6:2;
      }
      if(h>=.35&&h<=35&&rgbTone(r,g,b)===1)return h<.75?3:h<2?4:5;
      return 1;
    },
  };
}
