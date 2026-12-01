import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyLas } from '../src/classification.js';

function las(points, {minor=2, format=2, epsg=3123}={}) {
  const headerSize = minor === 4 ? 375 : 227;
  const start = headerSize + 54 + 24;
  const stride = format === 7 ? 39 : 29;
  const rgb = format === 7 ? 30 : 20;
  const header = new ArrayBuffer(start+stride*points.length+8);
  const view = new DataView(header), bytes = new Uint8Array(header);
  bytes.set(new TextEncoder().encode('LASF'));
  view.setUint8(24,1);
  view.setUint8(25,minor);
  view.setUint16(94,headerSize,true);
  view.setUint32(96,start,true);
  view.setUint32(100,1,true);
  view.setUint8(104,format);
  view.setUint16(105,stride,true);
  if (minor === 4) {
    view.setBigUint64(247,BigInt(points.length),true);
    view.setBigUint64(255,BigInt(points.length),true);
  } else {
    view.setUint32(107,points.length,true);
    view.setUint32(111,points.length,true);
  }
  [454000,1670000,100].forEach((value,i) => {
    view.setFloat64(131+8*i,.01,true);
    view.setFloat64(155+8*i,value,true);
    view.setFloat64(179+16*i,value+Math.max(...points.map(point=>point[i])),true);
    view.setFloat64(187+16*i,value+Math.min(...points.map(point=>point[i])),true);
  });
  bytes.set(new TextEncoder().encode('LASF_Projection'),headerSize+2);
  view.setUint16(headerSize+18,34735,true);
  view.setUint16(headerSize+20,24,true);
  [1,1,0,2,3072,0,1,epsg,3076,0,1,9001]
    .forEach((n,i) => view.setUint16(headerSize+54+2*i,n,true));
  points.forEach(([x,y,z,code,r=75,g=75,b=75,flags=0],n) => {
    const pos = start+n*stride;
    [x,y,z].forEach((v,i) => view.setInt32(pos+4*i,Math.round(v*100),true));
    view.setUint8(pos+14,format === 2 ? 9 : 17);
    view.setUint8(pos+15,format === 2 ? code|flags : flags);
    if (format === 7) view.setUint8(pos+16,code);
    [r,g,b].forEach((v,i) => view.setUint16(pos+rgb+2*i,v,true));
    bytes.fill(0xab,pos+stride-3,pos+stride);
  });
  bytes.fill(0x5a,start+stride*points.length);
  return new Blob([header]);
}

const box = (a,b,c,d) => [[a,b],[c,b],[c,d],[a,d]].map(([x,y]) => [454000+x,1670000+y]);
const reference = las([[0,0,0,2],[1,1,0,2],[2,2,0,2],[3,3,0,2],[4,4,0,2],[5,5,0,2]]);
const targetPoints = [
  [0,0,0,0],[1,1,0,2],[2,2,.55,0,40,130,40],[2,2,1.1,0,40,130,40],[2,2,3,0,40,130,40],
  [3,3,3,0,40,50,145],[4,4,3,0],[5,5,0,7],[5,5,0,0,75,75,75,128],[6,6,4,0],[15,15,3,0],
];
const masks = {
  extent:[box(0,0,6,6)], road:[box(.9,.9,1.1,1.1)],
  vegetation:[box(1.9,1.9,2.1,2.1)], building:[box(2.9,2.9,3.1,3.1)],
};

async function run(source, referenceFile=reference, options={}) {
  const buffers = [];
  const result = await classifyLas({source,reference:referenceFile,masks,previewLimit:3,...options}, {
    write: data => buffers.push(data),
    patchHeader: header => { buffers[0]=header; },
  });
  return [result, new Uint8Array(await new Blob(buffers).arrayBuffer())];
}

test('classifies selected LAS points and preserves XYZ, flags, extra bytes, metadata and outside scope', async () => {
  const source = las(targetPoints);
  const [result, output] = await run(source);
  const before = new Uint8Array(await source.arrayBuffer());
  const header = new DataView(output.buffer);
  assert.equal(output[25],4);
  assert.equal(header.getBigUint64(247,true),BigInt(targetPoints.length));
  assert.equal(header.getBigUint64(255,true),BigInt(targetPoints.length));
  const start = header.getUint32(96,true);
  assert.deepEqual(output.subarray(375,start),before.subarray(227,305));
  const codes = [2,11,3,4,5,6,1,7,128,1,0];
  codes.forEach((code,i) => {
    const original = before.slice(305+i*29,305+(i+1)*29);
    original[15] = code;
    assert.deepEqual(output.subarray(start+i*29,start+(i+1)*29),original);
  });
  assert.deepEqual(output.slice(-8), before.slice(-8));
  assert.equal(result.inScope,10);
  assert.equal(result.classes.length,3);
  assert.equal(result.counts[7],1);
  assert.equal(result.counts[11],1);
});

