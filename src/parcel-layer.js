import * as THREE from 'three';
import {contains} from './parcel-data.js';
import {addRail,railPanel} from './parcel-rail.js';
import './parcel.css';

function parse(file,progress){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./parcel-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(data.percent!=null){progress(data.percent);return;}
      worker.terminate();
      if(data.error)reject(Error(data.error));else resolve(data);
    };
    worker.onmessageerror=worker.onerror=()=>{worker.terminate();reject(Error('GIS reader failed'));};
    worker.postMessage(file);
  });
}

function graphic(group,kind,color,order,opacity=1){
  const options={color,transparent:true,opacity,depthTest:false,depthWrite:false,fog:false};
  const obj=kind==='fill'
    ? new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({...options,side:THREE.DoubleSide}))
    : new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial(options));
  obj.renderOrder=order;
  obj.frustumCulled=false;
  group.add(obj);
  return obj;
}

function replace(obj,coords){
  obj.geometry.dispose();
  obj.geometry=new THREE.BufferGeometry();
  obj.geometry.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
  obj.visible=coords.length>0;
}

function edges(out,points,closed,origin){
  for(let i=0;i<points.length-(closed?0:1);i++){
    const a=points[i],b=points[(i+1)%points.length];
    out.push(a[0]-origin.x,a[1]-origin.y,0,b[0]-origin.x,b[1]-origin.y,0);
  }
}

export async function loadParcelLayer(file,progress){
  const {dataset,parcels,outlines}=await parse(file,progress);
  const object=new THREE.Group(),bounds=new THREE.Box3();
  for(const p of parcels){
    const [w,s,e,n]=p.box;
    bounds.expandByPoint(new THREE.Vector3(w,s,0)).expandByPoint(new THREE.Vector3(e,n,0));
    p.search=[p.label,p.handle,p.lot,p.surveyLot,p.location].join(' ').toLowerCase();
  }
  const rail=dataset.rail;
  if(rail){
    const point=new THREE.Vector3();
    for(const p of rail.piers)bounds.expandByPoint(point.set(...p.xy,0));
    for(const line of [...rail.prow,...rail.pnr])
      for(const xy of line.points)bounds.expandByPoint(point.set(...xy,0));
  }
  const anchor=bounds.getCenter(new THREE.Vector3());
  object.position.copy(anchor);
  const normal=graphic(object,'edge',0x008078,10), review=graphic(object,'edge',0xb44912,10);
  const cad=graphic(object,'edge',0x7551d6,11),fill=graphic(object,'fill',0xffdc39,12,.55);
  const highlight=graphic(object,'edge',0xffec60,13);
  const refs=[];
  for(const r of outlines)edges(refs,r.points,r.closed,anchor);
  replace(cad,refs);cad.visible=false;
  const gis={dataset,parcels,query:'',filter:'all',active:null,cad,normal,review,fill,highlight,anchor};
  if(rail)gis.rail=addRail(rail,object,anchor,edges);
  object.userData.gis=gis;
  filterParcels(gis);
  return {object,anchor,focusBox:bounds,type:'gis',count:parcels.length};
}

function mark(gis,p){
  gis.active=p;
  const line=[],triangles=[];
  if(p){
    edges(line,p.ring,true,gis.anchor);
    if(!p.invalid){
      const vertices=p.ring.map(([x,y])=>new THREE.Vector2(x-gis.anchor.x,y-gis.anchor.y));
      for(const tri of THREE.ShapeUtils.triangulateShape(vertices,[]))
        for(const i of tri)triangles.push(vertices[i].x,vertices[i].y,0);
    }
  }
  replace(gis.fill,triangles);replace(gis.highlight,line);
}

function filterParcels(gis){
  const words=gis.query.toLowerCase().trim().split(/\s+/);
  gis.matches=gis.parcels.filter(p=>words.every(w=>p.search.includes(w)) &&
    (gis.filter==='all'||(gis.filter==='check'?p.issues.length>0:p.issues.length===0)));
  const normal=[],review=[];
  for(const p of gis.matches)edges(p.issues.length?review:normal,p.ring,true,gis.anchor);
  replace(gis.normal,normal);replace(gis.review,review);mark(gis,null);
}

export function setParcelOpacity(gis,value){
  if(gis.rail)for(const line of [gis.rail.prow,gis.rail.pnr])line.material.opacity=value;
  for(const item of [gis.normal,gis.review,gis.cad,gis.highlight])item.material.opacity=value;
  gis.fill.material.opacity=value*.55;
}

