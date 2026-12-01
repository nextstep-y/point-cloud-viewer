import { autoTerrain } from './auto-terrain.js';

export const POSSIBLE_STOCKPILE = 256;

export const classLabels = {
  0: 'Never classified', 1: 'Unclassified', 2: 'Ground', 3: 'Low vegetation',
  4: 'Medium vegetation', 5: 'High vegetation', 6: 'Building', 7: 'Low noise',
  9: 'Water', 11: 'Road surface', 17: 'Bridge deck',
};

const RECORD_BYTES = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67];
const RGB_OFFSET = {2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30};
const BATCH = 200_000;

async function readLas(file) {
  const header = new DataView(await file.slice(0, 375).arrayBuffer());
  if (header.byteLength < 227 || header.getUint32(0) !== 0x4c415346) {
    throw new Error('Invalid LAS signature or header.');
  }
  const minor = header.getUint8(25), format = header.getUint8(104);
  if (format & 0xc0) throw new Error('Export compressed LAZ as uncompressed LAS first.');
  if (header.getUint8(24) !== 1 || minor < 2 || minor > 4 ||
      !RECORD_BYTES[format] || (minor < 4 && format > (minor === 2 ? 3 : 5))) {
    throw new Error('Unsupported LAS version or point format. Use LAS 1.2–1.4.');
  }
  const headerSize = header.getUint16(94, true), start = header.getUint32(96, true);
  const stride = header.getUint16(105, true);
  const minimumHeader = minor === 4 ? 375 : minor === 3 ? 235 : 227;
  if (headerSize < minimumHeader || start < headerSize || start > file.size ||
      header.byteLength < minimumHeader || stride < RECORD_BYTES[format]) {
    throw new Error('Invalid LAS header size or point record size.');
  }
  const legacyCount = header.getUint32(107, true);
  const count = (minor === 4 ? Number(header.getBigUint64(247, true)) : 0) || legacyCount;
  const end = start + count * stride;
  if (!count || !Number.isSafeInteger(end) || end > file.size) {
    throw new Error('LAS point count is empty or the point data is truncated.');
  }
  const scales = [131, 139, 147].map(i => header.getFloat64(i, true));
  const offsets = [155, 163, 171].map(i => header.getFloat64(i, true));
  const bounds = [187, 203, 179, 195].map(i => header.getFloat64(i, true));
  if (scales.some(s => !Number.isFinite(s) || s <= 0) || !offsets.every(Number.isFinite) ||
      !bounds.every(Number.isFinite) || bounds[0] > bounds[2] || bounds[1] > bounds[3]) {
    throw new Error('Invalid LAS coordinate scale, offset or bounds.');
  }
  const geo = await readGeoKeys(file, headerSize, start, header.getUint32(100, true));
  return {file, header, minor, format, headerSize, start, stride, count, end, scales, offsets, bounds,
    classOffset: format < 6 ? 15 : 16, classMask: format < 6 ? 31 : 255, rgb: RGB_OFFSET[format], ...geo};
}

async function readGeoKeys(file, offset, end, count) {
  for (let i = 0; i < count; i++) {
    if (offset + 54 > end) throw new Error('Invalid LAS metadata record.');
    const bytes = await file.slice(offset, offset + 54).arrayBuffer();
    const view = new DataView(bytes);
    const user = new TextDecoder().decode(new Uint8Array(bytes, 2, 16)).split('\0')[0].trim();
    const length = view.getUint16(20, true);
    offset += 54;
    if (offset + length > end) throw new Error('Invalid LAS metadata length.');
    if (user === 'LASF_Projection' && view.getUint16(18, true) === 34735 && length >= 8) {
      const keys = new DataView(await file.slice(offset, offset + length).arrayBuffer());
      const values = new Map();
      for (let k = 8; k + 8 <= length && k < 8 + keys.getUint16(6, true)*8; k += 8) {
        if (keys.getUint16(k + 2, true) === 0 && keys.getUint16(k + 4, true) === 1) {
          values.set(keys.getUint16(k, true), keys.getUint16(k + 6, true));
        }
      }
      const code = values.get(3072);
      return {epsg: code && code < 32767 ? code : null, units: values.get(3076), verticalUnits:values.get(4099), model: values.get(1024)};
    }
    offset += length;
  }
  return {};
}

