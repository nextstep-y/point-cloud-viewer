import {validateLand} from './land-data.js';
// Read only cadastral records; the stationing alone can contain 200k+ entities.
const boundaries = new Set(['-CLSD LOTS','ADDED LOT-CLSD','0-PNR LOT','LOTS','BCDA LOT']);
export async function readParcels(file, progress = () => {}) {
  const labels = [], lines = [], items=[];
  let section, type, layer, handle, record, app, paper, projection, units, header;
  let carry = '', code = null, eof = false;
  function finish() {
    if (!record || paper) return;
    if (type === 'LWPOLYLINE') lines.push(record);
    else if(type==='TEXT'&&record.layer==='ITEM'&&/^\d{5}(?:-[A-Z0-9]+)?$/.test(record.text)){
      const aligned=record.horizontal||record.vertical;
      items.push({id:record.text,handle:record.handle,xy:aligned?[record.ax,record.ay]:record.points[0]});
    }
    else if (record.lot.length || record.survey.length) labels.push(record);
  }
  function pair(c,v) {
    if (c===0) {
      finish();
      record=null; type=v; app=''; paper=false; handle='';
      if (v==='ENDSEC') section='';
      if (v==='EOF') eof=true;
      return;
    }
    if (type==='SECTION' && c===2 && !section) section=v;
    if (section==='HEADER') {
      if(c===9) header=v;
      if(header==='$INSUNITS' && c===70) units=Number(v);
    }
    if (c===1001) app=v;
    if (app==='ADE_PROJECTION' && c===1000) projection=v;
    if (section!=='ENTITIES' || (type!=='TEXT' && type!=='LWPOLYLINE' && type!=='MTEXT')) return;
    if (c===5) handle=v;
    if (c===67) paper=Number(v)===1;
    if (c===8) {
      layer=v;
      if (type!=='LWPOLYLINE' || boundaries.has(layer))
        record={handle,layer,points:[],survey:[],lot:[],boundary:[],bulges:[],flags:0};
    }
    if(!record) return;
    if(type==='TEXT'&&layer==='ITEM'){
      if(c===11)record.ax=Number(v);
      if(c===21)record.ay=Number(v);
      if(c===72)record.horizontal=Number(v);
      if(c===73)record.vertical=Number(v);
    }
    if(c===1) record.text=v;
    if(c===70) record.flags=Number(v);
    if(c===38) record.z=Number(v);
    if(c===10) record.points.push([Number(v)]);
    if(c===20) record.points.at(-1)?.push(Number(v));
    if(c===42 && Number(v) && type==='LWPOLYLINE') record.bulges[record.points.length-1]=Number(v);
    if(app==='LOT-DATA' && c===1000) record.lot.push(v);
    if(app==='SURVEY') {
      if(c===1000) record.survey.push(v);
      if(c===1040) record.area=Number(v);
      if(c===1010) record.boundary.push([Number(v)]);
      if(c===1020) record.boundary.at(-1)?.push(Number(v));
    }
  }
  const decoder=new TextDecoder();
  for(let pos=0;pos<file.size;pos+=1024*1024){
    const chunk=file.slice(pos,pos+1024*1024);
    const rows=(carry+decoder.decode(await chunk.arrayBuffer(),{stream:true})).split('\n');
    carry=rows.pop();
    for(const row of rows){
      if(code===null) code=Number(row);
      else {pair(code,row.trim());code=null;}
    }
    progress(Math.round((pos+chunk.size)*100/file.size));
  }
  if(code!==null) pair(code,carry.trim());
  if(!eof) throw Error('Incomplete DXF: missing EOF');
  return {labels,lines,projection,units,items};
}

const same=(a,b)=>a[0]===b[0] && a[1]===b[1];
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const xy=point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite);

export function contains(ring,x,y){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j];
    if((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) inside=!inside;
  }
  return inside;
}

function intersects(a,b,c,d){
  for(let k=0;k<2;k++) {
    if(Math.max(a[k],b[k])<Math.min(c[k],d[k]) || Math.max(c[k],d[k])<Math.min(a[k],b[k]))return false;
  }
  return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
}

export function analyze(points){
  if(!Array.isArray(points)||points.length<3||points.length>5000||!points.every(xy))throw Error('Invalid parcel coordinates');
  const ring=points.filter((p,i)=>!same(p,points[(i+1)%points.length]));
  const n=ring.length, box=[Infinity,Infinity,-Infinity,-Infinity];
  let signed=0, perimeter=0, invalid=n<3;
  for(let i=0;i<n;i++){
    const a=ring[i],b=ring[(i+1)%n];
    signed+=cross(ring[0],a,b);
    perimeter+=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(let k=0;k<2;k++){
      box[k]=Math.min(box[k],a[k]);box[k+2]=Math.max(box[k+2],a[k]);
    }
    for(let j=i+2;j<n&&!invalid;j++){
      if(i===0 && j===n-1)continue;
      invalid=intersects(a,b,ring[j],ring[(j+1)%n]);
    }
  }
  if(n<3)throw Error('Degenerate parcel');
  const area=Math.abs(signed)/2;
  if(signed<0)ring.reverse();
  return {ring,box,area,perimeter,invalid:invalid||area===0};
}

// Compare cyclic rings independently of winding and the first vertex.
function ringKey(ring){
  let start=0;
  for(let i=1;i<ring.length;i++){
    if(ring[i][0]<ring[start][0] || (ring[i][0]===ring[start][0]&&ring[i][1]<ring[start][1]))start=i;
  }
  return ring.slice(start).concat(ring.slice(0,start)).join(';');
}