export function parcelPanel({panel,invalidate,zoom,download}){
  let layer,gis;
  const t=(th,en)=>document.documentElement.lang==='en'?en:th;
  const find=selector=>panel.querySelector(selector);
  const format=value=>value.toLocaleString('en-US',{maximumFractionDigits:3});
  function show(p,focus){
    mark(gis,p);
    const info=find('.parcel-info');
    info.replaceChildren();
    if(p){
      const problems={
        label:t('เลขแปลงต่างกัน','Lot IDs differ'),layer:t('ไม่ใช่ชั้นเลขแปลง','Non-lot label layer'),
        duplicate:t('ขอบเขตซ้ำ','Duplicate boundary'),geometry:t('รูปตัดตัวเองหรือเสื่อมสภาพ','Invalid ring'),
        area:t('พื้นที่ต่างกัน','Area mismatch'),far:t('ข้อความห่างกรอบเกิน 100 ม.','Label >100 m from bounds')
      };
      const rows=[
        [t('ข้อความ CAD','CAD label'),p.label],[t('เลขฝัง LOT-DATA','LOT-DATA ID'),p.lot],
        ['SURVEY',p.surveyLot],['DXF',p.layer+' · #'+p.handle],
        [t('ที่ตั้งตามไฟล์','Source location'),p.location],
        [t('พื้นที่คำนวณ','Plan area'),p.invalid?'—':format(p.area)+' m²'],
        [t('พื้นที่จากไฟล์','Source area'),format(p.sourceArea)+' m²'],
        [t('รอบรูป','Perimeter'),format(p.perimeter)+' m'],
        [t('มุมแรก E / N','First E / N'),p.points[0].map(format).join(' / ')]
      ];
      for(const [key,value] of rows){
        const row=document.createElement('div'),label=document.createElement('span'),v=document.createElement('b');
        label.textContent=key;v.textContent=value;row.append(label,v);info.append(row);
      }
      if(p.issues.length){
        const note=document.createElement('p');note.textContent=p.issues.map(k=>problems[k]).join(' · ');info.append(note);
      }
      if(focus)zoom(p.box);
    }
    find('.parcel-zoom').disabled=!p;
    for(const b of panel.querySelectorAll('[data-handle]'))b.classList.toggle('chosen',b.dataset.handle===p?.handle);
    invalidate();
  }
  function list(items=gis.matches,overlap=false,page=0){
    const root=find('.parcel-list');root.replaceChildren();
    find('.parcel-count').textContent=(overlap?t('จุดนี้ ','At point '):'')+format(items.length)+' / '+format(gis.parcels.length);
    for(const p of items.slice(page*30,page*30+30)){
      const b=document.createElement('button');
      b.dataset.handle=p.handle;b.className=p.issues.length?'check':'';
      b.classList.toggle('chosen',gis.active===p);
      b.textContent=p.label+' · #'+p.handle;
      b.onclick=()=>show(p,true);root.append(b);
    }
    const pager=find('.parcel-pages');pager.replaceChildren();
    if(items.length>30)for(const [text,i] of [['‹',page-1],[(page+1)+' / '+Math.ceil(items.length/30),page],['›',page+1]]){
      const b=document.createElement('button');b.textContent=text;b.disabled=i===page||i<0||i*30>=items.length;
      b.onclick=()=>list(items,overlap,i);pager.append(b);
    }
    root.scrollTop=0;
  }
  function render(next){
    layer=next;gis=layer?.type==='gis'?layer.object.userData.gis:null;
    panel.hidden=!gis;panel.replaceChildren();
    if(!gis)return;
    panel.innerHTML=`<div class="parcel-head"><strong>PARCEL GIS</strong><span>PRS92 / 03 · m</span></div>
      <p>${t('คลิกในแปลงหรือค้นหา · สีส้มต้องตรวจสอบ','Click inside a lot or search · Orange needs review')}</p>
      <input type="search" aria-label="Parcel search" placeholder="${t('เลขแปลง / ที่ตั้ง / Handle','Lot / location / handle')}">
      <select aria-label="Parcel status"><option value="all">${t('ทุกแปลง','All records')}</option>
      <option value="check">${t('ต้องตรวจสอบ','Needs review')}</option><option value="ok">${t('ไม่พบคำเตือน','No flags')}</option></select>
      <div class="parcel-head"><span class="parcel-count"></span><button class="parcel-reset">${t('ดูทั้งหมด','Show all')}</button></div>
      <div class="parcel-info"></div>
      <div class="parcel-list"></div><div class="parcel-pages"></div>
      <button class="parcel-zoom">${t('ซูมไปยังแปลงที่เลือก','Zoom to selection')}</button>
      <label><input type="checkbox"> ${t('เทียบเส้น CAD สีม่วง','Compare CAD in purple')} (${gis.dataset.outlines.length})</label>
      <p>${t('เส้นซ้อนทับ 2D จาก SURVEY · พิกัด XY เดิม โปรดเทียบจุดควบคุมก่อนใช้','2D SURVEY overlay · Original XY. Verify against control points.')}</p>
      <button class="parcel-save">${t('บันทึกทุกแปลง','Save all records')} · .pnrgis</button>`;
    const input=find('[type=search]'),filter=find('select'),cad=find('[type=checkbox]');
    input.value=gis.query;filter.value=gis.filter;cad.checked=gis.cad.visible;
    input.oninput=filter.onchange=()=>{
      gis.query=input.value;gis.filter=filter.value;filterParcels(gis);list();show(null);
    };
    find('.parcel-reset').onclick=()=>{input.value='';filter.value='all';input.oninput();zoom();};
    find('.parcel-zoom').onclick=()=>zoom(gis.active.box);
    find('.parcel-save').onclick=()=>download(new Blob([JSON.stringify(gis.dataset)],{type:'application/json'}),'PNR-North.pnrgis');
    cad.onchange=()=>{gis.cad.visible=cad.checked;invalidate();};
    if(gis.rail)railPanel(find('.parcel-head'),gis.rail,t,zoom,invalidate);
    list();show(gis.active);
  }
  function pick(ray){
    if(!gis||!layer.object.visible||gis.normal.material.opacity===0)return false;
    const hit=ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-layer.object.position.z),new THREE.Vector3());
    if(!hit)return false;
    const {x,y}=hit.sub(layer.object.position).add(gis.anchor);
    const hits=gis.matches.filter(p=>{
      const [w,s,e,n]=p.box;
      return x>=w&&x<=e&&y>=s&&y<=n&&contains(p.ring,x,y);
    }).sort((a,b)=>a.area-b.area);
    if(!hits.length){list();show(null);return false;}
    list(hits.length>1?hits:gis.matches,hits.length>1);show(hits[0]);
    return true;
  }
  return {render,pick};
}