const extraTypes = [0,1,1,2,2,4,4,8,8,4,8];
const pileDimension = 'SurveyCloud possible stockpile';

async function extraDimensions(las) {
  const decoder = new TextDecoder();
  const records = [];
  let offset = las.headerSize, descriptor, tagOffset;
  for(let i=0;i<las.header.getUint32(100,true);i++){
    if(offset+54>las.start)throw new Error('Invalid LAS metadata record.');
    const header = new DataView(await las.file.slice(offset,offset+54).arrayBuffer());
    const length = header.getUint16(20,true);
    const end = offset+54+length;
    if(end>las.start)throw new Error('Invalid LAS metadata length.');
    if(decoder.decode(new Uint8Array(header.buffer,2,16)).split('\0')[0]==='LASF_Spec'&&header.getUint16(18,true)===4){
      if(descriptor)throw new Error('Repeated LAS Extra Bytes record.');
      descriptor=new Uint8Array(await las.file.slice(offset+54,end).arrayBuffer());
    }else records.push(las.file.slice(offset,end));
    offset=end;
  }
  let base = RECORD_BYTES[las.format];
  if(descriptor && descriptor.length%192===0){
    for(let i=0;i<descriptor.length;i+=192){
      const type=descriptor[i+2],option=descriptor[i+3];
      const name=decoder.decode(descriptor.subarray(i+4,i+36)).split('\0')[0];
      if(type===1&&name===pileDimension&&base<las.stride)tagOffset=base;
      const length=type===0?option:extraTypes[(type-1)%10+1]*(1+Math.floor((type-1)/10));
      if(!length||type>30){base=NaN;break;}
      base+=length;
    }
  }else if(descriptor)base=NaN;
  return {tagOffset,descriptor,base,records,padding:las.file.slice(offset,las.start)};
}

function extraDescriptor(type,length,name){
  const bytes=new Uint8Array(192);
  bytes[2]=type;
  bytes[3]=length;
  bytes.set(new TextEncoder().encode(name),4);
  return bytes;
}

async function automaticHeader(las, writeTag) {
  const extra=await extraDimensions(las);
  if(extra.tagOffset!==undefined)return {header:las.file.slice(0,las.start),tag:extra.tagOffset};
  if(!writeTag)return {header:las.file.slice(0,las.start)};
  // Offsets in waveform packets and EVLRs need a different rewrite.
  if(las.format===4||las.format===5||las.format===9||las.format===10||
    (las.minor>=3&&las.header.getBigUint64(227,true))||
    (las.minor===4&&(las.header.getBigUint64(235,true)||las.header.getUint32(243,true)))||
    !Number.isFinite(extra.base)||extra.base>las.stride||las.stride===65535){
    return {header:las.file.slice(0,las.start)};
  }
  const descriptors = extra.descriptor?[extra.descriptor]:[];
  for(let rest=las.stride-extra.base;rest>0;rest-=255){
    descriptors.push(extraDescriptor(0,Math.min(rest,255),'Original extra bytes'));
  }
  descriptors.push(extraDescriptor(1,0,pileDimension));
  const length=descriptors.reduce((sum,d)=>sum+d.length,0);
  if(length>65535)return {header:las.file.slice(0,las.start)};
  const vlr = new Uint8Array(54);
  vlr.set(new TextEncoder().encode('LASF_Spec'),2);
  const v = new DataView(vlr.buffer);
  v.setUint16(18,4,true);
  v.setUint16(20,length,true);
  vlr.set(new TextEncoder().encode('Extra Bytes'),22);
  const header = new DataView(await (await writtenHeader(las,true)).slice(0,375).arrayBuffer());
  const parts=[...extra.records,vlr,...descriptors,extra.padding];
  const size=part=>part.byteLength??part.size;
  const start=375+parts.reduce((sum,part)=>sum+size(part),0);
  if(start>0xffffffff)throw new Error('The expanded LAS header is too large.');
  header.setUint32(96,start,true);
  header.setUint32(100,extra.records.length+1,true);
  header.setUint16(105,las.stride+1,true);
  return {header:new Blob([header.buffer,...parts]),tag:las.stride,expanded:true};
}

