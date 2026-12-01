import Delaunator from 'delaunator';
import {classifyLas,scanLasClasses,isPointDeleted,preparePointEdits} from './classification.js';

const maxCells = 500_000;
const namespace = 'http://www.landxml.org/schema/LandXML-1.2';
const xmlAttribute = value => value.replace(/[&<>"']/g,char=>({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;',
})[char]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');

export async function createLandXmlSurface(input,{cellSize,maxEdge},{progress=()=>{},signal}={}) {
  if (!(Number.isFinite(cellSize)&&cellSize>=.1&&cellSize<=20&&
        (maxEdge===null||(Number.isFinite(maxEdge)&&maxEdge>=.15&&maxEdge<=100)))) {
    throw new Error('Use a grid spacing of 0.1–20 m and a maximum edge of 0.15–100 m.');
  }

  const codes=new Set(input.exportCodes);
  if(!codes.size)throw new Error('Show at least one class before building a Surface.');
  const cells=new Map();
  const edits=preparePointEdits(input.pointEdits||[]);
  function add(x,y,z) {
    if(isPointDeleted(edits,x,y,z))return;
    const col=Math.floor(x/cellSize),row=Math.floor(y/cellSize);
    const key=`${col},${row}`;
    const distance=(x-(col+.5)*cellSize)**2+(y-(row+.5)*cellSize)**2;
    const current=cells.get(key);
    if(current&&(distance>current.distance||(distance===current.distance&&z>=current.z)))return;
    if(!current&&cells.size>=maxCells)throw new Error('This surface exceeds 500,000 grid cells. Increase grid spacing.');
    cells.set(key,{x,y,z,distance});
  }

  const {epsg}=input.editOnly
    ? await scanLasClasses(input.source,codes,add,{progress,signal})
    : await classifyLas({...input,exportCodes:undefined,pointEdits:[],previewLimit:1},
      {progress,signal,visitClassPoint:(x,y,z,code)=>{if(codes.has(code))add(x,y,z);}});
  if(cells.size<3)throw new Error('At least three selected points in separate grid cells are needed for a TIN.');
  progress({phase:'triangulate'});
  await new Promise(resolve=>setTimeout(resolve,0));
  signal?.throwIfAborted();

  const vertices=[...cells.values()];
  cells.clear();
  const origin=vertices[0];
  const xy=new Float64Array(vertices.length*2);
  vertices.forEach(({x,y},i)=>{xy[2*i]=x-origin.x;xy[2*i+1]=y-origin.y;});
  const {triangles}=new Delaunator(xy);
  const ids=new Uint32Array(vertices.length);
  const faces=[];
  const vertexIndices=new Uint32Array(triangles.length);
  let count=0,area=0;
  const limit=maxEdge===null?Infinity:maxEdge**2;
  const length=(a,b)=>(xy[2*a]-xy[2*b])**2+(xy[2*a+1]-xy[2*b+1])**2;
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
    if(length(a,b)>limit||length(b,c)>limit||length(c,a)>limit)continue;
    for(const index of [a,b,c])if(!ids[index])ids[index]=++count;
    const cross=(xy[2*b]-xy[2*a])*(xy[2*c+1]-xy[2*a+1])-
      (xy[2*b+1]-xy[2*a+1])*(xy[2*c]-xy[2*a]);
    area+=Math.abs(cross)/2;
    const [second,third]=cross>=0?[b,c]:[c,b];
    const offset=3*faces.length;
    vertexIndices.set([ids[a]-1,ids[second]-1,ids[third]-1],offset);
    faces.push(`<F>${ids[a]} ${ids[second]} ${ids[third]}</F>\n`);
  }
  if(!faces.length)throw new Error('No valid TIN triangles. Check coverage, grid spacing and maximum edge.');

  const points=Array(count);
  const positions=new Float64Array(3*count);
  let low=Infinity,high=-Infinity;
  vertices.forEach(({x,y,z},i)=>{
    if(!ids[i])return;
    low=Math.min(low,z);
    high=Math.max(high,z);
    positions.set([x,y,z],3*(ids[i]-1));
    points[ids[i]-1]=`<P id="${ids[i]}">${y.toFixed(6)} ${x.toFixed(6)} ${z.toFixed(6)}</P>\n`;
  });
  signal?.throwIfAborted();
  const [date,time]=new Date().toISOString().slice(0,19).split('T');
  const base=input.source.name.replace(/\.las$/i,'');
  const groundOnly=codes.size===1&&codes.has(2);
  const name=`${base} · ${groundOnly?'Ground Surface':'TIN Surface'}${maxEdge===null?' · Continuous':''}`;
  const fileName=`${base}-${groundOnly?'ground-':''}surface${maxEdge===null?'-continuous':''}.xml`;
  const surface=xmlAttribute(name);
  const file=new Blob([
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    `<LandXML xmlns="${namespace}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${namespace} ${namespace}/LandXML-1.2.xsd" version="1.2" date="${date}" time="${time}" language="English" readOnly="false">\n`,
    '<Units><Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees" diameterUnit="millimeter"/></Units>\n',
    epsg?`<CoordinateSystem epsgCode="${epsg}"/>\n`:'',
    '<Application name="Survey Cloud" version="1.0"/>\n',
    `<Surfaces><Surface name="${surface}"><Definition surfType="TIN" area2DSurf="${area.toFixed(6)}" elevMin="${low.toFixed(6)}" elevMax="${high.toFixed(6)}"><Pnts>\n`,
    new Blob(points),'</Pnts><Faces>\n',new Blob(faces),'</Faces></Definition></Surface></Surfaces>\n</LandXML>\n',
  ],{type:'application/octet-stream'});
  return {file,result:{name,fileName,positions,indices:vertexIndices.subarray(0,3*faces.length),
    maxEdge,omittedFaces:triangles.length/3-faces.length}};
}
