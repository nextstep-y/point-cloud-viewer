import * as THREE from 'three';
import {contains} from './parcel-data.js';
import {addRail,railPanel} from './parcel-rail.js';
import {documentQuery} from './land-data.js';
import {landPanel,updateCard} from './land-panel.js';
import {transferStatus,transferColors,transferLabel} from './land-data.js';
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
  const {dataset,parcels,outlines,plots}=await parse(file,progress);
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
  if(plots.length){
    gis.plots=plots;
    if(dataset.land?.asOf){
      const byId=new Map(dataset.land.entries.map(e=>[e.id,e]));
      for(const p of plots){
        p.document=byId.get(p.id);
        p.badge=transferColors[transferStatus(p.document)];
      }
    }
    gis.plotLines=graphic(object,'edge',0x41257a,13);
    const coords=[];
    const matched=new Set(plots.map(p=>p.shape?.handle));
    for(const o of outlines)if(matched.has(o.handle)||o.layer==='-CLSD LOTS')edges(coords,o.points,o.closed,anchor);
    replace(gis.plotLines,coords);
  }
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
  const words=gis.documents||gis.plotMode?[]:gis.query.toLowerCase().trim().split(/\s+/);
  gis.matches=gis.parcels.filter(p=>words.every(w=>p.search.includes(w)) &&
    (gis.documents||gis.plotMode||gis.filter==='all'||(gis.filter==='check'?p.issues.length>0:p.issues.length===0)));
  const normal=[],review=[];
  for(const p of gis.matches)edges(p.issues.length?review:normal,p.ring,true,gis.anchor);
  replace(gis.normal,normal);replace(gis.review,review);mark(gis,null);
}

