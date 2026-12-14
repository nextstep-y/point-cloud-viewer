import test from 'node:test';
import assert from 'node:assert/strict';
import {readParcels,prepareDataset,makeDataset,contains,analyze,matchPlots} from '../src/parcel-data.js';

test('ITEM needs an unambiguous interior point in one closed shape',()=>{
  const line={handle:'A',closed:true,points:[[0,0],[10,0],[10,10],[0,10]]};
  const item={id:'60001',handle:'B',xy:[5,5]};
  assert.equal(matchPlots([item],[line])[0].shape.area,100);
  assert.equal(matchPlots([item,item],[line])[0].shape,null);
  assert.equal(matchPlots([item],[line,line])[0].shape,null);
  assert.equal(matchPlots([item],[{...line,closed:false}])[0].shape,null);
  assert.equal(matchPlots([{...item,xy:[0,5]}],[line])[0].shape,null);
});

const lot = (id,label)=>[0,'TEXT',5,id,8,'$LOTNO',10,450010,20,1650005,1,label,
  1001,'LOT-DATA',1000,'Lot A',1000,'',1000,'Example,City,Region,Island',
  1001,'SURVEY',1000,'001',1000,'DEFAULT',1040,200,1000,'Lot A',
  1010,450000,1020,1650000,1010,450020,1020,1650000,
  1010,450020,1020,1650010,1010,450000,1020,1650010];

test('parcel import retains distinct DXF records, XY and flags without guessing labels',async()=>{
  const dxf=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,6,0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',0,'LWPOLYLINE',5,'CA',8,'-CLSD LOTS',70,0,10,10,20,20,10,30,20,40,
    ...lot('A1','LOT A'),...lot('A2','B'),0,'ENDSEC',0,'SECTION',2,'OBJECTS',
    0,'DICTIONARY',1001,'ADE_PROJECTION',1000,'PRS92/03.Philippines-3',0,'ENDSEC',0,'EOF'];
  const data=makeDataset(await readParcels(new Blob([dxf.join('\r\n')])));
  const {parcels:[a,b],outlines}=prepareDataset(JSON.parse(JSON.stringify(data)));
  assert.equal(a.area,200);assert.equal(a.perimeter,60);assert.equal(a.handle,'A1');
  assert.deepEqual(a.issues,['duplicate']);assert.deepEqual(b.issues,['label','duplicate']);
  assert.equal(outlines[0].closed,false);assert.equal(outlines.length,1);
  assert.equal(contains(a.ring,450010,1650005),true);
  assert.equal(contains(a.ring,450030,1650005),false);
  assert.throws(()=>prepareDataset({...data,units:1}));
  const pier={id:'P-1L',station:500,xy:[450010,1650005]};
  const rail={piers:[pier,{...pier,id:'P-1R'}],prow:outlines,pnr:outlines};
  assert.deepEqual(prepareDataset({...data,rail}).parcels,[a,b]);
  for(const invalid of [{piers:[pier,pier]},{piers:[{...pier,xy:[0,null]}]},
    {pnr:[{points:[[0,0]]}]},{prow:[{points:[[0,0],[NaN,1]]}]}]){
    assert.throws(()=>prepareDataset({...data,rail:{...rail,...invalid}}),/Invalid (pier|ROW)/);
  }
  await assert.rejects(readParcels(new Blob([dxf.slice(0,-2).join('\n')])),/EOF/);
});

test('self intersections are flagged and closed rings retain area',()=>{
  assert.equal(analyze([[0,0],[3,3],[0,3],[2,0]]).invalid,true);
  const shape=analyze([[0,0],[0,5],[2,5],[2,0],[0,0]]);
  assert.equal(shape.invalid,false);assert.equal(shape.area,10);
});
