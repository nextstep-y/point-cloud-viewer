import * as THREE from 'three';
import {isPointDeleted, preparePointEdits} from './classification.js';
import './point-edit.css';

export function setupPointEditor({scene,canvas,camera,controls,selected,origin,refreshPoints,invalidate,download,toast}) {
  const $ = id => document.getElementById(id);
  const panel = $('pointEditor');
  const start = $('pointEditStart'), apply = $('pointEditApply'), cancel = $('pointEditCancel');
  const undo = $('pointEditUndo'), save = $('pointEditExport'), status = $('pointEditStatus');
  const low = $('pointEditLow'), high = $('pointEditHigh');
  const viewButtons = [...document.querySelectorAll('[data-view]')];
  const geometry = new THREE.BufferGeometry();
  const style = {color:0xffad55,depthTest:false,depthWrite:false,fog:false,transparent:true};
  const outline = new THREE.LineLoop(geometry,new THREE.LineBasicMaterial(style));
  const vertices = new THREE.Points(geometry,new THREE.PointsMaterial({...style,size:6,sizeAttenuation:false}));
  const overlay = new THREE.Group();
  overlay.add(outline,vertices);
  for (const object of overlay.children) {
    object.frustumCulled=false;
    object.renderOrder=100;
  }
  overlay.visible=false;
  scene.add(overlay);

  const topCamera = new THREE.OrthographicCamera();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0,0,1));
  const cursor = new THREE.Vector2();
  const hit = new THREE.Vector3();
  const zero = new THREE.Vector3();
  let draft, exporting;

  function render() {
    const layer = selected();
    panel.hidden = layer?.type !== 'point';
    if (panel.hidden) return;
    if (draft && draft.layer !== layer) endDraft();
    const edits = layer.pointEdits || [];
    const canExport = layer.sourceFile || layer.classificationJob;
    $('pointEditOptions').hidden = !draft;
    start.hidden = !!draft;
    apply.disabled = !draft || draft.vertices.length < 3;
    start.disabled = exporting?.layer === layer;
    undo.disabled = !edits.length || !!draft || exporting?.layer === layer;
    save.disabled = !canExport || !edits.length || !!draft || !!exporting;
    save.hidden = !canExport;
    status.textContent = draft ? `คลิกกำหนดขอบเขตจากมุม TOP · ${draft.vertices.length} จุดมุม`
      : exporting?.layer === layer ? exporting.message
      : layer.pointEditMessage || (edits.length
        ? `ลบจุดที่แสดงแล้ว ${layer.pointEditRemoved.toLocaleString()} จุด · ${edits.length} ครั้ง`
        : '');
  }

  function viewCamera() {
    if (!draft) return camera;
    const height = camera.position.distanceTo(controls.target) *
      Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
    const width = height * camera.aspect;
    topCamera.left = -width;
    topCamera.right = width;
    topCamera.top = height;
    topCamera.bottom = -height;
    topCamera.near = camera.near;
    topCamera.far = camera.far;
    topCamera.position.copy(camera.position);
    topCamera.quaternion.copy(camera.quaternion);
    topCamera.updateProjectionMatrix();
    topCamera.updateMatrixWorld();
    return topCamera;
  }

  function endDraft() {
    if (!draft) return;
    controls.enableRotate = draft.rotate;
    draft = null;
    overlay.visible = false;
    canvas.classList.remove('point-edit-drawing');
    invalidate();
  }

  function cancelDraft() {
    endDraft();
    render();
  }

  function refresh(layer) {
    const geometry = layer.object.geometry;
    const position = geometry.getAttribute('position');
    const edits = preparePointEdits(layer.pointEdits);
    const anchor = layer.anchor || zero;
    const deleted = edits.length ? new Uint8Array(position.count) : null;
    let removed = 0;
    for (let i = 0; deleted && i < deleted.length; i++) {
      if (isPointDeleted(edits,position.getX(i)+anchor.x,position.getY(i)+anchor.y,position.getZ(i)+anchor.z)) {
        deleted[i] = 1;
        removed++;
      }
    }
    geometry.userData.deletedPoints = deleted;
    layer.pointEditRemoved = removed;
    layer.pointEditMessage = null;
    refreshPoints(layer);
    render();
  }

  start.onclick = () => {
    const layer = selected();
    if (!layer?.object.visible) {
      toast('เปิดการแสดงชั้นข้อมูลก่อนเลือกจุด',true);
      return;
    }
    viewButtons.find(button => button.dataset.view === 'top').click();
    draft = {layer,vertices:[], elevation:controls.target.z+origin.z, rotate:controls.enableRotate};
    controls.enableRotate = false;
    low.value = high.value = '';
    canvas.classList.add('point-edit-drawing');
    render();
    invalidate();
  };
  apply.onclick = () => {
    if (!draft || draft.vertices.length < 3 || !low.reportValidity() || !high.reportValidity()) return;
    const {layer,vertices} = draft;
    const edit = {vertices,low:low.value === '' ? null : low.valueAsNumber,
      high:high.value === '' ? null : high.valueAsNumber};
    try {
      preparePointEdits([edit]);
    } catch (error) {
      toast(error.message === 'Invalid elevation range.'
        ? 'ตรวจสอบให้ระดับ Z ต่ำสุดไม่เกินระดับ Z สูงสุด'
        : 'ขอบเขตต้องมีพื้นที่ กรุณาวาดใหม่',true);
      return;
    }
    (layer.pointEdits ??= []).push(edit);
    endDraft();
    refresh(layer);
  };
  cancel.onclick = cancelDraft;
  undo.onclick = () => {
    const layer = selected();
    layer.pointEdits.pop();
    refresh(layer);
  };
  for (const button of [...viewButtons,$('fitView'),$('fitSelected'),$('pivotBtn')]) {
    button.addEventListener('click',cancelDraft);
  }
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && draft) cancelDraft();
  });

  save.onclick = async () => {
    const layer = selected();
    const classification = layer.classificationJob;
    const source = classification?.source || layer.sourceFile;
    const name = source.name.replace(/\.las$/i,classification ? '-classified-edited.las' : '-edited.las');
    const pointEdits = layer.pointEdits.slice();
    exporting = {layer,message:'กำลังเตรียมไฟล์ LAS…'};
    render();
    let worker;
    try {
      let destination;
      if (source.size > 256*1024**2 && typeof window.showSaveFilePicker === 'function') {
        destination = await window.showSaveFilePicker({suggestedName:name,types:[
          {description:'LAS point cloud',accept:{'application/octet-stream':['.las']}},
        ]});
        const file = await destination.getFile();
        if ([source,classification?.reference].some(input => input && input.name === file.name &&
            input.size === file.size && input.lastModified === file.lastModified)) {
          throw new Error('กรุณาเลือกชื่อไฟล์ใหม่เพื่อเก็บไฟล์ต้นฉบับ');
        }
      }
      worker = new Worker(new URL('./classification-worker.js',import.meta.url),{type:'module'});
      const data = await new Promise((resolve,reject) => {
        const failed = () => reject(new Error('การสร้างไฟล์ LAS หยุดลง'));
        worker.onerror = worker.onmessageerror = failed;
        worker.onmessage = ({data}) => {
          if (data.type === 'progress') {
            if (data.total) {
              exporting.message = `กำลังส่งออก LAS · ${data.done.toLocaleString()} / ${data.total.toLocaleString()} จุด`;
              render();
            }
          } else if (data.type === 'done') resolve(data);
          else reject(new Error(data.message));
        };
        worker.postMessage({type:'run',destination,editOnly:!classification,
          input:{...classification,source,pointEdits,previewLimit:1}});
      });
      if (data.file) download(data.file,name);
      const removed = data.result.total-data.result.exportedCount;
      layer.pointEditMessage = `ส่งออก ${data.savedName || name} · ลบ ${removed.toLocaleString()} จุด`;
    } catch (error) {
      if (error.name !== 'AbortError') toast(`ส่งออก LAS ไม่สำเร็จ · ${error.message}`,true);
    } finally {
      worker?.postMessage({type:'close'});
      exporting = null;
      render();
    }
  };

  return {
    render,
    viewCamera,
    cancelDraft,
    drawing: () => !!draft,
    click(event) {
      if (!draft || event.button !== 0) return false;
      const rect = canvas.getBoundingClientRect();
      cursor.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);
      ray.setFromCamera(cursor,viewCamera());
      plane.constant = origin.z-draft.elevation;
      if (!ray.ray.intersectPlane(plane,hit)) return true;
      draft.vertices.push([hit.x+origin.x,hit.y+origin.y]);
      geometry.dispose();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(
        draft.vertices.flatMap(([x,y]) => [x-origin.x,y-origin.y,draft.elevation-origin.z]),3));
      overlay.visible = true;
      render();
      invalidate();
      return true;
    },
  };
}