export function setParcelOpacity(gis,value){
  if(gis.plotLines)gis.plotLines.material.opacity=value;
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
    if(gis.plots&&gis.plotMode==null)gis.plotMode=true;
    panel.innerHTML=`<div class="parcel-head"><strong>PARCEL GIS</strong><span>PRS92 / 03 · m</span></div>
      <div class="land-tabs" hidden></div>
      <input type="search" aria-label="Parcel search" placeholder="${t('เลขแปลง / ที่ตั้ง / Handle','Lot / location / handle')}">
      <div class="land-records" hidden></div>
      <div class="plot-records" hidden></div>
      <div class="cad-records">
      <p>${t('คลิกในแปลงหรือค้นหา · สีส้มต้องตรวจสอบ','Click inside a lot or search · Orange needs review')}</p>
      <select aria-label="Parcel status"><option value="all">${t('ทุกแปลง','All records')}</option>
      <option value="check">${t('ต้องตรวจสอบ','Needs review')}</option><option value="ok">${t('ไม่พบคำเตือน','No flags')}</option></select>
      <div class="parcel-head"><span class="parcel-count"></span><button class="parcel-reset">${t('ดูทั้งหมด','Show all')}</button></div>
      <div class="parcel-info"></div>
      <div class="parcel-list"></div><div class="parcel-pages"></div>
      <button class="parcel-zoom">${t('ซูมไปยังแปลงที่เลือก','Zoom to selection')}</button>
      </div>
      <label><input type="checkbox"> ${t('เทียบเส้น CAD สีม่วง','Compare CAD in purple')} (${gis.dataset.outlines.length})</label>
      <p>${t('เส้นซ้อนทับ 2D จาก SURVEY · พิกัด XY เดิม โปรดเทียบจุดควบคุมก่อนใช้','2D SURVEY overlay · Original XY. Verify against control points.')}</p>
      <button class="parcel-save">${t('บันทึกทุกแปลง','Save all records')} · .pnrgis</button>`;
    const input=find('[type=search]'),filter=find('select'),cad=find('[type=checkbox]');
    input.value=gis.query;filter.value=gis.filter;cad.checked=gis.cad.visible;
    const focusPier=gis.rail&&railPanel(find('.parcel-head'),gis.rail,t,zoom,invalidate);
    const docs=find('.land-records'),tabs=find('.land-tabs'),cadRecords=find('.cad-records');
    let land;
    const plotRoot=find('.plot-records');
    function mode(){
      docs.hidden=!gis.documents;cadRecords.hidden=!!(gis.documents||gis.plotMode);
      plotRoot.hidden=!gis.plotMode;
      const key=gis.documents?'docs':gis.plotMode?'plots':'cad';
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.mode===key));
      input.placeholder=gis.documents?'MCRP / ML151 / Lot ID':gis.plotMode?'Lot ID · 70183 / ML151':t('เลขแปลง / Handle','Lot / handle');
      gis.normal.visible=gis.review.visible=!gis.plotMode;
    }
    if(gis.plots||gis.dataset.land){
      tabs.hidden=false;
      if(gis.dataset.land)land=landPanel(docs,gis,t,zoom,focusPier,id=>{
        find('[data-mode=plots]').click();
        input.value=id;input.oninput();
        if(gis.plotMatches.length===1)selectPlot(gis.plotMatches[0]);
      });
      if(gis.plots){
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.checked=gis.plotLines.visible;
        check.onchange=()=>{gis.plotLines.visible=check.checked;if(!check.checked&&gis.plotMode)mark(gis,null);invalidate();};
        check.className='plot-toggle';
        label.append(check,t(' รูปแปลงและเลข ITEM',' Plot outlines and IDs'));
        tabs.before(label);
      }
      for(const [key,text] of [['plots','Lot ID'],['cad','LOT · DXF'],['docs',t('เอกสาร','Land docs')]]){
        if(key==='docs'&&!land||key==='plots'&&!gis.plots)continue;
        const b=document.createElement('button');b.textContent=text;b.dataset.mode=key;
        b.onclick=()=>{
          gis.documents=key==='docs';gis.plotMode=key==='plots';input.value='';input.oninput();input.focus();
        };
        tabs.append(b);
      }
      mode();
      if(gis.documents)land.update(true);
      input.onkeydown=e=>{
        if(e.key!=='Enter'||e.isComposing)return;
        if(gis.documents)land.submit();
        else if(gis.plotMode&&gis.plotMatches.length===1)selectPlot(gis.plotMatches[0]);
      };
    }
    input.oninput=filter.onchange=()=>{
      const wasDocs=gis.documents;
      gis.query=input.value;gis.filter=filter.value;
      if(land&&!gis.documents&&documentQuery(gis.query,gis.dataset.land.entries,gis.parcels)&&
        !(gis.plotMode&&gis.plots.some(p=>p.id===gis.query.trim().toUpperCase()))){
        gis.documents=true;gis.plotMode=false;
      }
      mode();
      gis.chosenPlot=null;
      if(gis.plotMode){mark(gis,null);plotList();invalidate();return;}
      if(!gis.documents||!wasDocs||gis.active||!gis.query){filterParcels(gis);list();show(null);}
      if(gis.documents)land.update();
    };
    find('.parcel-reset').onclick=()=>{input.value='';filter.value='all';input.oninput();zoom();};
    find('.parcel-zoom').onclick=()=>zoom(gis.active.box);
    find('.parcel-save').onclick=()=>download(new Blob([JSON.stringify(gis.dataset)],{type:'application/json'}),'PNR-North.pnrgis');
    cad.onchange=()=>{gis.cad.visible=cad.checked;invalidate();};
    if(gis.plotMode)plotList();else{list();show(gis.active);}
  }
  function selectPlot(p,focus=true){
    gis.plotLines.visible=find('.plot-toggle').checked=true;
    gis.chosenPlot=p;
    mark(gis,p.shape);
    const [x,y]=p.xy;
    if(focus){
      const [w,s,e,n]=p.shape?.box||[x,y,x,y];
      zoom([w-10,s-10,e+10,n+10]);
    }
    plotList();invalidate();
  }
  function plotList(hits){
    const root=find('.plot-records'),q=gis.query.trim().toUpperCase();
    const exact=gis.plots.filter(p=>p.id===q);
    const items=gis.plotMatches=hits||(exact.length?exact:gis.plots.filter(p=>p.id.includes(q)));
    root.replaceChildren();
    if(gis.dataset.land?.asOf){
      const legend=document.createElement('small');
      legend.textContent=t('ป้าย: ส้ม ส่งมอบ · แดง ยังไม่ส่งมอบ · ฟ้า ทะเบียนเดิม · เทา ยังไม่ยืนยัน','Labels: orange delivered · red pending · blue prior register · grey unknown');
      root.append(legend);
    }
    const chosen=gis.chosenPlot;
    if(chosen){
      const info=document.createElement('div');info.className='plot-info';
      info.textContent='Lot ID '+chosen.id+' · ITEM #'+chosen.handle+'\n'+
        (chosen.shape?'#'+chosen.shape.handle+' · '+format(chosen.shape.area)+' m²':t('เฉพาะป้าย • ตรวจสอบรูปปิด','Label only • check outline'))+
        '\n'+t('พิกัดป้าย ','Label XY ')+chosen.xy.map(v=>v.toFixed(3)).join(' / ');
      root.append(info);
      updateCard(root,chosen.document,gis.dataset.land,t);
      if(gis.dataset.land?.entries.some(e=>e.id===chosen.id)){
        const b=document.createElement('button');b.textContent=t('ดูเอกสารเลขเดียวกัน','View matching ID');
        b.onclick=()=>{
          const id=chosen.id;
          find('[data-mode=docs]').click();
          const scope=find('.land-records .doc-scope');scope.value='all';scope.onchange();
          const input=find('[aria-label="Parcel search"]');input.value=id;input.oninput();
          find('.land-list button')?.click();
        };
        root.append(b);
      }
    }
    const note=document.createElement('p');
    note.textContent=items.length+' / '+gis.plots.length+' · '+t('จับคู่จากตำแหน่งป้าย ไม่ใช่แนวเขตยืนยัน','Spatial match, not a verified boundary');
    root.append(note);
    const list=document.createElement('div');list.className='parcel-list';
    for(const item of items){
      const b=document.createElement('button');
      b.textContent=item.id+' · '+(item.shape?'#'+item.shape.handle:t('ตรวจสอบ','Review'))+' · '+item.handle;
      if(item.badge&&transferStatus(item.document)!=='unknown'){
        b.textContent=item.id+' · '+transferLabel(item.document,t)+' · '+item.handle;
        b.style.color=item.badge;
      }
      b.classList.toggle('chosen',chosen===item);b.classList.toggle('check',!item.shape);
      b.onclick=()=>selectPlot(item);list.append(b);
    }
    root.append(list);
  }
  function pick(ray){
    if(!gis||gis.documents||!layer.object.visible||gis.normal.material.opacity===0)return false;
    const hit=ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-layer.object.position.z),new THREE.Vector3());
    if(!hit)return false;
    const {x,y}=hit.sub(layer.object.position).add(gis.anchor);
    if(gis.plotMode){
      if(!gis.plotLines.visible)return false;
      const hits=gis.plots.filter(p=>p.shape&&contains(p.shape.ring,x,y));
      if(hits.length===1){
        gis.query=find('[aria-label="Parcel search"]').value=hits[0].id;
        selectPlot(hits[0],false);
      }
      else{gis.chosenPlot=null;mark(gis,null);plotList(hits.length?hits:null);invalidate();}
      return hits.length>0;
    }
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
