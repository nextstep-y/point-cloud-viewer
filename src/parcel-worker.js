import {readParcels,makeDataset,prepareDataset} from './parcel-data.js';

self.onmessage=async ({data:file})=>{
  try{
    const dataset=/\.pnrgis$/i.test(file.name) ? JSON.parse(await file.text())
      : makeDataset(await readParcels(file,percent=>self.postMessage({percent})));
    self.postMessage({dataset,...prepareDataset(dataset)});
  }catch(error){self.postMessage({error:error.message});}
};
