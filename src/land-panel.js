import {contextPiers,searchLand,transferColors,transferLabel,transferStatus} from './land-data.js';

function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function button(label,click){
  const b=el('button',label);
  b.type='button';b.onclick=click;
  return b;
}

export function openSheet(sheet,ref,id,t,revision=false){
  const dialog=el('dialog',null,'land-drawing');
  const header=el('header'),view=el('div',null,'land-scroll'),paper=el('div',null,'land-paper');
  const img=el('img'),marker=el('span');
  const [x,y,right,bottom]=ref?.box||[0,0,1,1];
  marker.hidden=!ref;
  const title=id+' · '+t('แผ่น ','Sheet ')+sheet.sheet+' · '+t('หน้า ','Page ')+sheet.page;
  dialog.setAttribute('aria-label',title);
  img.alt=title;
  Object.assign(marker.style,{left:x*100+'%',top:y*100+'%',width:(right-x)*100+'%',height:(bottom-y)*100+'%'});
  function size(width,center){
    paper.style.width=width+'px';
    view.scrollLeft=center?(x+right)*paper.offsetWidth/2-view.clientWidth/2:0;
    const mid=(y+bottom)/2;
    const centerY=center==='context'?(mid+.47)/2:mid;
    view.scrollTop=center?centerY*paper.offsetHeight-view.clientHeight/2:0;
  }
  const detail=()=>size(Math.max(view.clientWidth,3000),true);
  const context=()=>size(Math.max(view.clientWidth,Math.min(2600,view.clientHeight*3)), 'context');
  const fit=()=>size(Math.min(view.clientWidth,view.clientHeight*img.naturalWidth/img.naturalHeight),false);
  header.append(el('strong',title),button(ref?t('ดูรหัส','Find ID'):t('ขยาย','Zoom'),detail),button(t('ดูเส้นชี้','Context'),context),button(t('เต็มแผ่น','Fit sheet'),fit),
    button(t('ปิด','Close'),()=>dialog.close()));
  paper.append(img,marker);view.append(paper);
  dialog.append(header,view,el('footer',revision?t('แดง: ยังไม่ส่งมอบ · ส้ม: ส่งมอบ · เขียว: ทำงานได้ · สีระบุเฉพาะพื้นที่ในแบบ','Red: not handed over · Orange: handed over · Green: workable · Shaded areas only'):sheet.date+' · '+t('กรอบสีส้มคือข้อความในแบบ ไม่ใช่แนวเขตที่ดิน','Orange box marks the printed ID, not a parcel boundary.')));
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);dialog.showModal();
  img.onload=revision?fit:context;
  img.onerror=()=>view.replaceChildren(el('p',t('เปิดรูปแบบไม่ได้','Sheet image unavailable')));
  img.src='data:image/webp;base64,'+(revision?sheet.revision:sheet.webp);
}

export function updateCard(root,item,land,t,ref){
  if(!land?.asOf)return;
  const u=item?.update;
  const card=el('section',null,'transfer-card');
  const label=el('strong',transferLabel(item,t)+(u?.transfer&&u.transfer!=='pending'?' · '+u.transfer:''));
  label.style.color=transferColors[transferStatus(item)];
  card.append(label);
  if(u){
    if(u.work)card.append(el('div',u.work==='blocked'?t('ยังทำงานไม่ได้','Non-workable'):t('ทำงานได้ · ','Workable · ')+u.work));
    if(u.reason)card.append(el('small',u.reason));
  }
  const page=u?.page||ref?.page||item?.refs[0]?.page;
  const sheet=land.sheets.find(s=>s.page===page);
  if(sheet?.revision)card.append(button(t('แบบส่งมอบ ','Handover ')+land.asOf+' · #'+sheet.sheet,
    ()=>openSheet(sheet,ref?.page===page?ref:item.refs.find(r=>r.page===page),item.id,t,true)));
  root.append(card);
}