function rgbAt(view,i,las){
  const offset=i+las.rgb;
  return las.rgb===undefined?[0,0,0]:[view.getUint16(offset,true),view.getUint16(offset+2,true),view.getUint16(offset+4,true)];
}

function preparedPolygon(vertices) {
  if (vertices.length < 3 || vertices.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) {
    throw new Error('A mask polygon has invalid coordinates.');
  }
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  let area = 0;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [x, y] = vertices[i], [ax, ay] = vertices[j];
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x);
    bounds[3] = Math.max(bounds[3], y);
    area += (ax - vertices[0][0]) * (y - vertices[0][1]) -
      (x - vertices[0][0]) * (ay - vertices[0][1]);
  }
  if (Math.abs(area) < 1e-8) throw new Error('A mask polygon encloses no area.');
  return {vertices, bounds};
}

function within(x, y, box) {
  return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
}

function overlaps(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function inside(x, y, polygon) {
  if (!within(x, y, polygon.bounds)) return false;
  const {vertices} = polygon;
  let result = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [ax, ay] = vertices[j], [bx, by] = vertices[i];
    const dx = bx - ax, dy = by - ay;
    if (Math.abs((x - ax)*dy - (y - ay)*dx) <= 1e-8 * Math.hypot(dx,dy) &&
        (dx || dy) && x >= Math.min(ax,bx)-1e-8 && x <= Math.max(ax,bx)+1e-8 &&
        y >= Math.min(ay,by)-1e-8 && y <= Math.max(ay,by)+1e-8) return true;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * dx / dy) result = !result;
  }
  return result;
}

export function preparePointEdits(edits) {
  return edits.map(({vertices, low = null, high = null}) => {
    if ((low !== null && !Number.isFinite(low)) || (high !== null && !Number.isFinite(high)) ||
        (low !== null && high !== null && low > high)) {
      throw new Error('Invalid elevation range.');
    }
    return {...preparedPolygon(vertices), low, high};
  });
}

export function isPointDeleted(edits,x,y,z) {
  return edits.some(edit =>
    (edit.low === null || z >= edit.low) && (edit.high === null || z <= edit.high) && inside(x,y,edit));
}

function anyPolygon(x, y, polygons) {
  return polygons.some(polygon => inside(x, y, polygon));
}