test('preserves LAS 1.4 extended classes and independent classification flags', async () => {
  const points = targetPoints.map(point => [...point]);
  points[7][3] = 131;
  points[8][7] = 4;
  const source = las(points,{minor:4,format:7});
  const [result, output] = await run(source);
  const before = new Uint8Array(await source.arrayBuffer());
  assert.deepEqual(output.subarray(0,453),before.subarray(0,453));
  assert.equal(output[453 + 39*8 + 15],4);
  assert.equal(output[453 + 39*8 + 16],0);
  assert.equal(result.counts[131],1);
  assert.equal(result.counts[11],1);
});

test('rejects mismatched CRS, empty Ground support and compressed LAZ', async () => {
  const source = las(targetPoints);
  await assert.rejects(run(source,las([[0,0,0,2]],{epsg:32651})),/coordinate systems differ/);
  await assert.rejects(run(source,las([[0,0,0,0]])),/No stable Ground/);
  const compressed = new Uint8Array(await source.arrayBuffer());
  compressed[104] |= 128;
  await assert.rejects(run(new Blob([compressed])),/compressed LAZ/);
});

test('uses one unclassified LAS to estimate terrain and preserve ambiguous elevated observations', async () => {
  const points=[];
  for(let y=0;y<25;y++)for(let x=0;x<25;x++)points.push([x,y,x*.025,0,100,95,85]);
  const base=points.length;
  points.push([10,10,2,0,30,150,40],[10,10,3.5,0,30,150,40],[11,11,4,0,100,100,100]);
  points.push([12,12,8,7],[12,12,8,0,75,75,75,128]);
  const source=las(points);
  const [result,output]=await run(source,null,{masks:{}});
  const start=new DataView(output.buffer).getUint32(96,true);
  assert.equal(result.inScope,points.length);
  assert.equal(result.automatic,true);
  assert.equal(result.counts[2],base);
  assert.equal(result.counts[4],1);
  assert.equal(result.counts[5],1);
  assert.equal(result.counts[1],1);
  assert.equal(result.counts[7],1);
  assert.equal(output[start+(points.length-1)*29+15],128);
});

test('round trips possible stockpiles in LAS Extra Bytes while preserving existing point records', async () => {
  const points=[];
  for(let y=0;y<31;y++)for(let x=0;x<31;x++){
    const pile=Math.max(0,3.3-Math.hypot(x-15,y-15)*.55);
    points.push([x,y,pile,0,145,122,95]);
  }
  const source=las(points);
  const [result,output]=await run(source,null,{masks:{}});
  const header=new DataView(output.buffer);
  const {sampleUncompressedLas,POSSIBLE_STOCKPILE}=await import('../src/classification.js');
  const returned=await sampleUncompressedLas(new Blob([output]),1);
  const original=new Uint8Array(await source.arrayBuffer());
  const start=header.getUint32(96,true);
  assert.equal(header.getUint8(25),4);
  assert.equal(header.getUint16(105,true),30);
  assert.equal(result.stockpileInExport,true);
  assert.ok(result.counts[POSSIBLE_STOCKPILE]>0);
  assert.equal(returned.classes.filter(code=>code===POSSIBLE_STOCKPILE).length,result.counts[POSSIBLE_STOCKPILE]);
  const centre=start+(15*31+15)*30;
  const oldCentre=305+(15*31+15)*29;
  assert.deepEqual(output.subarray(centre,centre+15),original.subarray(oldCentre,oldCentre+15));
  assert.deepEqual(output.subarray(centre+16,centre+29),original.subarray(oldCentre+16,oldCentre+29));
  assert.equal(output[centre+15],1);
  assert.equal(output[centre+29],1);
});