export function makeDataset({labels,lines,projection,units,items=[]}){
  if(projection!=='PRS92/03.Philippines-3'||units!==6||!labels.length)
    throw Error('Expected a PRS92 Zone 3 metre DXF with LOT-DATA / SURVEY boundaries');
  const records=labels.map(r=>({
    handle:r.handle,layer:r.layer,label:r.text,lot:r.lot[0],location:r.lot[2],
    surveyLot:r.survey[2],sourceArea:r.area,labelPoint:r.points[0],points:r.boundary
  }));
  const outlines=lines.map(r=>{
    if(r.bulges.length)throw Error('Unsupported curved cadastral outline: '+r.handle);
    return {handle:r.handle,layer:r.layer,closed:!!(r.flags&1)||same(r.points[0],r.points.at(-1)),points:r.points};
  });
  return {format:'PNR-GIS-1',projection,units,records,outlines,items};
}

export function matchPlots(items,outlines){
  if(!Array.isArray(items))throw Error('Invalid ITEM layer');
  const shapes=[];
  for(const line of outlines){
    const pts=line.points,a=pts[0],b=pts.at(-1);
    // CAD round-off can leave nanometre gaps; never bridge a real open line.
    const joined=Math.hypot(a[0]-b[0],a[1]-b[1])<1e-6;
    if(!line.closed&&!joined)continue;
    const points=joined?pts.slice(0,-1):pts;
    if(points.length<3||points.length>5000)continue;
    if(new Set(points.map(p=>p.join(','))).size<3)continue;
    const shape=analyze(points);
    shapes.push({...shape,handle:line.handle,count:0});
  }
  const plots=items.map(item=>{
    if(!xy(item?.xy)||typeof item.id!=='string'||!/^\d{5}(?:-[A-Z0-9]+)?$/.test(item.id)||
      typeof item.handle!=='string')throw Error('Invalid ITEM label');
    const [x,y]=item.xy;
    const hits=shapes.filter(({box:[w,s,e,n],ring})=>{
      if(x<w||x>e||y<s||y>n)return false;
      return contains(ring,x,y)||ring.some((a,i)=>{
        const b=ring[(i+1)%ring.length];
        return Math.abs(cross(a,b,item.xy))<1e-7&&(x-a[0])*(x-b[0])+(y-a[1])*(y-b[1])<=0;
      });
    });
    for(const shape of hits)shape.count++;
    return {...item,hits};
  });
  return plots.map(({hits,...p})=>{
    const shape=hits[0];
    const ok=hits.length===1&&shape.count===1&&!shape.invalid&&contains(shape.ring,...p.xy)&&
      !shape.ring.some((a,i)=>Math.abs(cross(a,shape.ring[(i+1)%shape.ring.length],p.xy))<1e-7);
    return {...p,shape:ok?shape:null};
  });
}

export function prepareDataset(data){
  if(data?.format!=='PNR-GIS-1'||data.projection!=='PRS92/03.Philippines-3'||data.units!==6||
    !data.records?.length||!Array.isArray(data.outlines))throw Error('Invalid PNR GIS file');
  const groups=new Map();
  if(data.rail!=null){
    const {piers,prow,pnr}=data.rail;
    if(!Array.isArray(piers)||!piers.length||piers.some(p=>!xy(p?.xy)||!Number.isFinite(p.station)||
      typeof p.id!=='string'||!p.id.trim())||new Set(piers.map(p=>p.id)).size!==piers.length)
      throw Error('Invalid pier coordinates or IDs');
    for(const lines of [prow,pnr]){
      if(!Array.isArray(lines)||!lines.length||lines.some(l=>!Array.isArray(l?.points)||
        l.points.length<2||!l.points.every(xy)))throw Error('Invalid ROW geometry');
    }
  }
  if(data.land!=null)validateLand(data.land,data.rail);
  const parcels=data.records.map(r=>{
    if(!xy(r.labelPoint)||!Number.isFinite(r.sourceArea)||![r.handle,r.layer,r.label,r.lot,r.location,r.surveyLot].every(x=>typeof x==='string'))throw Error('Incomplete lot data: '+r.handle);
    const g=analyze(r.points), key=ringKey(g.ring),issues=[];
    const [x,y]=r.labelPoint,[w,s,e,n]=g.box;
    const labelGap=Math.hypot(Math.max(w-x,x-e,0),Math.max(s-y,y-n,0));
    if(r.label.toUpperCase()!==r.lot.toUpperCase()||r.lot!==r.surveyLot)issues.push('label');
    if(!/^\$?LOTNO/.test(r.layer))issues.push('layer');
    if(labelGap>100)issues.push('far');
    if(g.invalid)issues.push('geometry');
    if(Math.abs(g.area-r.sourceArea)>.01)issues.push('area');
    const parcel={...r,...g,issues,labelGap};
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(parcel);
    return parcel;
  });
  for(const group of groups.values())if(group.length>1)for(const r of group)r.issues.push('duplicate');
  for(const r of data.outlines)if(!Array.isArray(r.points)||!r.points.every(xy)||r.points.length<2)throw Error('Invalid CAD outline');
  return {parcels,outlines:data.outlines,plots:data.items?.length?matchPlots(data.items,data.outlines):[]};
}