function makeGrid(bounds, cell, radius, zOrigin) {
  const x0 = bounds[0] - radius, y0 = bounds[1] - radius;
  const width = Math.floor((bounds[2] + radius - x0) / cell) + 1;
  const height = Math.floor((bounds[3] + radius - y0) / cell) + 1;
  const size = width * height;
  if (size > 12_000_000) throw new Error('Ground grid exceeds 12 million cells. Choose a smaller extent or a larger cell.');
  const low = new Float32Array(size).fill(Infinity);
  const high = new Float32Array(size).fill(-Infinity);
  const nearest = new Int32Array(size);
  const offsets = [];
  const cells = Math.ceil(radius / cell);
  for (let v = -cells; v <= cells; v++) {
    for (let u = -cells; u <= cells; u++) {
      const distance = Math.hypot(u, v) * cell;
      if (distance <= radius + 1e-8) offsets.push({u, v, distance});
    }
  }
  offsets.sort((a, b) => a.distance - b.distance);
  const index = (x, y) => {
    const col = Math.floor((x-x0)/cell), row = Math.floor((y-y0)/cell);
    return col >= 0 && col < width && row >= 0 && row < height ? row*width+col : -1;
  };
  let referencePoints = 0, stableCells = 0;
  const valid = i => low[i] !== Infinity && high[i]-low[i] <= .35001;
  return {
    add(x, y, z) {
      const i = index(x, y);
      if (i < 0) return;
      const local = z-zOrigin;
      low[i] = Math.min(low[i],local);
      high[i] = Math.max(high[i],local);
      referencePoints++;
    },
    finish() {
      stableCells = low.reduce((n, _, i) => n + Number(valid(i)), 0);
      if (!stableCells) throw new Error('No stable Ground reference cells overlap the classification extent.');
      return {referencePoints, stableCells};
    },
    lookup(x, y) {
      const i = index(x, y);
      if (i < 0) return -1;
      if (nearest[i]) return nearest[i]-2;
      const row = Math.floor(i/width), col = i-row*width;
      for (const {u, v} of offsets) {
        const a = col + u, b = row + v;
        if (a < 0 || a >= width || b < 0 || b >= height) continue;
        const j = b*width+a;
        if (valid(j)) {
          nearest[i] = j+2;
          return j;
        }
      }
      nearest[i] = 1;
      return -1;
    },
    elevation(i) {
      return zOrigin + (low[i]+high[i])/2;
    },
    distance(i, x, y) {
      const row = Math.floor(i/width), col = i-row*width;
      return Math.hypot(x-(x0+(col+.5)*cell), y-(y0+(row+.5)*cell));
    },
  };
}

async function* batches(las, signal) {
  for (let first = 0; first < las.count; first += BATCH) {
    signal?.throwIfAborted();
    const begin = las.start + first * las.stride;
    const data = await las.file.slice(begin, Math.min(begin + BATCH * las.stride, las.end)).arrayBuffer();
    yield {data, view: new DataView(data), first};
  }
}

function xyz(view, start, axis, las) {
  return view.getInt32(start + axis * 4, true) * las.scales[axis] + las.offsets[axis];
}

function pointClass(view, start, las) {
  return view.getUint8(start + las.classOffset) & las.classMask;
}

function withheld(view, start, las) {
  return las.format < 6 ? view.getUint8(start+15) & 128 : view.getUint8(start+15) & 4;
}

async function writtenHeader(las, needsRoadCode) {
  if (las.minor === 4 || !needsRoadCode) return las.file.slice(0, las.start);
  if (las.format >= 4 || (las.minor === 3 && las.header.getBigUint64(227, true))) {
    throw new Error('For Road Surface classification, convert waveform LAS to LAS 1.4 first.');
  }
  const grow = 375 - las.headerSize;
  if (grow < 0 || las.start + grow > 0xffffffff) throw new Error('Cannot upgrade this LAS header to 1.4.');
  const fixed = new Uint8Array(375);
  fixed.set(new Uint8Array(await las.file.slice(0, las.headerSize).arrayBuffer()));
  const view = new DataView(fixed.buffer);
  view.setUint8(25, 4);
  view.setUint16(94, 375, true);
  view.setUint32(96, las.start + grow, true);
  view.setBigUint64(247, BigInt(las.count), true);
  for (let i = 0; i < 5; i++) view.setBigUint64(255+i*8, BigInt(view.getUint32(111+i*4,true)),true);
  return new Blob([fixed, las.file.slice(las.headerSize, las.start)]);
}

