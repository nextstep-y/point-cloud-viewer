import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rasterTransform,projectedImageMapping} from '../src/ortho-geotiff.js';

test('maps the full image footprint with a nonzero tiepoint and pixel scale',()=>{
  const xy=rasterTransform({tiepoint:[5,10,0,455000,1678000,0],scale:[.05,.05,0]});
  assert.deepEqual(xy(5,10),[455000,1678000]);
  assert.deepEqual(xy(0,0),[454999.75,1678000.5]);
  assert.deepEqual(xy(25,30),[455001,1677999]);
});

test('keeps the half-pixel shift and rotation of PixelIsPoint GeoTIFFs',()=>{
  const xy=rasterTransform({matrix:[0,2,0,100,-2,0,0,200,0,0,1,0,0,0,0,1],pixelIsPoint:true});
  assert.deepEqual(xy(0,0),[99,201]);
  assert.deepEqual(xy(3,4),[107,195]);
  assert.throws(()=>rasterTransform({tiepoint:[0,0,0,0,0,0],scale:[0,1]}),/missing/);
});

test('uses base-image dimensions for georeferencing regardless of display resolution',()=>{
  const tags={ModelTiepoint:[0,0,0,454000,1670000,0],ModelPixelScale:[.5,.5,0]};
  const image={getGeoKeys:()=>({ProjectedCSTypeGeoKey:3123}),getFileDirectory:()=>({getValue:k=>tags[k]}),
    getWidth:()=>2000,getHeight:()=>4000};
  const mapping=projectedImageMapping(image,{epsg:3123});
  assert.deepEqual(mapping.xy(0,0),[454000,1670000]);
  assert.deepEqual(mapping.xy(1,1),[455000,1668000]);
});
