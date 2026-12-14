import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';

const colors={piers:'#ffcb42',prow:'#007aff',pnr:'#ec288e'};

export function addRail(data,object,anchor,edges){
  const bounds=new THREE.Box2(),point=new THREE.Vector2(),groups=new Map();
  for(const p of data.piers){
    const key=p.xy.join(',');
    if(!groups.has(key))groups.set(key,{xy:p.xy,ids:[]});
    groups.get(key).ids.push(p.id);
    bounds.expandByPoint(point.set(...p.xy));
  }
  function boundary(key,order){
    const vertices=[];
    for(const line of data[key]){
      edges(vertices,line.points,false,anchor);
      for(const xy of line.points)bounds.expandByPoint(point.set(...xy));
    }
    const geometry=new LineSegmentsGeometry().setPositions(vertices);
    const material=new LineMaterial({color:colors[key],linewidth:2.5,fog:false,
      transparent:true,depthTest:false,depthWrite:false});
    const line=new LineSegments2(geometry,material);
    line.renderOrder=order;
    object.add(line);
    return line;
  }
  return {piers:data.piers,groups:[...groups.values()],visible:true,
    selected:data.piers.find(p=>p.id===data.startId),
    prow:boundary('prow',14),pnr:boundary('pnr',15),
    box:[...bounds.min.toArray(),...bounds.max.toArray()]};
}

export function pierBox({xy:[x,y]}){
  return [x-95,y-95,x+95,y+95];
}

function chainage(value){
  const mm=Math.round(value*1000);
  const [km,m]=[Math.floor(mm/1e6),((mm%1e6)/1000).toFixed(3)];
  return km+'+'+m.padStart(7,'0');
}

export function railPanel(header,rail,t,zoom,invalidate){
  const root=document.createElement('div');
  root.className='rail-controls';
  header.after(root);
  root.innerHTML=`<div class="rail-toggles"></div>
    <form><input type="search" list="pier-ids" aria-label="Pier ID" placeholder="Pier ID" autocomplete="off" required>
    <datalist id="pier-ids"></datalist><button type="submit">${t('ไปที่','Go')}</button>
    <button type="button" class="rail-fit">${t('ดูทั้งแนว','Full route')}</button></form>
    <output></output>`;
  const input=root.querySelector('input'),info=root.querySelector('output');
  const checks={};
  for(const [key,text] of [['piers','Pier'],['prow','PROW'],['pnr','PNR']]){
    const label=document.createElement('label'),check=document.createElement('input');
    const target=key==='piers'?rail:rail[key];
    check.type='checkbox';check.checked=target.visible;
    check.onchange=()=>{target.visible=check.checked;invalidate();};
    checks[key]=check;
    label.style.setProperty('--rail-color',colors[key]);
    label.append(check,text);
    root.querySelector('.rail-toggles').append(label);
  }
  const list=root.querySelector('datalist');
  for(const p of rail.piers)list.append(new Option('CH '+chainage(p.station),p.id));
  function describe(p){
    input.value=p.id;
    info.textContent=p.id+' · CH '+chainage(p.station)+'\nE '+p.xy[0].toFixed(3)+'   N '+p.xy[1].toFixed(3);
  }
  function focus(p){
    rail.selected=p;
    rail.visible=checks.piers.checked=true;
    if(p)describe(p);
    else{input.value='';info.textContent='';}
  }
  function locate(){
    const key=input.value.toUpperCase().trim().replace(/^P-?/,'');
    const p=rail.piers.find(item=>item.id.toUpperCase().replace(/^P-?/,'')===key);
    if(!p){
      info.textContent=t('ไม่พบรหัสนี้ โปรดเลือกจากรายการ','Unknown ID. Choose from the list.');
      return;
    }
    focus(p);zoom(pierBox(p));
  }
  if(rail.selected)describe(rail.selected);
  input.onfocus=()=>input.select();
  input.oninput=()=>{if(rail.piers.some(p=>p.id===input.value))locate();};
  root.querySelector('form').onsubmit=e=>{e.preventDefault();locate();};
  root.querySelector('.rail-fit').onclick=()=>zoom(rail.box);
  return focus;
}