async function subsetHeader(header,count,returns,min,max){
  const view=new DataView(await header.slice(0,375).arrayBuffer());
  const headerSize=view.getUint16(94,true);
  const fixed=new DataView(await header.slice(0,headerSize).arrayBuffer());
  const format=view.getUint8(104);
  const legacy=format<6&&count<=0xffffffff;
  fixed.setUint32(107,legacy?count:0,true);
  for(let i=0;i<5;i++)fixed.setUint32(111+4*i,legacy?returns[i+1]:0,true);
  if(view.getUint8(25)>=4){
    fixed.setBigUint64(247,BigInt(count),true);
    for(let i=0;i<15;i++)fixed.setBigUint64(255+8*i,BigInt(returns[i+1]),true);
  }
  for(let axis=0;axis<3;axis++){
    fixed.setFloat64(179+axis*16,max[axis],true);
    fixed.setFloat64(187+axis*16,min[axis],true);
  }
  return new Blob([fixed.buffer,header.slice(headerSize)]);
}

function assertCompactLasSupported(target) {
  if ([4,5,9,10].includes(target.format) ||
      (target.minor>=3&&target.header.getBigUint64(227,true)) ||
      (target.minor===4&&(target.header.getBigUint64(235,true)||target.header.getUint32(243,true)))) {
    throw new Error('LAS with waveform data or extended metadata cannot be exported as a subset.');
  }
}

