import { classLabels, POSSIBLE_STOCKPILE } from './classification.js';
import './classification.css';

const roles = {
  skip: ['ไม่ใช้', 'Ignore'], extent: ['ขอบเขตประมวลผล', 'Process extent'],
  road: ['ผิวถนน', 'Road surface'], vegetation: ['พืช', 'Vegetation'],
  building: ['หลังคา', 'Building roof'],
};

function defaultRole(name) {
  const known = {
    DRONE_PAVED_ROAD:'road', DRONE_WOODY_VEGETATION:'vegetation', DRONE_BUILDING_ROOF:'building',
    CLASSIFY_EXTENT:'extent',
  };
  return known[name.toUpperCase()] || 'skip';
}

export function setupClassification({readMasks, showPreview, palette,getSelectedFile,openTab,getSelectedExport,focusPreview,showSurface}) {
  const dialog = document.createElement('section');
  dialog.className = 'classification-dialog classification-docked';
  dialog.setAttribute('aria-labelledby','classifyTitle');
  dialog.innerHTML = `
    <form id="classifyForm">
      <header class="classification-head">
        <h2 id="classifyTitle" data-en="Classify point cloud">จำแนก Point Cloud</h2>
      </header>
      <div class="classification-body">
        <fieldset id="classifyInputs">
          <label><span data-en="Source point cloud (.las)">Point Cloud ต้นฉบับ (.las)</span><input id="classifySource" type="file" accept=".las"></label>
          <p id="classifyActiveSource" class="classification-help" hidden></p>
          <p class="classification-help" data-en="Automatic mode estimates ground and classifies the full LAS. Coordinates must use metre units.">โหมดอัตโนมัติประเมินพื้นดินและจำแนกทั้งไฟล์ LAS ที่ใช้พิกัดหน่วยเมตร</p>
          <details id="classifyReferenceMode">
            <summary data-en="Optional reference-based mode">ตัวเลือกใช้ไฟล์อ้างอิง</summary>
            <label class="classification-check"><input id="classifyUseReference" type="checkbox"><span data-en="Use a Ground reference and optional DXF">ใช้ Ground อ้างอิง และ DXF ถ้ามี</span></label>
            <div id="classifyReferenceFields" hidden>
              <label><span data-en="Ground reference (.las)">Ground อ้างอิง (.las)</span><input id="classifyGround" type="file" accept=".las"></label>
              <label class="classification-check"><input id="classifyGroundOnly" type="checkbox"><span data-en="Use all points from a Ground-only export. Otherwise use class 2.">ใช้ทุกจุดจากไฟล์ Ground-only หากเว้นไว้จะใช้เฉพาะ Class 2</span></label>
              <label class="classification-check"><input id="classifyCrs" type="checkbox"><span data-en="Inputs use the same projected CRS in metres and the same vertical datum.">ข้อมูลอ้างอิงใช้ระบบพิกัดฉายหน่วยเมตรและ Datum ระดับเดียวกัน</span></label>
              <label><span data-en="DXF polygons (optional)">ขอบเขต DXF (ถ้ามี)</span><input id="classifyDxf" type="file" accept=".dxf"></label>
              <div id="classifyMasks" class="classification-masks" hidden></div>
            </div>
          </details>
          <label id="classifyDirectRow" class="classification-check" hidden><input id="classifyDirect" type="checkbox"><span data-en="Save directly to disk (recommended for large LAS files)">บันทึกลงดิสก์โดยตรง (สำหรับ LAS ขนาดใหญ่)</span></label>
          <details id="classifyReferenceSettings" hidden>
            <summary data-en="Ground comparison settings">การเทียบระดับ Ground</summary>
            <div class="classification-settings">
              <label><span data-en="Cell size (m)">ขนาด Cell (ม.)</span><select id="classifyCell"><option value=".25">0.25</option><option value=".5">0.50</option><option value="1">1.00</option></select></label>
              <label><span data-en="Ground tolerance (m)">ช่วงต่างระดับพื้น (ม.)</span><input id="classifyTolerance" type="number" value=".12" min=".01" max=".5" step=".01" required></label>
              <label><span data-en="Ground search radius (m)">รัศมีหา Ground (ม.)</span><input id="classifyRadius" type="number" value="3" min="1" max="5" step=".1" required></label>
            </div>
          </details>
        </fieldset>
        <div id="classifyResult" hidden>
          <p id="classifySummary"></p>
          <details>
            <summary data-en="Point totals by class">จำนวนจุดทั้งหมดแยกตามคลาส</summary>
            <ul id="classifyCounts" class="classification-counts"></ul>
          </details>
        </div>
      </div>
      <footer class="classification-actions">
        <button id="classifyRun" class="primary" type="submit" data-en="Classify">จำแนก</button>
        <button id="classifyCancel" class="secondary" type="button" hidden data-en="Cancel run">ยกเลิกการจำแนก</button>
        <button id="classifyPreview" class="secondary" type="button" hidden data-en="Zoom to result">ซูมไปยังผลจำแนก</button>
        <button id="classifySave" class="secondary" type="button" hidden data-en="Save full LAS">บันทึก LAS ทั้งไฟล์</button>
        <button id="classifyExportSelected" class="secondary" type="button" hidden data-en="Export visible classes">Export คลาสที่เปิดอยู่</button>
        <a id="classifyDownloadSelected" class="secondary" hidden download data-en="Download selected LAS">ดาวน์โหลด LAS คลาสที่เลือก</a>
        <button id="classifyExportSurface" class="secondary" type="button" data-en="Create Surface">สร้าง Surface</button>
        <a id="classifyDownload" class="secondary" hidden download data-en="Download full LAS">ดาวน์โหลด LAS ทั้งไฟล์</a>
        <details class="classification-surface" open>
          <summary data-en="TIN Surface settings">ตั้งค่า TIN Surface</summary>
          <fieldset id="classifySurfaceInputs">
            <p class="classification-help" data-en="The TIN uses the classes enabled on the selected LAS layer. For existing ground, enable Ground only.">สร้าง TIN จากคลาสที่เปิดอยู่ในชั้น LAS ที่เลือก สำหรับ Existing Ground ให้เปิดเฉพาะ Ground</p>
            <label><span data-en="TIN connectivity">การเชื่อมต่อ TIN</span>
              <select id="classifySurfaceConnectivity">
                <option value="limited" data-en="Limit triangle edge length">จำกัดความยาวขอบ</option>
                <option value="continuous" data-en="Continuous TIN">TIN ต่อเนื่อง</option>
              </select>
            </label>
            <p class="classification-help" id="classifyContinuousHint" hidden data-en="Continuous TIN can interpolate across areas without measured points.">TIN ต่อเนื่องอาจคำนวณระดับพาดผ่านพื้นที่ที่ไม่มีจุดวัด</p>
            <div class="classification-settings">
              <label><span data-en="Point grid spacing (m)">ระยะกริดจุด (ม.)</span><input id="classifySurfaceCell" type="number" min=".1" max="20" step="any" value="1"></label>
              <label id="classifySurfaceEdgeRow"><span data-en="Maximum triangle edge (m)">ขอบสามเหลี่ยมสูงสุด (ม.)</span><input id="classifySurfaceEdge" type="number" min=".15" max="100" step="any" value="3"></label>
            </div>
          </fieldset>
        </details>
        <div class="classification-status">
          <p id="classifyStatus" role="status" aria-live="polite"></p>
          <progress id="classifyProgress" max="1" hidden></progress>
        </div>
      </footer>
    </form>`;
  document.querySelector('#classifyPanelHost').append(dialog);
  const get = id => dialog.querySelector('#classify'+id);
  const trigger = document.querySelector('#classifyBtn');
  const locale = document.querySelector('#uiLanguage');
  const texts = [...dialog.querySelectorAll('[data-en]')].map(el => [el, el.textContent]);
  let groups = new Map(), reading = false, invalidDxf = false, maskRequest = 0;
  let worker = null, output = null, choosingDestination = false, status = {th:'',en:''};
  let currentSource,job,layerSource,exportKind;
  const usesReference=()=>get('UseReference').checked;
  const canSaveDirect = typeof window.showSaveFilePicker === 'function';
  get('DirectRow').hidden = !canSaveDirect;
  const lang = () => locale.value === 'en' ? 'en' : 'th';
  const localized = (th,en) => lang() === 'th' ? th : en;
  const num = n => n.toLocaleString(lang() === 'th' ? 'th-TH' : 'en-US');

  function showStatus(th, en, error = false) {
    status = {th,en};
    get('Status').textContent = status[lang()];
    get('Status').classList.toggle('error',error);
  }

  function previewResult(result){
    if(!result.result.classes.length)return;
    if(!focusPreview(result.previewLayer)){
      result.previewLayer=showPreview(result.name,result.result,{source:result.source,reference:result.reference,groundOnly:result.groundOnly,settings:result.settings,masks:result.masks});
    }
    syncExportAction();
  }

  function renderResult() {
    if (!output) return;
    const {inScope,total,changed,covered,counts,automatic,stockpileInExport} = output.result;
    const coverage = (100*covered/inScope).toFixed(1);
    get('Summary').textContent = automatic?localized(
      `ประมวลผลอัตโนมัติ ${num(inScope)} จุด · เปลี่ยนคลาส ${num(changed)} จุด`,
      `${num(inScope)} points processed automatically · ${num(changed)} labels changed`,
    ):localized(
      `ในขอบเขต ${num(inScope)} / ${num(total)} จุด · เปลี่ยนคลาส ${num(changed)} จุด · มี Ground อ้างอิง ${coverage}%`,
      `${num(inScope)} / ${num(total)} points in scope · ${num(changed)} classes changed · ${coverage}% with Ground support`,
    );
    if(automatic&&counts[POSSIBLE_STOCKPILE]&&!stockpileInExport) get('Summary').textContent+=localized(
      ' · กองวัสดุที่คาดพบแสดงใน Preview สำหรับ LAS รูปแบบนี้',
      ' · Possible stockpiles appear in the preview for this LAS format.',
    );
    get('Counts').replaceChildren(...counts.flatMap((count,code) => {
      if (!count) return [];
      const item = document.createElement('li');
      const swatch = document.createElement('i');
      swatch.style.background = `rgb(${(palette[code] || [175,175,175]).join(',')})`;
      const value = document.createElement('b');
      value.textContent = num(count);
      if(code===POSSIBLE_STOCKPILE){
        item.append(swatch,localized('อาจเป็นกองวัสดุ','Possible stockpile'),value);
        return [item];
      }
      item.append(swatch, `${code} · ${classLabels[code] || localized('คลาสเดิม','Source class')}`,value);
      return [item];
    }));
  }

  function renderLanguage() {
    for (const [el,thai] of texts) el.textContent = localized(thai,el.dataset.en);
    for (const opt of get('Masks').querySelectorAll('option')) opt.textContent = localized(...roles[opt.value]);
    get('Status').textContent = status[lang()];
    renderResult();
  }

  function busy(on) {
    get('Inputs').disabled = on;
    get('Run').disabled = on || (usesReference()&&(reading||invalidDxf));
    get('Save').disabled = on;
    get('ExportSelected').disabled=on;
    get('SurfaceInputs').disabled=on;
    get('ExportSurface').disabled=on;
    get('Cancel').hidden = !on;
    get('Cancel').disabled = false;
    get('Progress').hidden = !on;
    if (on) get('Progress').removeAttribute('value');
  }

  function renderMasks() {
    const root = get('Masks');
    root.replaceChildren();
    root.hidden = !groups.size;
    for (const [layer,polygons] of groups) {
      const row = document.createElement('label');
      const title = document.createElement('span');
      title.textContent = `${layer} · ${polygons.length}`;
      const role = document.createElement('select');
      role.dataset.layer = layer;
      for (const [value,names] of Object.entries(roles)) role.add(new Option(localized(...names),value));
      role.value = defaultRole(layer);
      row.append(title,role);
      root.append(row);
    }
  }

  async function loadMasks() {
    const request = ++maskRequest;
    const file = get('Dxf').files[0];
    reading = Boolean(file);
    invalidDxf = false;
    groups = new Map();
    renderMasks();
    busy(Boolean(worker));
    if (!file) {
      showStatus('','');
      return;
    }
    showStatus('กำลังอ่านขอบเขต DXF…','Reading DXF polygons…');
    try {
      const loaded = await readMasks(file);
      if (request !== maskRequest) return;
      if (!loaded.size) throw new Error('DXF has no closed planar polylines.');
      groups = loaded;
      renderMasks();
      showStatus('เลือกประเภทขอบเขตจากแต่ละเลเยอร์ DXF','Assign a role to each DXF layer.');
    } catch (error) {
      if (request !== maskRequest) return;
      invalidDxf = true;
      showStatus(`อ่าน DXF ไม่สำเร็จ · ${error.message}`,`DXF could not be read · ${error.message}`,true);
    } finally {
      if (request === maskRequest) {
        reading = false;
        busy(Boolean(worker));
      }
    }
  }

  function disposeOutput() {
    if (!output) return;
    if (output.url) URL.revokeObjectURL(output.url);
    if (output.storageKey) {
      const key = output.storageKey;
      navigator.storage.getDirectory().then(root => root.removeEntry(key)).catch(() => {});
    }
  }

  function onMessage({data}) {
    if (data.type === 'progress') {
      const progress = get('Progress');
      if (data.total) progress.value = data.done / data.total;
      else progress.removeAttribute('value');
      if(data.phase==='triangulate')showStatus('กำลังสร้างสามเหลี่ยม TIN…','Building TIN triangles…');
      else if (data.phase === 'headers') showStatus('กำลังอ่านหัวไฟล์ LAS…','Reading LAS headers…');
      else if (data.phase === 'estimate') showStatus(
        `กำลังอ่านระดับจุด · ${num(data.done)} / ${num(data.total)}`,
        `Reading point elevations · ${num(data.done)} / ${num(data.total)}`);
      else if(data.phase === 'terrain') showStatus('กำลังประเมินพื้นดินและวัตถุ…','Estimating terrain and objects…');
      else if (data.phase === 'ground') showStatus(
        `กำลังอ่าน Ground · ${num(data.done)} / ${num(data.total)} จุด`,
        `Reading Ground · ${num(data.done)} / ${num(data.total)} points`);
      else if(exportKind==='landxml')showStatus(
        `กำลังอ่านจุดสำหรับ Surface · ${num(data.done)} / ${num(data.total)} จุด`,
        `Reading Surface points · ${num(data.done)} / ${num(data.total)} points`);
      else if(exportKind==='selected')showStatus(
        `กำลังเตรียม LAS · ${num(data.done)} / ${num(data.total)} จุด`,
        `Preparing LAS · ${num(data.done)} / ${num(data.total)} points`);
      else showStatus(`กำลังจำแนก · ${num(data.done)} / ${num(data.total)} จุด`,
        `Classifying · ${num(data.done)} / ${num(data.total)} points`);
      return;
    }
    worker = null;
    busy(false);
    if(data.type==='done'&&exportKind==='landxml'){
      try {
        const {positions,indices}=data.result;
        showSurface({ ...data.result, file:data.file, sourceLayerId:job.layerId });
        showStatus(`สร้าง Surface แล้ว · ${num(positions.length/3)} จุด · ${num(indices.length/3)} สามเหลี่ยม`,
          `Surface created · ${num(positions.length/3)} points · ${num(indices.length/3)} triangles`);
      } catch(error) {
        showStatus(`เปิด Surface ไม่สำเร็จ · ${error.message}`,`Could not open Surface · ${error.message}`,true);
      }
      return;
    }
    if(data.type==='done'&&exportKind==='selected'){
      const name=data.savedName||selectedName(job.source);
      const count=num(data.result.exportedCount);
      const link=get('DownloadSelected');
      if(data.file){
        link.href=URL.createObjectURL(data.file);
        link.download=name;
        link.hidden=false;
        showStatus(`เตรียม LAS แล้ว ${count} จุด · กดดาวน์โหลด LAS คลาสที่เลือก`,
          `LAS ready · ${count} points · Click Download selected LAS`);
      }else{
        showStatus(`บันทึก ${name} แล้ว · ${count} จุด`,`Saved ${name} · ${count} points`);
      }
      return;
    }
    if (data.type === 'done') {
      const previousPreview=exportKind==='full'?output?.previewLayer:null;
      clearDownload('DownloadSelected');
      disposeOutput();
      const name = data.savedName || resultName(job.source);
      output = {...data,...job,name,previewLayer:previousPreview, url:data.file ? URL.createObjectURL(data.file) : null};
      const link = get('Download');
      link.hidden = !output.url;
      get('Save').hidden = !data.previewOnly;
      if (output.url) {
        link.href = output.url;
        link.download = name;
      } else {
        link.removeAttribute('href');
      }
      get('Result').hidden = false;
      get('Preview').hidden = !data.result.classes.length;
      get('Preview').disabled = false;
      if (data.savedName) showStatus(`บันทึก ${name} แล้ว`,`Saved ${name}.`);
      else showStatus('จำแนกเสร็จแล้ว','Classification complete.');
      renderResult();
      if(!previousPreview&&!document.querySelector('#classifyTools').hidden)previewResult(output);
    } else if (data.type === 'cancelled') {
      showStatus('ยกเลิกการจำแนกแล้ว','Classification cancelled.');
    } else if(exportKind==='landxml'){
      showStatus(`สร้าง Surface ไม่สำเร็จ · ${data.message}`,`Surface creation failed · ${data.message}`,true);
    } else if(exportKind==='selected'){
      showStatus(`Export LAS ไม่สำเร็จ · ${data.message}`,`LAS export failed · ${data.message}`,true);
    } else {
      showStatus(`จำแนกไม่สำเร็จ · ${data.message}`,`Classification failed · ${data.message}`,true);
    }
  }

  function resultName(source) {
    return `${source.name.replace(/\.las$/i,'')}-classified.las`;
  }

  const selectedName=source=>`${source.name.replace(/\.las$/i,'')}-selected-classes.las`;

  async function chooseDestination(source,reference,subset=false) {
    const handle = await window.showSaveFilePicker({
      suggestedName:subset?selectedName(source):resultName(source),
      types:[{description:'LAS point cloud',accept:{'application/octet-stream':['.las']}}],
    });
    const selected = await handle.getFile();
    if ([source,reference].filter(Boolean).some(file => file.name === selected.name && file.size === selected.size &&
        file.lastModified === selected.lastModified)) {
      throw new Error('Choose a new destination instead of either input LAS.');
    }
    return handle;
  }

  function selectedSource() {
    return get('Source').files[0] || layerSource;
  }

  function syncSource() {
    currentSource=selectedSource();
    const label=get('ActiveSource');
    label.hidden=!layerSource||Boolean(get('Source').files[0]);
    label.textContent=layerSource?localized(`จาก Viewer · ${layerSource.name}`,`From viewer · ${layerSource.name}`):'';
  }

  function updateMode() {
    const advanced=usesReference();
    get('ReferenceFields').hidden=get('ReferenceSettings').hidden=!advanced;
    get('Ground').required=get('Crs').required=advanced;
    busy(Boolean(worker));
  }

  function clearDownload(id) {
    const link=get(id);
    const oldUrl=link.getAttribute('href');
    if(oldUrl)setTimeout(()=>URL.revokeObjectURL(oldUrl),60_000);
    link.removeAttribute('href');
    link.hidden=true;
  }

  function syncExportAction() {
    // Keep the action available when the tab has a prior result so it can
    // explain how to restore the correct selection.
    const source=getSelectedExport();
    get('ExportSelected').hidden=!(source||output);
  }

  async function run(kind) {
    const saving=Boolean(kind);
    if(worker||choosingDestination||(!saving&&usesReference()&&(reading||invalidDxf)))return;
    const isSurface=kind==='landxml';
    const selectedExport=kind==='selected'||isSurface?getSelectedExport():null;
    const base=kind==='selected'||isSurface?selectedExport:output;
    let surface;
    if(isSurface){
      const cell=get('SurfaceCell'),edge=get('SurfaceEdge');
      const continuous=get('SurfaceConnectivity').value==='continuous';
      surface={cellSize:cell.valueAsNumber,maxEdge:continuous?null:edge.valueAsNumber};
      if(!Number.isFinite(surface.cellSize)||!cell.checkValidity()||
          (!continuous&&(!Number.isFinite(surface.maxEdge)||!edge.checkValidity()))){
        showStatus('ตรวจค่าระยะกริดและขอบสามเหลี่ยมในตั้งค่า TIN Surface',
          'Check grid spacing and maximum triangle edge in TIN Surface settings.',true);
        return;
      }
      showStatus('กำลังเตรียม Surface จากคลาสที่เปิดอยู่…','Preparing Surface from visible classes…');
    }
    if(kind==='selected'||isSurface){
      if(!isSurface)clearDownload('DownloadSelected');
      if(!selectedExport){
        showStatus('เลือกชั้น Point Cloud LAS หรือผล Classify ในรายการชั้นข้อมูลก่อน',
          'Select a LAS layer or classification preview from the layer list first.',true);
        return;
      }
      if(!selectedExport.exportCodes.length){
        showStatus('เปิดอย่างน้อยหนึ่งคลาสในตัวกรองก่อนดำเนินการ','Show at least one class in the filter first.',true);
        return;
      }
    }
    const source=saving?base?.source:currentSource;
    const reference=saving?base?.reference:usesReference()?get('Ground').files[0]:null;
    if(!source){
      showStatus('เลือกไฟล์ LAS ต้นฉบับก่อน','Select a source LAS file first.',true);
      get('Source').focus();
      return;
    }
    if(!saving&&usesReference()&&!get('Form').reportValidity())return;
    const direct=!isSurface&&canSaveDirect&&(kind==='full'||get('Direct').checked);
    if(kind==='selected')showStatus('กำลังเตรียม LAS สำหรับคลาสที่เปิดอยู่…','Preparing LAS for visible classes…');
    let destination;
    if(direct){
      choosingDestination=true;
      get('Run').disabled=get('Save').disabled=get('ExportSelected').disabled=get('ExportSurface').disabled=true;
      try {
        destination=await chooseDestination(source,reference,kind==='selected');
      } catch(error) {
        if(error.name==='AbortError')showStatus('ยกเลิกการเลือกไฟล์ปลายทาง','Save location selection cancelled.');
        else showStatus(`เลือกไฟล์ปลายทางไม่สำเร็จ · ${error.message}`,`Could not open output file · ${error.message}`,true);
        return;
      } finally {
        choosingDestination=false;
        busy(false);
      }
    }
    const masks={};
    if(reference&&!saving){
      for(const select of get('Masks').querySelectorAll('select')){
        if(select.value!=='skip') (masks[select.value]??=[]).push(...groups.get(select.dataset.layer));
      }
    }
    const groundOnly=saving?base.groundOnly:get('GroundOnly').checked;
    const settings=saving?base.settings:{cell:+get('Cell').value,tolerance:+get('Tolerance').value,radius:+get('Radius').value};
    exportKind=kind;
    job=selectedExport?{...selectedExport,previewLimit:1}:
      {source,reference,groundOnly,settings,masks:saving?base.masks:masks};
    const previewOnly=!saving&&!reference&&!direct&&source.size>256*1024**2;
    try {
      worker = new Worker(new URL('./classification-worker.js',import.meta.url),{type:'module'});
    } catch(error) {
      onMessage({data:{type:'error',message:error.message}});
      return;
    }
    const activeWorker = worker;
    const onFailure = () => {
      activeWorker.terminate();
      onMessage({data:{type:'error',message:'The classification worker stopped unexpectedly.'}});
    };
    worker.onerror = onFailure;
    worker.onmessageerror = onFailure;
    worker.onmessage = event => {
      onMessage(event);
      if (event.data.type !== 'progress') {
        // Let the worker finish removing a cancelled or failed temporary export.
        activeWorker.postMessage({type:'close'});
      }
    };
    busy(true);
    if(!selectedExport)showStatus('กำลังเริ่มจำแนก…','Starting classification…');
    try {
      worker.postMessage({type:'run',destination,previewOnly,surface,editOnly:job.editOnly,input:job});
    } catch(error) {
      activeWorker.terminate();
      onMessage({data:{type:'error',message:error.message}});
    }
  }
  get('Form').addEventListener('submit',event=>{event.preventDefault();void run();});
  get('Save').addEventListener('click',()=>void run('full'));
  get('ExportSelected').addEventListener('click',()=>void run('selected'));
  get('ExportSurface').addEventListener('click',()=>void run('landxml'));
  get('SurfaceConnectivity').addEventListener('change',event=>{
    const continuous=event.target.value==='continuous';
    get('SurfaceEdgeRow').hidden=continuous;
    get('SurfaceEdge').disabled=continuous;
    get('ContinuousHint').hidden=!continuous;
  });
  get('UseReference').addEventListener('change',updateMode);
  updateMode();
  get('Cancel').addEventListener('click',() => {
    worker?.postMessage({type:'cancel'});
    get('Cancel').disabled = true;
    showStatus('กำลังยกเลิก…','Cancelling…');
  });
  get('Preview').addEventListener('click',() => {
    try {
      previewResult(output);
    } catch (error) {
      showStatus(`แสดงผลไม่สำเร็จ · ${error.message}`,`Preview failed · ${error.message}`,true);
    }
  });
  get('Dxf').addEventListener('change',loadMasks);
  get('Source').addEventListener('change',syncSource);
  locale.addEventListener('change',()=>{renderLanguage();syncSource();});
  function syncViewerSource(){
    const selected=getSelectedFile();
    if(selected&&selected!==layerSource)get('Source').value='';
    if(selected||!output)layerSource=selected;
    syncSource();
    syncExportAction();
  }
  document.querySelector('#classifyTab').addEventListener('click',syncViewerSource);
  const summary=document.querySelector('#classifyTools');
  new MutationObserver(()=>{if(!summary.hidden)syncViewerSource();}).observe(summary,{attributes:true,attributeFilter:['hidden']});
  trigger.addEventListener('click',() => {
    openTab();
    syncViewerSource();
    renderLanguage();
    if(getSelectedFile()&&!usesReference())void run();
  });
  return ()=>{if(!summary.hidden)syncViewerSource();};
}
