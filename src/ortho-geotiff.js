const colorPhotometrics=new Set([2,3,5,6,8]);

export async function openGeoTiff(file){
  const {fromBlob}=await import('geotiff');
  const tiff=await fromBlob(file);
  return {tiff,base:await tiff.getImage()};
}

export function isColorImage(image){
  return colorPhotometrics.has(image.getFileDirectory().getValue('PhotometricInterpretation'));
}

export function rasterTransform({matrix,tiepoint,scale,pixelIsPoint}){
  const offset=pixelIsPoint?-.5:0;
  let affine;
  if(matrix?.length===16){
    if(matrix[12]||matrix[13]||matrix[14]||matrix[15]!==1){
      throw new Error('The GeoTIFF uses a non-affine transformation.');
    }
    affine=[matrix[0],matrix[1],matrix[3],matrix[4],matrix[5],matrix[7]];
  }else if(tiepoint?.length>=6&&scale?.[0]>0&&scale?.[1]>0){
    const [i,j,,x,y]=tiepoint;
    affine=[scale[0],0,x-i*scale[0],0,-scale[1],y+j*scale[1]];
  }else throw new Error('GeoTIFF coordinate transform is missing.');
  const [a,b,c,d,e,f]=affine;
  if(!affine.every(Number.isFinite)||Math.abs(a*e-b*d)<1e-20){
    throw new Error('Invalid GeoTIFF coordinate transform.');
  }
  return (column,row)=>[a*(column+offset)+b*(row+offset)+c,d*(column+offset)+e*(row+offset)+f];
}

export function projectedImageMapping(image,project,proj4){
  const keys=image.getGeoKeys(),dir=image.getFileDirectory();
  const epsg=Number(keys.ProjectedCSTypeGeoKey||keys.GeographicTypeGeoKey);
  if(!Number.isInteger(epsg)||epsg<=0||epsg===32767){
    throw new Error('GeoTIFF must declare a supported EPSG coordinate system.');
  }
  let transformation;
  if(epsg!==project.epsg){
    let source=proj4.defs(`EPSG:${epsg}`)?`EPSG:${epsg}`:null;
    if(!source&&((epsg>=32601&&epsg<=32660)||(epsg>=32701&&epsg<=32760))){
      source=`+proj=utm +zone=${epsg%100} ${epsg>=32701?'+south ':''}+datum=WGS84 +units=m +no_defs`;
    }
    if(!source)throw new Error(`Cannot reproject EPSG:${epsg} into EPSG:${project.epsg}.`);
    transformation=proj4(source,project.code);
  }
  const transform=rasterTransform({
    matrix:dir.getValue('ModelTransformation'),tiepoint:dir.getValue('ModelTiepoint'),
    scale:dir.getValue('ModelPixelScale'),pixelIsPoint:keys.GTRasterTypeGeoKey===2,
  });
  const width=image.getWidth(),height=image.getHeight();
  return {epsg,projectEpsg:project.epsg,width,height,xy(u,v){
    const source=transform(u*width,v*height);
    return transformation?transformation.forward(source):source;
  }};
}

async function chooseImage(tiff,base,limit){
  const fullWidth=base.getWidth(),fullHeight=base.getHeight();
  let best=base,bestScore=Infinity;
  for(let i=0,count=await tiff.getImageCount();i<count;i++){
    const image=i?await tiff.getImage(i):base;
    const width=image.getWidth(),height=image.getHeight();
    const flags=Number(image.getFileDirectory().getValue('NewSubfileType'))||0;
    if(i&&((flags&5)!==1||!isColorImage(image)&&isColorImage(base)||
      Math.abs(width*fullHeight-height*fullWidth)>2*Math.max(fullWidth,fullHeight)))continue;
    const longest=Math.max(width,height);
    const score=longest>=limit?longest/limit:limit/longest*1.12;
    if(score<bestScore){best=image;bestScore=score;}
  }
  return best;
}

async function readBlock(image,window,width,height){
  const dir=image.getFileDirectory(),photometric=dir.getValue('PhotometricInterpretation');
  const options={window,width,height,interleave:true,resampleMethod:'nearest'};
  const noData=image.getGDALNoData();
  const grayscale=photometric===0||photometric===1;
  const extra=Array.from(dir.getValue('ExtraSamples')||[]);
  const alphaMode=extra.find(value=>value===1||value===2);
  const colorBands=grayscale?1:3;
  const alphaBand=alphaMode===undefined?null:colorBands+extra.indexOf(alphaMode);
  const raw=grayscale||photometric===2;
  const samples=Array.from({length:colorBands},(_,i)=>i);
  if(alphaBand!==null)samples.push(alphaBand);
  const raster=raw?await image.readRasters({...options,samples}):await image.readRGB(options);
  const rgba=new Uint8ClampedArray(width*height*4);
  const factor=selected=>{
    if(image.getSampleFormat(selected)===3)return 255;
    return 255/(2**image.getBitsPerSample(selected)-1);
  };
  const rgbFactors=raw?samples.slice(0,colorBands).map(factor):[1,1,1];
  const stride=raw?samples.length:3;
  const alphaScale=raw&&alphaBand!==null?factor(alphaBand):0;
  for(let i=0,j=0;i<raster.length;i+=stride,j+=4){
    const red=raster[i],green=grayscale?red:raster[i+1],blue=grayscale?red:raster[i+2];
    if(!Number.isFinite(red)||!Number.isFinite(green)||!Number.isFinite(blue)||
      (raw&&noData!==null&&red===noData&&green===noData&&blue===noData))continue;
    const alpha=alphaScale?Math.max(0,Math.min(255,raster[i+colorBands]*alphaScale)):255;
    if(!alpha)continue;
    const stretch=alphaMode===1?255/alpha:1;
    const value=red*rgbFactors[0];
    rgba[j]=grayscale&&photometric===0?255-value:value*stretch;
    rgba[j+1]=grayscale?rgba[j]:green*rgbFactors[1]*stretch;
    rgba[j+2]=grayscale?rgba[j]:blue*rgbFactors[2]*stretch;
    rgba[j+3]=alpha;
  }
  return rgba;
}

export async function makeOrthoCanvas(tiff,base,limit,progress=()=>{}){
  const longest=Math.min(limit,Math.max(base.getWidth(),base.getHeight()));
  const image=await chooseImage(tiff,base,longest);
  const sourceWidth=image.getWidth(),sourceHeight=image.getHeight();
  const scale=Math.min(1,longest/Math.max(sourceWidth,sourceHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(sourceWidth*scale));
  canvas.height=Math.max(1,Math.round(sourceHeight*scale));
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Could not create a canvas for the orthophoto.');
  const block=1024;
  const total=Math.ceil(sourceWidth/block)*Math.ceil(sourceHeight/block);
  let done=0;
  for(let y=0;y<sourceHeight;y+=block){
    for(let x=0;x<sourceWidth;x+=block){
      const endX=Math.min(sourceWidth,x+block),endY=Math.min(sourceHeight,y+block);
      const left=Math.round(x*canvas.width/sourceWidth),top=Math.round(y*canvas.height/sourceHeight);
      const width=Math.round(endX*canvas.width/sourceWidth)-left;
      const height=Math.round(endY*canvas.height/sourceHeight)-top;
      if(width&&height){
        const rgba=await readBlock(image,[x,y,endX,endY],width,height);
        context.putImageData(new ImageData(rgba,width,height),left,top);
      }
      progress(++done,total);
    }
  }
  return canvas;
}