function createSubsetStats() {
  return {count:0,returns:new Float64Array(16),min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
}

function keepPoint(stats, view, i, target, x, y, z) {
  stats.returns[view.getUint8(i+14)&(target.format<6?7:15)]++;
  stats.min[0]=Math.min(stats.min[0],x);
  stats.min[1]=Math.min(stats.min[1],y);
  stats.min[2]=Math.min(stats.min[2],z);
  stats.max[0]=Math.max(stats.max[0],x);
  stats.max[1]=Math.max(stats.max[1],y);
  stats.max[2]=Math.max(stats.max[2],z);
  stats.count++;
}

export async function exportEditedLas({source,pointEdits=[],exportCodes}, {write,patchHeader,progress=()=>{},signal}) {
  const edits=preparePointEdits(pointEdits);
  const target=await readLas(source);
  assertCompactLasSupported(target);
  const classes=exportCodes?new Set(exportCodes):null;
  const tagOffset=classes?(await extraDimensions(target)).tagOffset:undefined;
  const header=target.file.slice(0,target.start);
  const kept=createSubsetStats();
  await write(header);
  for await (const {data,view,first} of batches(target,signal)) {
    const bytes=new Uint8Array(data);
    let output=0;
    for (let i=0;i<bytes.length;i+=target.stride) {
      if(classes){
        const code=tagOffset!==undefined&&view.getUint8(i+tagOffset)===1
          ? POSSIBLE_STOCKPILE
          : pointClass(view,i,target);
        if(!classes.has(code))continue;
      }
      const x=xyz(view,i,0,target),y=xyz(view,i,1,target),z=xyz(view,i,2,target);
      if (isPointDeleted(edits,x,y,z)) continue;
      keepPoint(kept,view,i,target,x,y,z);
      bytes.copyWithin(output,i,i+target.stride);
      output+=target.stride;
    }
    if(output)await write(bytes.subarray(0,output));
    progress({phase:'target',done:Math.min(target.count,first+BATCH),total:target.count});
  }
  if(!kept.count)throw new Error(classes?'No points match the selected classes.':'No points remain to export.');
  signal?.throwIfAborted();
  await patchHeader(await subsetHeader(header,kept.count,kept.returns,kept.min,kept.max));
  return {exportedCount:kept.count,total:target.count};
}

function isMetricProjected(las) {
  return (!las.model || las.model===1 || las.model===32767) &&
    [las.units,las.verticalUnits].every(unit=>!unit||unit===9001||unit===32767);
}

export async function scanLasClasses(source,codes,visit,{progress=()=>{},signal}={}) {
  progress({phase:'headers'});
  const las=await readLas(source);
  if(!isMetricProjected(las))throw new Error('LandXML requires a projected LAS with metre units.');
  const {tagOffset}=await extraDimensions(las);
  for await (const {view,first} of batches(las,signal)) {
    for(let i=0;i<view.byteLength;i+=las.stride){
      if(withheld(view,i,las))continue;
      const code=tagOffset!==undefined&&view.getUint8(i+tagOffset)===1
        ? POSSIBLE_STOCKPILE
        : pointClass(view,i,las);
      if(codes.has(code))visit(xyz(view,i,0,las),xyz(view,i,1,las),xyz(view,i,2,las));
    }
    progress({phase:'target',done:Math.min(las.count,first+BATCH),total:las.count});
  }
  return {epsg:las.epsg};
}

export async function classifyLas({source, reference, groundOnly, masks = {}, settings = {}, previewLimit = 120_000, exportCodes, pointEdits = []},
  {write, patchHeader, progress = () => {}, signal, visitClassPoint}) {
  const {cell = .25, tolerance = .12, radius = 3} = settings;
  if (![.25, .5, 1].includes(cell) || !Number.isFinite(tolerance) || tolerance < .01 || tolerance > .5 ||
      !Number.isFinite(radius) || radius < Math.max(1, cell) || radius > 5) {
    throw new Error('Invalid ground cell size, tolerance or search radius.');
  }
  progress({phase: 'headers'});
  const automatic=!reference;
  const [target, ground] = await Promise.all([readLas(source), reference?readLas(reference):null]);
  const subset=exportCodes?new Set(exportCodes):null;
  const edits=preparePointEdits(pointEdits);
  const compact=Boolean(subset||edits.length);
  if (compact) {
    if ((subset&&!subset.size)||!patchHeader) throw new Error('Cannot write the selected LAS subset.');
    assertCompactLasSupported(target);
  }
  if (target.epsg && ground?.epsg && target.epsg !== ground.epsg) {
    throw new Error(`LAS coordinate systems differ (EPSG:${target.epsg} and EPSG:${ground.epsg}).`);
  }
  if (![target,ground].filter(Boolean).every(isMetricProjected)) {
    throw new Error('Classification requires LAS files in a projected coordinate system measured in metres.');
  }
  const extent = (masks.extent || []).map(preparedPolygon);
  const road = (masks.road || []).map(preparedPolygon);
  const vegetation = (masks.vegetation || []).map(preparedPolygon);
  const building = (masks.building || []).map(preparedPolygon);
  for (const polygon of [...extent,...road,...vegetation,...building]) {
    if (!overlaps(polygon.bounds, target.bounds)) throw new Error('A selected mask lies outside the LAS extent. Check the DXF coordinates.');
  }
  if ((vegetation.length || building.length) && target.rgb === undefined) {
    throw new Error('Vegetation and building masks require a LAS point format with RGB.');
  }
  const bounds = target.bounds.slice();
  if (extent.length) {
    const extentBounds = [...extent[0].bounds];
    for (const {bounds: b} of extent) {
      extentBounds[0] = Math.min(extentBounds[0],b[0]);
      extentBounds[1] = Math.min(extentBounds[1],b[1]);
      extentBounds[2] = Math.max(extentBounds[2],b[2]);
      extentBounds[3] = Math.max(extentBounds[3],b[3]);
    }
    bounds[0] = Math.max(bounds[0],extentBounds[0]);
    bounds[1] = Math.max(bounds[1],extentBounds[1]);
    bounds[2] = Math.min(bounds[2],extentBounds[2]);
    bounds[3] = Math.min(bounds[3],extentBounds[3]);
  }
  if (ground && !overlaps(ground.bounds, bounds)) throw new Error('Ground and target LAS bounds do not overlap.');
  const anchor = [bounds[0], bounds[1], target.offsets[2]];
  const grid = automatic ? autoTerrain(bounds,anchor[2]) : makeGrid(bounds,cell,radius,anchor[2]);
  const terrainSource=ground||target;
  for await (const {view, first} of batches(terrainSource, signal)) {
    for (let i=0;i<view.byteLength;i+=terrainSource.stride) {
      if(withheld(view,i,terrainSource))continue;
      const code=pointClass(view,i,terrainSource);
      if(automatic ? code===7||code===18 : !groundOnly&&code!==2)continue;
      const x=xyz(view,i,0,terrainSource),y=xyz(view,i,1,terrainSource),z=xyz(view,i,2,terrainSource);
      if(automatic)grid.add(x,y,z,...rgbAt(view,i,terrainSource));
      else grid.add(x,y,z);
    }
    progress({phase:automatic?'estimate':'ground',done:Math.min(terrainSource.count,first+BATCH),total:terrainSource.count});
  }
  if(automatic)progress({phase:'terrain'});
  const referenceStats=grid.finish();
  const out=visitClassPoint ? {} :
    automatic ? await automaticHeader(target,referenceStats.hasPiles) : {header:await writtenHeader(target,road.length>0)};
  if(subset?.has(POSSIBLE_STOCKPILE)&&out.tag===undefined){
    throw new Error('This LAS format cannot store a possible-stockpile tag.');
  }
  if(!visitClassPoint)await write(out.header);
  const exported=createSubsetStats();
  const counts=new Uint32Array(POSSIBLE_STOCKPILE+1);
  const sampleSize = Math.min(target.count, Math.max(1, Math.min(500_000,previewLimit)));
  const positions = new Float32Array(sampleSize*3), classes = new Uint16Array(sampleSize);
  let samples=0, inScope=0, changed=0, covered=0;
  let random = 0x6d2b79f5;
  for await (const {view, data, first} of batches(target, signal)) {
    const bytes = new Uint8Array(data);
    const stride = target.stride+Number(Boolean(out.expanded));
    let selectedBytes=0;
    const expanded=out.expanded ? new Uint8Array(data.byteLength/target.stride*stride) : bytes;
    for (let i=0,o=0;i<data.byteLength;i+=target.stride,o+=stride) {
      if(out.expanded)expanded.set(bytes.subarray(i,i+target.stride),o);
      const x=xyz(view,i,0,target),y=xyz(view,i,1,target);
      const z=xyz(view,i,2,target);
      if(!within(x,y,bounds)||(extent.length&&!anyPolygon(x,y,extent))) {
        if (compact && !subset && !isPointDeleted(edits,x,y,z)) {
          keepPoint(exported,view,i,target,x,y,z);
          expanded.copyWithin(selectedBytes,o,o+stride);
          selectedBytes+=stride;
        }
        continue;
      }
      const sourceCode=pointClass(view,i,target);
      let code=sourceCode;
      const editable=!withheld(view,i,target)&&sourceCode<=2;
      if(automatic){
        covered++;
        if(editable)code=grid.classify(x,y,z,...rgbAt(view,i,target),Math.max(.32,tolerance));
        if(code===64&&editable)code=POSSIBLE_STOCKPILE;
      }else{
        const ref=grid.lookup(x,y);
        const distance=ref<0?Infinity:grid.distance(ref,x,y);
        if(distance<=radius)covered++;
        if(editable){
          if(sourceCode===0)code=1;
          if(distance<=radius){
            const dh=z-grid.elevation(ref);
            if(distance<=Math.max(.35,cell*Math.SQRT1_2)&&Math.abs(dh)<=tolerance){
              code=anyPolygon(x,y,road)?11:2;
            }else if(sourceCode<2&&dh>=.35&&dh<18&&target.rgb!==undefined){
              const [r,g,b]=rgbAt(view,i,target);
              if(dh>=1.5&&dh<=12&&b>0&&b>=r*1.12&&b>=g*1.04&&anyPolygon(x,y,building))code=6;
              else if(g>0&&g>=r*1.025&&g>=b*1.08&&anyPolygon(x,y,vegetation))code=dh<.75?3:dh<2?4:5;
            }
          }
        }
      }
      if(visitClassPoint){
        if(!withheld(view,i,target))visitClassPoint(x,y,z,code);
        continue;
      }
      if(out.tag!==undefined&&editable)expanded[o+out.tag]=Number(code===POSSIBLE_STOCKPILE);
      const lasCode=code===POSSIBLE_STOCKPILE?1:code;
      if(lasCode!==sourceCode){
        const offset=o+target.classOffset;
        expanded[offset]=(expanded[offset]&~target.classMask)|lasCode;
      }
      if(code!==sourceCode)changed++;
      if(compact&&(!subset||subset.has(code))&&!isPointDeleted(edits,x,y,z)){
        keepPoint(exported,view,i,target,x,y,z);
        expanded.copyWithin(selectedBytes,o,o+stride);
        selectedBytes+=stride;
      }
      counts[code]++;
      inScope++;
      let sample;
      if (samples < sampleSize) {
        sample = samples++;
      } else {
        // Reservoir sampling stays representative even when the extent clips most source points.
        random ^= random << 13;
        random ^= random >>> 17;
        random ^= random << 5;
        sample = Math.floor((random >>> 0) / 0x100000000 * inScope);
      }
      if (sample < sampleSize) {
        positions[3*sample] = x-anchor[0];
        positions[3*sample+1] = y-anchor[1];
        positions[3*sample+2] = z-anchor[2];
        classes[sample] = code;
      }
    }
    if(!visitClassPoint&&(!compact||selectedBytes))await write(compact?expanded.subarray(0,selectedBytes):expanded);
    progress({phase:'target', done: Math.min(target.count,first+BATCH), total: target.count});
  }
  if(compact){
    if(!exported.count)throw new Error(subset?'No points match the selected classes.':'No points remain to export.');
    await patchHeader(await subsetHeader(out.header,exported.count,exported.returns,exported.min,exported.max));
  }
  if(visitClassPoint)return {epsg:target.epsg};
  if (!inScope || !covered) throw new Error('No target points have Ground support within the selected extent.');
  if (!compact&&target.file.size>target.end)await write(target.file.slice(target.end));
  signal?.throwIfAborted();
  return {counts:[...counts],exportedCount:compact?exported.count:target.count,inScope, total:target.count, changed, covered, ...referenceStats, automatic, stockpileInExport:out.tag!==undefined, anchor, skip:Math.max(1, Math.ceil(inScope/samples)),
    positions:positions.slice(0,3*samples), classes:classes.slice(0,samples)};
}

export async function sampleUncompressedLas(file, skip) {
  const las = await readLas(file);
  const count = Math.ceil(las.count / skip);
  const positions = new Float32Array(3 * count);
  const classes = new Uint16Array(count);
  const {tagOffset}=await extraDimensions(las);
  const rgb = las.rgb === undefined ? null : new Uint16Array(3 * count);
  const anchor = [las.bounds[0],las.bounds[1],las.offsets[2]];
  let sample = 0;
  for await (const {view,first} of batches(las)) {
    const firstSample = (skip - first % skip) % skip;
    for (let i = firstSample * las.stride; i < view.byteLength; i += skip * las.stride) {
      for (let axis = 0; axis < 3; axis++) positions[3*sample+axis] = xyz(view,i,axis,las)-anchor[axis];
      classes[sample] = tagOffset!==undefined&&view.getUint8(i+tagOffset)===1?POSSIBLE_STOCKPILE:pointClass(view,i,las);
      if (rgb) for (let channel = 0; channel < 3; channel++) {
        rgb[3*sample+channel] = view.getUint16(i+las.rgb+2*channel,true);
      }
      sample++;
    }
  }
  let rgb8 = null;
  if (rgb) {
    const fullRange = rgb.some(value => value > 255);
    rgb8 = Uint8Array.from(rgb,value => fullRange ? value >>> 8 : value);
  }
  return {positions,classes,rgb:rgb8,anchor,possibleStockpile:classes.includes(POSSIBLE_STOCKPILE)};
}