export function landPanel(root,gis,t,zoom,focusPier,openPlot){
  const {entries,sheets,source,register}=gis.dataset.land;
  const count=el('span'),nav=el('div',null,'parcel-head');
  const list=el('div',null,'land-list'),details=el('div',null,'land-details');
  const scope=el('select');scope.setAttribute('aria-label',t('ประเภทเอกสาร','Document type'));
  for(const [value,label] of [['all',t('เอกสารที่ดินทั้งหมด','All land documents')],['mcrp','MCRP'],
    ['number','Lot ID'],['handover',t('ตารางส่งมอบ','Handover register')]])scope.append(new Option(label,value));
  if(gis.dataset.land.asOf){
    for(const [key,name] of [['delivered',t('ส่งมอบแล้ว','Handed over')],['pending',t('ยังไม่ส่งมอบ','Not handed over')],
      ['ready',t('ทำงานได้','Workable')],['blocked',t('ยังทำงานไม่ได้','Non-workable')],['update',t('มีหมายเหตุ','Annotated')]]){
      scope.append(new Option('PDF · '+name+' ('+searchLand(entries,'',key).length+')',key));
    }
    const browse=el('select');browse.setAttribute('aria-label','Handover sheets');
    browse.append(new Option(t('แบบส่งมอบทุกแผ่น · ','Handover sheets · ')+gis.dataset.land.asOf,''));
    for(const s of sheets)if(s.revision)browse.append(new Option('#'+s.sheet+' · CH '+s.ticks[0]+' – '+s.ticks.at(-1),s.page));
    browse.onchange=()=>{if(browse.value)openSheet(sheets.find(s=>s.page===+browse.value),null,gis.dataset.land.asOf,t,true);browse.value='';};
    root.append(browse);
  }
  scope.className='doc-scope';
  scope.value=gis.landScope||'all';
  scope.onchange=()=>{gis.landScope=scope.value;update();};
  root.append(scope,details,nav,list);
  let matches=[],page=0;
  const step=12;
  function draw(){
    nav.replaceChildren();
    count.textContent=t('พบ ','Found ')+matches.length+' · '+(page+1)+' / '+Math.max(1,Math.ceil(matches.length/step));
    const prev=button('‹',()=>{page--;draw();}),next=button('›',()=>{page++;draw();});
    prev.disabled=!page;next.disabled=(page+1)*step>=matches.length;
    nav.append(prev,count,next);
    list.replaceChildren();
    for(const item of matches.slice(page*step,page*step+step)){
      const b=button(item.id,()=>choose(item,0,true));
      const numbers=[...new Set(item.refs.map(r=>sheets.find(s=>s.page===r.page).sheet))];
      const caption=[item.handover?t('ส่งมอบ','Register'):'',numbers.length?'#'+numbers.join(', '):''].filter(Boolean).join(' · ');
      b.append(el('small',item.update?transferLabel(item,t):caption));
      b.classList.toggle('chosen',item.id===gis.landId);list.append(b);
    }
    if(!matches.length)list.append(el('p',t('ไม่พบรหัสในเอกสาร ลองเปลี่ยนประเภทหรือค้นหาด้วยรหัสเต็ม','No document match. Check the filter or enter the full ID.')));
  }
  function choose(item,index,move){
    gis.landId=item.id;gis.landRef=index;
    details.replaceChildren(el('strong',item.id));
    if(gis.plots?.some(p=>p.id===item.id)){
      details.append(button(t('ดู Lot ID ในแผนที่','Show Lot ID on map'),()=>openPlot(item.id)));
    }
    const ref=item.refs[index],sheet=ref&&sheets.find(s=>s.page===ref.page),h=item.handover;
    updateCard(details,item,gis.dataset.land,t,ref);
    if(item.refs.length>1){
      const pick=el('select');pick.setAttribute('aria-label',t('ตำแหน่งในเอกสาร','Drawing occurrence'));
      item.refs.forEach((r,i)=>pick.append(new Option((i+1)+' / '+item.refs.length+' · '+t('หน้า ','Page ')+r.page,i)));
      pick.value=String(index);
      pick.onchange=()=>choose(item,Number(pick.value),true);
      details.append(pick);
    }
    if(sheet){
      const open=button(t('เปิดแบบ','Open drawing')+' · '+t('แผ่น ','Sheet ')+sheet.sheet+' / '+t('หน้า ','Page ')+ref.page,
        ()=>openSheet(sheet,ref,item.id,t));
      open.title=source;
      details.append(open,el('small','As-Built · '+sheet.date));
    }
    if(h){
      const note=el('small',t('ทะเบียนเดิม','Prior register')+' · Sheet1 · '+t('แถว ','Row ')+h.row+' · '+h.barangay);
      note.title=register;
      details.append(note,el('div','Aconex · '+h.date+' · '+h.status),el('div',h.work));
      const labels=t(['ได้รับผลกระทบ','ส่งมอบ','ทำงานไม่ได้','ทำงานได้'],['Affected','Handed over','Non-workable','Workable']);
      h.areas.forEach((area,i)=>{
        const row=el('div',labels[i]);
        row.append(el('b',area==null?t('ไม่ระบุ','Not stated'):area.toLocaleString('en-US')+' m²'));
        details.append(row);
      });
    }
    const piers=contextPiers(item,ref,sheet,gis.rail?.piers||[]);
    if(piers.length){
      const label=ref?.near?t('ใกล้ ','Near ')+ref.near:h?'P-'+h.piers.join(' – P-'):
        t('ช่วงแบบ CH ','Sheet CH ')+sheet.ticks[0]+' – '+sheet.ticks.at(-1);
      const go=()=>{
        focusPier(ref?.near?piers[0]:null);
        const xs=piers.map(p=>p.xy[0]),ys=piers.map(p=>p.xy[1]),pad=ref?.near?55:50;
        zoom([Math.min(...xs)-pad,Math.min(...ys)-pad,Math.max(...xs)+pad,Math.max(...ys)+pad]);
      };
      details.append(button(t('ซูม · ','Zoom · ')+label,go));
      if(move)go();
    }
    details.append(el('p',t('อ้างอิงบริเวณเท่านั้น ยังไม่ยืนยันขอบแปลง DXF','Reference only. DXF boundary not verified.')));
    draw();
  }
  function update(restore=false){
    matches=searchLand(entries,gis.query,scope.value);
    const index=restore?matches.findIndex(r=>r.id===gis.landId):-1;
    page=index<0?0:Math.floor(index/step);
    if(index>=0)choose(matches[index],gis.landRef,false);
    else{gis.landId=null;details.replaceChildren();draw();}
  }
  function submit(){
    if(matches.length===1)choose(matches[0],0,true);
  }
  return {update,submit};
}