// Draw only on viewer invalidations. One screen-space overlay for all visible GIS layers.
let canvas;
export function drawPiers(viewport,camera,layers){
  const active=layers.filter(l=>l.type==='gis'&&l.object.visible&&
    (l.object.userData.gis.rail?.visible||l.object.userData.gis.plotLines?.visible)&&
    l.object.userData.gis.normal.material.opacity>0);
  if(!active.length){
    if(canvas){canvas.remove();canvas=null;}
    return;
  }
  if(!canvas){
    canvas=document.createElement('canvas');
    canvas.className='pier-labels';
    viewport.append(canvas);
  }
  const w=viewport.clientWidth,h=viewport.clientHeight,ratio=Math.min(devicePixelRatio,2);
  if(!w||!h)return;
  if(canvas.width!==Math.round(w*ratio))canvas.width=Math.round(w*ratio);
  if(canvas.height!==Math.round(h*ratio))canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d'),v=new THREE.Vector3(),occupied=[];
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,w,h);
  ctx.font='bold 12px sans-serif';
  ctx.textBaseline='middle';
  for(const {object} of active){
    const {anchor,rail,normal,plots,plotLines,chosenPlot}=object.userData.gis;
    ctx.globalAlpha=normal.material.opacity;
    const visible=[];
    for(const {xy,ids} of rail?.visible?rail.groups:[]){
      v.set(xy[0]-anchor.x,xy[1]-anchor.y,0).applyMatrix4(object.matrixWorld).project(camera);
      if(Math.abs(v.z)>1||Math.abs(v.x)>1||Math.abs(v.y)>1)continue;
      const x=(1+v.x)*w/2,y=(1-v.y)*h/2;
      const selected=ids.includes(rail.selected?.id);
      const item={x,y,selected,text:ids.join(' / ')};
      if(selected)visible.unshift(item);else visible.push(item);
    }
    const dense=visible.length>60;
    const overview=visible.length>160;
    for(const {x,y,selected} of visible){
      ctx.beginPath();ctx.arc(x,y,selected?6:overview?1:dense?2:4,0,2*Math.PI);
      ctx.fillStyle=colors.piers;ctx.fill();
      if(overview&&!selected)continue;
      ctx.lineWidth=dense?1:2;ctx.strokeStyle='#142329';ctx.stroke();
      if(selected){ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);ctx.stroke();}
    }
    for(const {x,y,text,selected} of visible){
      const width=ctx.measureText(text).width+12;
      const left=x+14+width<w?x+14:x-14-width;
      if(!selected&&occupied.some(b=>Math.abs(b.y-y)<(overview?42:24)&&left<b.right+5&&left+width>b.left-5))continue;
      occupied.push({left,right:left+width,y});
      ctx.fillStyle=selected?colors.piers:'#102127';
      ctx.fillRect(left,y-10,width,20);
      ctx.fillStyle=selected?'#102127':'#fff';
      ctx.fillText(text,left+6,y);
    }
    if(plotLines?.visible){
      const labels=[];
      for(const p of plots){
        v.set(p.xy[0]-anchor.x,p.xy[1]-anchor.y,0).applyMatrix4(object.matrixWorld).project(camera);
        if(Math.abs(v.z)>1||Math.abs(v.x)>1||Math.abs(v.y)>1)continue;
        labels.push({p,x:(1+v.x)*w/2,y:(1-v.y)*h/2});
      }
      ctx.textAlign='center';
      for(const {p,x,y} of labels.sort((a,b)=>Number(b.p===chosenPlot)-Number(a.p===chosenPlot))){
        const half=ctx.measureText(p.id).width/2+4;
        if(p!==chosenPlot&&(labels.length>100||occupied.some(b=>Math.abs(b.y-y)<19&&x-half<b.right&&x+half>b.left)))continue;
        occupied.push({left:x-half,right:x+half,y});
        ctx.fillStyle=p.badge||(p===chosenPlot?'#ffed60':p.shape?'#f5efff':'#ffdbb8');
        ctx.fillRect(x-half,y-8,2*half,16);
        if(p===chosenPlot){ctx.strokeStyle='#302500';ctx.lineWidth=2;ctx.strokeRect(x-half,y-8,2*half,16);}
        ctx.fillStyle='#34175c';ctx.fillText(p.id,x,y);
      }
      ctx.textAlign='left';
    }
  }
}