test('detects two flat roof levels on a large building without underlying Ground points', async () => {
  const points=[];
  for(let y=0;y<82;y++)for(let x=0;x<88;x++){
    const roof=x>=16&&x<72&&y>=15&&y<67;
    const gap=x>=13&&x<75&&y>=12&&y<70;
    if(gap&&!roof)continue;
    const upper=x>=34&&x<55&&y>=27&&y<53;
    const z=roof?(upper?14:10):.014*x+.009*y;
    points.push([x,y,z,roof?2:0,110,110,110]);
  }
  const [result,output]=await run(las(points),null,{masks:{}});
  const start=new DataView(output.buffer).getUint32(96,true);
  points.forEach(([x,y],i)=>{
    const roof=x>=16&&x<72&&y>=15&&y<67;
    assert.equal(output[start+i*29+15],roof?6:2,`x=${x}, y=${y}`);
  });
  assert.equal(result.counts[6],56*52);
});

test('keeps a flat terrace connected to a gradual slope in Ground', async () => {
  const points=[];
  for(let y=0;y<90;y++)for(let x=0;x<96;x++){
    const distance=Math.max(0,22-x,x-71,23-y,y-64);
    points.push([x,y,Math.max(0,5-.16*distance),0,120,110,90]);
  }
  const [result,output]=await run(las(points),null,{masks:{}});
  const start=new DataView(output.buffer).getUint32(96,true);
  assert.equal(result.counts[6],0);
  assert.equal(output[start+(42*96+49)*29+15],2);
});

test('retains lower roof decks when equipment breaks the upper surface into fragments', async () => {
  const points=[], roofPoints=[];
  for(let y=0;y<82;y++)for(let x=0;x<54;x++){
    const inBand=y>=10&&y<70;
    const onDeck=x>=6&&x<24&&inBand;
    if(x<6&&inBand)continue;
    if(onDeck){
      roofPoints.push(points.length);
      points.push([x,y,7,2,104,103,102]);
      if((x+y)%4!==0)points.push([x,y,8.2+((x*5+y*3)%9)*.3,0,104,103,102]);
    }else points.push([x,y,.012*x,0,120,112,95]);
  }
  const [,output]=await run(las(points),null,{masks:{}});
  const view=new DataView(output.buffer),start=view.getUint32(96,true),stride=view.getUint16(105,true);
  for(const i of roofPoints)assert.equal(output[start+i*stride+15]&31,6,`missed deck return ${i}`);
});

test('recovers a short stepped roof edge from nearby roof levels and a measured exterior drop', async () => {
  const {findFlatRoofs}=await import('../src/flat-roofs.js');
  const width=76,height=64,cell=1;
  const low=new Float32Array(width*height);
  const index=(x,y)=>y*width+x;
  for(let y=11;y<51;y++)for(let x=12;x<56;x++)low[index(x,y)]=10;
  for(let y=24;y<31;y++)for(let x=56;x<58;x++)low[index(x,y)]=8.65;
  low[index(67,29)]=8.65;
  const {lower,edges}=findFlatRoofs({low,high:low.slice(),color:new Uint8Array(low.length),width,height,cell});
  assert.equal(lower[index(54,27)],10);
  assert.ok(Math.abs(edges[index(57,27)]-8.65)<.001);
  assert.ok(Number.isNaN(edges[index(58,27)]));
  assert.ok(Number.isNaN(edges[index(67,29)]));
});

test('exports selected classes with exact LAS bounds, return counts and no other points',async()=>{
  const [result,output]=await run(las(targetPoints),reference,{exportCodes:[2,6]});
  const view=new DataView(output.buffer),start=view.getUint32(96,true),stride=view.getUint16(105,true);
  assert.equal(result.exportedCount,2);
  assert.equal(view.getUint32(107,true),2);
  assert.equal(view.getBigUint64(247,true),2n);
  assert.equal(view.getBigUint64(255,true),2n);
  assert.equal(view.getFloat64(179,true),454003);
  assert.equal(view.getFloat64(187,true),454000);
  assert.equal(view.getFloat64(211,true),103);
  assert.equal(view.getFloat64(219,true),100);
  assert.equal(output.length,start+stride*2);
  assert.equal(output[start+15],2);
  assert.equal(output[start+stride+15],6);
  await assert.rejects(run(las(targetPoints),reference,{exportCodes:[18]}),/No points match/);
});
