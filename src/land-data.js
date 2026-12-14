// Document references are never parcel geometry. Boxes are relative to the PDF page.
const text=value=>typeof value==='string'&&value.trim().length>0;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const validId=/^(?:MCRP-\d{2}-\d{2}-ML(?:\(RT\))?\d{3}(?:-?[A-Z])?|\d{5}(?:-[A-Z0-9])?)$/;

export function transferStatus(item){
  if(item?.update?.transfer==='pending')return 'pending';
  if(item?.update?.transfer)return 'delivered';
  if(item?.handover?.status==='Completed')return 'register';
  return 'unknown';
}
export const transferColors={delivered:'#ffb358',pending:'#ff8089',register:'#9be5ff',unknown:'#ecebf3'};
export function transferLabel(item,t){
  return t({delivered:'ส่งมอบแล้ว · PDF',pending:'ยังไม่ส่งมอบ · PDF',register:'ส่งมอบตามทะเบียนเดิม',unknown:'ยังไม่ยืนยัน'},
    {delivered:'Handed over · PDF',pending:'Not handed over · PDF',register:'Completed · prior register',unknown:'Unconfirmed'})[transferStatus(item)];
}
export function validateLand(land,rail){
  if(!text(land?.source)||!text(land.register)||!Array.isArray(land.sheets)||!Array.isArray(land.entries))
    throw Error('Invalid land documents');
  const pages=new Set(),ids=new Set();
  for(const s of land.sheets){
    if(s.revision!=null&&(typeof s.revision!=='string'||!/^UklGR[A-Za-z0-9+/]+={0,2}$/.test(s.revision)))throw Error('Invalid update image');
    if(!positive(s?.page)||pages.has(s.page)||!positive(s.sheet)||!text(s.date)||
      !Array.isArray(s.ticks)||s.ticks.length<2||!s.ticks.every((x,i)=>positive(x)&&(!i||x>s.ticks[i-1]))||
      typeof s.webp!=='string'||!/^UklGR[A-Za-z0-9+/]+={0,2}$/.test(s.webp))throw Error('Invalid drawing sheet');
    pages.add(s.page);
  }
  for(const item of land.entries){
    if(!text(item?.id)||!validId.test(item.id)||ids.has(item.id)||!Array.isArray(item.refs)||
      (!item.refs.length&&!item.handover))throw Error('Invalid land ID');
    ids.add(item.id);
    const u=item.update;
    const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v));
    if(u&&(!pages.has(u.page)||!date(land.asOf)||typeof u.reason!=='string'||
      (u.transfer!=null&&u.transfer!=='pending'&&!date(u.transfer))||
      (u.work!=null&&u.work!=='blocked'&&!date(u.work))))throw Error('Invalid status update');
    for(const ref of item.refs){
      const box=ref?.box;
      if(!pages.has(ref?.page)||!Array.isArray(box)||box.length!==4||
        !box.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||box[0]>=box[2]||box[1]>=box[3]||
        (ref.near!=null&&!rail?.piers.some(p=>p.id===ref.near)))throw Error('Invalid drawing reference');
    }
    const h=item.handover;
    if(h&&(item.id.startsWith('MCRP')||!positive(h.row)||!Array.isArray(h.piers)||h.piers.length!==2||
      !h.piers.every(positive)||h.piers[0]>h.piers[1]||!Array.isArray(h.areas)||h.areas.length!==4||
      !h.areas.every(a=>a===null||(Number.isFinite(a)&&a>=0))||![h.barangay,h.date,h.status,h.work].every(text)))
      throw Error('Invalid handover record');
  }
}

const key=value=>value.toUpperCase().replace(/[\s()‐‑–—-]/g,'');
export function documentQuery(value,entries,parcels){
  const q=key(value);
  if(/^(?:MCRP|ML)/.test(q))return true;
  if(!/^\d{5}[A-Z0-9]?$/.test(q))return false;
  return entries.some(e=>key(e.id)===q)&&!parcels.some(p=>p.handle.toUpperCase()===q);
}

export function searchLand(entries,query,scope='all'){
  const q=key(query);
  const results=[];
  for(const item of entries){
    const ml=item.id.startsWith('MCRP');
    if(['delivered','pending','register'].includes(scope)&&transferStatus(item)!==scope)continue;
    if(scope==='update'&&!item.update||scope==='blocked'&&item.update?.work!=='blocked'||
      scope==='ready'&&(!item.update?.work||item.update.work==='blocked'))continue;
    if((scope==='handover'&&!item.handover)||(scope==='mcrp'&&!ml)||(scope==='number'&&ml))continue;
    const id=key(item.id);
    const label=q.startsWith('ML')&&ml?id.slice(id.indexOf('ML')):id;
    if(q&&!label.startsWith(q))continue;
    results.push({item,exact:label===q});
  }
  // Retain every district and suffix; a short code is not a unique identifier.
  return results.sort((a,b)=>Number(b.exact)-Number(a.exact)).map(r=>r.item);
}

export function contextPiers(item,ref,sheet,piers){
  if(ref?.near)return piers.filter(p=>p.id===ref.near);
  if(item.handover){
    const [from,to]=item.handover.piers;
    return piers.filter(p=>{
      const number=Number(/^P-(\d+)/.exec(p.id)?.[1]);
      return number>=from&&number<=to;
    });
  }
  // Frame the sheet's station ticks with a margin; never infer XY from text placement.
  if(!sheet)return [];
  return piers.filter(p=>p.station>=sheet.ticks[0]-100&&p.station<=sheet.ticks.at(-1)+100);
}
