import * as THREE from 'three';
import {loadParcelLayer,parcelPanel,setParcelOpacity} from './parcel-layer.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {drawPiers,pierBox} from './parcel-rail.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree, CENTER } from 'three-mesh-bvh';
import { load } from '@loaders.gl/core';
import { LASLoader } from '@loaders.gl/las';
import { sampleUncompressedLas, POSSIBLE_STOCKPILE, classLabels } from './classification.js';
import proj4 from 'proj4';
import DxfParser from 'dxf-parser';
import { jsPDF } from 'jspdf';
import { buildAlignment, pointAtStation, stationValues, profileCsv, profileDxf } from './profile-tools.js';
import './style.css';
import './measure.css';
import './profile.css';
import './class-filter.css';
import './workspace-tabs.css';
import { openGeoTiff,isColorImage,projectedImageMapping,makeOrthoCanvas } from './ortho-geotiff.js';
import { setupPointEditor } from './point-edit.js';
import { setupClassification } from './classification-panel.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

document.querySelector('#app').innerHTML = `
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="Survey Cloud home"><span class="brand-mark">SC</span><span><b>SURVEY CLOUD</b><small>COORDINATE VIEWER</small></span></a>
      <div class="project"><span class="status-dot"></span><span><small>PROJECT</small><b>Untitled survey</b></span></div>
      <div class="header-actions"><select id="uiLanguage" class="language-select" aria-label="Language"><option value="th">ไทย</option><option value="en">English</option></select><button class="icon-btn" id="helpBtn" title="วิธีใช้งาน">?</button><button class="secondary classify-tool" id="classifyBtn">Classify</button><button class="primary" id="addDataTop">＋ เพิ่มข้อมูล</button></div>
    </header>
    <main>
      <aside class="sidebar" id="layerSidebar"><div id="layerManager">
        <section class="side-head"><div><span class="eyebrow">DATA MANAGER</span><h1>ชั้นข้อมูล</h1></div><button class="mini-add" id="addDataSide">＋</button></section>
        <div class="drop-zone" id="dropZone"><div class="upload-icon">↥</div><b>วางไฟล์ที่นี่</b><span>หรือคลิกเพื่อเลือกไฟล์</span><small>LAS · LAZ · PLY · GLB · GLTF · OBJ · STL · DXF · PNRGIS · LandXML · TIF DEM</small></div>
        <input id="fileInput" type="file" multiple accept=".las,.laz,.ply,.glb,.gltf,.obj,.stl,.dxf,.pnrgis,.xml,.tif,.tiff" hidden />
        <div class="layers" id="layers"><div class="empty-layer"><span>◇</span><p>ยังไม่มีชั้นข้อมูล</p><small>นำเข้า Point Cloud, Mesh หรือ DXF เพื่อเริ่มต้น</small></div></div>
        </div>
      </aside>
      <section class="viewport-wrap">
        <div id="viewport"></div>
        <div class="view-tools"><button data-view="top" title="Top view">TOP</button><button data-view="iso" class="active" title="Isometric view">ISO</button><button id="fitView" class="fit-all" title="Zoom ดูทุกชั้นข้อมูล">⌗ ดูทั้งหมด</button><button id="skyBtn" class="sky-button active" title="สลับพื้นหลังท้องฟ้าและพื้นหลังมืด">☀ Sky</button><button id="autoPivotBtn" class="pivot-button active" title="หมุนรอบพื้นผิวใต้เมาส์โดยอัตโนมัติ">⟳ Auto Pivot</button><button id="pivotBtn" class="pivot-button" title="ย้ายจุดศูนย์กลางการหมุนและซูมด้วยตนเอง">◎ ตั้งศูนย์</button></div>
        <div class="compass"><span>N</span><i></i></div>
        <div class="welcome" id="welcome"><span class="eyebrow">SURVEY-GRADE 3D WORKSPACE</span><h2>ตรวจสอบโมเดลใน<br><em>พิกัดจริง</em></h2><p>รวม Point Cloud, Mesh และแบบ DXF ไว้ในพื้นที่เดียว พร้อมปรับค่าระดับแบบเรียลไทม์</p><button class="primary large" id="startBtn">＋ นำเข้าข้อมูลแรก</button><div class="format-row"><span><i class="cyan"></i>POINT CLOUD</span><span><i class="amber"></i>MESH MODEL</span><span><i class="red"></i>DXF DRAWING</span></div></div>
        <div class="loading" id="loading" hidden><span></span><b>กำลังประมวลผลไฟล์…</b></div>
        <div class="recovery" id="recovery" hidden><span></span><b>กำลังกู้คืนการแสดงผล 3D…</b></div>
        <div class="coordinate-warning" id="coordinateWarning" hidden><div><b>ตำแหน่งข้อมูลอาจไม่ตรงกัน</b><p id="coordinateWarningText"></p></div><button id="warningFitNew">ดูไฟล์ใหม่</button><button id="warningFitAll">ดูทั้งหมด</button><button id="warningClose">×</button></div>
        <div class="coord-readout"><span id="readE">E —</span><span id="readN">N —</span><span id="readZ">Z —</span></div>
      </section>
      <aside class="properties workspace-tools">
        <div class="workspace-tabs" role="tablist" aria-label="Workspace">
          <button id="layersTab" type="button" role="tab" aria-controls="layersTools" aria-selected="true">ชั้นข้อมูล</button>
          <button id="coordinatesTab" type="button" role="tab" aria-controls="coordinatesTools" aria-selected="false" tabindex="-1">พิกัด</button>
          <button id="measurementTab" type="button" role="tab" aria-controls="measurementTools" aria-selected="false" tabindex="-1">การวัด</button>
          <button id="classifyTab" type="button" role="tab" aria-controls="classifyTools" aria-selected="false" tabindex="-1">Classify</button>
          <button id="parcelTab" type="button" role="tab" aria-controls="parcelTools" aria-selected="false" tabindex="-1">ข้อมูลแปลง</button>
        </div>
        <section id="layersTools" role="tabpanel" aria-labelledby="layersTab">
        <div id="mobileLayerManager"></div>
        <div class="properties-head"><span class="eyebrow">INSPECTOR</span><h2>คุณสมบัติ</h2></div>
        <div id="noSelection" class="no-selection"><div>⌁</div><b>ยังไม่ได้เลือกชั้นข้อมูล</b><p>เลือกชั้นข้อมูลทางซ้ายเพื่อดูรายละเอียดและปรับค่าระดับ</p></div>
        <div id="propertyPanel" hidden>
          <div class="selected-name"><span id="selectedType">DXF</span><b id="selectedName"></b></div>
          <label class="field">ชื่อชั้นข้อมูล<input id="layerName" type="text"></label>
          <div class="property-group" id="elevationGroup"><div class="group-title"><b>ค่าระดับ DXF</b><span>WORLD Z</span></div><label class="big-number"><input id="elevation" type="number" step="0.001" value="0"><span>m</span></label><input id="elevationRange" type="range" min="-50" max="50" value="0" step="0.01"><div class="range-labels"><span>−50 m</span><span>+50 m</span></div><div class="nudge"><button data-nudge="-1">−1.00</button><button data-nudge="-0.1">−0.10</button><button data-nudge="0.1">+0.10</button><button data-nudge="1">+1.00</button></div><button class="secondary" id="resetElevation">คืนค่าระดับเดิม</button></div>
          <div class="property-group dxf-detail" id="dxfDetail"><div class="group-title"><b>รายละเอียด DXF</b><span>CAD LAYERS</span></div><label class="dxf-color">สีทั้งไฟล์<input id="dxfColor" type="color" value="#ff6b5d"></label><div class="dxf-layer-list" id="dxfLayerList"></div><div class="entity-info" id="entityInfo"><span>SELECTED ENTITY</span><p>คลิกเส้น DXF บน Viewer เพื่อดูรายละเอียด</p></div></div>
          <div class="property-group"><div class="group-title"><b>การแสดงผล</b></div><label class="toggle-row">แสดงชั้นข้อมูล<input id="visibleToggle" type="checkbox" checked><i></i></label><label class="field" id="colorModeRow">รูปแบบสี<select id="colorMode"><option value="rgb">สีจริง RGB</option><option value="elevation">เฉดสีตามความสูง</option><option value="classification">เฉดสีตาม Classification</option></select></label><label class="field" id="meshDisplayRow">รูปแบบสี Surface<select id="meshDisplayMode"><option value="solid">สีพื้นผิว</option><option value="elevation">เฉดสีตามความสูง</option></select></label><label class="dxf-color" id="meshColorRow">สีพื้นผิว<input id="meshColor" type="color" value="#f0ad57"></label><div class="color-legend" id="colorLegend"></div><label class="field">ความโปร่งใส <span id="opacityValue">100%</span><input id="opacity" type="range" min="0" max="1" value="1" step="0.01"></label><label class="field" id="pointSizeRow">ขนาดจุด <span id="pointSizeValue">1.2 px</span><input id="pointSize" type="range" min="0.5" max="5" value="1.2" step="0.1"></label></div>
          <div class="property-group" id="orthoSettings" hidden>
            <div class="group-title"><b>ภาพออร์โธ GeoTIFF</b></div>
            <p class="hint" id="orthoInfo"></p>
            <label class="field">การวางภาพ<select id="orthoMode">
              <option value="auto">ระดับฐาน Point Cloud อัตโนมัติ</option>
              <option value="flat">กำหนดระดับภาพ</option>
              <option value="dem">วางแนบ Project DEM</option>
            </select></label>
            <label class="field" id="orthoZRow"><span id="orthoZLabel">ระดับภาพ (m)</span><input id="orthoZ" type="number" step="0.001"></label>
          </div>
          <div class="property-group info"><div><span>จำนวนองค์ประกอบ</span><b id="elementCount">—</b></div><div><span>ขอบเขต Z</span><b id="zBounds">—</b></div><div id="focusInfo" hidden><span>ขอบเขตเริ่มต้น</span><b>งานหลัก · ตัด outlier</b></div></div>
          <div class="property-group" id="pointEditor" hidden>
            <div class="group-title"><b>แก้ไขจุด Point Cloud</b></div>
            <button class="secondary" id="pointEditStart">วาดขอบเขตเลือกลบ</button>
            <div id="pointEditOptions" hidden>
              <div class="point-edit-elevations">
                <label class="field">Z ต่ำสุด<input id="pointEditLow" type="number" step="any"></label>
                <label class="field">Z สูงสุด<input id="pointEditHigh" type="number" step="any"></label>
              </div>
              <p class="hint">ลบทุกคลาสในขอบเขต เว้นช่อง Z ว่างเพื่อใช้ทุกระดับ</p>
              <div class="point-edit-actions">
                <button class="danger" id="pointEditApply" disabled>ลบจุด</button>
                <button class="secondary" id="pointEditCancel">ยกเลิก</button>
              </div>
            </div>
            <div class="point-edit-actions">
              <button class="secondary" id="pointEditUndo" disabled>ย้อนกลับ</button>
              <button class="secondary" id="pointEditExport" disabled>ส่งออก LAS</button>
            </div>
            <p class="hint" id="pointEditStatus" role="status"></p>
          </div>
          <div class="property-group" id="surfaceExport" hidden>
            <div class="group-title"><b>TIN Surface</b></div>
            <p class="hint" id="surfaceStats"></p>
            <a class="secondary surface-download" id="surfaceLandXml" download>Export Surface เป็น LandXML</a>
          </div>
          <button class="secondary inspector-fit" id="fitSelected">ซูมไปยังชั้นข้อมูลนี้</button>
          <button class="danger" id="removeLayer">ลบชั้นข้อมูล</button>
        </div>
        </section>
        <section id="coordinatesTools" role="tabpanel" aria-labelledby="coordinatesTab" hidden>
        <section class="coordinate-card">
          <div class="card-title"><span>◎</span><div><b>ระบบพิกัดโครงการ</b><small>LOCAL OR PROJECTED CRS</small></div></div>
          <div class="origin-grid"><label>Easting<input id="originX" type="number" step="any" value="0"></label><label>Northing<input id="originY" type="number" step="any" value="0"></label><label>Elevation<input id="originZ" type="number" step="any" value="0"></label></div>
          <button class="secondary" id="applyOrigin">กำหนด Local Origin</button>
          <div class="background-settings"><div class="card-title"><span>▧</span><div><b>พื้นหลังภูมิศาสตร์</b><small>PROJECT + REGIONAL TERRAIN</small></div></div><label class="crs-field">ระบบพิกัดโครงการ<select id="projectCrs"><option value="EPSG:3123" selected>PRS92 / Philippines Zone 3 (EPSG:3123)</option><option value="UTM">WGS84 / UTM</option></select></label><div class="background-grid" id="utmSettings" hidden><label>UTM Zone<input id="utmZone" type="number" min="1" max="60" value="51"></label><label>Hemisphere<select id="utmHemisphere"><option value="N" selected>North</option><option value="S">South</option></select></label></div><div class="regional-terrain"><label>วิวภูมิประเทศรอบโครงการ<select id="regionalRadius"><option value="2000">รัศมี 2 km · ละเอียด</option><option value="5000" selected>รัศมี 5 km · แนะนำ</option><option value="10000">รัศมี 10 km · ภาพรวม</option></select></label><button class="secondary" id="loadRegionalTerrain">โหลด Terrain รอบโครงการ</button><label class="toggle-row">แสดง Regional Terrain<input id="regionalVisible" type="checkbox" checked><i></i></label><div class="layer-offset"><label>Regional Terrain Offset (m)<input id="regionalOffset" type="number" step="0.001" value="0"></label><button class="secondary" id="applyRegionalOffset">ใช้</button><div class="offset-nudge"><button data-offset-target="regional" data-offset-step="-1">−1</button><button data-offset-target="regional" data-offset-step="-.1">−0.1</button><button data-offset-target="regional" data-offset-step=".1">+0.1</button><button data-offset-target="regional" data-offset-step="1">+1</button></div><small id="regionalOffsetStatus">Offset +0.000 m · Blend ที่ขอบ Project DEM</small></div><small id="regionalStatus">Mapzen Terrain + Esri Imagery · ยังไม่ได้โหลด</small></div><div class="background-grid"><label>รัศมี OSM<select id="osmRadius"><option value="300">300 m</option><option value="600" selected>600 m</option><option value="1000">1,000 m</option></select></label><label>แหล่งภาพโครงการ<select id="imageryProvider"><option value="esri" selected>Esri World Imagery</option><option value="maptiler">MapTiler Satellite</option></select></label><label>ขอบเขตภาพ<select id="imageryRadius"><option value="100">100 m · เหมาะกับ Zoom 19–20</option><option value="250" selected>250 m · แนะนำ</option><option value="600">600 m · ภาพรวม</option></select></label><label>ความละเอียด (Zoom)<select id="imageryZoom"><option value="14">14 · ประหยัดข้อมูล</option><option value="15">15</option><option value="16">16</option><option value="17" selected>17 · แนะนำ</option><option value="18">18 · ละเอียด</option><option value="19">19 · ละเอียดมาก</option><option value="20">20 · สูงสุดตามพื้นที่</option></select></label></div><label class="imagery-key" id="mapTilerKeyField" hidden>MapTiler Public API Key<input id="mapTilerKey" type="password" autocomplete="off" placeholder="ไม่บันทึกลง GitHub"><small>ใช้เฉพาะในหน่วยความจำของหน้าเว็บนี้</small></label><small id="imageryResolutionHint" class="imagery-resolution-hint">Zoom 17 · ประมาณ 1.17 m/px ที่เส้นศูนย์สูตร</small><label class="dem-picker">ภาพออร์โธ GeoTIFF<input id="orthoInput" type="file" accept=".tif,.tiff"><span>นำเข้าภาพตามพิกัดของไฟล์</span></label><label class="dem-picker">Project DEM GeoTIFF<input id="demInput" type="file" accept=".tif,.tiff"><span id="demStatus">ยังไม่ได้โหลด Project DEM</span></label><div class="project-dem-lock"><b>Project DEM เชื่อมกับ Point Cloud</b><span>Offset ปกติ 0.000 m · Esri Imagery ติดตามผิว DEM</span></div><details class="advanced-calibration"><summary>เครื่องมือแก้ระดับ Project DEM ขั้นสูง</summary><div class="vertical-calibration"><label>DEM Vertical Offset (m)<input id="demVerticalOffset" type="number" step="0.001" value="0"></label><button class="secondary" id="applyVerticalOffset">ใช้ Offset</button><label>ระดับจริงของ Control Point (m)<input id="controlElevation" type="number" step="0.001" placeholder="เช่น 102.450"></label><button class="secondary" id="calibrateTerrain">เลือกจุดบน DEM เพื่อปรับระดับ</button><small id="verticalStatus">Corrected Z = DEM Z + 0.000 m</small></div></details><label class="toggle-row background-toggle">แสดง Project Terrain<input id="terrainVisible" type="checkbox" checked><i></i></label><button class="secondary imagery-button" id="loadImagery">โหลดภาพโครงการ</button><label class="toggle-row background-toggle">แสดงภาพโครงการ<input id="imageryVisible" type="checkbox" checked><i></i></label><div class="layer-offset imagery-offset"><label>Project Esri Imagery Offset (m)<input id="imageryOffset" type="number" step="0.001" value="0"></label><button class="secondary" id="applyImageryOffset">ใช้</button><div class="offset-nudge"><button data-offset-target="imagery" data-offset-step="-1">−1</button><button data-offset-target="imagery" data-offset-step="-.1">−0.1</button><button data-offset-target="imagery" data-offset-step=".1">+0.1</button><button data-offset-target="imagery" data-offset-step="1">+1</button></div><small id="imageryOffsetStatus">Offset +0.000 m · อ้างอิงผิว Project DEM</small></div><button class="secondary" id="loadBackground">โหลดอาคารและถนน OSM</button><div class="osm-offsets"><div class="layer-offset"><label>OSM Buildings Offset (m)<input id="osmBuildingsOffset" type="number" step="0.001" value="0"></label><button class="secondary" id="applyOsmBuildingsOffset">ใช้</button><div class="offset-nudge"><button data-offset-target="buildings" data-offset-step="-1">−1</button><button data-offset-target="buildings" data-offset-step="-.1">−0.1</button><button data-offset-target="buildings" data-offset-step=".1">+0.1</button><button data-offset-target="buildings" data-offset-step="1">+1</button></div><small id="osmBuildingsOffsetStatus">Offset +0.000 m</small></div><div class="layer-offset"><label>OSM Roads Offset (m)<input id="osmRoadsOffset" type="number" step="0.001" value="0"></label><button class="secondary" id="applyOsmRoadsOffset">ใช้</button><div class="offset-nudge"><button data-offset-target="roads" data-offset-step="-1">−1</button><button data-offset-target="roads" data-offset-step="-.1">−0.1</button><button data-offset-target="roads" data-offset-step=".1">+0.1</button><button data-offset-target="roads" data-offset-step="1">+1</button></div><small id="osmRoadsOffsetStatus">Offset +0.000 m</small></div></div><label class="toggle-row background-toggle">แสดง OSM 3D<input id="backgroundVisible" type="checkbox" checked><i></i></label><small class="osm-credit">Terrain © Mapzen contributors · <span id="imageryCredit">Imagery © Esri and data providers</span> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></small></div>
          <label class="budget-field">POINT BUDGET<select id="pointBudget"><option value="500000">0.5 ล้าน · เร็ว</option><option value="1000000" selected>1 ล้าน · แนะนำ</option><option value="2000000">2 ล้าน · ละเอียด</option><option value="4000000">4 ล้าน · เครื่องแรง</option></select></label>
          <p class="hint">พิกัดจริงจะถูกเก็บไว้ครบถ้วน แต่เลื่อนใกล้จุดกำเนิดขณะเรนเดอร์เพื่อความแม่นยำ</p>
        </section>
        </section>
        <section id="measurementTools" role="tabpanel" aria-labelledby="measurementTab" hidden>
          <div class="workspace-measure-buttons"><button id="measureBtn" class="measure-button" title="Measure XYZ">↔ วัดระยะ</button><button id="volumeBtn" class="volume-button" title="วัดปริมาตรกองวัสดุ">▱ วัดปริมาตร</button><button id="earthworkBtn" class="volume-button" title="คำนวณดินตัดดินถมระหว่างสองพื้นผิว">▰ Cut / Fill</button><button id="profileBtn" class="profile-button" title="สร้าง Long Profile และ Cross Section">⌁ Profile</button></div>
        <div class="measure-panel" id="measurePanel" hidden><div class="measure-head"><b>MEASURE XYZ</b><button id="closeMeasure">×</button></div><p id="measureHint">เลื่อนเมาส์บนพื้นผิว แล้วคลิกจุดเริ่มต้น</p><div class="snap-row target-snap"><span>TARGET SNAP</span><button data-target-snap="surface" class="active">SURFACE</button><button data-target-snap="vertex">VERTEX</button></div><div class="snap-row"><span>AXIS SNAP</span><button data-axis="auto" class="active">AUTO</button><button data-axis="x">X</button><button data-axis="y">Y</button><button data-axis="z">Z</button><button data-axis="off">OFF</button></div><div class="measure-values"><div><span>ΔX</span><b id="deltaX">—</b></div><div><span>ΔY</span><b id="deltaY">—</b></div><div><span>ΔZ</span><b id="deltaZ">—</b></div><div><span>ระยะราบ</span><b id="distance2d">—</b></div><div class="total"><span>ระยะเอียง</span><b id="distance3d">—</b></div></div><button class="secondary" id="clearMeasure">วัดใหม่</button></div>
        <div class="volume-panel" id="volumePanel" hidden><div class="measure-head"><b>STOCKPILE VOLUME</b><button id="closeVolume">×</button></div><p id="volumeHint">คลิกจุดรอบฐานกองวัสดุอย่างน้อย 3 จุด</p><label class="volume-grid-field">Grid Cell<select id="volumeGrid"><option value="0.1">0.10 m · ละเอียดมาก</option><option value="0.25" selected>0.25 m · แนะนำ</option><option value="0.5">0.50 m · เร็ว</option><option value="1">1.00 m · ภาพรวม</option></select></label><div class="volume-actions"><button class="secondary" id="undoVolumePoint">ย้อนจุด</button><button class="secondary" id="calculateVolume">คำนวณ</button></div><div class="volume-values"><div><span>พื้นที่ฐาน</span><b id="volumeArea">—</b></div><div><span>จำนวน Cell</span><b id="volumeCells">—</b></div><div><span>Fill</span><b id="volumeFill">—</b></div><div><span>Cut</span><b id="volumeCut">—</b></div><div class="total"><span>ปริมาตรสุทธิ</span><b id="volumeNet">—</b></div><div><span>ความสูงสูงสุด</span><b id="volumeMaxHeight">—</b></div><div><span>Coverage</span><b id="volumeCoverage">—</b></div></div><div class="volume-report-fields"><label>Report Language<select id="volumeReportLanguage"><option value="en" selected>English</option><option value="th">ไทย</option></select></label><label>ชื่อกองวัสดุ<input id="stockpileName" type="text" placeholder="เช่น Sand Stockpile A"></label><label>ผู้สำรวจ<input id="volumeSurveyor" type="text" placeholder="ชื่อผู้สำรวจ"></label><label>หมายเหตุ<textarea id="volumeNotes" rows="2" placeholder="รายละเอียดเพิ่มเติม"></textarea></label></div><div class="volume-export-actions"><button class="secondary" id="exportVolumePdf">Export PDF</button><button class="secondary" id="exportVolumeCsv">Export CSV</button></div><button class="secondary clear-volume" id="clearVolume">ล้างขอบเขต</button><small>Base Surface: Best-fit plane from polygon boundary</small></div>
        <div class="volume-panel earthwork-panel" id="earthworkPanel" hidden><div class="measure-head"><b>SURFACE CUT / FILL</b><button id="closeEarthwork">×</button></div><p id="earthworkHint">เลือก Existing และ Design Surface ที่มีพื้นที่ซ้อนทับกัน</p><label class="volume-grid-field">Existing Surface<select id="existingSurface"></select></label><label class="volume-grid-field">Design Surface<select id="designSurface"></select></label><label class="volume-grid-field">Grid Cell<select id="earthworkGrid"><option value="0.25">0.25 m · ละเอียด</option><option value="0.5" selected>0.50 m · แนะนำ</option><option value="1">1.00 m · เร็ว</option><option value="2">2.00 m · ภาพรวม</option><option value="5">5.00 m · พื้นที่ใหญ่</option></select></label><div class="earthwork-boundary"><span>ขอบเขตคำนวณ</span><b id="earthworkBoundaryStatus">พื้นที่ซ้อนทับทั้งหมด</b><div class="earthwork-boundary-actions"><button class="secondary" id="drawEarthworkBoundary">วาด Polygon</button><button class="secondary" id="useSelectedDxfBoundary">ใช้ DXF ปิดที่เลือก</button><button class="secondary" id="clearEarthworkBoundary">ใช้พื้นที่ทั้งหมด</button></div></div><button class="secondary earthwork-calculate" id="calculateEarthwork">คำนวณ Cut / Fill</button><div class="volume-values"><div><span>พื้นที่คำนวณ</span><b id="earthworkArea">—</b></div><div><span>จำนวน Cell</span><b id="earthworkCells">—</b></div><div><span>Fill</span><b id="earthworkFill">—</b></div><div><span>Cut</span><b id="earthworkCut">—</b></div><div class="total"><span>ปริมาตรสุทธิ</span><b id="earthworkNet">—</b></div><div><span>ต่างระดับสูงสุด</span><b id="earthworkMax">—</b></div><div><span>Coverage</span><b id="earthworkCoverage">—</b></div></div><div class="volume-report-fields"><label>Report Language<select id="earthworkReportLanguage"><option value="en" selected>English</option><option value="th">ไทย</option></select></label><label>ชื่อโครงการ<input id="earthworkProject" type="text" placeholder="เช่น Area L Earthwork"></label><label>ผู้สำรวจ<input id="earthworkSurveyor" type="text" placeholder="ชื่อผู้สำรวจ"></label><label>หมายเหตุ<textarea id="earthworkNotes" rows="2" placeholder="รายละเอียดเพิ่มเติม"></textarea></label></div><button class="secondary earthwork-export" id="exportEarthworkPdf">Export / Print PDF</button><small>Fill = Design สูงกว่า Existing · Cut = Existing สูงกว่า Design</small></div>
        <div class="profile-panel" id="profilePanel" hidden><div class="measure-head"><b>PROFILE / CROSS SECTION</b><button id="closeProfile">×</button></div><p id="profileHint">คลิกบนพื้นผิวอย่างน้อย 2 จุดเพื่อวาด Alignment</p><div class="profile-settings"><label>Profile Interval (m)<input id="profileInterval" type="number" min="0.05" step="0.05" value="0.50"></label><label>Point Search Radius (m)<input id="profileSearchRadius" type="number" min="0.05" step="0.05" value="0.50"></label><label>Section Interval (m)<input id="sectionInterval" type="number" min="0.1" step="0.5" value="10"></label><label>Section Half Width (m)<input id="sectionHalfWidth" type="number" min="0.1" step="0.5" value="10"></label><label>Section Sample (m)<input id="sectionSample" type="number" min="0.05" step="0.05" value="0.50"></label></div><div class="profile-actions"><button class="secondary" id="undoProfilePoint">ย้อนจุด</button><button class="secondary" id="generateProfile">สร้าง Profile</button><button class="secondary" id="clearProfile">ล้าง</button></div><div class="profile-summary"><span>Length <b id="profileLength">—</b></span><span>Samples <b id="profileSamples">—</b></span><span>Sections <b id="profileSections">—</b></span></div><canvas id="longProfileChart" width="720" height="260"></canvas><label class="section-selector">Cross Section<select id="sectionSelect"></select></label><canvas id="crossSectionChart" width="720" height="230"></canvas><div class="profile-export"><button class="secondary" id="exportProfileDxf">Export DXF</button><button class="secondary" id="exportProfileCsv">Export CSV</button><button class="secondary" id="exportProfilePdf">Export PDF</button></div><small>DXF: 3D Alignment + Long Profile + Cross Sections · Units: metres</small></div>
        </section>
        <section id="classifyTools" role="tabpanel" aria-labelledby="classifyTab" hidden>
          <div id="classifyPanelHost"></div>
          <details open id="pointClassFilter" class="point-class-filter" hidden><summary>ตัวกรองประเภทจุด</summary><div class="point-class-actions"><button type="button" data-class-filter="all">แสดงทั้งหมด</button><button type="button" data-class-filter="none">ซ่อนทั้งหมด</button></div><div id="pointClassRows"></div><small id="pointClassCount" aria-live="polite"></small></details>
        </section>
        <section id="parcelTools" role="tabpanel" aria-labelledby="parcelTab" hidden>
          <div class="parcel-source">
            <label id="parcelSourceLabel" hidden>ชั้นแปลงที่ดิน<select id="parcelSource"></select></label>
            <p id="parcelEmpty">ยังไม่มีข้อมูลแปลง เลือกไฟล์ .pnrgis หรือ DXF แปลงที่ดิน PNR เพื่อเริ่มต้น</p>
            <button type="button" class="secondary" id="parcelImport">＋ นำเข้าข้อมูลแปลง</button>
            <input type="file" id="parcelFile" accept=".pnrgis,.dxf" hidden>
            <button type="button" class="secondary" id="parcelReveal" hidden>แสดงชั้นแปลงที่ซ่อนอยู่</button>
          </div>
          <div class="property-group" id="parcelPanel" hidden></div>
        </section>
      </aside>
    </main>
    <footer><span id="webglStatus"><i class="status-dot"></i> WebGL พร้อมใช้งาน</span><span>WORLD COORDINATES · METRES</span><span>Survey Cloud MVP 0.1</span></footer>
  </div>
  <div class="download-shelf" id="downloadShelf" hidden><div><b>ไฟล์พร้อมดาวน์โหลด</b><small id="downloadFileName"></small></div><a id="downloadAgain" href="#" download>ดาวน์โหลดอีกครั้ง</a><button id="closeDownloadShelf" aria-label="Close">×</button></div>
  <div class="toast" id="toast"></div>`;

const viewport = document.querySelector('#viewport');
const scene = new THREE.Scene();
const darkBackground=new THREE.Color(0x07100f),skyBackground=new THREE.Color(0x92bdd2);
scene.background = skyBackground;
scene.fog = new THREE.FogExp2(0xb8d3df, 0.00012);
const camera = new THREE.PerspectiveCamera(48, 1, 0.01, 1e8);
camera.position.set(35, -45, 32);
camera.up.set(0, 0, 1);
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.appendChild(renderer.domElement);
const skyMaterial=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,depthTest:false,fog:false,uniforms:{sunDirection:{value:new THREE.Vector3(-.38,-.32,.87).normalize()}},vertexShader:`varying vec3 vDirection;void main(){vDirection=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position.z=gl_Position.w;}`,fragmentShader:`
  varying vec3 vDirection;uniform vec3 sunDirection;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
  void main(){
    vec3 d=normalize(vDirection);float h=clamp(d.z,0.0,1.0);
    vec3 horizon=vec3(.76,.86,.90),middle=vec3(.28,.60,.82),zenith=vec3(.035,.18,.38);
    vec3 color=mix(horizon,middle,smoothstep(0.0,.32,h));color=mix(color,zenith,smoothstep(.28,1.0,h));
    float below=smoothstep(-.28,.02,d.z);color=mix(vec3(.55,.67,.70),color,below);
    float sunDot=max(dot(d,sunDirection),0.0),disc=smoothstep(.99945,.99982,sunDot),glow=pow(sunDot,64.0);
    color+=vec3(1.0,.78,.42)*(disc*1.15+glow*.32);
    vec2 cloudUv=vec2(atan(d.y,d.x)*2.8,d.z*8.0);float cloud=noise(cloudUv)+.55*noise(cloudUv*2.03+4.7);cloud=smoothstep(1.02,1.30,cloud)*(1.0-smoothstep(.48,.82,h))*smoothstep(.02,.18,h);
    color=mix(color,vec3(.94,.96,.97),cloud*.34);
    gl_FragColor=vec4(color,1.0);
  }`});
const skyDome=new THREE.Mesh(new THREE.SphereGeometry(1,40,24),skyMaterial);skyDome.name='Procedural sky';skyDome.scale.setScalar(100000);skyDome.frustumCulled=false;skyDome.renderOrder=-1000;scene.add(skyDome);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = false;
controls.screenSpacePanning = true;
controls.zoomToCursor = true;
controls.zoomSpeed = 0.75;
controls.panSpeed = 0.85;
controls.minDistance = 0.001;
controls.maxDistance = Infinity;
controls.minTargetRadius = 0;
controls.maxTargetRadius = Infinity;
controls.target.set(0, 0, 0);
scene.add(new THREE.HemisphereLight(0xc9fff4, 0x10201b, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(20, -30, 60); scene.add(sun);
const grid = new THREE.GridHelper(200, 40, 0x215c50, 0x12342e); grid.rotation.x = Math.PI / 2; scene.add(grid);
const axes = new THREE.AxesHelper(8); scene.add(axes);
const pivotVisual=new THREE.Mesh(new THREE.RingGeometry(.7,1,32),new THREE.MeshBasicMaterial({color:0xffd45c,side:THREE.DoubleSide,transparent:true,opacity:.9,depthTest:false}));pivotVisual.visible=false;pivotVisual.renderOrder=30;scene.add(pivotVisual);
const imageryGroup=new THREE.Group();imageryGroup.name='Esri World Imagery';scene.add(imageryGroup);
const regionalTerrainGroup=new THREE.Group();regionalTerrainGroup.name='Mapzen regional terrain';scene.add(regionalTerrainGroup);
const terrainGroup=new THREE.Group();terrainGroup.name='GeoTIFF DEM terrain';scene.add(terrainGroup);
const backgroundGroup=new THREE.Group();backgroundGroup.name='OpenStreetMap 3D background';scene.add(backgroundGroup);
const osmGroundGroup=new THREE.Group(),osmBuildingsGroup=new THREE.Group(),osmRoadsGroup=new THREE.Group();osmGroundGroup.name='OSM ground';osmBuildingsGroup.name='OSM buildings';osmRoadsGroup.name='OSM roads';backgroundGroup.add(osmGroundGroup,osmBuildingsGroup,osmRoadsGroup);
let terrainData=null,terrainVerticalOffset=0,regionalVerticalOffset=0,imageryVerticalOffset=0,osmBuildingsOffset=0,osmRoadsOffset=0;

const state = { layers: [], selectedId: null, selectedEntity:null, origin: new THREE.Vector3(), nextId: 1, measuring:false, measureStart:null, measurePreview:null, measureAxis:'auto', measureTarget:'surface', snapPoint:null, skyEnabled:true, autoPivot:true, pivotMode:false, calibratingTerrain:false, volumeMode:false, volumePoints:[], volumeResult:null, earthworkDrawing:false, earthworkPoints:[], earthworkBoundarySource:'พื้นที่ซ้อนทับทั้งหมด', earthworkResult:null, profileMode:false, profilePoints:[], profileResult:null };
const $ = (s) => document.querySelector(s);
$('#sectionSample').closest('label').insertAdjacentHTML('afterend','<label>DXF Vertical Scale<select id="profileVerticalScale"><option value="1" selected>1× · True 1:1</option><option value="2">2×</option><option value="5">5×</option><option value="10">10×</option></select></label>');
$('#profilePanel>small').textContent='DXF units: metres · Default Horizontal 1:1 / Vertical 1:1';
$('#volumeNet').previousElementSibling.textContent='สุทธิ Fill - Cut';
$('#volumePanel>small').textContent='Cut = ผิวสูงกว่าฐาน (ตักออก) · Fill = ผิวต่ำกว่าฐาน (เติม)';
const UI_EN={'ชั้นข้อมูล':'Layers','วางไฟล์ที่นี่':'Drop files here','หรือคลิกเพื่อเลือกไฟล์':'or click to choose files','ยังไม่มีชั้นข้อมูล':'No data layers','นำเข้า Point Cloud, Mesh, LandXML หรือ DXF เพื่อเริ่มต้น':'Import a point cloud, mesh, LandXML, or DXF to begin','ระบบพิกัดโครงการ':'Project Coordinate System','กำหนด Local Origin':'Set Local Origin','พื้นหลังภูมิศาสตร์':'Geographic Background','วิวภูมิประเทศรอบโครงการ':'Surrounding Terrain View','โหลด Terrain รอบโครงการ':'Load Surrounding Terrain','แสดง Regional Terrain':'Show Regional Terrain','รัศมี OSM':'OSM Radius','แหล่งภาพโครงการ':'Project Imagery Source','ขอบเขตภาพ':'Imagery Extent','ความละเอียด (Zoom)':'Resolution (Zoom)','Project DEM เชื่อมกับ Point Cloud':'Project DEM linked to Point Cloud','เครื่องมือแก้ระดับ Project DEM ขั้นสูง':'Advanced Project DEM Elevation Tools','แสดง Project Terrain':'Show Project Terrain','โหลดภาพโครงการ':'Load Project Imagery','แสดงภาพโครงการ':'Show Project Imagery','โหลดอาคารและถนน OSM':'Load OSM Buildings and Roads','แสดง OSM 3D':'Show OSM 3D','ดูทั้งหมด':'Fit All','ตั้งศูนย์':'Set Pivot','วัดระยะ':'Measure','วัดปริมาตร':'Volume','ตรวจสอบโมเดลใน':'Inspect models in','พิกัดจริง':'real-world coordinates','รวม Point Cloud, Mesh และแบบ DXF ไว้ในพื้นที่เดียว พร้อมปรับค่าระดับแบบเรียลไทม์':'Combine point clouds, meshes, and DXF drawings in one workspace with real-time elevation adjustment','นำเข้าข้อมูลแรก':'Import First Dataset','คุณสมบัติ':'Properties','ยังไม่ได้เลือกชั้นข้อมูล':'No layer selected','เลือกชั้นข้อมูลทางซ้ายเพื่อดูรายละเอียดและปรับค่าระดับ':'Select a layer on the left to inspect its properties and adjust elevation','ชื่อชั้นข้อมูล':'Layer Name','การแสดงผล':'Display','แสดงชั้นข้อมูล':'Show Layer','รูปแบบสี':'Color Mode','รูปแบบสี Surface':'Surface Color Mode','สีพื้นผิว':'Surface Color','ความโปร่งใส':'Opacity','ขนาดจุด':'Point Size','จำนวนองค์ประกอบ':'Element Count','ขอบเขต Z':'Z Range','ซูมไปยังชั้นข้อมูลนี้':'Zoom to This Layer','ลบชั้นข้อมูล':'Delete Layer','ค่าระดับ DXF':'DXF Elevation','คืนค่าระดับเดิม':'Reset Elevation','รายละเอียด DXF':'DXF Details','สีทั้งไฟล์':'Whole-file Color','คลิกเส้น DXF บน Viewer เพื่อดูรายละเอียด':'Click a DXF entity in the Viewer to inspect it','คลิกจุดรอบฐานกองวัสดุอย่างน้อย 3 จุด':'Click at least 3 points around the stockpile base','ย้อนจุด':'Undo Point','คำนวณ':'Calculate','พื้นที่ฐาน':'Base Area','จำนวน Cell':'Cell Count','ปริมาตรสุทธิ':'Net Volume','ความสูงสูงสุด':'Maximum Height','ชื่อกองวัสดุ':'Stockpile Name','ผู้สำรวจ':'Surveyor','หมายเหตุ':'Notes','ล้างขอบเขต':'Clear Boundary','เลือก Existing และ Design Surface ที่มีพื้นที่ซ้อนทับกัน':'Select overlapping Existing and Design surfaces','ขอบเขตคำนวณ':'Calculation Boundary','พื้นที่ซ้อนทับทั้งหมด':'Full Overlap','วาด Polygon':'Draw Polygon','ใช้ DXF ปิดที่เลือก':'Use Selected Closed DXF','ใช้พื้นที่ทั้งหมด':'Use Full Extent','คำนวณ Cut / Fill':'Calculate Cut / Fill','พื้นที่คำนวณ':'Calculated Area','ต่างระดับสูงสุด':'Maximum Difference','ชื่อโครงการ':'Project Name','ละเอียดมาก':'Very Fine','ละเอียด':'Fine','แนะนำ':'Recommended','เร็ว':'Fast','ภาพรวม':'Overview','พื้นที่ใหญ่':'Large Area','สีจริง RGB':'True Color RGB','เฉดสีตามความสูง':'Elevation Colors','เฉดสีตาม Classification':'Classification Colors','สีพื้นผิว':'Surface Color','ระบบพิกัดโครงการ':'Project Coordinate System'};
const UI_PLACEHOLDER_EN={'เช่น Sand Stockpile A':'e.g. Sand Stockpile A','ชื่อผู้สำรวจ':'Surveyor name','รายละเอียดเพิ่มเติม':'Additional details','เช่น Area L Earthwork':'e.g. Area L Earthwork'};
Object.assign(UI_EN,{
  '＋ เพิ่มข้อมูล':'＋ Add Data','⌗ ดูทั้งหมด':'⌗ Fit All','◎ ตั้งศูนย์':'◎ Set Pivot',
  'สลับพื้นหลังท้องฟ้าและพื้นหลังมืด':'Toggle sky and dark background',
  'หมุนรอบพื้นผิวใต้เมาส์โดยอัตโนมัติ':'Automatically rotate around the surface under the cursor','ย้ายจุดศูนย์กลางการหมุนและซูมด้วยตนเอง':'Manually move the rotation and zoom pivot',
  '↔ วัดระยะ':'↔ Measure','▱ วัดปริมาตร':'▱ Volume','＋ นำเข้าข้อมูลแรก':'＋ Import First Dataset',
  'ภาษารายงาน':'Report Language','วิธีใช้งาน':'Help','Zoom ดูทุกชั้นข้อมูล':'Fit all data layers',
  'ย้ายจุดศูนย์กลางการหมุนและซูม':'Move the rotation and zoom pivot',
  'วัดปริมาตรกองวัสดุ':'Measure stockpile volume','คำนวณดินตัดดินถมระหว่างสองพื้นผิว':'Calculate cut and fill between two surfaces',
  'นำเข้า Point Cloud, Mesh หรือ DXF เพื่อเริ่มต้น':'Import a point cloud, mesh, or DXF to begin',
  'ใช้':'Apply','ยังไม่ได้โหลด Project DEM':'Project DEM not loaded',
  'พิกัดจริงจะถูกเก็บไว้ครบถ้วน แต่เลื่อนใกล้จุดกำเนิดขณะเรนเดอร์เพื่อความแม่นยำ':'World coordinates are preserved; rendering is shifted near the origin for precision',
  'WebGL พร้อมใช้งาน':'WebGL ready','ไฟล์พร้อมดาวน์โหลด':'Download Ready','ดาวน์โหลดอีกครั้ง':'Download Again',
  'สุทธิ Fill - Cut':'Net Fill - Cut','Cut = ผิวสูงกว่าฐาน (ตักออก) · Fill = ผิวต่ำกว่าฐาน (เติม)':'Cut = surface above base (remove) · Fill = surface below base (add)',
  'สร้าง Long Profile และ Cross Section':'Create Long Profile and Cross Sections','คลิกบนพื้นผิวอย่างน้อย 2 จุดเพื่อวาด Alignment':'Click at least 2 surface points to draw the alignment','สร้าง Profile':'Generate Profile','ล้าง':'Clear','ย้อนจุด':'Undo Point'
});
const UI_EN_FRAGMENTS=[['ละเอียดมาก','Very Fine'],['ละเอียด','Fine'],['แนะนำ','Recommended'],['เร็ว','Fast'],['ภาพรวม','Overview'],['พื้นที่ใหญ่','Large Area'],['รัศมี','Radius'],['เหมาะกับ','Suitable for'],['ประหยัดข้อมูล','Data Saving'],['สูงสุดตามพื้นที่','Maximum for Area'],['เครื่องแรง','High-performance Device'],['ล้าน','Million'],['ยังไม่ได้โหลด','Not Loaded'],['ประมาณ','Approx.'],['ณ ตำแหน่งโครงการ','at Project Location'],['ความคมจริงขึ้นกับภาพต้นทาง','Actual sharpness depends on source imagery'],['อ้างอิงผิว','Referenced to Surface'],['ติดตามผิว','Follows Surface'],['ปกติ','Normal'],['ที่ขอบ','at Project DEM Edge']];
Object.assign(UI_EN,{'ตัวกรองประเภทจุด':'Point Class Filter','แสดงทั้งหมด':'Show All','ซ่อนทั้งหมด':'Hide All','เฉพาะ':'Only','พิกัด':'Coordinates','การวัด':'Measure'});
Object.assign(UI_EN,{
  'ข้อมูลแปลง':'Parcels','ชั้นแปลงที่ดิน':'Parcel layer','＋ นำเข้าข้อมูลแปลง':'＋ Import parcels',
  'ยังไม่มีข้อมูลแปลง เลือกไฟล์ .pnrgis หรือ DXF แปลงที่ดิน PNR เพื่อเริ่มต้น':'No parcels yet. Choose a .pnrgis file or a PNR parcel DXF to begin.',
  'แสดงชั้นแปลงที่ซ่อนอยู่':'Show hidden parcel layer'
});

Object.assign(UI_EN,{'ภาพออร์โธ GeoTIFF':'GeoTIFF orthophoto','นำเข้าภาพตามพิกัดของไฟล์':'Import using the file coordinates','การวางภาพ':'Image placement','ระดับฐาน Point Cloud อัตโนมัติ':'Automatic point cloud base','กำหนดระดับภาพ':'Set image elevation','วางแนบ Project DEM':'Drape on Project DEM','ระดับภาพ (m)':'Image elevation (m)','ระยะยกจาก DEM (m)':'Offset above DEM (m)'});

Object.assign(UI_EN,{'Export Surface เป็น LandXML':'Export Surface to LandXML'});
Object.assign(UI_EN,{
  'แก้ไขจุด Point Cloud':'Edit Point Cloud','วาดขอบเขตเลือกลบ':'Draw deletion area',
  'Z ต่ำสุด':'Minimum Z','Z สูงสุด':'Maximum Z','ลบจุด':'Delete points','ยกเลิก':'Cancel',
  'ย้อนกลับ':'Undo','ส่งออก LAS':'Export LAS',
  'ลบทุกคลาสในขอบเขต เว้นช่อง Z ว่างเพื่อใช้ทุกระดับ':'Applies to all classes. Leave Z blank to include all elevations.',
});

function englishUiText(text){if(UI_EN[text])return UI_EN[text];let translated=text;for(const [thai,english] of UI_EN_FRAGMENTS)translated=translated.replaceAll(thai,english);return translated===text?null:translated}
const uiTextOriginal=new WeakMap(),uiAttrOriginal=new WeakMap();
function translateUiRoot(root=document.querySelector('#app')){if(!root)return;const language=$('#uiLanguage')?.value||'th',walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){if(node.parentElement?.closest('#uiLanguage'))continue;if(!uiTextOriginal.has(node))uiTextOriginal.set(node,node.nodeValue);const original=uiTextOriginal.get(node),trimmed=original.trim(),translated=language==='en'?englishUiText(trimmed):null;node.nodeValue=translated?original.replace(trimmed,translated):original}root.querySelectorAll('[placeholder],[title]').forEach(el=>{if(!uiAttrOriginal.has(el))uiAttrOriginal.set(el,{placeholder:el.getAttribute('placeholder'),title:el.getAttribute('title')});const original=uiAttrOriginal.get(el);if(original.placeholder!=null)el.setAttribute('placeholder',language==='en'?(UI_PLACEHOLDER_EN[original.placeholder]||original.placeholder):original.placeholder);if(original.title!=null)el.setAttribute('title',language==='en'?(englishUiText(original.title)||original.title):original.title)})}
function setUiLanguage(language){$('#uiLanguage').value=language;document.documentElement.lang=language;localStorage.setItem('survey-cloud-language',language);translateUiRoot()}
$('#uiLanguage').addEventListener('change',e=>setUiLanguage(e.target.value));
new MutationObserver(records=>{if($('#uiLanguage').value!=='en')return;for(const record of records)for(const node of record.addedNodes)if(node.nodeType===Node.ELEMENT_NODE)translateUiRoot(node)}).observe(document.querySelector('#app'),{childList:true,subtree:true});
setUiLanguage(localStorage.getItem('survey-cloud-language')||'th');
const fileInput = $('#fileInput');
const openPicker = () => fileInput.click();
['#addDataTop','#addDataSide','#startBtn'].forEach(s => $(s).addEventListener('click', openPicker));
$('#dropZone').addEventListener('click', openPicker);
fileInput.addEventListener('change', e => importFiles([...e.target.files]));
['dragenter','dragover'].forEach(ev => $('#dropZone').addEventListener(ev, e => { e.preventDefault(); $('#dropZone').classList.add('dragging'); }));
['dragleave','drop'].forEach(ev => $('#dropZone').addEventListener(ev, e => { e.preventDefault(); $('#dropZone').classList.remove('dragging'); }));
$('#dropZone').addEventListener('drop', e => importFiles([...e.dataTransfer.files]));

let renderRequested=false,rafId=0,contextLost=false;
function invalidate(){if(renderRequested||contextLost||document.hidden)return;renderRequested=true;rafId=requestAnimationFrame(renderFrame)}
function renderFrame(){
  renderRequested=false;
  if(contextLost||document.hidden)return;
  controls.update();skyDome.position.copy(camera.position);
  const view=pointEditor.viewCamera();
  renderer.render(scene,view);
  drawPiers(viewport,view,state.layers);
}
function resize() { const { clientWidth:w, clientHeight:h } = viewport;if(!w||!h)return; renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();invalidate(); }
new ResizeObserver(resize).observe(viewport);
controls.addEventListener('change',invalidate);controls.addEventListener('start',invalidate);controls.addEventListener('end',invalidate);invalidate();
function resumeViewer(){
  if(contextLost)return;cancelAnimationFrame(rafId);renderRequested=false;controls.enabled=true;resize();controls.update();invalidate();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(rafId);renderRequested=false}else resumeViewer()});
window.addEventListener('focus',resumeViewer);window.addEventListener('pageshow',resumeViewer);
renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();contextLost=true;cancelAnimationFrame(rafId);renderRequested=false;controls.enabled=false;$('#recovery').hidden=false;$('#webglStatus').innerHTML='<i class="status-dot warning"></i> WebGL ขาดการเชื่อมต่อ · กำลังกู้คืน';setTimeout(()=>{if(contextLost)renderer.forceContextRestore()},300)});
renderer.domElement.addEventListener('webglcontextrestored',()=>{contextLost=false;scene.traverse(o=>{o.geometry?.attributes&&Object.values(o.geometry.attributes).forEach(a=>a.needsUpdate=true);if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.needsUpdate=true)});$('#recovery').hidden=true;$('#webglStatus').innerHTML='<i class="status-dot"></i> WebGL กู้คืนแล้ว';resumeViewer();toast('กู้คืนการแสดงผล 3D สำเร็จ')});
function toast(message, error=false){ const el=$('#toast'); el.textContent=message; el.className=`toast show ${error?'error':''}`; clearTimeout(toast.t); toast.t=setTimeout(()=>el.className='toast',3500); }
const extOf = name => name.split('.').pop().toLowerCase();
const colorFor = type => ({ point:0x45e0c2, mesh:0xf0ad57, dxf:0xff6b5d })[type];
proj4.defs('EPSG:3123','+proj=tmerc +lat_0=0 +lon_0=121 +k=0.99995 +x_0=500000 +y_0=0 +ellps=clrk66 +towgs84=-127.62,-67.24,-47.04,3.068,-4.903,-1.578,-1.06 +units=m +no_defs +type=crs');
function utmToLatLon(easting,northing,zone,hemisphere='N'){
  const a=6378137,eccSquared=.00669438,k0=.9996,eccPrimeSquared=eccSquared/(1-eccSquared),x=easting-500000;let y=northing;if(hemisphere==='S')y-=10000000;
  const longOrigin=(zone-1)*6-180+3,M=y/k0,mu=M/(a*(1-eccSquared/4-3*eccSquared**2/64-5*eccSquared**3/256)),e1=(1-Math.sqrt(1-eccSquared))/(1+Math.sqrt(1-eccSquared));
  const phi1Rad=mu+(3*e1/2-27*e1**3/32)*Math.sin(2*mu)+(21*e1**2/16-55*e1**4/32)*Math.sin(4*mu)+(151*e1**3/96)*Math.sin(6*mu)+(1097*e1**4/512)*Math.sin(8*mu),sin=Math.sin(phi1Rad),cos=Math.cos(phi1Rad),tan=Math.tan(phi1Rad),N1=a/Math.sqrt(1-eccSquared*sin*sin),T1=tan*tan,C1=eccPrimeSquared*cos*cos,R1=a*(1-eccSquared)/(1-eccSquared*sin*sin)**1.5,D=x/(N1*k0);
  const lat=phi1Rad-(N1*tan/R1)*(D*D/2-(5+3*T1+10*C1-4*C1*C1-9*eccPrimeSquared)*D**4/24+(61+90*T1+298*C1+45*T1*T1-252*eccPrimeSquared-3*C1*C1)*D**6/720);
  const lon=(D-(1+2*T1+C1)*D**3/6+(5-2*C1+28*T1-3*C1*C1+8*eccPrimeSquared+24*T1*T1)*D**5/120)/cos;
  return {lat:THREE.MathUtils.radToDeg(lat),lon:longOrigin+THREE.MathUtils.radToDeg(lon)};
}
function selectedCrs(){if($('#projectCrs').value==='EPSG:3123')return{code:'EPSG:3123',label:'PRS92 Zone 3',epsg:3123};const zone=Math.round(+$('#utmZone').value),hemisphere=$('#utmHemisphere').value;return{code:`+proj=utm +zone=${zone} ${hemisphere==='S'?'+south ':''}+datum=WGS84 +units=m +no_defs`,label:`UTM ${zone}${hemisphere}`,epsg:(hemisphere==='S'?32700:32600)+zone}}
function projectToLatLon(easting,northing){const crs=selectedCrs();if(crs.code==='EPSG:3123'){const [lon,lat]=proj4(crs.code,'EPSG:4326',[easting,northing]);return{lat,lon}}const zone=Math.round(+$('#utmZone').value),hemisphere=$('#utmHemisphere').value;return utmToLatLon(easting,northing,zone,hemisphere)}
function latLonToLocal(lat,lon){const [x,y]=proj4('EPSG:4326',selectedCrs().code,[lon,lat]);return new THREE.Vector2(x-state.origin.x,y-state.origin.y)}
function hasOsmBackground(){return osmGroundGroup.children.length+osmBuildingsGroup.children.length+osmRoadsGroup.children.length>0}
$('#projectCrs').addEventListener('change',e=>{const utm=e.target.value==='UTM';$('#utmSettings').hidden=!utm;if(hasOsmBackground()||imageryGroup.children.length||terrainGroup.children.length||regionalTerrainGroup.children.length){clearBackground();clearImagery();clearTerrain();clearRegionalTerrain()}toast(`เปลี่ยนระบบพิกัดเป็น ${utm?'WGS84 / UTM':'PRS92 Zone 3 (EPSG:3123)'} · กรุณาโหลดพื้นหลังใหม่`)});
for(const id of ['projectCrs','utmZone','utmHemisphere']){
  $(`#${id}`).addEventListener('change',syncOrthoCrs);
}
function clearTerrain(){terrainGroup.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose())});terrainGroup.clear();terrainData=null;refreshOrthoLayers();$('#demStatus').textContent='ยังไม่ได้โหลด Project DEM';invalidate()}
function validElevation(value,noData){return Number.isFinite(value)&&(noData==null||value!==noData)&&Math.abs(value)<1e7}
function terrainHeightAt(x,y){
  if(!terrainData)return null;const {bounds,width,height,values,noData}=terrainData;if(x<bounds.minX||x>bounds.maxX||y<bounds.minY||y>bounds.maxY)return null;
  const fx=(x-bounds.minX)/(bounds.maxX-bounds.minX)*(width-1),fy=(bounds.maxY-y)/(bounds.maxY-bounds.minY)*(height-1),x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,width-1),y1=Math.min(y0+1,height-1),tx=fx-x0,ty=fy-y0,v00=values[y0*width+x0],v10=values[y0*width+x1],v01=values[y1*width+x0],v11=values[y1*width+x1];if(![v00,v10,v01,v11].every(v=>validElevation(v,noData)))return null;return THREE.MathUtils.lerp(THREE.MathUtils.lerp(v00,v10,tx),THREE.MathUtils.lerp(v01,v11,tx),ty)-state.origin.z+terrainVerticalOffset;
}
function makeTerrainGeometry(bounds,width,height,values,noData){const positions=new Float32Array(width*height*3),indices=[];for(let row=0;row<height;row++)for(let col=0;col<width;col++){const i=row*width+col,x=THREE.MathUtils.lerp(bounds.minX,bounds.maxX,col/(width-1)),y=THREE.MathUtils.lerp(bounds.maxY,bounds.minY,row/(height-1)),z=validElevation(values[i],noData)?values[i]-state.origin.z:0;positions.set([x,y,z],i*3)}for(let row=0;row<height-1;row++)for(let col=0;col<width-1;col++){const a=row*width+col,b=a+1,c=a+width,d=c+1;if([values[a],values[b],values[c]].every(v=>validElevation(v,noData)))indices.push(a,c,b);if([values[b],values[c],values[d]].every(v=>validElevation(v,noData)))indices.push(b,c,d)}const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingBox();return geometry}
async function loadDem(file,opened){
  const image=opened||(await openGeoTiff(file)).base,sourceWidth=image.getWidth(),sourceHeight=image.getHeight(),size=Math.min(256,Math.max(32,Math.round(Math.sqrt(Math.min(sourceWidth*sourceHeight,256*256))))),scale=Math.min(1,size/Math.max(sourceWidth,sourceHeight)),width=Math.max(2,Math.round(sourceWidth*scale)),height=Math.max(2,Math.round(sourceHeight*scale)),rasters=await image.readRasters({samples:[0],width,height,resampleMethod:'bilinear'}),values=rasters[0],bbox=image.getBoundingBox(),geoKeys=image.getGeoKeys(),projected=!!geoKeys.ProjectedCSTypeGeoKey||Math.max(...bbox.map(Math.abs))>1000;let bounds;
  const crs=selectedCrs(),epsg=Number(geoKeys.ProjectedCSTypeGeoKey);if(projected&&Number.isFinite(epsg)&&epsg!==32767&&epsg!==crs.epsg)throw new Error(`DEM EPSG:${epsg} ไม่ตรงกับ ${crs.label} (EPSG:${crs.epsg})`);
  if(projected)bounds={minX:bbox[0]-state.origin.x,minY:bbox[1]-state.origin.y,maxX:bbox[2]-state.origin.x,maxY:bbox[3]-state.origin.y};else{const sw=latLonToLocal(bbox[1],bbox[0]),ne=latLonToLocal(bbox[3],bbox[2]);bounds={minX:sw.x,minY:sw.y,maxX:ne.x,maxY:ne.y}}
  if(!(bounds.maxX>bounds.minX&&bounds.maxY>bounds.minY))throw new Error('ขอบเขตพิกัด GeoTIFF ไม่ถูกต้อง');const noDataRaw=image.getGDALNoData(),parsedNoData=noDataRaw==null?null:Number(noDataRaw),noData=Number.isFinite(parsedNoData)?parsedNoData:null,geometry=makeTerrainGeometry(bounds,width,height,values,noData),material=new THREE.MeshStandardMaterial({color:0x49655c,roughness:1,metalness:0,side:THREE.DoubleSide,transparent:true,opacity:.9}),mesh=new THREE.Mesh(geometry,material),hadImagery=imageryGroup.children.length>0,hadRegional=regionalTerrainGroup.children.length>0;mesh.userData.contextOnly=true;clearTerrain();if(hadImagery)clearImagery();if(hadRegional)clearRegionalTerrain();terrainData={bounds,width,height,values,noData,fileName:file.name};refreshOrthoLayers();terrainGroup.add(mesh);terrainGroup.position.z=terrainVerticalOffset;terrainGroup.visible=true;$('#terrainVisible').checked=true;$('#demStatus').textContent=`${file.name} · ${width}×${height} mesh`;if(!state.layers.length&&geometry.boundingBox){const viewBox=geometry.boundingBox.clone();viewBox.min.z+=terrainVerticalOffset;viewBox.max.z+=terrainVerticalOffset;fitBox(viewBox)}toast(`สร้าง Terrain จาก ${file.name} สำเร็จ · ${width*height} vertices${hadImagery||hadRegional?' · กรุณาโหลดพื้นหลังใหม่':''}`);invalidate();
}
$('#demInput').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;$('#loading').hidden=false;try{await loadDem(file)}catch(error){console.error(error);toast(`${file.name}: ${error.message||'อ่าน DEM ไม่สำเร็จ'}`,true)}finally{$('#loading').hidden=true;e.target.value=''}});$('#terrainVisible').addEventListener('change',e=>{terrainGroup.visible=e.target.checked;invalidate()});
function syncOsmOffsets(){osmGroundGroup.position.z=terrainVerticalOffset;osmBuildingsGroup.position.z=terrainVerticalOffset+osmBuildingsOffset;osmRoadsGroup.position.z=terrainVerticalOffset+osmRoadsOffset}
function syncImageryOffset(){imageryGroup.position.z=(terrainData?terrainVerticalOffset:0)+imageryVerticalOffset}
function applyTerrainOffset(value,source='manual'){if(!Number.isFinite(value)){toast('กรุณาระบุ Vertical Offset เป็นตัวเลข',true);return}const delta=value-terrainVerticalOffset;terrainVerticalOffset=value;terrainGroup.position.z=value;refreshOrthoLayers();syncImageryOffset();regionalTerrainGroup.traverse(o=>{const position=o.geometry?.attributes?.position,weight=o.geometry?.attributes?.regionalWeight;if(!position||!weight)return;for(let i=0;i<position.count;i++)position.setZ(i,position.getZ(i)+delta*(1-weight.getX(i)));position.needsUpdate=true;o.geometry.computeVertexNormals();o.geometry.computeBoundingBox()});syncOsmOffsets();$('#demVerticalOffset').value=value.toFixed(3);$('#verticalStatus').textContent=`Corrected Z = DEM Z ${value<0?'−':'+'} ${Math.abs(value).toFixed(3)} m${source==='control'?' · calibrated from control':''}`;toast(`ปรับระดับ Project DEM ${value>=0?'+':''}${value.toFixed(3)} m สำเร็จ`);invalidate()}
$('#applyVerticalOffset').addEventListener('click',()=>{const input=$('#demVerticalOffset');applyTerrainOffset(input.value.trim()===''?NaN:Number(input.value))});$('#calibrateTerrain').addEventListener('click',()=>{const input=$('#controlElevation'),elevation=input.value.trim()===''?NaN:Number(input.value);if(!terrainData){toast('กรุณาโหลด DEM ก่อนปรับระดับ',true);return}if(!Number.isFinite(elevation)){toast('กรุณากรอกระดับจริงของ Control Point',true);return}if(state.measuring)toggleMeasure(false);state.pivotMode=false;state.calibratingTerrain=true;renderer.domElement.classList.add('terrain-calibrating');toast('คลิกตำแหน่ง Control Point บนผิว DEM')});
function tileXY(lat,lon,zoom){const n=2**zoom,x=Math.floor((lon+180)/360*n),latRad=THREE.MathUtils.degToRad(Math.max(-85.0511,Math.min(85.0511,lat))),y=Math.floor((1-Math.asinh(Math.tan(latRad))/Math.PI)/2*n);return{x,y}}
function tileBounds(x,y,zoom){const n=2**zoom,lon1=x/n*360-180,lon2=(x+1)/n*360-180,lat1=THREE.MathUtils.radToDeg(Math.atan(Math.sinh(Math.PI*(1-2*y/n)))),lat2=THREE.MathUtils.radToDeg(Math.atan(Math.sinh(Math.PI*(1-2*(y+1)/n))));return{west:lon1,east:lon2,north:lat1,south:lat2}}
function imageryTileGeometry(sw,ne){const segments=terrainData?24:1,positions=[],uvs=[],indices=[],valid=[];for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){const u=col/segments,v=1-row/segments,x=THREE.MathUtils.lerp(sw.x,ne.x,u),y=THREE.MathUtils.lerp(ne.y,sw.y,row/segments),z=terrainData?projectBaseHeightAt(x,y):-.12;valid.push(z!=null);positions.push(x,y,z==null?0:z+.04);uvs.push(u,v)}for(let row=0;row<segments;row++)for(let col=0;col<segments;col++){const a=row*(segments+1)+col,b=a+1,c=a+segments+1,d=c+1;if(valid[a]&&valid[b]&&valid[c])indices.push(a,c,b);if(valid[b]&&valid[c]&&valid[d])indices.push(b,c,d)}const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry}
function clearRegionalTerrain(){regionalTerrainGroup.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose()})});regionalTerrainGroup.clear();regionalTerrainGroup.position.z=0;$('#regionalStatus').textContent='Mapzen Terrain + Esri Imagery · ยังไม่ได้โหลด';invalidate()}
async function loadImageBitmap(url){const response=await fetch(url);if(!response.ok)throw new Error(`HTTP ${response.status}`);return createImageBitmap(await response.blob())}
function decodeTerrarium(bitmap){const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(bitmap,0,0);return context.getImageData(0,0,bitmap.width,bitmap.height).data}
function projectBaseHeightAt(x,y){const corrected=terrainHeightAt(x,y);return corrected==null?null:corrected-terrainVerticalOffset}
function blendRegionalHeight(x,y,regionalBase){const project=projectBaseHeightAt(x,y);if(project!=null)return{z:project-.08,weight:0};if(!terrainData)return{z:regionalBase,weight:1};const b=terrainData.bounds,cx=THREE.MathUtils.clamp(x,b.minX,b.maxX),cy=THREE.MathUtils.clamp(y,b.minY,b.maxY),edge=projectBaseHeightAt(cx,cy),distance=Math.hypot(x-cx,y-cy),blend=200;if(edge!=null&&distance<blend){const weight=distance/blend;return{z:THREE.MathUtils.lerp(edge-.08,regionalBase,weight),weight}}return{z:regionalBase,weight:1}}
function regionalTileGeometry(tile,zoom,pixels,radius){const segments=32,b=tileBounds(tile.x,tile.y,zoom),positions=[],uvs=[],weights=[],indices=[],inside=[];for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){const u=col/segments,v=1-row/segments,lon=THREE.MathUtils.lerp(b.west,b.east,u),lat=THREE.MathUtils.lerp(b.north,b.south,row/segments),p=latLonToLocal(lat,lon),px=Math.min(255,Math.round(u*255)),py=Math.min(255,Math.round(row/segments*255)),i=(py*256+px)*4,elevation=pixels[i]*256+pixels[i+1]+pixels[i+2]/256-32768,blended=blendRegionalHeight(p.x,p.y,elevation-state.origin.z);positions.push(p.x,p.y,blended.z+terrainVerticalOffset*(1-blended.weight)+regionalVerticalOffset*blended.weight);uvs.push(u,v);weights.push(blended.weight);inside.push(Math.hypot(p.x,p.y)<=radius*1.12)}for(let row=0;row<segments;row++)for(let col=0;col<segments;col++){const a=row*(segments+1)+col,b=a+1,c=a+segments+1,d=c+1;if(inside[a]||inside[b]||inside[c])indices.push(a,c,b);if(inside[b]||inside[c]||inside[d])indices.push(b,c,d)}const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geometry.setAttribute('regionalWeight',new THREE.Float32BufferAttribute(weights,1));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry}
function applyRegionalOffset(value){if(!Number.isFinite(value)){toast('กรุณาระบุ Regional Terrain Offset เป็นตัวเลข',true);return}const delta=value-regionalVerticalOffset;regionalVerticalOffset=value;regionalTerrainGroup.traverse(o=>{const position=o.geometry?.attributes?.position,weight=o.geometry?.attributes?.regionalWeight;if(!position||!weight)return;for(let i=0;i<position.count;i++)position.setZ(i,position.getZ(i)+delta*weight.getX(i));position.needsUpdate=true;o.geometry.computeVertexNormals();o.geometry.computeBoundingBox()});$('#regionalOffset').value=value.toFixed(3);$('#regionalOffsetStatus').textContent=`Offset ${value>=0?'+':''}${value.toFixed(3)} m · Blend ที่ขอบ Project DEM`;toast(`ปรับ Regional Terrain ${value>=0?'+':''}${value.toFixed(3)} m สำเร็จ`);invalidate()}
async function loadRegionalTerrain(){const radius=+$('#regionalRadius').value,zoom=radius<=2000?13:radius<=5000?12:11,center=projectToLatLon(state.origin.x,state.origin.y),latRadius=THREE.MathUtils.radToDeg(radius/6378137),lonRadius=latRadius/Math.max(Math.cos(THREE.MathUtils.degToRad(center.lat)),.1),nw=tileXY(center.lat+latRadius,center.lon-lonRadius,zoom),se=tileXY(center.lat-latRadius,center.lon+lonRadius,zoom),tiles=[];for(let y=nw.y;y<=se.y;y++)for(let x=nw.x;x<=se.x;x++)tiles.push({x,y});if(tiles.length>36){toast('พื้นที่ Regional Terrain มี Tile มากเกินไป',true);return}const button=$('#loadRegionalTerrain'),next=new THREE.Group();button.disabled=true;button.textContent=`กำลังโหลด 0/${tiles.length}…`;let loaded=0;try{for(const tile of tiles){try{const [heightBitmap,texture]=await Promise.all([loadImageBitmap(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tile.x}/${tile.y}.png`),new THREE.TextureLoader().loadAsync(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${tile.y}/${tile.x}`)]),pixels=decodeTerrarium(heightBitmap),geometry=regionalTileGeometry(tile,zoom,pixels,radius),material=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide,depthWrite:true,fog:false}),mesh=new THREE.Mesh(geometry,material);heightBitmap.close();texture.colorSpace=THREE.SRGBColorSpace;mesh.userData.contextOnly=true;mesh.renderOrder=-10;next.add(mesh);loaded++;button.textContent=`กำลังโหลด ${loaded}/${tiles.length}…`}catch(error){console.warn('Regional terrain tile failed',tile,error)}}if(!loaded)throw new Error('ไม่สามารถโหลด Terrain Tiles ได้');clearRegionalTerrain();while(next.children.length)regionalTerrainGroup.add(next.children[0]);regionalTerrainGroup.position.z=0;regionalTerrainGroup.visible=true;$('#regionalVisible').checked=true;$('#regionalStatus').textContent=`รัศมี ${(radius/1000).toFixed(0)} km · ${loaded}/${tiles.length} tiles · zoom ${zoom}`;toast(`โหลดภูมิประเทศรอบโครงการสำเร็จ · ${loaded}/${tiles.length} tiles`);if(!state.layers.length&&!terrainData)fitBox(new THREE.Box3().setFromObject(regionalTerrainGroup));invalidate()}catch(error){next.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});toast(`โหลด Regional Terrain ไม่สำเร็จ: ${error.message}`,true)}finally{button.disabled=false;button.textContent='โหลด Terrain รอบโครงการ'}}
$('#loadRegionalTerrain').addEventListener('click',loadRegionalTerrain);$('#regionalVisible').addEventListener('change',e=>{regionalTerrainGroup.visible=e.target.checked;invalidate()});$('#applyRegionalOffset').addEventListener('click',()=>applyRegionalOffset(Number($('#regionalOffset').value)));
function clearImagery(){imageryGroup.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose()})});imageryGroup.clear();syncImageryOffset();invalidate()}
function applyImageryOffset(value){if(!Number.isFinite(value)){toast('กรุณาระบุ Esri Imagery Offset เป็นตัวเลข',true);return}imageryVerticalOffset=value;syncImageryOffset();$('#imageryOffset').value=value.toFixed(3);$('#imageryOffsetStatus').textContent=`Offset ${value>=0?'+':''}${value.toFixed(3)} m · อ้างอิงผิว Project DEM`;toast(`ปรับภาพโครงการ Esri ${value>=0?'+':''}${value.toFixed(3)} m สำเร็จ`);invalidate()}
async function loadEsriImagery(){
  const radius=+$('#imageryRadius').value,zoom=+$('#imageryZoom').value,center=projectToLatLon(state.origin.x,state.origin.y),provider=$('#imageryProvider').value,key=$('#mapTilerKey').value.trim(),providerLabel=provider==='maptiler'?'MapTiler Satellite':'Esri World Imagery';if(!Number.isFinite(center.lat)||Math.abs(center.lat)>85){toast('Local Origin หรือระบบพิกัดไม่ถูกต้อง',true);return}if(provider==='maptiler'&&!key){toast('กรุณากรอก MapTiler Public API Key',true);return}
  const latRadius=THREE.MathUtils.radToDeg(radius/6378137),lonRadius=latRadius/Math.max(Math.cos(THREE.MathUtils.degToRad(center.lat)),.1),nw=tileXY(center.lat+latRadius,center.lon-lonRadius,zoom),se=tileXY(center.lat-latRadius,center.lon+lonRadius,zoom),tiles=[];for(let y=nw.y;y<=se.y;y++)for(let x=nw.x;x<=se.x;x++)tiles.push({x,y});if(tiles.length>64){toast('พื้นที่และความละเอียดสร้าง Tile มากเกินไป กรุณาลดรัศมีหรือความละเอียด',true);return}
  $('#loadImagery').disabled=true;$('#loadImagery').textContent=`กำลังโหลด ${tiles.length} tiles…`;const next=new THREE.Group(),loader=new THREE.TextureLoader();loader.setCrossOrigin('anonymous');let loaded=0;
  try {for(const tile of tiles){try{const url=provider==='maptiler'?`https://api.maptiler.com/tiles/satellite-v2/${zoom}/${tile.x}/${tile.y}.jpg?key=${encodeURIComponent(key)}`:`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${tile.y}/${tile.x}`,texture=await loader.loadAsync(url);texture.colorSpace=THREE.SRGBColorSpace;const b=tileBounds(tile.x,tile.y,zoom),sw=latLonToLocal(b.south,b.west),ne=latLonToLocal(b.north,b.east),geometry=imageryTileGeometry(sw,ne),material=new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide,transparent:true,opacity:.92,depthWrite:false}),mesh=new THREE.Mesh(geometry,material);mesh.renderOrder=-5;mesh.userData.contextOnly=true;next.add(mesh);loaded++}catch(error){console.warn('Imagery tile failed',tile,error)}}if(!loaded)throw new Error('ไม่สามารถอ่าน Tile ภาพดาวเทียมได้');clearImagery();while(next.children.length)imageryGroup.add(next.children[0]);syncImageryOffset();imageryGroup.visible=true;$('#imageryVisible').checked=true;$('#imageryCredit').textContent=provider==='maptiler'?'Imagery © MapTiler and data providers':'Imagery © Esri and data providers';toast(`โหลด ${providerLabel} สำเร็จ · zoom ${zoom} · ${loaded}/${tiles.length} tiles${terrainData?' · ตัดตามขอบ DEM':''}`);invalidate()}catch(error){next.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});console.error(error);toast(`โหลดภาพดาวเทียมไม่สำเร็จ: ${error.message}`,true)}finally{$('#loadImagery').disabled=false;$('#loadImagery').textContent='โหลดภาพโครงการ'}
}
function updateImagerySettings(){const provider=$('#imageryProvider').value,zoom=+$('#imageryZoom').value,center=projectToLatLon(state.origin.x,state.origin.y),metresPerPixel=156543.03392*Math.cos(THREE.MathUtils.degToRad(Number.isFinite(center.lat)?center.lat:0))/2**zoom;$('#mapTilerKeyField').hidden=provider!=='maptiler';$('#imageryResolutionHint').textContent=`Zoom ${zoom} · ประมาณ ${metresPerPixel.toFixed(metresPerPixel<1?2:1)} m/px ณ ตำแหน่งโครงการ · ความคมจริงขึ้นกับภาพต้นทาง`;$('#imageryCredit').textContent=provider==='maptiler'?'Imagery © MapTiler and data providers':'Imagery © Esri and data providers'}
$('#loadImagery').addEventListener('click',loadEsriImagery);$('#imageryVisible').addEventListener('change',e=>{imageryGroup.visible=e.target.checked;invalidate()});$('#applyImageryOffset').addEventListener('click',()=>applyImageryOffset(Number($('#imageryOffset').value)));$('#imageryProvider').addEventListener('change',updateImagerySettings);$('#imageryZoom').addEventListener('change',updateImagerySettings);updateImagerySettings();
function disposeGroupChildren(group){group.traverse(o=>{if(o===group)return;o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose())});group.clear()}
function clearBackground(){disposeGroupChildren(osmGroundGroup);disposeGroupChildren(osmBuildingsGroup);disposeGroupChildren(osmRoadsGroup);backgroundGroup.position.set(0,0,0);syncOsmOffsets();invalidate()}
function osmColor(tags){const value=tags['building:colour']||tags['building:color'];if(value&&CSS.supports('color',value))return new THREE.Color(value);const material=tags['building:material'];return new THREE.Color(material==='glass'?0x6096a5:material==='brick'?0x9a6656:material==='concrete'?0x87918e:0x82918d)}
function osmHeight(tags){const tagged=parseFloat(tags.height);if(Number.isFinite(tagged))return Math.max(2,Math.min(tagged,300));const levels=parseFloat(tags['building:levels']);return Number.isFinite(levels)?Math.max(3,Math.min(levels*3,300)):7}
function addOsmBuilding(element,center){const nodes=element.geometry;if(!nodes?.length)return;const points=nodes.map(n=>latLonToLocal(n.lat,n.lon,center));if(points.length>2&&points[0].distanceTo(points.at(-1))<.01)points.pop();if(points.length<3)return;const shape=new THREE.Shape(points),height=osmHeight(element.tags||{}),geometry=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,steps:1}),material=new THREE.MeshStandardMaterial({color:osmColor(element.tags||{}),roughness:.92,metalness:0,transparent:true,opacity:.82}),centerPoint=points.reduce((sum,p)=>sum.add(p),new THREE.Vector2()).multiplyScalar(1/points.length),mesh=new THREE.Mesh(geometry,material);mesh.position.z=(projectBaseHeightAt(centerPoint.x,centerPoint.y)??0)+.05;osmBuildingsGroup.add(mesh)}
function addOsmRoad(element,center){const nodes=element.geometry;if(!nodes?.length)return;const points=nodes.map(n=>{const p=latLonToLocal(n.lat,n.lon,center);return new THREE.Vector3(p.x,p.y,(projectBaseHeightAt(p.x,p.y)??0)+.08)});if(points.length<2)return;const geometry=new THREE.BufferGeometry().setFromPoints(points),material=new THREE.LineBasicMaterial({color:0x65716e,transparent:true,opacity:.75});osmRoadsGroup.add(new THREE.Line(geometry,material))}
function applyOsmOffset(kind,value){if(!Number.isFinite(value)){toast('กรุณาระบุ OSM Offset เป็นตัวเลข',true);return}if(kind==='buildings'){osmBuildingsOffset=value;$('#osmBuildingsOffset').value=value.toFixed(3);$('#osmBuildingsOffsetStatus').textContent=`Offset ${value>=0?'+':''}${value.toFixed(3)} m`}else{osmRoadsOffset=value;$('#osmRoadsOffset').value=value.toFixed(3);$('#osmRoadsOffsetStatus').textContent=`Offset ${value>=0?'+':''}${value.toFixed(3)} m`}syncOsmOffsets();toast(`ปรับ OSM ${kind==='buildings'?'Buildings':'Roads'} ${value>=0?'+':''}${value.toFixed(3)} m สำเร็จ`);invalidate()}
async function loadOsmBackground(){
  const radius=+$('#osmRadius').value,center=projectToLatLon(state.origin.x,state.origin.y);if(!Number.isFinite(center.lat)||Math.abs(center.lat)>85){toast('Local Origin หรือระบบพิกัดไม่ถูกต้อง',true);return}
  $('#loadBackground').disabled=true;$('#loadBackground').textContent='กำลังโหลด…';
  try {const query=`[out:json][timeout:25];(way[building](around:${radius},${center.lat},${center.lon});way[highway](around:${radius},${center.lat},${center.lon}););out geom;`,response=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:`data=${encodeURIComponent(query)}`});if(!response.ok)throw new Error(`Overpass HTTP ${response.status}`);const data=await response.json();clearBackground();if(!terrainData){const ground=new THREE.Mesh(new THREE.CircleGeometry(radius,64),new THREE.MeshStandardMaterial({color:0x172723,roughness:1,transparent:true,opacity:.78,side:THREE.DoubleSide}));ground.position.z=-.05;osmGroundGroup.add(ground)}let buildings=0,roads=0;for(const element of data.elements||[]){if(element.tags?.building){addOsmBuilding(element,center);buildings++}else if(element.tags?.highway){addOsmRoad(element,center);roads++}}syncOsmOffsets();backgroundGroup.visible=true;$('#backgroundVisible').checked=true;if(!buildings&&!roads)toast(`ไม่พบข้อมูล OSM บริเวณนี้ · ตรวจ ${selectedCrs().label} และ Local Origin`,true);else toast(`โหลดพื้นหลัง OSM สำเร็จ · อาคาร ${buildings} · ถนน ${roads}${terrainData?' · วางบน Terrain แล้ว':''}`);invalidate()}catch(error){console.error(error);toast(`โหลดพื้นหลังไม่สำเร็จ: ${error.message}`,true)}finally{$('#loadBackground').disabled=false;$('#loadBackground').textContent='โหลดพื้นหลัง 3D'}
}
$('#loadBackground').addEventListener('click',loadOsmBackground);$('#backgroundVisible').addEventListener('change',e=>{backgroundGroup.visible=e.target.checked;invalidate()});$('#applyOsmBuildingsOffset').addEventListener('click',()=>applyOsmOffset('buildings',Number($('#osmBuildingsOffset').value)));$('#applyOsmRoadsOffset').addEventListener('click',()=>applyOsmOffset('roads',Number($('#osmRoadsOffset').value)));document.querySelectorAll('[data-offset-target]').forEach(button=>button.addEventListener('click',()=>{const target=button.dataset.offsetTarget,step=Number(button.dataset.offsetStep);if(target==='regional')applyRegionalOffset(regionalVerticalOffset+step);else if(target==='imagery')applyImageryOffset(imageryVerticalOffset+step);else applyOsmOffset(target,(target==='buildings'?osmBuildingsOffset:osmRoadsOffset)+step)}));syncImageryOffset();syncOsmOffsets();

async function isParcelDrawing(file){
  if(/parcell?ary/i.test(file.name)&&/pnr/i.test(file.name))return true;
  if(file.size<8*1024*1024)return false;
  const header=await file.slice(0,1024*1024).text();
  return header.includes('LOT-DATA')&&header.includes('-CLSD LOTS')&&header.includes('$LOTNO');
}

async function importFiles(files,parcelOnly=false){
  if(!files.length) return; $('#loading').hidden=false;
  for(const file of files){
    try { const ext=extOf(file.name); let result;
      if(['las','laz'].includes(ext)) result=await loadLas(file);
      else if(ext==='ply') result=await loadPly(file);
      else if(['glb','gltf','obj','stl'].includes(ext)) result=await loadMesh(file,ext);
      else if(ext==='pnrgis'||(ext==='dxf'&&(parcelOnly||await isParcelDrawing(file)))){
        if(selectedCrs().epsg!==3123)throw Error('Parcel GIS: select PRS92 Zone 3 (EPSG:3123) first');
        const status=$('#loading b'),original=status.textContent;
        try{result=await loadParcelLayer(file,p=>status.textContent='Parcel GIS · '+p+'%');}
        finally{status.textContent=original;}
      }
      else if(ext==='dxf') result=await loadDxf(file);
      else if(ext==='xml') result=await loadLandXml(file);
      else if(['tif','tiff'].includes(ext)){
        const opened=await openGeoTiff(file);
        if(!isColorImage(opened.base)){await loadDem(file,opened.base);continue;}
        result=await loadOrtho(file,opened);
      }
      else throw new Error(`ยังไม่รองรับ .${ext}`);
      if(Array.isArray(result))result.forEach((surface,index)=>addLayer(surface.name||`${file.name} · Surface ${index+1}`,surface));else addLayer(file.name,result);
    } catch(err){ console.error(err); toast(`${file.name}: ${err.message||'อ่านไฟล์ไม่สำเร็จ'}`,true); }
  }
  $('#loading').hidden=true; fileInput.value='';
}

async function loadOrtho(file,{tiff,base}){
  const mapping=projectedImageMapping(base,selectedCrs(),proj4);
  const anchor=new THREE.Vector3(...mapping.xy(.5,.5),0);
  const segments=48, side=segments+1,positions=[],uvs=[],triangles=[];
  const transformRevision=mapping.projectEpsg;
  for(let row=0;row<=segments;row++){
    for(let col=0;col<=segments;col++){
      const u=col/segments,v=row/segments,[x,y]=mapping.xy(u,v);
      if(!Number.isFinite(x)||!Number.isFinite(y))throw new Error('GeoTIFF could not be mapped into the project coordinates.');
      positions.push(x-anchor.x,y-anchor.y,0);
      uvs.push(u,1-v);
      if(row<segments&&col<segments){
        const a=row*side+col,b=a+1,c=a+side,d=c+1;
        triangles.push(a,c,b,b,c,d);
      }
    }
  }
  const loading=$('#loading b'),previousText=loading.textContent;
  let canvas;
  try {
    canvas=await makeOrthoCanvas(tiff,base,Math.min(4096,renderer.capabilities.maxTextureSize),(done,total)=>{
      const percent=Math.round(done/total*100);
      loading.textContent=$('#uiLanguage').value==='en'?`Loading orthophoto… ${percent}%`:`กำลังโหลดภาพออร์โธ… ${percent}%`;
    });
  } finally { loading.textContent=previousText;translateUiRoot($('#loading')); }
  if(selectedCrs().epsg!==transformRevision)throw new Error('Project CRS changed during import. Import the GeoTIFF again.');
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(triangles);
  geometry.computeBoundingBox();
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const material=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,transparent:true,depthWrite:false,alphaTest:0.005,fog:false,toneMapped:false});
  const object=new THREE.Mesh(geometry,material);
  object.position.copy(anchor);
  object.userData.orthophoto=true;
  object.renderOrder=-2;
  return {object,anchor,type:'ortho',count:canvas.width*canvas.height,
    ortho:{...mapping,triangles,canvasWidth:canvas.width,canvasHeight:canvas.height,mode:'auto',height:0,offset:.04}};
}

function orthoBase(layer){
  const a=layer.sourceBox;
  let height=Infinity;
  for(const l of state.layers){
    if(l.type!=='point'&&l.type!=='mesh')continue;
    const b=l.sourceBox;
    if(a.min.x<=b.max.x&&a.max.x>=b.min.x&&a.min.y<=b.max.y&&a.max.y>=b.min.y)height=Math.min(height,b.min.z);
  }
  return Number.isFinite(height)?height-.05:0;
}

function updateOrthoSurface(layer){
  const {ortho,object,anchor}=layer;
  const geometry=object.geometry,position=geometry.attributes.position;
  const drape=ortho.mode==='dem'&&terrainData;
  const base=ortho.mode==='flat'?ortho.height:orthoBase(layer);
  object.position.z=(drape?ortho.offset:base)-state.origin.z;
  if(drape||ortho.wasDraped){
    const valid=new Uint8Array(position.count);
    for(let i=0;i<position.count;i++){
      const z=drape?terrainHeightAt(position.getX(i)+anchor.x-state.origin.x,position.getY(i)+anchor.y-state.origin.y):0;
      valid[i]=z!==null;
      position.setZ(i,z===null?0:z+(drape?state.origin.z:0));
    }
    position.needsUpdate=true;
    const triangles=[];
    for(let i=0;i<ortho.triangles.length;i+=3){
      const a=ortho.triangles[i],b=ortho.triangles[i+1],c=ortho.triangles[i+2];
      if(valid[a]&&valid[b]&&valid[c])triangles.push(a,b,c);
    }
    geometry.setIndex(triangles);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  ortho.wasDraped=Boolean(drape);
}

function refreshOrthoLayers(){
  for(const layer of state.layers)if(layer.ortho)updateOrthoSurface(layer);
  renderOrthoSettings(selected());
  invalidate();
}

function syncOrthoCrs(){
  const epsg=selectedCrs().epsg;
  let hidden=false;
  for(const layer of state.layers){
    if(!layer.ortho)continue;
    const ortho=layer.ortho;
    if(ortho.projectEpsg!==epsg&&!ortho.crsMismatch){
      ortho.restoreVisible=layer.object.visible;
      ortho.crsMismatch=true;
      layer.object.visible=false;
      hidden=true;
    }else if(ortho.projectEpsg===epsg&&ortho.crsMismatch){
      layer.object.visible=ortho.restoreVisible;
      ortho.crsMismatch=false;
    }
  }
  const layer=selected();
  if(layer?.ortho)selectLayer(layer.id);
  if(hidden)toast('ซ่อนภาพออร์โธที่อ้างอิง CRS เดิม · เลือก CRS เดิมหรือเพิ่มภาพอีกครั้ง',true);
  invalidate();
}

function renderOrthoSettings(layer){
  $('#orthoSettings').hidden=!layer?.ortho;
  if(!layer?.ortho)return;
  const ortho=layer.ortho,box=new THREE.Box3().setFromObject(layer.object);
  $('#orthoMode').value=ortho.mode;
  $('#orthoMode option[value="dem"]').disabled=!terrainData;
  $('#orthoZRow').hidden=ortho.mode==='auto';
  $('#orthoZLabel').textContent=ortho.mode==='dem'?'ระยะยกจาก DEM (m)':'ระดับภาพ (m)';
  $('#orthoZ').value=ortho.mode==='dem'?ortho.offset:ortho.height;
  const crs=ortho.epsg===ortho.projectEpsg?`EPSG:${ortho.epsg}`:`EPSG:${ortho.epsg} → EPSG:${ortho.projectEpsg}`;
  const coverage=ortho.mode==='dem'&&(!terrainData||!layer.object.geometry.index.count);
  const missing=$('#uiLanguage').value==='en'?'No overlapping DEM surface':'ไม่มีผิว DEM ซ้อนทับ';
  $('#orthoInfo').textContent=`${crs} · ${ortho.canvasWidth} × ${ortho.canvasHeight} px${coverage?` · ${missing}`:''}`;
  $('#zBounds').textContent=`${fmt(box.min.z+state.origin.z)} — ${fmt(box.max.z+state.origin.z)} m`;
  translateUiRoot($('#orthoSettings'));
}
$('#orthoMode').addEventListener('change',event=>{
  const layer=selected();
  if(!layer?.ortho)return;
  const ortho=layer.ortho;
  if(event.target.value==='flat'&&ortho.mode==='auto')ortho.height=orthoBase(layer);
  ortho.mode=event.target.value;
  refreshOrthoLayers();
});
$('#orthoZ').addEventListener('change',event=>{
  const layer=selected(),value=event.target.valueAsNumber;
  if(!layer?.ortho||!Number.isFinite(value))return;
  if(layer.ortho.mode==='dem')layer.ortho.offset=value;
  else layer.ortho.height=value;
  refreshOrthoLayers();
});
$('#orthoInput').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(!file)return;
  $('#loading').hidden=false;
  try{
    addLayer(file.name,await loadOrtho(file,await openGeoTiff(file)));
  }catch(error){
    console.error(error);
    toast(`${file.name}: ${error.message}`,true);
  }finally{
    $('#loading').hidden=true;
    event.target.value='';
  }
});

function positionsFromLoaderAttribute(attr){ return attr?.value || attr; }
function rgb3(source,count){
  if(!source)return null; const stride=source.length/count>=4?4:3,out=new Uint8Array(count*3);
  for(let i=0;i<count;i++){for(let c=0;c<3;c++){const v=source[i*stride+c]??255;out[i*3+c]=source instanceof Float32Array||source instanceof Float64Array?Math.round(Math.min(1,v)*255):v}}
  return out;
}
function elevationColors(pos,box){
  const n=pos.length/3,out=new Uint8Array(n*3),span=Math.max(box.max.z-box.min.z,1e-9);
  for(let i=0;i<n;i++){const t=Math.max(0,Math.min(1,(pos[i*3+2]-box.min.z)/span));let r,g,b;if(t<.25){r=20;g=80+t*4*500;b=230}else if(t<.5){r=20;g=205;b=230-(t-.25)*4*190}else if(t<.75){r=(t-.5)*4*235+20;g=205;b=40}else{r=255;g=205-(t-.75)*4*180;b=35}out.set([r,g,b],i*3)}return out;
}
const classPalette={[POSSIBLE_STOCKPILE]:[245,168,44],0:[155,165,165],1:[190,190,190],2:[151,104,70],3:[133,190,90],4:[70,170,70],5:[20,125,45],6:[220,80,65],7:[210,80,210],8:[245,210,75],9:[45,130,220],10:[125,95,65],11:[245,130,35],12:[150,150,150],13:[235,80,140],14:[80,210,210],15:[150,100,210],16:[230,190,60],17:[70,70,210],18:[230,55,55]};
const stockpileColor = [255,195,31];
function classificationColors(values,count,mask=31,sandStockpile=false){
  if(!values)return null;
  const colors=new Uint8Array(count*3);
  for(let i=0;i<count;i++){
    const code=values[i]&mask;
    colors.set(code===64&&sandStockpile?stockpileColor:(classPalette[code]||[175,175,175]),i*3);
  }
  return colors;
}
async function readLasMetadata(file){
  const header=await file.slice(0,375).arrayBuffer(),view=new DataView(header);
  if(header.byteLength<111||view.getUint32(0)!==0x4c415346) return {total:0,minor:0,format:0};
  const minor=view.getUint8(25),rawFormat=view.getUint8(104),format=rawFormat&63;
  const compressed=Boolean(rawFormat&192);
  const extended=minor>=4&&header.byteLength>=255?Number(view.getBigUint64(247,true)):0;
  const total=extended||view.getUint32(107,true);
  if(format<6)return {total,minor,format,compressed};
  const decoder=new TextDecoder(),end=view.getUint32(96,true),count=view.getUint32(100,true);
  let offset=view.getUint16(94,true),sandStockpile=false;
  for(let i=0;i<count&&offset+54<=Math.min(end,file.size);i++){
    const bytes=await file.slice(offset,offset+54).arrayBuffer(),vlr=new DataView(bytes);
    const owner=decoder.decode(new Uint8Array(bytes,2,16)).split('\0')[0];
    const length=vlr.getUint16(20,true);
    offset+=54;
    if(offset+length>Math.min(end,file.size))break;
    if(owner==='LASF_Spec'&&vlr.getUint16(18,true)===0&&length===4096){
      const lookup=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
      for(let entry=0;entry<lookup.length;entry+=16){
        if(lookup[entry]===64&&decoder.decode(lookup.subarray(entry+1,entry+16)).split('\0')[0].trim()==='Sand stockpile'){
          sandStockpile=true;
          break;
        }
      }
      if(sandStockpile)break;
    }
    offset+=length;
  }
  return {total,minor,format,compressed,sandStockpile};
}
async function loadLas(file){
  const {total,minor,format,compressed,sandStockpile}=await readLasMetadata(file);
  const budget=Number($('#pointBudget').value)||1000000;
  const skip=Math.max(1,Math.ceil(total/budget));
  let pos, sourceColors, classes, anchor, possibleStockpile;
  const directRead=!compressed&&minor>=2&&minor<=4&&format<=(minor===2?3:minor===3?5:10);
  if(directRead){
    const sample=await sampleUncompressedLas(file,skip);
    pos=sample.positions;
    sourceColors=sample.rgb;
    classes=sample.classes;
    anchor=new THREE.Vector3(...sample.anchor);
    possibleStockpile=sample.possibleStockpile;
  }else{
    const data=await load(file,LASLoader,{worker:true,las:{skip}});
    const attrs=data.attributes || data.loaderData?.attributes || {};
    pos=positionsFromLoaderAttribute(attrs.POSITION || attrs.position);
    sourceColors=positionsFromLoaderAttribute(attrs.COLOR_0 || attrs.color);
    classes=positionsFromLoaderAttribute(attrs.classification || attrs.CLASSIFICATION);
  }
  if(!pos) throw new Error('ไม่พบข้อมูลตำแหน่งใน LAS/LAZ');
  const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geometry.computeBoundingBox();
  const count=pos.length/3;
  if(classes?.length===count){
    const mask=format<6?31:255;
    geometry.userData.pointClasses=directRead?classes:Uint16Array.from(classes,code=>code&mask);
  }
  const colorSets={rgb:rgb3(sourceColors,count),elevation:elevationColors(pos,geometry.boundingBox),classification:classificationColors(geometry.userData.pointClasses,count,65535,sandStockpile),sandStockpile,possibleStockpile};
  const initial=colorSets.rgb||colorSets.elevation; geometry.setAttribute('color',new THREE.BufferAttribute(initial,3,true)); geometry.userData.colorSets=colorSets;
  const material=new THREE.PointsMaterial({size:1.2,sizeAttenuation:false,color:0xffffff,vertexColors:true});
  const object=new THREE.Points(geometry,material);
  if(anchor)object.position.copy(anchor);
  return {object,type:'point',count,totalCount:total||count,skip,anchor,sourceFile:extOf(file.name)==='las'?file:null};
}
async function readPlyHeader(file){const text=new TextDecoder().decode(await file.slice(0,16384).arrayBuffer()),end=text.indexOf('end_header');if(end<0)throw new Error('ไม่พบ end_header ในไฟล์ PLY');const header=text.slice(0,end),vertex=header.match(/element\s+vertex\s+(\d+)/i),face=header.match(/element\s+face\s+(\d+)/i),texture=header.match(/comment\s+TextureFile\s+(.+)/i);return {vertexCount:Number(vertex?.[1]||0),faceCount:Number(face?.[1]||0),textureName:texture?.[1]?.trim()||''}}
async function loadPly(file){
  const info=await readPlyHeader(file),geometry=new PLYLoader().parse(await file.arrayBuffer()); geometry.computeBoundingBox();
  const isMesh=info.faceCount>0||!!geometry.index||!!geometry.attributes.normal;
  if(!isMesh){const pos=geometry.attributes.position.array,count=geometry.attributes.position.count,source=geometry.attributes.color?.array;geometry.computeBoundingBox();geometry.userData.colorSets={rgb:rgb3(source,count),elevation:elevationColors(pos,geometry.boundingBox),classification:null};if(geometry.userData.colorSets.rgb)geometry.setAttribute('color',new THREE.BufferAttribute(geometry.userData.colorSets.rgb,3,true));else geometry.setAttribute('color',new THREE.BufferAttribute(geometry.userData.colorSets.elevation,3,true))}
  const hasColors=!!geometry.attributes.color,hasNormals=!!geometry.attributes.normal;
  const material=isMesh?(hasNormals?new THREE.MeshStandardMaterial({color:hasColors?0xffffff:colorFor('mesh'),vertexColors:hasColors,roughness:.75,metalness:.08,side:THREE.DoubleSide}):new THREE.MeshBasicMaterial({color:hasColors?0xffffff:colorFor('mesh'),vertexColors:hasColors,side:THREE.DoubleSide})):new THREE.PointsMaterial({size:1.2,sizeAttenuation:false,color:0xffffff,vertexColors:true});
  if(isMesh) geometry.computeBoundsTree({strategy:CENTER,targetLeafSize:24});
  return {object:isMesh?new THREE.Mesh(geometry,material):new THREE.Points(geometry,material),type:isMesh?'mesh':'point',count:isMesh?(info.faceCount||geometry.attributes.position.count/3):geometry.attributes.position.count,totalCount:info.vertexCount||geometry.attributes.position.count,textureName:info.textureName};
}
async function loadMesh(file,ext){
  let object;
  if(ext==='glb'||ext==='gltf'){
    const url=URL.createObjectURL(file);
    try {
      const gltfScene=(await new GLTFLoader().loadAsync(url)).scene;
      // glTF is Y-up. Survey layers in this viewer use X=E, Y=N, Z=elevation,
      // so rotate the complete scene to map (X,Y,Z) -> (X,-Z,Y).
      object=new THREE.Group();
      object.name=gltfScene.name||'glTF survey model';
      object.rotation.x=Math.PI/2;
      object.add(gltfScene);
      object.updateMatrixWorld(true);
      object.userData.axisConversion='glTF Y-up → Survey Z-up';
    } finally { URL.revokeObjectURL(url); }
  }
  else if(ext==='obj') object=new OBJLoader().parse(await file.text());
  else { const geometry=new STLLoader().parse(await file.arrayBuffer()); geometry.computeVertexNormals(); object=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:colorFor('mesh'),roughness:.72,metalness:.06})); }
  const indexedGeometries=new WeakSet();let count=0; object.traverse(o=>{ if(o.isMesh){ count+=o.geometry.attributes.position?.count||0; o.material=o.material?.clone?.()||new THREE.MeshStandardMaterial({color:colorFor('mesh')});if(o.geometry&&!indexedGeometries.has(o.geometry)){o.geometry.computeBoundsTree({strategy:CENTER,targetLeafSize:24});indexedGeometries.add(o.geometry)} } });
  return {object,type:'mesh',count,importNote:object.userData.axisConversion||''};
}
function createTinMesh(name,positions,indices){
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(ArrayBuffer.isView(indices)?new THREE.BufferAttribute(indices,1):indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.surfaceColorSets={elevation:elevationColors(geometry.attributes.position.array,geometry.boundingBox)};
  geometry.computeBoundsTree({strategy:CENTER,targetLeafSize:24});
  const material=new THREE.MeshStandardMaterial({color:colorFor('mesh'),roughness:.82,metalness:0,side:THREE.DoubleSide,transparent:true,opacity:.92});
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=name;
  mesh.userData.landXmlSurface=true;
  return mesh;
}

function xmlElements(parent,localName){return [...parent.getElementsByTagNameNS('*',localName)]}
async function loadLandXml(file){
  const doc=new DOMParser().parseFromString(await file.text(),'application/xml'),parseError=doc.querySelector('parsererror');if(parseError)throw new Error(`LandXML ไม่สมบูรณ์: ${parseError.textContent.trim().slice(0,180)}`);
  const surfaces=xmlElements(doc,'Surface');if(!surfaces.length)throw new Error('ไม่พบ <Surface> ใน LandXML');const units=xmlElements(doc,'Metric')[0]||xmlElements(doc,'Imperial')[0],linearUnit=units?.getAttribute('linearUnit')||'meter';if(!/meter/i.test(linearUnit))throw new Error(`LandXML ใช้หน่วย ${linearUnit} กรุณา Export เป็น metre ก่อน`);
  const results=[];for(const surface of surfaces){const definition=xmlElements(surface,'Definition')[0]||surface,pointNodes=xmlElements(definition,'P'),faceNodes=xmlElements(definition,'F');if(!pointNodes.length||!faceNodes.length)continue;const ids=new Map(),positions=[];
    for(const node of pointNodes){const values=node.textContent.trim().split(/[\s,]+/).map(Number);if(values.length<3||values.some(v=>!Number.isFinite(v)))continue;const id=node.getAttribute('id')||String(ids.size+1);ids.set(id,positions.length/3);positions.push(values[1],values[0],values[2])}
    const indices=[];for(const face of faceNodes){const refs=face.textContent.trim().split(/\s+/).map(ref=>ids.get(ref)).filter(index=>index!=null);for(let i=1;i+1<refs.length;i++)indices.push(refs[0],refs[i],refs[i+1])}if(!indices.length)continue;
    const name=surface.getAttribute('name')||`LandXML Surface ${results.length+1}`;
    const mesh=createTinMesh(name,positions,indices);
    results.push({name:`${file.name} · ${name}`,object:mesh,type:'mesh',count:indices.length/3,totalCount:positions.length/3,isSurface:true,surfaceName:name,importNote:`LandXML TIN · ${positions.length/3} points · ${indices.length/3} faces · N/E/Z → E/N/Z`})
  }
  if(!results.length)throw new Error('LandXML มี Surface แต่ไม่พบ TIN <Pnts> และ <Faces> ที่ใช้งานได้');return results;
}
function normalizeDxfText(source){
  if(source.startsWith('AutoCAD Binary DXF')) throw new Error('ไฟล์นี้เป็น Binary DXF กรุณา Save As เป็น ASCII DXF ก่อนนำเข้า');
  const raw=source.replace(/^\uFEFF/,'').replace(/\0/g,'').split(/\r\n|\r|\n/);
  while(raw.length&&raw.at(-1).trim()==='')raw.pop();
  const repairs=[];if(raw.length%2){raw.pop();repairs.push('ตัด group code ที่ไม่มีค่า')}
  const groups=[];for(let i=0;i+1<raw.length;i+=2)groups.push({code:raw[i].trim(),value:raw[i+1].trim(),rawCode:raw[i],rawValue:raw[i+1]});
  const eofIndex=groups.findIndex(g=>g.code==='0'&&g.value.toUpperCase()==='EOF');if(eofIndex>=0&&eofIndex<groups.length-1){groups.splice(eofIndex+1);repairs.push('ตัดข้อมูลหลัง EOF')}
  let sectionDepth=0;for(const g of groups){if(g.code==='0'&&g.value.toUpperCase()==='SECTION')sectionDepth++;else if(g.code==='0'&&g.value.toUpperCase()==='ENDSEC')sectionDepth=Math.max(0,sectionDepth-1)}
  const hasEof=groups.some(g=>g.code==='0'&&g.value.toUpperCase()==='EOF');if(hasEof)groups.splice(groups.findIndex(g=>g.code==='0'&&g.value.toUpperCase()==='EOF'),1);
  while(sectionDepth-->0){groups.push({rawCode:'0',rawValue:'ENDSEC'});repairs.push('เติม ENDSEC')}
  groups.push({rawCode:'0',rawValue:'EOF'});if(!hasEof)repairs.push('เติม EOF');
  return {text:groups.flatMap(g=>[g.rawCode,g.rawValue]).join('\n')+'\n',repairs};
}
function quantile(sorted,q){const p=(sorted.length-1)*q,i=Math.floor(p),f=p-i;return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*f}
function computeDxfFocusBox(group){
  const fullBox=new THREE.Box3().setFromObject(group),xs=[],ys=[],zs=[];group.traverse(o=>{const a=o.geometry?.attributes?.position?.array;if(!a)return;const count=a.length/3,step=Math.max(1,Math.ceil(count/5000));for(let i=0;i<count;i+=step){xs.push(a[i*3]);ys.push(a[i*3+1]);zs.push(a[i*3+2])}});
  if(xs.length<50)return {box:fullBox,trimmed:false};xs.sort((a,b)=>a-b);ys.sort((a,b)=>a-b);zs.sort((a,b)=>a-b);
  const robust=new THREE.Box3(new THREE.Vector3(quantile(xs,.05),quantile(ys,.05),quantile(zs,.05)),new THREE.Vector3(quantile(xs,.95),quantile(ys,.95),quantile(zs,.95))),fullSize=fullBox.getSize(new THREE.Vector3()),robustSize=robust.getSize(new THREE.Vector3()),fullSpan=Math.max(fullSize.x,fullSize.y,fullSize.z),robustSpan=Math.max(robustSize.x,robustSize.y,robustSize.z);
  return robustSpan>0&&fullSpan>robustSpan*8?{box:robust,trimmed:true}:{box:fullBox,trimmed:false};
}
function dxfPolylinePoints(vertices,closed=false,elevation=0){
  if(!vertices.length)return [];
  const point=v=>new THREE.Vector3(Number(v.x)||0,Number(v.y)||0,Number.isFinite(v.z)?v.z:(Number(elevation)||0)),points=[point(vertices[0])],segmentCount=closed?vertices.length:vertices.length-1;
  for(let i=0;i<segmentCount;i++){
    const a=point(vertices[i]),b=point(vertices[(i+1)%vertices.length]),bulge=Number(vertices[i].bulge)||0,chord=b.clone().sub(a),length=Math.hypot(chord.x,chord.y);
    if(Math.abs(bulge)<1e-10||length<1e-10){points.push(b);continue}
    const theta=4*Math.atan(bulge),mid=a.clone().add(b).multiplyScalar(.5),center=mid.clone().add(new THREE.Vector3(-chord.y/length,chord.x/length,0).multiplyScalar(length*(1-bulge*bulge)/(4*bulge))),radius=Math.hypot(a.x-center.x,a.y-center.y),start=Math.atan2(a.y-center.y,a.x-center.x),steps=Math.max(8,Math.ceil(Math.abs(theta)/(Math.PI/36)));
    for(let step=1;step<=steps;step++){const t=step/steps,angle=start+theta*t;points.push(new THREE.Vector3(center.x+radius*Math.cos(angle),center.y+radius*Math.sin(angle),THREE.MathUtils.lerp(a.z,b.z,t)))}
  }
  return points;
}
function dxfEllipsePoints(entity){
  const center=entity.center,major=entity.majorAxisEndPoint;if(!center||!major)return [];
  const ratio=Number(entity.axisRatio)||1,start=Number.isFinite(entity.startAngle)?entity.startAngle:0,rawEnd=Number.isFinite(entity.endAngle)?entity.endAngle:Math.PI*2,end=rawEnd<=start?rawEnd+Math.PI*2:rawEnd,steps=Math.max(32,Math.ceil(Math.abs(end-start)/(Math.PI/72))),points=[];
  for(let i=0;i<=steps;i++){const t=start+(end-start)*i/steps,c=Math.cos(t),s=Math.sin(t);points.push(new THREE.Vector3((center.x||0)+(major.x||0)*c-(major.y||0)*ratio*s,(center.y||0)+(major.y||0)*c+(major.x||0)*ratio*s,(center.z||0)+(major.z||0)*c))}
  return points;
}
function dxfSplinePoints(entity){
  const source=(entity.fitPoints?.length>=2?entity.fitPoints:entity.controlPoints)||[];if(source.length<2)return [];
  const controls=source.map(v=>new THREE.Vector3(Number(v.x)||0,Number(v.y)||0,Number(v.z)||0));if(controls.length===2)return controls;
  const curve=new THREE.CatmullRomCurve3(controls,Boolean(entity.closed),'centripetal');return curve.getPoints(Math.max(48,controls.length*16));
}
async function loadDxf(file){
  const normalized=normalizeDxfText(await file.text());let dxf;
  try{dxf=new DxfParser().parseSync(normalized.text)}catch(error){throw new Error(`โครงสร้าง DXF ไม่สมบูรณ์หลังซ่อมอัตโนมัติ: ${error.message}`)}
  const group=new THREE.Group(),cadLayers=new Map();let count=0;
  const v3=v=>new THREE.Vector3(v.x||0,v.y||0,v.z||0);
  function addEntity(object,entity){const layerName=entity.layer||'0';let layerGroup=cadLayers.get(layerName);if(!layerGroup){layerGroup=new THREE.Group();layerGroup.name=layerName;layerGroup.userData={dxfLayer:true,layerName,color:'#ff6b5d',entityCount:0};cadLayers.set(layerName,layerGroup);group.add(layerGroup)}object.userData={dxfEntity:true,type:entity.type,layer:layerName,handle:entity.handle||'—',baseColor:'#ff6b5d',closed:Boolean(entity.shape||entity.closed||entity.type==='CIRCLE')};layerGroup.userData.entityCount++;layerGroup.add(object);count++}
  for(const e of dxf.entities||[]){
    const verts=e.vertices||[];
    if(['LINE','LWPOLYLINE','POLYLINE'].includes(e.type) && verts.length){
      const pts=e.type==='LINE'?verts.map(v3):dxfPolylinePoints(verts,Boolean(e.shape||e.closed),e.elevation);
      addEntity(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:colorFor('dxf')})),e);
    } else if(e.type==='CIRCLE'||e.type==='ARC'){
      const start=e.type==='CIRCLE'?0:(e.startAngle||0); const end=e.type==='CIRCLE'?Math.PI*2:(e.endAngle||Math.PI*2);
      const curve=new THREE.EllipseCurve(e.center.x,e.center.y,e.radius,e.radius,start,end,false,0); const pts=curve.getPoints(64).map(p=>new THREE.Vector3(p.x,p.y,e.center.z||0));addEntity(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:colorFor('dxf')})),e);
    } else if(e.type==='ELLIPSE'){
      const pts=dxfEllipsePoints(e);if(pts.length)addEntity(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:colorFor('dxf')})),e);
    } else if(e.type==='SPLINE'){
      const pts=dxfSplinePoints(e);if(pts.length)addEntity(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:colorFor('dxf')})),e);
    } else if(e.type==='POINT' && e.position){addEntity(new THREE.Points(new THREE.BufferGeometry().setFromPoints([v3(e.position)]),new THREE.PointsMaterial({color:colorFor('dxf'),size:4,sizeAttenuation:false})),e);}
    else if(e.type==='3DFACE' && verts.length>=3){ const pts=verts.map(v3);pts.push(pts[0].clone());addEntity(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:colorFor('dxf')})),e);}
  }
  if(!count) throw new Error('DXF นี้ไม่มี LINE / POLYLINE / CIRCLE / ARC / ELLIPSE / SPLINE / POINT ที่แสดงผลได้');
  group.userData.cadLayers=[...cadLayers.values()];
  const focus=computeDxfFocusBox(group);
  return {object:group,type:'dxf',count,focusBox:focus.box,focusTrimmed:focus.trimmed,repairNote:normalized.repairs.length?normalized.repairs.join(', '):''};
}

function worldBox(object, renderOffset=new THREE.Vector3()){ const box=new THREE.Box3().setFromObject(object); return box.translate(renderOffset.clone().multiplyScalar(-1)); }
function addLayer(name,result){
  const rawBox=new THREE.Box3().setFromObject(result.object);
  const previousBox=new THREE.Box3();state.layers.forEach(l=>previousBox.union(l.sourceBox));
  const focusBox=result.focusBox?.clone()||rawBox.clone();
  if(state.layers.length===0 && focusBox.isEmpty()===false){ const c=focusBox.getCenter(new THREE.Vector3()); state.origin.set(c.x,c.y,focusBox.min.z); syncOriginFields(); }
  const sets=result.object.geometry?.userData?.colorSets; const initialMode=result.colorMode||(sets?.rgb?'rgb':'elevation');
  const surfacePalette=['#f0ad57','#58e5c4','#8fa9ff','#f07b8e'],surfaceColor=surfacePalette[state.layers.filter(l=>l.isSurface).length%surfacePalette.length];
  const layer={id:state.nextId++,name,type:result.type,object:result.object,anchor:result.anchor,ortho:result.ortho,sourceFile:result.sourceFile,classificationJob:result.classificationJob,surfaceDownload:result.surfaceDownload,count:result.count,totalCount:result.totalCount||result.count,skip:result.skip||1,elevation:0,colorMode:initialMode,isSurface:!!result.isSurface,surfaceName:result.surfaceName||'',surfaceDisplayMode:'solid',surfaceColor,sourceBox:rawBox.clone(),focusBox,focusTrimmed:!!result.focusTrimmed};
  if(layer.isSurface)allMaterials(layer.object,m=>m.color.set(surfaceColor));
  scene.add(layer.object); state.layers.push(layer); updateLayerTransform(layer); refreshOrthoLayers(); renderLayers(); selectLayer(layer.id); $('#welcome').hidden=true;
  if(state.layers.length===1){
    const pier=layer.object.userData.gis?.rail?.selected;
    if(layer.type==='gis'&&pier)zoomParcel(layer,pierBox(pier));
    else fitLayer(layer);
  }else analyzeCoordinateAlignment(layer,previousBox);
  if(layer.type==='gis')selectWorkspaceTab($('#parcelTab'));
  invalidate();const notes=[];if(result.repairNote)notes.push(`ซ่อมอัตโนมัติ: ${result.repairNote}`);if(result.importNote)notes.push(`แปลงแกน: ${result.importNote}`);if(result.focusTrimmed)notes.push('โฟกัสเฉพาะขอบเขตงานหลัก (พบ outlier)');if(result.textureName)notes.push(`แสดงพื้นผิวด้วย Vertex Color · Texture: ${result.textureName}`);toast(`นำเข้า ${name} สำเร็จ${notes.length?' · '+notes.join(' · '):''}`);
}
function updateLayerTransform(layer){
  layer.object.position.copy(layer.anchor || originZero).sub(state.origin);
  if (layer.type === 'dxf') layer.object.position.z += layer.elevation;
  if(layer.ortho)updateOrthoSurface(layer);
  invalidate();
}
const originZero = new THREE.Vector3();
function renderLayers(){
  syncParcelLayers();
  const root=$('#layers'); if(!state.layers.length){ root.innerHTML='<div class="empty-layer"><span>◇</span><p>ยังไม่มีชั้นข้อมูล</p><small>นำเข้า Point Cloud, Mesh, LandXML หรือ DXF เพื่อเริ่มต้น</small></div>';refreshEarthworkSurfaceOptions(); return; }
  const english=$('#uiLanguage').value==='en';
  const visibilityLabel=l=>l.object.visible?(english?'Hide layer':'ซ่อนชั้นข้อมูล'):(english?'Show layer':'แสดงชั้นข้อมูล');
  root.innerHTML=state.layers.map(l=>`<div class="layer ${l.id===state.selectedId?'selected':''}" data-id="${l.id}" data-visible="${l.object.visible}"><span class="layer-icon ${l.type}">${l.type==='point'?'⁙':l.type==='mesh'?'◆':l.ortho?'▧':l.type==='gis'?'▥':'⌁'}</span><span class="layer-copy"><b>${escapeHtml(l.name)}</b><small>${l.type==='point'?'POINT CLOUD':l.isSurface?'LANDXML TIN SURFACE':l.type==='mesh'?'MESH MODEL':l.ortho?'ORTHOPHOTO · GEOTIFF':l.type==='gis'?'PARCEL GIS':'DXF DRAWING'}${l.type==='dxf'?` · Z ${fmt(l.elevation)}`:''}</small></span><span class="layer-actions"><button type="button" data-visibility="${l.id}" aria-pressed="${l.object.visible}" aria-label="${visibilityLabel(l)}" title="${visibilityLabel(l)}" ${l.ortho?.crsMismatch?'disabled':''}>${l.object.visible?'◉':'○'}</button><button data-focus="${l.id}" title="ซูมไปชั้นนี้">⌖</button><button data-delete="${l.id}" title="ลบชั้นข้อมูล">×</button></span></div>`).join('');
  root.querySelectorAll('.layer').forEach(el=>el.addEventListener('click',()=>{
    const layer=state.layers.find(l=>l.id===+el.dataset.id);
    if(layer?.classificationJob&&!$('#classifyTools').hidden)showOnlyClassificationVersion(layer.classificationJob.source,layer);
    selectLayer(layer?.id);
  }));
  root.querySelectorAll('[data-visibility]').forEach(button=>button.addEventListener('click',event=>{
    event.stopPropagation();
    const layer=state.layers.find(l=>l.id===+button.dataset.visibility);
    if(!layer)return;
    setLayerVisibility(layer,!layer.object.visible);
    root.querySelector(`[data-visibility="${layer.id}"]`)?.focus();
  }));
  root.querySelectorAll('[data-focus]').forEach(el=>el.addEventListener('click',e=>{e.stopPropagation();const l=state.layers.find(x=>x.id===+el.dataset.focus);if(l){selectLayer(l.id);fitLayer(l)}}));
  root.querySelectorAll('[data-delete]').forEach(el=>el.addEventListener('click',e=>{e.stopPropagation();removeLayerById(+el.dataset.delete)}));
  refreshEarthworkSurfaceOptions();
}
function escapeHtml(v){ const d=document.createElement('div');d.textContent=v;return d.innerHTML; }
function selected(){ return state.layers.find(l=>l.id===state.selectedId); }
let refreshClassifySource=()=>{};
function selectLayer(id){ if(id!==state.selectedId)pointEditor.cancelDraft(); state.selectedId=id; pointEditor.render(); refreshClassifySource(); const l=selected(); renderLayers(); $('#noSelection').hidden=!!l; $('#propertyPanel').hidden=!l; renderClassFilter(l); if(!l)return;
  $('#selectedType').textContent=l.isSurface?'LANDXML SURFACE':l.type.toUpperCase(); $('#selectedName').textContent=l.name; $('#layerName').value=l.name; $('#elevationGroup').hidden=l.type!=='dxf'; $('#dxfDetail').hidden=l.type!=='dxf'; $('#pointSizeRow').hidden=l.type!=='point'; $('#colorModeRow').hidden=l.type!=='point'; $('#meshDisplayRow').hidden=!l.isSurface;$('#meshColorRow').hidden=!l.isSurface; $('#colorLegend').hidden=l.type!=='point'&&!l.isSurface; $('#elevation').value=l.elevation; $('#elevationRange').value=Math.max(-50,Math.min(50,l.elevation)); $('#visibleToggle').checked=l.object.visible;$('#visibleToggle').disabled=Boolean(l.ortho?.crsMismatch); $('#elementCount').textContent=l.skip>1?`${l.count.toLocaleString()} / ${l.totalCount.toLocaleString()}`:l.count.toLocaleString();
  $('#focusInfo').hidden=!l.focusTrimmed;$('#zBounds').textContent=`${fmt(l.sourceBox.min.z+(l.type==='dxf'?l.elevation:0))} — ${fmt(l.sourceBox.max.z+(l.type==='dxf'?l.elevation:0))} m`; const mat=firstMaterial(l.object); const opacity=mat?.opacity??1; $('#opacity').value=opacity; $('#opacityValue').textContent=`${Math.round(opacity*100)}%`; if(l.type==='point'){ $('#pointSize').value=mat.size;$('#pointSizeValue').textContent=`${mat.size.toFixed(1)} px`;$('#colorMode').value=l.colorMode;renderColorLegend(l.colorMode,l.object.geometry.userData.colorSets); }else if(l.isSurface){$('#meshDisplayMode').value=l.surfaceDisplayMode;$('#meshColor').value=l.surfaceColor;renderColorLegend(l.surfaceDisplayMode==='elevation'?'elevation':'solid')}
  renderOrthoSettings(l);
  renderSurfaceExport(l);
  if(l.type==='dxf')renderDxfDetails(l);
}
function renderSurfaceExport(layer){
  const panel=$('#surfaceExport'),link=$('#surfaceLandXml');
  panel.hidden=!layer.surfaceDownload;
  if(!layer.surfaceDownload){
    link.removeAttribute('href');
    return;
  }
  link.href=layer.surfaceDownload.url;
  link.download=layer.surfaceDownload.fileName;
  const points=layer.totalCount.toLocaleString(),faces=layer.count.toLocaleString();
  const {maxEdge,omittedFaces}=layer.surfaceDownload;
  const english=$('#uiLanguage').value==='en';
  const geometry=english?`${points} points · ${faces} triangles`:`${points} จุด · ${faces} สามเหลี่ยม`;
  const filter=maxEdge===null?(english?'Continuous TIN':'TIN ต่อเนื่อง'):
    english?`Edge limit ${maxEdge} m · ${omittedFaces.toLocaleString()} triangles omitted`:
      `ขอบสูงสุด ${maxEdge} ม. · ตัดออก ${omittedFaces.toLocaleString()} สามเหลี่ยม`;
  $('#surfaceStats').textContent=`${geometry} · ${filter}`;
}
function renderDxfDetails(layer){const groups=layer.object.userData.cadLayers||[];if(groups[0])$('#dxfColor').value=groups[0].userData.color||'#ff6b5d';$('#dxfLayerList').innerHTML=groups.map((g,i)=>`<div class="dxf-layer-row"><button data-dxf-visible="${i}" class="dxf-eye ${g.visible?'on':''}">${g.visible?'●':'○'}</button><button data-dxf-focus="${i}" class="dxf-layer-name"><b>${escapeHtml(g.name)}</b><span>${g.userData.entityCount} entities</span></button><input data-dxf-color="${i}" type="color" value="${g.userData.color||'#ff6b5d'}"></div>`).join('');$('#dxfLayerList').querySelectorAll('[data-dxf-visible]').forEach(b=>b.addEventListener('click',()=>{const g=groups[+b.dataset.dxfVisible];g.visible=!g.visible;renderDxfDetails(layer);invalidate()}));$('#dxfLayerList').querySelectorAll('[data-dxf-focus]').forEach(b=>b.addEventListener('click',()=>fitBox(new THREE.Box3().setFromObject(groups[+b.dataset.dxfFocus]))));$('#dxfLayerList').querySelectorAll('[data-dxf-color]').forEach(input=>input.addEventListener('input',()=>setDxfGroupColor(groups[+input.dataset.dxfColor],input.value)));}
function setDxfGroupColor(group,color){group.userData.color=color;group.traverse(o=>{if(o.userData?.dxfEntity){o.userData.baseColor=color;o.material.color.set(o===state.selectedEntity?'#fff06a':color)}});invalidate()}
function setDxfFileColor(layer,color){(layer.object.userData.cadLayers||[]).forEach(g=>setDxfGroupColor(g,color));renderDxfDetails(layer)}
function renderColorLegend(mode,sets={}){
  const el=$('#colorLegend');
  if(mode==='elevation')el.innerHTML='<div class="elevation-ramp"></div><div><span>ต่ำ</span><span>สูง</span></div>';
  else if(mode==='classification'){
    const present=(...codes)=>!sets.classesPresent||codes.some(code=>sets.classesPresent[code]);
    const items=[
      present(2)?'<i class="ground"></i>Ground':'',
      present(3,4,5)?'<i class="veg"></i>Vegetation':'',
      present(6)?'<i class="building"></i>Building':'',
      present(11)?'<i style="background:#f58223"></i>Road':'',
      present(9)?'<i class="water"></i>Water':'',
      sets.classesPresent&&present(0,1)?'<i style="background:#bebebe"></i>Unclassified':'',
      sets.sandStockpile?'<i style="background:#ffc31f"></i>Sand stockpile':'',
      sets.possibleStockpile?'<i style="background:#f5a82c"></i>Possible stockpile':'',
    ];
    el.innerHTML='<div class="class-key">'+items.filter(Boolean).join(' ')+'</div>';
  }else if(mode==='solid')el.innerHTML='<small>สีเดียวและความโปร่งใสช่วยเปรียบเทียบพื้นผิวซ้อนกัน</small>';
  else el.innerHTML='<small>RGB จากข้อมูลสีที่บันทึกในไฟล์</small>';
}
function getClassFilter(layer){
  const geometry=layer?.object.geometry;
  const classes=geometry?.userData.pointClasses;
  if(!classes?.length)return null;
  if(!layer.classFilter){
    const counts=new Map();
    const classifiedCounts=geometry.userData.colorSets?.classesPresent;
    if(classifiedCounts){
      classifiedCounts.forEach((count,code)=>{if(count)counts.set(code,count);});
    }else{
      for(const code of classes)counts.set(code,(counts.get(code)||0)+1);
    }
    layer.classFilter={classes,counts:new Map([...counts].sort(([a],[b])=>a-b)),hidden:new Set(),shown:classes.length};
  }
  return layer.classFilter;
}
function classFilterLabel(code,colors){
  if(code===POSSIBLE_STOCKPILE)return 'Possible stockpile';
  if(code===64&&colors.sandStockpile)return 'Sand stockpile';
  return `${code} · ${classLabels[code]||'Class'}`;
}
function renderClassFilter(layer){
  const panel=$('#pointClassFilter'),rows=$('#pointClassRows'),filter=getClassFilter(layer);
  panel.hidden=!filter;
  rows.replaceChildren();
  if(!filter)return;
  const colors=layer.object.geometry.userData.colorSets;
  for(const [code,count] of filter.counts){
    const row=document.createElement('div'),label=document.createElement('label');
    const checkbox=document.createElement('input'),swatch=document.createElement('i');
    const name=classFilterLabel(code,colors);
    checkbox.type='checkbox';
    checkbox.value=String(code);
    checkbox.checked=!filter.hidden.has(code);
    swatch.style.backgroundColor=`rgb(${(code===64&&colors.sandStockpile?stockpileColor:classPalette[code]||[175,175,175]).join(',')})`;
    label.append(checkbox,swatch,name);
    const number=document.createElement('small'),only=document.createElement('button');
    number.textContent=count.toLocaleString();
    only.type='button';
    only.dataset.onlyClass=String(code);
    only.setAttribute('aria-label',$('#uiLanguage').value==='en'?`Show only ${name}`:`แสดงเฉพาะ ${name}`);
    only.textContent='เฉพาะ';
    row.append(label,number,only);
    rows.append(row);
  }
  updateClassFilterCount(filter);
  translateUiRoot(panel);
}
function updateClassFilterCount(filter){
  const english=$('#uiLanguage').value==='en';
  const shown=filter.shown.toLocaleString(),total=filter.classes.length.toLocaleString();
  $('#pointClassCount').textContent=english?`Visible points ${shown} / ${total}`:`จุดที่แสดง ${shown} / ${total}`;
}
function rebuildPointVisibility(layer,filter=getClassFilter(layer)){
  const geometry=layer.object.geometry;
  const size=geometry.attributes.position.count;
  const deleted=geometry.userData.deletedPoints;
  let count=size;
  if(deleted || filter?.hidden.size || geometry.index){
    if(!geometry.index){
      const indices=size<=65536?new Uint16Array(size):new Uint32Array(size);
      geometry.setIndex(new THREE.BufferAttribute(indices,1).setUsage(THREE.DynamicDrawUsage));
    }
    const index=geometry.index;
    const visible=new Uint8Array(65536).fill(1);
    for(const code of filter?.hidden || [])visible[code]=0;
    count=0;
    for(let i=0;i<size;i++){
      if(!deleted?.[i] && (!filter || visible[filter.classes[i]]))index.array[count++]=i;
    }
    if(count){
      index.clearUpdateRanges();
      index.addUpdateRange(0,count);
      index.needsUpdate=true;
    }
  }
  geometry.setDrawRange(0,count);
  if(filter){
    filter.shown=count;
    updateClassFilterCount(filter);
  }
  invalidate();
}
function applyClassFilter(layer,filter){
  rebuildPointVisibility(layer,filter);
  const {hidden}=filter;
  for(const input of $('#pointClassRows').querySelectorAll('input')){
    input.checked=!hidden.has(Number(input.value));
  }
}
$('#pointClassFilter').addEventListener('change',event=>{
  if(event.target.type!=='checkbox')return;
  const layer=selected(),filter=getClassFilter(layer);
  if(!filter)return;
  const code=Number(event.target.value);
  if(event.target.checked)filter.hidden.delete(code);
  else filter.hidden.add(code);
  applyClassFilter(layer,filter);
});
$('#pointClassFilter').addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const layer=selected(),filter=getClassFilter(layer);
  if(!filter)return;
  const hidden=filter.hidden;
  hidden.clear();
  if(button.dataset.classFilter!=='all'){
    const only=Number(button.dataset.onlyClass);
    for(const code of filter.counts.keys())if(code!==only)hidden.add(code);
  }
  applyClassFilter(layer,filter);
});
$('#uiLanguage').addEventListener('change',()=>{
  renderClassFilter(selected());
  if(selected())renderSurfaceExport(selected());
  renderLayers();
});

function setPointColorMode(layer,mode){
  const geometry=layer.object.geometry,sets=geometry?.userData?.colorSets;if(!sets)return;
  if(!sets[mode]){toast(mode==='rgb'?'ไฟล์นี้ไม่มีข้อมูลสี RGB':'ไฟล์นี้ไม่มีข้อมูล Classification',true);$('#colorMode').value=layer.colorMode;return}
  geometry.setAttribute('color',new THREE.BufferAttribute(sets[mode],3,true));geometry.attributes.color.needsUpdate=true;layer.colorMode=mode;renderColorLegend(mode,sets);invalidate();
}
function setSurfaceDisplay(layer,mode){const geometry=layer.object.geometry,material=firstMaterial(layer.object);if(!geometry||!material)return;if(mode==='elevation'){const colors=geometry.userData.surfaceColorSets?.elevation;if(!colors){toast('Surface นี้ไม่มีข้อมูลระดับสำหรับสร้างเฉดสี',true);return}geometry.setAttribute('color',new THREE.BufferAttribute(colors,3,true));material.vertexColors=true;material.color.set(0xffffff)}else{material.vertexColors=false;material.color.set(layer.surfaceColor)}material.needsUpdate=true;layer.surfaceDisplayMode=mode;renderColorLegend(mode==='elevation'?'elevation':'solid');invalidate()}
function firstMaterial(obj){ let found; obj.traverse(o=>{if(!found&&o.material) found=Array.isArray(o.material)?o.material[0]:o.material;}); return found; }
function allMaterials(obj,fn){ obj.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(fn)}); }
function setElevation(v){ const l=selected(); if(!l||l.type!=='dxf')return; l.elevation=Number(v)||0; updateLayerTransform(l); $('#elevation').value=l.elevation; $('#elevationRange').value=Math.max(-50,Math.min(50,l.elevation)); renderLayers(); selectLayer(l.id); }
$('#elevation').addEventListener('input',e=>setElevation(e.target.value)); $('#elevationRange').addEventListener('input',e=>setElevation(e.target.value));
document.querySelectorAll('[data-nudge]').forEach(b=>b.addEventListener('click',()=>setElevation((selected()?.elevation||0)+Number(b.dataset.nudge)))); $('#resetElevation').addEventListener('click',()=>setElevation(0));
$('#layerName').addEventListener('change',e=>{ const l=selected(); if(l){l.name=e.target.value.trim()||l.name;renderLayers();selectLayer(l.id);} });
function setLayerVisibility(layer,visible){
  layer.object.visible=visible;
  if(layer===selected()){
    $('#visibleToggle').checked=visible;
    if(!visible)pointEditor.cancelDraft();
  }
  renderLayers();
  invalidate();
}
$('#visibleToggle').addEventListener('change',e=>{
  const layer=selected();
  if(layer)setLayerVisibility(layer,e.target.checked);
});
$('#opacity').addEventListener('input',e=>{const l=selected(); if(!l)return; const v=+e.target.value; if(l.type==='gis')setParcelOpacity(l.object.userData.gis,v);else allMaterials(l.object,m=>{m.transparent=Boolean(l.ortho)||v<1;m.opacity=v;m.needsUpdate=true}); $('#opacityValue').textContent=`${Math.round(v*100)}%`;invalidate();});
$('#colorMode').addEventListener('change',e=>{const l=selected();if(l?.type==='point')setPointColorMode(l,e.target.value)});
$('#meshDisplayMode').addEventListener('change',e=>{const l=selected();if(l?.isSurface)setSurfaceDisplay(l,e.target.value)});
$('#meshColor').addEventListener('input',e=>{const l=selected();if(!l?.isSurface)return;l.surfaceColor=e.target.value;if(l.surfaceDisplayMode==='solid')allMaterials(l.object,m=>{m.color.set(l.surfaceColor);m.needsUpdate=true});invalidate()});
$('#dxfColor').addEventListener('input',e=>{const l=selected();if(l?.type==='dxf')setDxfFileColor(l,e.target.value)});
$('#pointSize').addEventListener('input',e=>{const l=selected(),v=+e.target.value;if(l){allMaterials(l.object,m=>{if(m.isPointsMaterial)m.size=v});$('#pointSizeValue').textContent=`${v.toFixed(1)} px`;invalidate()}});
function removeLayerById(id){const l=state.layers.find(x=>x.id===id);if(!l)return;scene.remove(l.object);if(l.surfaceDownload)setTimeout(()=>URL.revokeObjectURL(l.surfaceDownload.url),60_000);if(l.ortho)l.object.material.map.dispose();dispose(l.object);state.layers=state.layers.filter(x=>x!==l);refreshOrthoLayers();if(state.selectedId===id){state.selectedId=null;selectLayer(null)}else renderLayers();if(!state.layers.length)$('#welcome').hidden=false;$('#coordinateWarning').hidden=true;invalidate();toast(`ลบ ${l.name} แล้ว`)}
$('#removeLayer').addEventListener('click',()=>{const l=selected();if(l)removeLayerById(l.id)});
function dispose(obj){obj.traverse(o=>{o.geometry?.disposeBoundsTree?.();o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose())})}
function syncOriginFields(){ $('#originX').value=state.origin.x.toFixed(3);$('#originY').value=state.origin.y.toFixed(3);$('#originZ').value=state.origin.z.toFixed(3); }
$('#applyOrigin').addEventListener('click',()=>{state.origin.set(+$(' #originX'.trim()).value||0,+$('#originY').value||0,+$('#originZ').value||0);state.layers.forEach(updateLayerTransform);if(hasOsmBackground()||imageryGroup.children.length||terrainGroup.children.length||regionalTerrainGroup.children.length){clearBackground();clearImagery();clearTerrain();clearRegionalTerrain();toast('อัปเดต Local Origin แล้ว · กรุณาโหลด DEM และพื้นหลังภูมิศาสตร์ใหม่')}else toast('อัปเดต Local Origin แล้ว');fitAll();});
function fitBox(box){if(box.isEmpty())return;const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),fov=THREE.MathUtils.degToRad(camera.fov),maxDim=Math.max(size.x,size.y,size.z,1),distance=Math.max(maxDim/(2*Math.tan(fov/2))*1.6,10);controls.target.copy(center);controls.cursor.copy(center);camera.position.copy(center).add(new THREE.Vector3(distance*.65,-distance*.65,distance*.55));camera.near=Math.max(distance/1e5,.01);camera.far=Math.max(distance*100,1e4);camera.updateProjectionMatrix();pivotVisual.visible=false;controls.update();invalidate()}
function fitLayer(layer){
  if(layer?.type==='gis'){zoomParcel(layer);return;}
  if(!layer)return;
  if(layer.ortho||!layer.focusBox){
    fitBox(new THREE.Box3().setFromObject(layer.object));
    return;
  }
  // focusBox is already in project coordinates, including the geometry anchor.
  const projectToView=layer.object.position.clone().sub(layer.anchor||originZero);
  fitBox(layer.focusBox.clone().translate(projectToView));
}
function fitAll(){if(!state.layers.length)return;const box=new THREE.Box3();state.layers.filter(l=>l.object.visible).forEach(l=>box.expandByObject(l.object));fitBox(box)}
function analyzeCoordinateAlignment(layer,previousBox){
  if(previousBox.isEmpty()||layer.sourceBox.isEmpty())return;const a=previousBox,b=layer.sourceBox,ca=a.getCenter(new THREE.Vector3()),cb=b.getCenter(new THREE.Vector3()),sa=a.getSize(new THREE.Vector3()),sb=b.getSize(new THREE.Vector3());
  const centerDistance=Math.hypot(ca.x-cb.x,ca.y-cb.y),scale=Math.max(sa.length(),sb.length(),1),ratio=Math.max(sa.length(),sb.length(),1)/Math.max(Math.min(sa.length(),sb.length()),.001);
  if(centerDistance>scale*2||ratio>1000){$('#coordinateWarningText').textContent=`ศูนย์กลางห่างกัน ${fmt(centerDistance)} m หรือขนาดต่างกันมาก กรุณาตรวจ CRS และหน่วยของไฟล์`;$('#coordinateWarning').hidden=false;$('#warningFitNew').onclick=()=>fitLayer(layer);$('#warningFitAll').onclick=fitAll}else $('#coordinateWarning').hidden=true;
}
$('#fitView').addEventListener('click',fitAll);document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-view]').forEach(x=>x.classList.remove('active'));b.classList.add('active');const t=controls.target.clone();const d=Math.max(camera.position.distanceTo(t),10);camera.position.copy(t).add(b.dataset.view==='top'?new THREE.Vector3(0,0,d):new THREE.Vector3(d*.65,-d*.65,d*.55));camera.lookAt(t);controls.update();}));
$('#fitSelected').addEventListener('click',()=>fitLayer(selected()));$('#warningClose').addEventListener('click',()=>$('#coordinateWarning').hidden=true);
$('#helpBtn').addEventListener('click',()=>toast('ลากซ้าย: หมุน · ลากขวา: เลื่อน · Scroll: ซูมเข้าหาตำแหน่งใต้เมาส์ · โหมดวัด: ปลายลูกศรคือจุดจริง'));
const raycaster=new THREE.Raycaster(), mouse=new THREE.Vector2(), ground=new THREE.Plane(new THREE.Vector3(0,0,1),0),hit=new THREE.Vector3();renderer.domElement.addEventListener('pointermove',e=>{const r=renderer.domElement.getBoundingClientRect();mouse.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(mouse,camera);if(raycaster.ray.intersectPlane(ground,hit)){ $('#readE').textContent=`E ${fmt(hit.x+state.origin.x)}`;$('#readN').textContent=`N ${fmt(hit.y+state.origin.y)}`;$('#readZ').textContent=`Z ${fmt(state.origin.z)}`;}});

const measureGroup=new THREE.Group(),volumeGroup=new THREE.Group(),earthworkGroup=new THREE.Group(),profileGroup=new THREE.Group();scene.add(measureGroup,volumeGroup,earthworkGroup,profileGroup);let pointerDown=null;
function eventMouse(e){const r=renderer.domElement.getBoundingClientRect();return new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1)}
function nearestVertex(hit){
  const position=hit.object.geometry?.attributes?.position;if(!position||!hit.object.isMesh)return hit.point.clone();
  const candidates=hit.face?[hit.face.a,hit.face.b,hit.face.c]:[];if(!candidates.length)return hit.point.clone();
  const vertex=new THREE.Vector3(),best=new THREE.Vector3();let bestDistance=Infinity;
  for(const index of candidates){vertex.fromBufferAttribute(position,index).applyMatrix4(hit.object.matrixWorld);const d=vertex.distanceToSquared(hit.point);if(d<bestDistance){bestDistance=d;best.copy(vertex)}}
  return best;
}
function pickPointCloudFast(objects,threshold){
  const ray=raycaster.ray,point=new THREE.Vector3(),offset=new THREE.Vector3(),closest=new THREE.Vector3();let best=null,bestDistance=Infinity;
  for(const root of objects){root.updateMatrixWorld(true);root.traverse(o=>{const position=o.isPoints?o.geometry?.attributes?.position:null;if(!position)return;const index=o.geometry.index,count=Math.min(o.geometry.drawRange.count,index?.count??position.count);const step=Math.max(1,Math.ceil(count/150000));for(let i=0;i<count;i+=step){point.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(o.matrixWorld);offset.copy(point).sub(ray.origin);const distance=offset.dot(ray.direction);if(distance<0||distance>=bestDistance)continue;closest.copy(ray.direction).multiplyScalar(distance).add(ray.origin);if(closest.distanceToSquared(point)<=threshold*threshold){bestDistance=distance;best=point.clone()}}})}
  return best?{point:best,kind:'POINT',distance:bestDistance}:null;
}
function pickModelPoint(e,targetSnap='surface',allowGround=true,surfaceOnly=false){
  mouse.copy(eventMouse(e)); raycaster.setFromCamera(mouse,camera);
  const distance=camera.position.distanceTo(controls.target); raycaster.params.Points.threshold=Math.max(distance/1000,0.01); raycaster.params.Line.threshold=Math.max(distance/1200,0.01);
  raycaster.firstHitOnly=true;
  const visible=state.layers.filter(l=>l.object.visible),meshTargets=visible.filter(l=>l.type==='mesh').map(l=>l.object),pointTargets=visible.filter(l=>l.type==='point').map(l=>l.object),otherTargets=surfaceOnly?[]:visible.filter(l=>l.type==='dxf').map(l=>l.object);
  const meshHit=raycaster.intersectObjects(meshTargets,true)[0],pointHit=pickPointCloudFast(pointTargets,raycaster.params.Points.threshold),otherHit=otherTargets.length?raycaster.intersectObjects(otherTargets,true)[0]:null,candidates=[];
  if(meshHit)candidates.push({hit:meshHit,distance:meshHit.distance});if(pointHit)candidates.push({pick:pointHit,distance:pointHit.distance});if(otherHit)candidates.push({hit:otherHit,distance:otherHit.distance});candidates.sort((a,b)=>a.distance-b.distance);
  if(candidates.length){const first=candidates[0];if(first.pick)return first.pick;const hit=first.hit;return {point:targetSnap==='vertex'?nearestVertex(hit):hit.point.clone(),kind:hit.object.isMesh?(targetSnap==='vertex'?'VERTEX':'SURFACE'):hit.object.isPoints?'POINT':'LINE'};}
  const point=allowGround?raycaster.ray.intersectPlane(ground,new THREE.Vector3())?.clone():null;return point?{point,kind:'GROUND'}:null;
}
function setNavigationPivot(point,announce=true){controls.target.copy(point);controls.cursor.copy(point);if(announce){const size=Math.max(camera.position.distanceTo(point)/120,.08);pivotVisual.position.copy(point);pivotVisual.scale.setScalar(size);pivotVisual.visible=true;toast(`ตั้งศูนย์ใหม่ E ${fmt(point.x+state.origin.x)} · N ${fmt(point.y+state.origin.y)} · Z ${fmt(point.z+state.origin.z)}`)}else pivotVisual.visible=false;controls.update();invalidate()}
function setSkyEnabled(enabled){state.skyEnabled=enabled;skyDome.visible=enabled;scene.background=enabled?skyBackground:darkBackground;scene.fog.color.set(enabled?0xb8d3df:0x07100f);scene.fog.density=enabled ? .00012 : .00035;$('#skyBtn').classList.toggle('active',enabled);$('#skyBtn').setAttribute('aria-pressed',String(enabled));localStorage.setItem('survey-cloud-sky',enabled?'1':'0');invalidate()}
function setAutoPivot(enabled){state.autoPivot=enabled;$('#autoPivotBtn').classList.toggle('active',enabled);$('#autoPivotBtn').setAttribute('aria-pressed',String(enabled));localStorage.setItem('survey-cloud-auto-pivot',enabled?'1':'0');if(enabled){state.pivotMode=false;$('#pivotBtn').classList.remove('active');renderer.domElement.classList.remove('pivoting');pivotVisual.visible=false}invalidate()}
function choosePivotAt(e){const pick=pickModelPoint(e,'surface');if(!pick)return;setAutoPivot(false);setNavigationPivot(pick.point);state.pivotMode=false;$('#pivotBtn').classList.remove('active');renderer.domElement.classList.remove('pivoting')}
function measurementWorkspaceActive(){return !$('#measurementTools').hidden;}
function hasMeasurementMode(){return state.measuring||state.volumeMode||state.earthworkDrawing||state.profileMode;}
function autoPivotAt(e){if(!$('#parcelTools').hidden||pointEditor.drawing()||!state.autoPivot||e.button!==0||(measurementWorkspaceActive()&&hasMeasurementMode())||(!$('#coordinatesTools').hidden&&state.calibratingTerrain)||state.pivotMode)return;const pick=pickModelPoint(e,'surface',false);if(pick)setNavigationPivot(pick.point,false)}
function clearDxfEntitySelection(){if(state.selectedEntity){state.selectedEntity.material.color.set(state.selectedEntity.userData.baseColor||'#ff6b5d');state.selectedEntity=null}$('#entityInfo').innerHTML='<span>SELECTED ENTITY</span><p>คลิกเส้น DXF บน Viewer เพื่อดูรายละเอียด</p>';invalidate()}
function selectDxfAt(e){mouse.copy(eventMouse(e));raycaster.setFromCamera(mouse,camera);if(!$('#parcelTools').hidden){if(e.button===0&&parcelInspector.pick(raycaster.ray))clearDxfEntitySelection();return;}const distance=camera.position.distanceTo(controls.target);raycaster.params.Line.threshold=Math.max(distance/150,.08);raycaster.params.Points.threshold=Math.max(distance/150,.08);const dxfLayers=state.layers.filter(l=>l.type==='dxf'&&l.object.visible);const hit=raycaster.intersectObjects(dxfLayers.map(l=>l.object),true).find(h=>h.object.userData?.dxfEntity);if(!hit){clearDxfEntitySelection();return}clearDxfEntitySelection();const entity=hit.object;state.selectedEntity=entity;entity.material.color.set('#fff06a');const owner=dxfLayers.find(l=>{let o=entity;while(o){if(o===l.object)return true;o=o.parent}return false});if(owner)selectLayer(owner.id);const u=entity.userData;$('#entityInfo').innerHTML=`<span>SELECTED ENTITY</span><div><b>${escapeHtml(u.type)}</b><small>Layer: ${escapeHtml(u.layer)} · Handle: ${escapeHtml(String(u.handle))}</small></div>`;invalidate()}
function clearMeasureGraphics(){measureGroup.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose())});measureGroup.clear();state.measurePreview=null;state.snapPoint=null}
function clearMeasure(){state.measureStart=null;clearMeasureGraphics();['#deltaX','#deltaY','#deltaZ','#distance2d','#distance3d'].forEach(s=>$(s).textContent='—');$('#measureHint').textContent='เลื่อนเมาส์บนพื้นผิว แล้วคลิกจุดเริ่มต้น';invalidate()}
function marker(point,color){const distance=camera.position.distanceTo(controls.target),length=Math.max(distance/110,.12),headLength=length*.38,headWidth=length*.18,origin=point.clone().add(new THREE.Vector3(0,0,length));const arrow=new THREE.ArrowHelper(new THREE.Vector3(0,0,-1),origin,length,color,headLength,headWidth);arrow.traverse(o=>{if(o.material){o.material.depthTest=false;o.material.transparent=true;o.material.opacity=.95}o.renderOrder=20});return arrow}
function snapIndicator(point,kind){const distance=camera.position.distanceTo(point),size=Math.max(distance/420,.025),geometry=new THREE.RingGeometry(size*.62,size,20),material=new THREE.MeshBasicMaterial({color:kind==='VERTEX'?0xffd45c:0x58e5c4,side:THREE.DoubleSide,depthTest:false,transparent:true,opacity:.95});const ring=new THREE.Mesh(geometry,material);ring.position.copy(point);ring.quaternion.copy(camera.quaternion);ring.renderOrder=25;ring.userData.snapIndicator=true;return ring}
function showSnapPreview(pick){if(state.snapPoint){measureGroup.remove(state.snapPoint);state.snapPoint.geometry.dispose();state.snapPoint.material.dispose()}state.snapPoint=snapIndicator(pick.point,pick.kind);measureGroup.add(state.snapPoint);if(!state.measureStart)$('#measureHint').textContent=`${pick.kind} · E ${fmt(pick.point.x+state.origin.x)} · N ${fmt(pick.point.y+state.origin.y)} · Z ${fmt(pick.point.z+state.origin.z)} · คลิกเพื่อเลือก`;invalidate()}
function updateMeasurePreview(rawEnd,kind){if(!state.measureStart)return;if(state.measurePreview){measureGroup.remove(state.measurePreview);state.measurePreview.geometry.dispose();state.measurePreview.material.dispose()}showSnapPreview({point:rawEnd,kind});const end=snappedEnd(state.measureStart,rawEnd),geometry=new THREE.BufferGeometry().setFromPoints([state.measureStart,end]),material=new THREE.LineDashedMaterial({color:0x7ff6dd,dashSize:.35,gapSize:.2,transparent:true,opacity:.75,depthTest:false});state.measurePreview=new THREE.Line(geometry,material);state.measurePreview.computeLineDistances();state.measurePreview.renderOrder=19;measureGroup.add(state.measurePreview);const d=end.clone().sub(state.measureStart);$('#deltaX').textContent=`${fmt(d.x)} m`;$('#deltaY').textContent=`${fmt(d.y)} m`;$('#deltaZ').textContent=`${fmt(d.z)} m`;$('#distance2d').textContent=`${fmt(Math.hypot(d.x,d.y))} m`;$('#distance3d').textContent=`${fmt(d.length())} m`;$('#measureHint').textContent=`${kind} · จุดปลาย E ${fmt(end.x+state.origin.x)} · N ${fmt(end.y+state.origin.y)} · Z ${fmt(end.z+state.origin.z)} · คลิกเพื่อยืนยัน`;invalidate()}
function snappedEnd(start,end){
  if(state.measureAxis==='off') return end.clone(); const delta=end.clone().sub(start); let axis=state.measureAxis;
  if(axis==='auto'){const a=[Math.abs(delta.x),Math.abs(delta.y),Math.abs(delta.z)],max=Math.max(...a);if(!delta.length()||max/delta.length()<.985)return end.clone();axis=['x','y','z'][a.indexOf(max)]}
  const out=start.clone(); out[axis]=end[axis]; return out;
}
function finishMeasure(rawEnd){
  const end=snappedEnd(state.measureStart,rawEnd),delta=end.clone().sub(state.measureStart); clearMeasureGraphics();measureGroup.add(marker(state.measureStart,0xffffff),marker(end,0x58e5c4));
  const geometry=new THREE.BufferGeometry().setFromPoints([state.measureStart,end]);measureGroup.add(new THREE.Line(geometry,new THREE.LineDashedMaterial({color:0x58e5c4,dashSize:.5,gapSize:.25,depthTest:false})));measureGroup.children.at(-1).computeLineDistances();
  $('#deltaX').textContent=`${fmt(delta.x)} m`;$('#deltaY').textContent=`${fmt(delta.y)} m`;$('#deltaZ').textContent=`${fmt(delta.z)} m`;$('#distance2d').textContent=`${fmt(Math.hypot(delta.x,delta.y))} m`;$('#distance3d').textContent=`${fmt(delta.length())} m`;$('#measureHint').textContent=`จุดปลาย: E ${fmt(end.x+state.origin.x)} · N ${fmt(end.y+state.origin.y)} · Z ${fmt(end.z+state.origin.z)}`;
  state.measureStart=null;invalidate();
}
function disposeGraphics(group){group.traverse(o=>{o.geometry?.disposeBoundsTree?.();o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose())});group.clear()}
function updateVolumeGraphics(){disposeGraphics(volumeGroup);const points=state.volumePoints;if(!points.length){invalidate();return}points.forEach(p=>volumeGroup.add(marker(p,0xffd45c)));if(points.length>1){const linePoints=points.length>2?[...points,points[0]]:points,geometry=new THREE.BufferGeometry().setFromPoints(linePoints),material=new THREE.LineBasicMaterial({color:0xffd45c,depthTest:false,transparent:true,opacity:.95}),line=new THREE.Line(geometry,material);line.renderOrder=22;volumeGroup.add(line)}$('#volumeHint').textContent=`กำหนดขอบเขตแล้ว ${points.length} จุด${points.length>=3?' · กดคำนวณได้':''}`;invalidate()}
function clearVolume(){state.volumePoints=[];state.volumeResult=null;disposeGraphics(volumeGroup);['#volumeArea','#volumeCells','#volumeFill','#volumeCut','#volumeNet','#volumeMaxHeight','#volumeCoverage'].forEach(s=>$(s).textContent='—');$('#volumeHint').textContent='คลิกจุดรอบฐานกองวัสดุอย่างน้อย 3 จุด';invalidate()}
function toggleVolume(on){if(on&&state.measuring)toggleMeasure(false);if(on&&state.profileMode)toggleProfile(false);if(on&&!$('#earthworkPanel').hidden)toggleEarthwork(false);if(on&&state.pivotMode){state.pivotMode=false;$('#pivotBtn').classList.remove('active');renderer.domElement.classList.remove('pivoting')}state.volumeMode=on;$('#volumePanel').hidden=!on;$('#volumeBtn').classList.toggle('active',on);renderer.domElement.classList.toggle('voluming',on);controls.enabled=true;if(!on)clearVolume()}
function toggleEarthwork(on){if(on&&state.measuring)toggleMeasure(false);if(on&&state.volumeMode)toggleVolume(false);if(on&&state.profileMode)toggleProfile(false);refreshEarthworkSurfaceOptions();$('#earthworkPanel').hidden=!on;$('#earthworkBtn').classList.toggle('active',on);if(!on)setEarthworkDrawing(false)}
function setEarthworkDrawing(on){state.earthworkDrawing=on;$('#drawEarthworkBoundary').classList.toggle('active',on);renderer.domElement.classList.toggle('voluming',on);controls.enabled=true;if(on){state.earthworkPoints=[];state.earthworkBoundarySource='วาด Polygon';state.earthworkResult=null;updateEarthworkGraphics();toast('คลิกบนพื้นผิวอย่างน้อย 3 จุด · ยังหมุนและเลื่อนโมเดลได้ตามปกติ')}else invalidate()}
function resetEarthworkValues(){state.earthworkResult=null;['#earthworkArea','#earthworkCells','#earthworkFill','#earthworkCut','#earthworkNet','#earthworkMax','#earthworkCoverage'].forEach(s=>$(s).textContent='—')}
function updateEarthworkGraphics(){disposeGraphics(earthworkGroup);const points=state.earthworkPoints;points.forEach(p=>earthworkGroup.add(marker(p,0x58e5c4)));if(points.length>1){const linePoints=points.length>2?[...points,points[0]]:points,geometry=new THREE.BufferGeometry().setFromPoints(linePoints),material=new THREE.LineBasicMaterial({color:0x58e5c4,depthTest:false,transparent:true,opacity:.95}),line=new THREE.Line(geometry,material);line.renderOrder=23;earthworkGroup.add(line)}$('#earthworkBoundaryStatus').textContent=points.length?`${state.earthworkBoundarySource} · ${points.length} จุด`:'พื้นที่ซ้อนทับทั้งหมด';$('#earthworkHint').textContent=state.earthworkDrawing?`กำหนดขอบเขตแล้ว ${points.length} จุด${points.length>=3?' · กดคำนวณได้':''}`:'เลือก Existing และ Design Surface แล้วกดคำนวณ';resetEarthworkValues();invalidate()}
function clearEarthworkBoundary(){setEarthworkDrawing(false);state.earthworkPoints=[];state.earthworkBoundarySource='พื้นที่ซ้อนทับทั้งหมด';disposeGraphics(earthworkGroup);$('#earthworkBoundaryStatus').textContent=state.earthworkBoundarySource;$('#earthworkHint').textContent='เลือก Existing และ Design Surface แล้วกดคำนวณ';resetEarthworkValues();invalidate()}
function useSelectedDxfBoundary(){const entity=state.selectedEntity,position=entity?.geometry?.attributes?.position;if(!entity?.userData?.dxfEntity||!position){toast('กรุณาคลิกเลือกเส้นปิด DXF ใน Viewer ก่อน',true);return}entity.updateMatrixWorld(true);const points=[],v=new THREE.Vector3();for(let i=0;i<position.count;i++)points.push(v.fromBufferAttribute(position,i).clone().applyMatrix4(entity.matrixWorld));const tolerance=Math.max(new THREE.Box3().setFromPoints(points).getSize(new THREE.Vector3()).length()*1e-7,1e-5),geometricallyClosed=points.length>3&&points[0].distanceTo(points.at(-1))<=tolerance;if(!(entity.userData.closed||geometricallyClosed)||points.length<4){toast('DXF Entity ที่เลือกไม่ใช่ Polyline ปิด',true);return}if(geometricallyClosed)points.pop();if(points.length<3){toast('ขอบเขต DXF ต้องมีอย่างน้อย 3 จุด',true);return}setEarthworkDrawing(false);state.earthworkPoints=points;state.earthworkBoundarySource=`DXF Layer ${entity.userData.layer} · Handle ${entity.userData.handle}`;updateEarthworkGraphics();toast(`ใช้ขอบเขต DXF ${points.length} จุดแล้ว`)}
function polygonArea(points){let sum=0;for(let i=0,j=points.length-1;i<points.length;j=i++)sum+=points[j].x*points[i].y-points[i].x*points[j].y;return Math.abs(sum)/2}
function pointInPolygon(x,y,points){let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j],cross=(a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x;if(cross)inside=!inside}return inside}
function fitBasePlane(points){const cx=points.reduce((s,p)=>s+p.x,0)/points.length,cy=points.reduce((s,p)=>s+p.y,0)/points.length;let xx=0,xy=0,yy=0,xz=0,yz=0,zs=0;for(const p of points){const x=p.x-cx,y=p.y-cy;xx+=x*x;xy+=x*y;yy+=y*y;xz+=x*p.z;yz+=y*p.z;zs+=p.z}const n=points.length,det=xx*yy-xy*xy;let a=0,b=0;if(Math.abs(det)>1e-12){a=(xz*yy-yz*xy)/det;b=(yz*xx-xz*xy)/det}const c=zs/n;return(x,y)=>a*(x-cx)+b*(y-cy)+c}
function buildPointSurfaceBins(points,minX,minY,cell){const bins=new Map(),v=new THREE.Vector3();for(const layer of state.layers.filter(l=>l.type==='point'&&l.object.visible)){layer.object.updateMatrixWorld(true);layer.object.traverse(o=>{const position=o.isPoints?o.geometry?.attributes?.position:null;if(!position)return;for(let i=0;i<position.count;i++){if(o.geometry.userData.deletedPoints?.[i])continue;v.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);if(!pointInPolygon(v.x,v.y,points))continue;const ix=Math.floor((v.x-minX)/cell),iy=Math.floor((v.y-minY)/cell),key=`${ix},${iy}`,bin=bins.get(key)||{sum:0,count:0};bin.sum+=v.z;bin.count++;bins.set(key,bin)}})}return bins}
function calculateStockpileVolume(){
  const points=state.volumePoints;
  if(points.length<3){toast('กรุณากำหนดขอบเขตอย่างน้อย 3 จุด',true);return}
  const cell=Number($('#volumeGrid').value),minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y)),cols=Math.ceil((maxX-minX)/cell),rows=Math.ceil((maxY-minY)/cell);
  if(cols*rows>40000){toast('Grid เกิน 40,000 ช่อง กรุณาเพิ่มขนาด Grid Cell เพื่อป้องกันโปรแกรมค้าง',true);return}
  const baseAt=fitBasePlane(points),pointBins=buildPointSurfaceBins(points,minX,minY,cell),meshes=[];
  for(const layer of state.layers.filter(l=>l.type==='mesh'&&l.object.visible)){layer.object.updateMatrixWorld(true);layer.object.traverse(o=>{if(o.isMesh)meshes.push(o)})}
  const bounds=new THREE.Box3();
  state.layers.filter(l=>l.object.visible&&(l.type==='mesh'||l.type==='point')).forEach(l=>bounds.expandByObject(l.object));
  const rayTop=Number.isFinite(bounds.max.z)?bounds.max.z+Math.max(bounds.getSize(new THREE.Vector3()).z*.1,10):10000,down=new THREE.Vector3(0,0,-1),cellArea=cell*cell;
  let inside=0,sampled=0,fill=0,cut=0,maxHeight=0;
  for(let iy=0;iy<rows;iy++)for(let ix=0;ix<cols;ix++){
    const x=minX+(ix+.5)*cell,y=minY+(iy+.5)*cell;
    if(!pointInPolygon(x,y,points))continue;
    inside++;
    let z=null;
    if(meshes.length){raycaster.set(new THREE.Vector3(x,y,rayTop),down);const meshHit=raycaster.intersectObjects(meshes,true)[0];if(meshHit)z=meshHit.point.z}
    if(z==null){const bin=pointBins.get(`${ix},${iy}`);if(bin)z=bin.sum/bin.count}
    if(z==null)continue;
    sampled++;
    const delta=z-baseAt(x,y);
    // A stockpile above the reference base is material to remove (Cut).
    // A surface below the reference base is material required to restore it (Fill).
    if(delta>=0){cut+=delta*cellArea;maxHeight=Math.max(maxHeight,delta)}else fill+=-delta*cellArea;
  }
  if(!sampled){toast('ไม่พบข้อมูลพื้นผิวภายใน Polygon',true);return}
  const net=fill-cut,coverage=sampled/inside*100;
  state.volumeResult={area:polygonArea(points),sampled,inside,fill,cut,net,maxHeight,coverage,cell,calculatedAt:new Date().toISOString(),coordinates:points.map((p,index)=>({index:index+1,easting:p.x+state.origin.x,northing:p.y+state.origin.y,elevation:p.z+state.origin.z}))};
  $('#volumeArea').textContent=`${fmt(polygonArea(points))} m²`;$('#volumeCells').textContent=`${sampled.toLocaleString()} / ${inside.toLocaleString()}`;$('#volumeFill').textContent=`${fmt(fill)} m³`;$('#volumeCut').textContent=`${fmt(cut)} m³`;$('#volumeNet').textContent=`${fmt(net)} m³`;$('#volumeMaxHeight').textContent=`${fmt(maxHeight)} m`;$('#volumeCoverage').textContent=`${coverage.toFixed(1)}%`;
  $('#volumeHint').textContent=`คำนวณสำเร็จ · Cut = สูงกว่าฐาน · Fill = ต่ำกว่าฐาน · Grid ${cell.toFixed(2)} m`;
  toast(`Cut ${fmt(cut)} m³ · Fill ${fmt(fill)} m³ · Net Fill - Cut ${fmt(net)} m³`)
}
function earthworkLayers(){return state.layers.filter(l=>l.type==='mesh')}
function refreshEarthworkSurfaceOptions(){const layers=earthworkLayers(),existing=$('#existingSurface'),design=$('#designSurface');if(!existing||!design)return;const oldExisting=existing.value,oldDesign=design.value,options=layers.map(l=>`<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');existing.innerHTML=options;design.innerHTML=options;if(layers.some(l=>String(l.id)===oldExisting))existing.value=oldExisting;if(layers.some(l=>String(l.id)===oldDesign))design.value=oldDesign;if(design.value===existing.value&&layers.length>1)design.value=String(layers.find(l=>String(l.id)!==existing.value).id);$('#earthworkBtn').disabled=layers.length<2}
function layerMeshes(layer){const meshes=[];layer.object.updateMatrixWorld(true);layer.object.traverse(o=>{if(o.isMesh)meshes.push(o)});return meshes}
function surfaceHeightAt(meshes,x,y,top){raycaster.set(new THREE.Vector3(x,y,top),new THREE.Vector3(0,0,-1));raycaster.firstHitOnly=true;return raycaster.intersectObjects(meshes,true)[0]?.point.z??null}
function updateProfileGraphics(){disposeGraphics(profileGroup);state.profilePoints.forEach(p=>profileGroup.add(marker(p,0x57b8ff)));if(state.profilePoints.length>1){const geometry=new THREE.BufferGeometry().setFromPoints(state.profilePoints),material=new THREE.LineBasicMaterial({color:0x57b8ff,depthTest:false,transparent:true,opacity:.95}),line=new THREE.Line(geometry,material);line.renderOrder=24;profileGroup.add(line)}$('#profileHint').textContent=`Alignment ${state.profilePoints.length} จุด${state.profilePoints.length>=2?' · พร้อมสร้าง Profile':''}`;state.profileResult=null;invalidate()}
function clearProfile(){state.profilePoints=[];state.profileResult=null;disposeGraphics(profileGroup);$('#profileHint').textContent='คลิกบนพื้นผิวอย่างน้อย 2 จุดเพื่อวาด Alignment';$('#profileLength').textContent=$('#profileSamples').textContent=$('#profileSections').textContent='—';$('#sectionSelect').innerHTML='';drawProfileChart($('#longProfileChart'),[],'station','LONG PROFILE');drawProfileChart($('#crossSectionChart'),[],'offset','CROSS SECTION');invalidate()}
function toggleProfile(on){if(on&&state.measuring)toggleMeasure(false);if(on&&state.volumeMode)toggleVolume(false);if(on&&!$('#earthworkPanel').hidden)toggleEarthwork(false);if(on&&state.pivotMode){state.pivotMode=false;$('#pivotBtn').classList.remove('active');renderer.domElement.classList.remove('pivoting')}state.profileMode=on;$('#profilePanel').hidden=!on;$('#profileBtn').classList.toggle('active',on);renderer.domElement.classList.toggle('profiling',on);controls.enabled=true;if(!on)clearProfile()}
function createSurfaceSampler(radius){
  const meshes=[],bins=new Map(),cell=Math.max(radius,.05),v=new THREE.Vector3(),bounds=new THREE.Box3();
  for(const layer of state.layers.filter(l=>l.object.visible&&(l.type==='mesh'||l.type==='point'))){bounds.expandByObject(layer.object);layer.object.updateMatrixWorld(true);layer.object.traverse(o=>{if(o.isMesh)meshes.push(o);const position=o.isPoints?o.geometry?.attributes?.position:null;if(!position)return;for(let i=0;i<position.count;i++){if(o.geometry.userData.deletedPoints?.[i])continue;v.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);const ix=Math.floor(v.x/cell),iy=Math.floor(v.y/cell),key=`${ix},${iy}`,bin=bins.get(key)||{sum:0,count:0,x:(ix+.5)*cell,y:(iy+.5)*cell};bin.sum+=v.z;bin.count++;bins.set(key,bin)}})}
  const top=Number.isFinite(bounds.max.z)?bounds.max.z+Math.max(bounds.getSize(new THREE.Vector3()).z,.1)+10:100000;
  return (x,y)=>{const meshZ=surfaceHeightAt(meshes,x,y,top);if(meshZ!=null)return meshZ;const ix=Math.floor(x/cell),iy=Math.floor(y/cell),range=Math.max(1,Math.ceil(radius/cell));let best=null,bestD=(radius+cell*.72)**2;for(let dx=-range;dx<=range;dx++)for(let dy=-range;dy<=range;dy++){const p=bins.get(`${ix+dx},${iy+dy}`);if(!p)continue;const d=(p.x-x)**2+(p.y-y)**2;if(d<=bestD){bestD=d;best=p}}return best?best.sum/best.count:null};
}
async function generateProfile(){
  if(state.profilePoints.length<2){toast('Alignment ต้องมีอย่างน้อย 2 จุด',true);return}const settings={profileInterval:+$('#profileInterval').value,searchRadius:+$('#profileSearchRadius').value,sectionInterval:+$('#sectionInterval').value,sectionHalfWidth:+$('#sectionHalfWidth').value,sectionSample:+$('#sectionSample').value};if(Object.values(settings).some(v=>!(v>0))){toast('ค่าระยะทุกช่องต้องมากกว่า 0',true);return}
  const alignment=buildAlignment(state.profilePoints),button=$('#generateProfile');let profileStations,sectionStations,offsets;try{profileStations=stationValues(alignment.total,settings.profileInterval,20000);sectionStations=stationValues(alignment.total,settings.sectionInterval,250);offsets=stationValues(settings.sectionHalfWidth*2,settings.sectionSample,401).map(v=>v-settings.sectionHalfWidth);if(profileStations.length+sectionStations.length*offsets.length>30000)throw new Error('Total sampling exceeds 30,000 points')}catch(error){toast(`${error.message} · เพิ่ม Sampling Interval`,true);return}
  button.disabled=true;button.textContent='กำลังสร้าง…';try{const sampleZ=createSurfaceSampler(settings.searchRadius),samples=[];for(let i=0;i<profileStations.length;i++){const station=profileStations[i],p=pointAtStation(alignment,station),z=sampleZ(p.x,p.y);samples.push({station,easting:p.x+state.origin.x,northing:p.y+state.origin.y,elevation:z==null?null:z+state.origin.z});if(i&&i%300===0){$('#profileHint').textContent=`กำลังสร้าง Long Profile ${Math.round(i/profileStations.length*100)}%`;await new Promise(requestAnimationFrame)}}const sections=[];for(let i=0;i<sectionStations.length;i++){const station=sectionStations[i],center=pointAtStation(alignment,station),sectionSamples=offsets.map(offset=>{const x=center.x-center.ty*offset,y=center.y+center.tx*offset,z=sampleZ(x,y);return {offset,easting:x+state.origin.x,northing:y+state.origin.y,elevation:z==null?null:z+state.origin.z}});sections.push({station,samples:sectionSamples});if(i&&i%8===0)await new Promise(requestAnimationFrame)}state.profileResult={totalLength:alignment.total,samples,sections,settings,crs:selectedCrs().label,calculatedAt:new Date().toISOString()};$('#profileLength').textContent=`${fmt(alignment.total)} m`;$('#profileSamples').textContent=samples.filter(p=>p.elevation!=null).length.toLocaleString();$('#profileSections').textContent=sections.length.toLocaleString();$('#sectionSelect').innerHTML=sections.map((s,i)=>`<option value="${i}">STA ${s.station.toFixed(3)}</option>`).join('');drawProfileChart($('#longProfileChart'),samples,'station','LONG PROFILE');drawProfileChart($('#crossSectionChart'),sections[0]?.samples||[],'offset',`CROSS SECTION · STA ${sections[0]?.station.toFixed(3)||'—'}`);$('#profileHint').textContent=`สำเร็จ · ${samples.filter(p=>p.elevation!=null).length}/${samples.length} Profile samples`;toast(`สร้าง Profile ${fmt(alignment.total)} m · ${sections.length} Sections สำเร็จ`)}catch(error){console.error(error);toast(`สร้าง Profile ไม่สำเร็จ: ${error.message}`,true)}finally{button.disabled=false;button.textContent='สร้าง Profile'}
}
function drawProfileChart(canvas,data,xKey,title){const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,valid=data.filter(p=>Number.isFinite(p.elevation)&&Number.isFinite(p[xKey]));ctx.fillStyle='#091310';ctx.fillRect(0,0,w,h);ctx.fillStyle='#a9bbb7';ctx.font='600 14px Space Grotesk';ctx.fillText(title,18,24);if(valid.length<2){ctx.fillStyle='#60736e';ctx.font='12px IBM Plex Sans Thai';ctx.fillText('No calculated data',18,55);return}const minX=Math.min(...valid.map(p=>p[xKey])),maxX=Math.max(...valid.map(p=>p[xKey])),minZ=Math.min(...valid.map(p=>p.elevation)),maxZ=Math.max(...valid.map(p=>p.elevation)),pad=42,dx=Math.max(maxX-minX,1e-6),dz=Math.max(maxZ-minZ,.1);ctx.strokeStyle='#253c37';ctx.lineWidth=1;for(let i=0;i<=4;i++){const y=pad+(h-pad*1.4)*i/4;ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(w-18,y);ctx.stroke();ctx.fillStyle='#78908a';ctx.font='10px Space Grotesk';ctx.fillText((maxZ-dz*i/4).toFixed(2),3,y+3)}ctx.strokeStyle='#58e5c4';ctx.lineWidth=2;ctx.beginPath();let started=false;for(const p of data){if(!Number.isFinite(p.elevation)){started=false;continue}const x=pad+(p[xKey]-minX)/dx*(w-pad-18),y=pad+(maxZ-p.elevation)/dz*(h-pad*1.4);if(!started){ctx.moveTo(x,y);started=true}else ctx.lineTo(x,y)}ctx.stroke();ctx.fillStyle='#78908a';ctx.fillText(minX.toFixed(2),pad,h-8);ctx.fillText(maxX.toFixed(2),w-62,h-8)}
function requireProfile(){if(!state.profileResult){toast('กรุณาสร้าง Profile ก่อน Export',true);return null}return state.profileResult}
function exportProfileCsv(){const result=requireProfile();if(!result)return;downloadBlob(new Blob([profileCsv(result)],{type:'text/csv;charset=utf-8'}),'profile-cross-sections.csv');toast('Export Profile CSV สำเร็จ')}
function exportProfileDxf(){const result=requireProfile();if(!result)return;try{const verticalScale=Number($('#profileVerticalScale').value)||1;downloadBlob(new Blob([profileDxf(result,verticalScale)],{type:'application/dxf'}),'profile-cross-sections.dxf');toast(`Export DXF สำเร็จ · Horizontal 1:1 / Vertical ${verticalScale}:1`)}catch(error){toast(`Export DXF ไม่สำเร็จ: ${error.message}`,true)}}
async function exportProfilePdf(){const result=requireProfile();if(!result)return;const button=$('#exportProfilePdf');button.disabled=true;button.textContent='Creating…';try{await document.fonts.ready;const pdf=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});pdf.setFont('helvetica','bold');pdf.setFontSize(18);pdf.text('LONG PROFILE AND CROSS SECTION REPORT',14,15);pdf.setFont('helvetica','normal');pdf.setFontSize(9);pdf.text(`CRS: ${result.crs}`,14,22);pdf.text(`Alignment length: ${result.totalLength.toFixed(3)} m   Profile interval: ${result.settings.profileInterval.toFixed(3)} m   Sections: ${result.sections.length}`,14,28);pdf.addImage($('#longProfileChart').toDataURL('image/jpeg',.88),'JPEG',14,34,269,97,undefined,'FAST');pdf.setFontSize(8);pdf.text(`Generated: ${new Date(result.calculatedAt).toLocaleString('en-GB')}   Elevations are sampled from visible mesh/point-cloud surfaces.`,14,140);for(let i=0;i<result.sections.length;i++){const section=result.sections[i];drawProfileChart($('#crossSectionChart'),section.samples,'offset',`CROSS SECTION · STA ${section.station.toFixed(3)}`);if(i%2===0)pdf.addPage();const y=i%2===0?12:108;pdf.addImage($('#crossSectionChart').toDataURL('image/jpeg',.86),'JPEG',14,y,269,86,undefined,'FAST')}downloadBlob(pdf.output('blob'),'profile-cross-sections-report.pdf');toast('Export Profile PDF สำเร็จ')}catch(error){console.error(error);toast(`Export PDF ไม่สำเร็จ: ${error.message}`,true)}finally{button.disabled=false;button.textContent='Export PDF';const index=Number($('#sectionSelect').value)||0,section=result.sections[index];drawProfileChart($('#crossSectionChart'),section?.samples||[],'offset',`CROSS SECTION · STA ${section?.station.toFixed(3)||'—'}`)}}
async function calculateEarthwork(){const existing=state.layers.find(l=>l.id===Number($('#existingSurface').value)),design=state.layers.find(l=>l.id===Number($('#designSurface').value));if(!existing||!design){toast('กรุณานำเข้าและเลือกพื้นผิวสองชั้น',true);return}if(existing===design){toast('Existing และ Design ต้องเป็นคนละ Surface',true);return}if(state.earthworkPoints.length>0&&state.earthworkPoints.length<3){toast('ขอบเขต Polygon ต้องมีอย่างน้อย 3 จุด หรือเลือกใช้พื้นที่ทั้งหมด',true);return}const a=new THREE.Box3().setFromObject(existing.object),b=new THREE.Box3().setFromObject(design.object),boundary=state.earthworkPoints.length>=3?state.earthworkPoints:null,boundaryBox=boundary?new THREE.Box3().setFromPoints(boundary):null,minX=Math.max(a.min.x,b.min.x,boundaryBox?.min.x??-Infinity),maxX=Math.min(a.max.x,b.max.x,boundaryBox?.max.x??Infinity),minY=Math.max(a.min.y,b.min.y,boundaryBox?.min.y??-Infinity),maxY=Math.min(a.max.y,b.max.y,boundaryBox?.max.y??Infinity);if(!(maxX>minX&&maxY>minY)){toast('พื้นผิวและขอบเขตคำนวณไม่มีพื้นที่พิกัดซ้อนทับกัน',true);return}const cell=Number($('#earthworkGrid').value),cols=Math.ceil((maxX-minX)/cell),rows=Math.ceil((maxY-minY)/cell),total=cols*rows;if(total>100000){toast(`Grid ครอบคลุม ${total.toLocaleString()} Cells มากเกินไป · กรุณาเพิ่ม Grid Cell`,true);return}const button=$('#calculateEarthwork'),existingMeshes=layerMeshes(existing),designMeshes=layerMeshes(design),top=Math.max(a.max.z,b.max.z)+Math.max(a.max.z-a.min.z,b.max.z-b.min.z,10),cellArea=cell*cell;let inside=0,sampled=0,fill=0,cut=0,maxDifference=0;button.disabled=true;button.textContent='กำลังคำนวณ…';try{for(let index=0;index<total;index++){const ix=index%cols,iy=Math.floor(index/cols),x=minX+(ix+.5)*cell,y=minY+(iy+.5)*cell;if(boundary&&!pointInPolygon(x,y,boundary))continue;inside++;const existingZ=surfaceHeightAt(existingMeshes,x,y,top),designZ=surfaceHeightAt(designMeshes,x,y,top);if(existingZ!=null&&designZ!=null){sampled++;const delta=designZ-existingZ;maxDifference=Math.max(maxDifference,Math.abs(delta));if(delta>=0)fill+=delta*cellArea;else cut+=-delta*cellArea}if(index&&index%1000===0){$('#earthworkHint').textContent=`กำลังคำนวณ ${Math.round(index/total*100)}%`;await new Promise(requestAnimationFrame)}}if(!sampled){toast('ไม่พบ Cell ที่มีผิวทั้งสองชั้นซ้อนกันภายในขอบเขต',true);return}const coverage=sampled/inside*100,coordinates=(boundary||[new THREE.Vector3(minX,minY,0),new THREE.Vector3(maxX,minY,0),new THREE.Vector3(maxX,maxY,0),new THREE.Vector3(minX,maxY,0)]).map((p,index)=>({index:index+1,easting:p.x+state.origin.x,northing:p.y+state.origin.y,elevation:boundary?p.z+state.origin.z:null}));state.earthworkResult={existingName:existing.name,designName:design.name,cell,inside,sampled,area:sampled*cellArea,fill,cut,net:fill-cut,maxDifference,coverage,calculatedAt:new Date().toISOString(),boundarySource:state.earthworkBoundarySource,coordinates};$('#earthworkArea').textContent=`${fmt(sampled*cellArea)} m²`;$('#earthworkCells').textContent=`${sampled.toLocaleString()} / ${inside.toLocaleString()}`;$('#earthworkFill').textContent=`${fmt(fill)} m³`;$('#earthworkCut').textContent=`${fmt(cut)} m³`;$('#earthworkNet').textContent=`${fmt(fill-cut)} m³`;$('#earthworkMax').textContent=`${fmt(maxDifference)} m`;$('#earthworkCoverage').textContent=`${coverage.toFixed(1)}%`;$('#earthworkHint').textContent=`สำเร็จ · ${existing.name} → ${design.name} · Grid ${cell.toFixed(2)} m`;setEarthworkDrawing(false);toast(`Cut ${fmt(cut)} m³ · Fill ${fmt(fill)} m³ · Net ${fmt(fill-cut)} m³`)}finally{button.disabled=false;button.textContent='คำนวณ Cut / Fill'}}
function volumeReportData(){if(!state.volumeResult){toast('กรุณาคำนวณปริมาตรก่อน Export รายงาน',true);return null}return{...state.volumeResult,language:$('#volumeReportLanguage').value,stockpile:$('#stockpileName').value.trim()||'Unnamed Stockpile',surveyor:$('#volumeSurveyor').value.trim()||'—',notes:$('#volumeNotes').value.trim()||'—',crs:selectedCrs().label,origin:{e:state.origin.x,n:state.origin.y,z:state.origin.z},sourceLayers:state.layers.filter(l=>l.object.visible&&(l.type==='mesh'||l.type==='point')).map(l=>l.name).join(', ')||'—'}}
function safeReportName(name){return(name||'stockpile').replace(/[^a-zA-Z0-9ก-๙_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'stockpile'}
function csvCell(value){const text=String(value??'');return`"${text.replaceAll('"','""')}"`}
let pendingDownloadUrl=null;
function downloadBlob(blob,fileName){if(!(blob instanceof Blob)||!blob.size)throw new Error('ไฟล์ที่สร้างไม่มีข้อมูล');if(pendingDownloadUrl)URL.revokeObjectURL(pendingDownloadUrl);const url=URL.createObjectURL(blob),link=$('#downloadAgain'),size=blob.size>=1048576?`${(blob.size/1048576).toFixed(1)} MB`:`${(blob.size/1024).toFixed(1)} KB`;pendingDownloadUrl=url;link.href=url;link.download=fileName;$('#downloadFileName').textContent=`${fileName} · ${size}`;$('#downloadShelf').hidden=false;translateUiRoot($('#downloadShelf'));link.click();return url}
function exportVolumeCsv(){const report=volumeReportData();if(!report)return;try{const rows=[['STOCKPILE VOLUME REPORT',''],['Stockpile',report.stockpile],['Surveyor',report.surveyor],['Calculated At',new Date(report.calculatedAt).toLocaleString('en-GB')],['CRS',report.crs],['Local Origin E',report.origin.e],['Local Origin N',report.origin.n],['Local Origin Z',report.origin.z],['Source Layers',report.sourceLayers],['Base Surface','Best-fit plane from polygon boundary'],['Grid Cell (m)',report.cell],['Base Area (m2)',report.area],['Fill (m3)',report.fill],['Cut (m3)',report.cut],['Net Volume (m3)',report.net],['Maximum Height (m)',report.maxHeight],['Coverage (%)',report.coverage],['Sampled Cells',report.sampled],['Cells Inside Polygon',report.inside],['Notes',report.notes],[],['Point','Easting','Northing','Elevation'],...report.coordinates.map(p=>[p.index,p.easting,p.northing,p.elevation])],csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');downloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),`${safeReportName(report.stockpile)}-volume-report.csv`);toast('Export CSV สำเร็จ · หากไม่ดาวน์โหลดอัตโนมัติให้กด Download Again')}catch(error){console.error(error);toast(`Export CSV ไม่สำเร็จ: ${error?.message||'ไม่สามารถสร้างไฟล์ได้'}`,true)}}
function reportCanvas(){const canvas=document.createElement('canvas'),scale=.55;canvas.width=Math.round(1240*scale);canvas.height=Math.round(1754*scale);canvas.getContext('2d',{alpha:false}).scale(scale,scale);return canvas}
function canvasJpegBytes(canvas,quality=.84){return new Promise((resolve,reject)=>canvas.toBlob(blob=>{if(!blob){reject(new Error('Browser ไม่สามารถสร้างภาพรายงานได้'));return}blob.arrayBuffer().then(buffer=>resolve(new Uint8Array(buffer)),reject)},'image/jpeg',quality))}
function wrappedText(ctx,text,x,y,maxWidth,lineHeight,maxLines=4){const words=String(text).split(/\s+/),lines=[];let line='';for(const word of words){const next=line?`${line} ${word}`:word;if(ctx.measureText(next).width>maxWidth&&line){lines.push(line);line=word}else line=next}if(line)lines.push(line);lines.slice(0,maxLines).forEach((value,index)=>ctx.fillText(value,x,y+index*lineHeight));return y+Math.min(lines.length,maxLines)*lineHeight}
function drawReportHeader(ctx,title,subtitle){ctx.fillStyle='#07100f';ctx.fillRect(0,0,1240,190);ctx.fillStyle='#58e5c4';ctx.fillRect(70,55,12,82);ctx.fillStyle='#f4faf8';ctx.font="600 38px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(title,110,95);ctx.fillStyle='#9eb0ab';ctx.font="24px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(subtitle,110,135);ctx.fillStyle='#e1e8e6';ctx.font="20px 'IBM Plex Sans Thai',sans-serif";ctx.fillText('SURVEY CLOUD VIEWER',930,98)}
function drawMetric(ctx,label,value,x,y,w=245){ctx.fillStyle='#f2f6f5';ctx.fillRect(x,y,w,112);ctx.strokeStyle='#d7dfdc';ctx.strokeRect(x,y,w,112);ctx.fillStyle='#697a75';ctx.font="18px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(label,x+18,y+34);ctx.fillStyle='#10201c';ctx.font="600 29px 'Space Grotesk','IBM Plex Sans Thai',sans-serif";ctx.fillText(value,x+18,y+79)}
async function exportVolumePdf(){const report=volumeReportData();if(!report)return;const t=reportText(report.language),locale=report.language==='th'?'th-TH':'en-GB';const button=$('#exportVolumePdf');button.disabled=true;button.textContent='กำลังสร้าง…';try{await document.fonts.ready;renderer.render(scene,camera);const page=reportCanvas(),ctx=page.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1240,1754);drawReportHeader(ctx,t.stockpileTitle,report.stockpile);ctx.fillStyle='#25332f';ctx.font="22px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(`${t.surveyor}: ${report.surveyor}`,75,245);ctx.fillText(`${t.calculated}: ${new Date(report.calculatedAt).toLocaleString(locale)}`,620,245);ctx.fillText(`${t.coordinateSystem}: ${report.crs}`,75,285);ctx.fillText(`Grid: ${report.cell.toFixed(2)} m  |  Coverage: ${report.coverage.toFixed(1)}%  |  Cells: ${report.sampled.toLocaleString()}/${report.inside.toLocaleString()}`,75,325);ctx.fillStyle='#07100f';ctx.fillRect(75,370,1090,540);ctx.drawImage(renderer.domElement,75,370,1090,540);ctx.strokeStyle='#cbd6d2';ctx.strokeRect(75,370,1090,540);drawMetric(ctx,t.baseArea,`${fmt(report.area)} m²`,75,955);drawMetric(ctx,'Fill',`${fmt(report.fill)} m³`,350,955);drawMetric(ctx,'Cut',`${fmt(report.cut)} m³`,625,955);drawMetric(ctx,t.netVolume,`${fmt(report.net)} m³`,900,955);drawMetric(ctx,t.maximumHeight,`${fmt(report.maxHeight)} m`,75,1095,330);drawMetric(ctx,'Coverage',`${report.coverage.toFixed(1)}%`,455,1095,330);drawMetric(ctx,'Grid Cell',`${report.cell.toFixed(2)} m`,835,1095,330);ctx.fillStyle='#25332f';ctx.font="600 23px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(t.details,75,1270);ctx.font="20px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(`${t.sourceLayers}: ${report.sourceLayers}`,75,1310);ctx.fillText(`Local Origin: E ${fmt(report.origin.e)}  N ${fmt(report.origin.n)}  Z ${fmt(report.origin.z)}`,75,1350);ctx.fillText(t.baseSurface,75,1390);ctx.fillText(`${t.notes}:`,75,1445);wrappedText(ctx,report.notes,175,1445,970,31,4);ctx.fillStyle='#778783';ctx.font="17px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(t.stockpileCaution,75,1665);const pageBytes=await canvasJpegBytes(page,.82);page.width=1;page.height=1;await new Promise(requestAnimationFrame);const coordinatePage=reportCanvas(),c=coordinatePage.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,1240,1754);drawReportHeader(c,t.polygonCoordinates,`${report.stockpile} · ${report.crs}`);const headers=['Point','Easting','Northing','Elevation'],xs=[85,235,555,875];c.fillStyle='#10201c';c.fillRect(70,230,1100,58);c.fillStyle='#fff';c.font="600 21px 'Space Grotesk','IBM Plex Sans Thai',sans-serif";headers.forEach((h,i)=>c.fillText(h,xs[i],267));c.font="20px 'Space Grotesk','IBM Plex Sans Thai',sans-serif";report.coordinates.slice(0,28).forEach((p,index)=>{const y=330+index*47;c.fillStyle=index%2?'#f3f7f5':'#fff';c.fillRect(70,y-31,1100,45);c.fillStyle='#25332f';[p.index,fmt(p.easting),fmt(p.northing),fmt(p.elevation)].forEach((v,i)=>c.fillText(String(v),xs[i],y))});if(report.coordinates.length>28){c.fillStyle='#8a5d23';c.fillText(report.language==='th'?`${t.showing} 28 / ${report.coordinates.length} ${t.points} - ดูพิกัดทั้งหมดใน CSV`:`${t.showing} 28 of ${report.coordinates.length} ${t.points} - see CSV for all coordinates`,85,1690)}const coordinateBytes=await canvasJpegBytes(coordinatePage,.84);coordinatePage.width=1;coordinatePage.height=1;const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});pdf.addImage(pageBytes,'JPEG',0,0,210,297,undefined,'FAST');pdf.addPage();pdf.addImage(coordinateBytes,'JPEG',0,0,210,297,undefined,'FAST');downloadBlob(pdf.output("blob"),`${safeReportName(report.stockpile)}-volume-report.pdf`);toast('Export PDF สำเร็จ')}catch(error){console.error(error);const reason=error?.message||'หน่วยความจำไม่เพียงพอ';toast(`Export PDF ไม่สำเร็จ: ${reason} · สามารถ Export CSV สำรองได้`,true)}finally{button.disabled=false;button.textContent='Export PDF'}}
function reportText(language){return language==='th'?{stockpileTitle:'รายงานสรุปปริมาตรกองวัสดุ',cutFillTitle:'รายงานสรุปดินตัดดินถม',surveyor:'ผู้สำรวจ',calculated:'วันที่คำนวณ',coordinateSystem:'ระบบพิกัด',baseArea:'พื้นที่ฐาน',netVolume:'ปริมาตรสุทธิ',maximumHeight:'ความสูงสูงสุด',calculatedArea:'พื้นที่คำนวณ',netFillCut:'สุทธิ Fill - Cut',maximumDifference:'ต่างระดับสูงสุด',details:'ข้อมูลประกอบ',sourceLayers:'ชั้นข้อมูล',baseSurface:'ฐานอ้างอิง: Best-fit plane จากจุดขอบ Polygon',notes:'หมายเหตุ',stockpileCaution:'ผลลัพธ์ขึ้นอยู่กับความหนาแน่นข้อมูล ขนาด Grid Cell Coverage และขอบเขตฐานกองวัสดุ',polygonCoordinates:'พิกัดขอบเขต Polygon',boundary:'ขอบเขต',cutFillCaution:'ผลลัพธ์ขึ้นอยู่กับคุณภาพพื้นผิว ขนาด Grid Cell Coverage และขอบเขตที่เลือก',cutFillCoordinates:'พิกัดขอบเขต Cut / Fill',boundarySource:'แหล่งขอบเขต',showing:'แสดง',points:'จุด'}:{stockpileTitle:'Stockpile Volume Report',cutFillTitle:'Cut and Fill Report',surveyor:'Surveyor',calculated:'Calculated',coordinateSystem:'Coordinate System',baseArea:'Base Area',netVolume:'Net Volume',maximumHeight:'Maximum Height',calculatedArea:'Calculated Area',netFillCut:'Net Fill - Cut',maximumDifference:'Maximum Difference',details:'Report Details',sourceLayers:'Source Layers',baseSurface:'Base Surface: Best-fit plane from polygon boundary',notes:'Notes',stockpileCaution:'Results depend on data density, grid cell size, coverage, and the selected stockpile boundary',polygonCoordinates:'Polygon Boundary Coordinates',boundary:'Boundary',cutFillCaution:'Results depend on surface quality, grid cell size, coverage, and the selected boundary',cutFillCoordinates:'Cut and Fill Boundary Coordinates',boundarySource:'Boundary Source',showing:'Showing',points:'points'}}
const originalReportText=reportText;
reportText=language=>({...originalReportText(language),netVolume:language==='th'?'สุทธิ Fill - Cut':'Net Fill - Cut'});
function earthworkBoundaryLabel(source,language){if(source==='วาด Polygon')return language==='th'?'วาด Polygon':'Manually drawn polygon';if(source==='พื้นที่ซ้อนทับทั้งหมด')return language==='th'?'พื้นที่ซ้อนทับทั้งหมด':'Full overlapping surface extent';return source}
function earthworkReportData(){if(!state.earthworkResult){toast('กรุณาคำนวณ Cut / Fill ก่อน Export รายงาน',true);return null}const language=$('#earthworkReportLanguage').value;return{...state.earthworkResult,language,boundarySource:earthworkBoundaryLabel(state.earthworkResult.boundarySource,language),project:$('#earthworkProject').value.trim()||'Earthwork Project',surveyor:$('#earthworkSurveyor').value.trim()||'—',notes:$('#earthworkNotes').value.trim()||'—',crs:selectedCrs().label,origin:{e:state.origin.x,n:state.origin.y,z:state.origin.z}}}
async function exportEarthworkPdf(){const report=earthworkReportData();if(!report)return;const t=reportText(report.language),locale=report.language==='th'?'th-TH':'en-GB';const button=$('#exportEarthworkPdf');button.disabled=true;button.textContent='กำลังสร้าง…';try{await document.fonts.ready;renderer.render(scene,camera);const page=reportCanvas(),ctx=page.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1240,1754);drawReportHeader(ctx,t.cutFillTitle,report.project);ctx.fillStyle='#25332f';ctx.font="22px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(`${t.surveyor}: ${report.surveyor}`,75,245);ctx.fillText(`${t.calculated}: ${new Date(report.calculatedAt).toLocaleString(locale)}`,620,245);ctx.fillText(`${t.coordinateSystem}: ${report.crs}`,75,285);ctx.fillText(`Existing: ${report.existingName}  →  Design: ${report.designName}`,75,325);ctx.fillStyle='#07100f';ctx.fillRect(75,370,1090,540);ctx.drawImage(renderer.domElement,75,370,1090,540);ctx.strokeStyle='#cbd6d2';ctx.strokeRect(75,370,1090,540);drawMetric(ctx,t.calculatedArea,`${fmt(report.area)} m²`,75,955);drawMetric(ctx,'Fill',`${fmt(report.fill)} m³`,350,955);drawMetric(ctx,'Cut',`${fmt(report.cut)} m³`,625,955);drawMetric(ctx,t.netFillCut,`${fmt(report.net)} m³`,900,955);drawMetric(ctx,t.maximumDifference,`${fmt(report.maxDifference)} m`,75,1095,330);drawMetric(ctx,'Coverage',`${report.coverage.toFixed(1)}%`,455,1095,330);drawMetric(ctx,'Grid Cell',`${report.cell.toFixed(2)} m`,835,1095,330);ctx.fillStyle='#25332f';ctx.font="600 23px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(t.details,75,1270);ctx.font="20px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(`${t.boundary}: ${report.boundarySource}`,75,1310);ctx.fillText(`Cells: ${report.sampled.toLocaleString()} / ${report.inside.toLocaleString()}  |  Local Origin: E ${fmt(report.origin.e)}  N ${fmt(report.origin.n)}  Z ${fmt(report.origin.z)}`,75,1350);ctx.fillText(`${t.notes}:`,75,1410);wrappedText(ctx,report.notes,175,1410,970,31,4);ctx.fillStyle='#778783';ctx.font="17px 'IBM Plex Sans Thai',sans-serif";ctx.fillText(t.cutFillCaution,75,1665);const pageBytes=await canvasJpegBytes(page,.82);page.width=1;page.height=1;await new Promise(requestAnimationFrame);const coordinatePage=reportCanvas(),c=coordinatePage.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,1240,1754);drawReportHeader(c,t.cutFillCoordinates,`${report.project} · ${report.crs}`);c.fillStyle='#25332f';c.font="20px 'IBM Plex Sans Thai',sans-serif";c.fillText(`${t.boundarySource}: ${report.boundarySource}`,75,215);const headers=['Point','Easting','Northing','Elevation'],xs=[85,235,555,875];c.fillStyle='#10201c';c.fillRect(70,245,1100,58);c.fillStyle='#fff';c.font="600 21px 'Space Grotesk','IBM Plex Sans Thai',sans-serif";headers.forEach((h,i)=>c.fillText(h,xs[i],282));c.font="20px 'Space Grotesk','IBM Plex Sans Thai',sans-serif";report.coordinates.slice(0,28).forEach((p,index)=>{const y=345+index*47;c.fillStyle=index%2?'#f3f7f5':'#fff';c.fillRect(70,y-31,1100,45);c.fillStyle='#25332f';[p.index,fmt(p.easting),fmt(p.northing),p.elevation==null?'—':fmt(p.elevation)].forEach((v,i)=>c.fillText(String(v),xs[i],y))});if(report.coordinates.length>28){c.fillStyle='#8a5d23';c.fillText(report.language==='th'?`${t.showing} 28 / ${report.coordinates.length} ${t.points}`:`${t.showing} 28 of ${report.coordinates.length} ${t.points}`,85,1690)}const coordinateBytes=await canvasJpegBytes(coordinatePage,.84);coordinatePage.width=1;coordinatePage.height=1;const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});pdf.addImage(pageBytes,'JPEG',0,0,210,297,undefined,'FAST');pdf.addPage();pdf.addImage(coordinateBytes,'JPEG',0,0,210,297,undefined,'FAST');downloadBlob(pdf.output("blob"),`${safeReportName(report.project)}-cut-fill-report.pdf`);toast('Export PDF Cut / Fill สำเร็จ')}catch(error){console.error(error);toast(`Export PDF ไม่สำเร็จ: ${error?.message||'หน่วยความจำไม่เพียงพอ'}`,true)}finally{button.disabled=false;button.textContent='Export / Print PDF'}}
function toggleMeasure(on){if(on&&state.volumeMode)toggleVolume(false);if(on&&state.profileMode)toggleProfile(false);if(on&&!$('#earthworkPanel').hidden)toggleEarthwork(false);if(on&&state.pivotMode){state.pivotMode=false;$('#pivotBtn').classList.remove('active');renderer.domElement.classList.remove('pivoting')}state.measuring=on;$('#measurePanel').hidden=!on;$('#measureBtn').classList.toggle('active',on);renderer.domElement.classList.toggle('measuring',on);controls.enabled=true;if(!on)clearMeasure()}
$('#measureBtn').addEventListener('click',()=>toggleMeasure(!state.measuring));$('#closeMeasure').addEventListener('click',()=>toggleMeasure(false));$('#clearMeasure').addEventListener('click',clearMeasure);
$('#closeDownloadShelf').addEventListener('click',()=>{$('#downloadShelf').hidden=true});
$('#volumeBtn').addEventListener('click',()=>toggleVolume(!state.volumeMode));$('#closeVolume').addEventListener('click',()=>toggleVolume(false));$('#clearVolume').addEventListener('click',clearVolume);$('#undoVolumePoint').addEventListener('click',()=>{state.volumePoints.pop();state.volumeResult=null;updateVolumeGraphics()});$('#calculateVolume').addEventListener('click',calculateStockpileVolume);$('#exportVolumePdf').addEventListener('click',exportVolumePdf);$('#exportVolumeCsv').addEventListener('click',exportVolumeCsv);
$('#earthworkBtn').addEventListener('click',()=>toggleEarthwork($('#earthworkPanel').hidden));$('#closeEarthwork').addEventListener('click',()=>toggleEarthwork(false));$('#calculateEarthwork').addEventListener('click',calculateEarthwork);$('#drawEarthworkBoundary').addEventListener('click',()=>setEarthworkDrawing(!state.earthworkDrawing));$('#useSelectedDxfBoundary').addEventListener('click',useSelectedDxfBoundary);$('#clearEarthworkBoundary').addEventListener('click',clearEarthworkBoundary);$('#exportEarthworkPdf').addEventListener('click',exportEarthworkPdf);
$('#profileBtn').addEventListener('click',()=>toggleProfile(!state.profileMode));$('#closeProfile').addEventListener('click',()=>toggleProfile(false));$('#undoProfilePoint').addEventListener('click',()=>{state.profilePoints.pop();updateProfileGraphics()});$('#clearProfile').addEventListener('click',clearProfile);$('#generateProfile').addEventListener('click',generateProfile);$('#exportProfileCsv').addEventListener('click',exportProfileCsv);$('#exportProfileDxf').addEventListener('click',exportProfileDxf);$('#exportProfilePdf').addEventListener('click',exportProfilePdf);$('#sectionSelect').addEventListener('change',e=>{const section=state.profileResult?.sections[Number(e.target.value)];drawProfileChart($('#crossSectionChart'),section?.samples||[],'offset',`CROSS SECTION · STA ${section?.station.toFixed(3)||'—'}`)});
$('#skyBtn').addEventListener('click',()=>setSkyEnabled(!state.skyEnabled));
setSkyEnabled(localStorage.getItem('survey-cloud-sky')!=='0');
$('#autoPivotBtn').addEventListener('click',()=>setAutoPivot(!state.autoPivot));
setAutoPivot(localStorage.getItem('survey-cloud-auto-pivot')!=='0');
$('#pivotBtn').addEventListener('click',()=>{if(measurementWorkspaceActive()){if(state.measuring)toggleMeasure(false);if(state.volumeMode)toggleVolume(false);if(state.profileMode)toggleProfile(false);}state.pivotMode=!state.pivotMode;if(state.pivotMode)setAutoPivot(false);$('#pivotBtn').classList.toggle('active',state.pivotMode);renderer.domElement.classList.toggle('pivoting',state.pivotMode);if(state.pivotMode)toast('คลิกตำแหน่งที่ต้องการใช้เป็นศูนย์กลางใหม่')});
document.querySelectorAll('[data-axis]').forEach(b=>b.addEventListener('click',()=>{state.measureAxis=b.dataset.axis;document.querySelectorAll('[data-axis]').forEach(x=>x.classList.toggle('active',x===b));clearMeasure()}));
document.querySelectorAll('[data-target-snap]').forEach(b=>b.addEventListener('click',()=>{state.measureTarget=b.dataset.targetSnap;document.querySelectorAll('[data-target-snap]').forEach(x=>x.classList.toggle('active',x===b));clearMeasure()}));
let previewTimer=0,lastPreviewEvent=null;renderer.domElement.addEventListener('pointermove',e=>{if(!measurementWorkspaceActive()||!state.measuring)return;lastPreviewEvent={clientX:e.clientX,clientY:e.clientY};if(previewTimer)return;previewTimer=setTimeout(()=>{previewTimer=0;if(!measurementWorkspaceActive()||!state.measuring||!lastPreviewEvent)return;const pick=pickModelPoint(lastPreviewEvent,state.measureTarget,false);if(!pick)return;if(state.measureStart)updateMeasurePreview(pick.point,pick.kind);else showSnapPreview(pick)},75)});
renderer.domElement.addEventListener('dblclick',e=>{if(!pointEditor.drawing()&&(!measurementWorkspaceActive()||!hasMeasurementMode()))choosePivotAt(e)});
renderer.domElement.addEventListener('pointerdown',e=>{pointerDown={x:e.clientX,y:e.clientY};autoPivotAt(e)});renderer.domElement.addEventListener('pointerup',e=>{if(!pointerDown||Math.hypot(e.clientX-pointerDown.x,e.clientY-pointerDown.y)>4)return;if(pointEditor.click(e))return;if(!$('#coordinatesTools').hidden&&state.calibratingTerrain){mouse.copy(eventMouse(e));raycaster.setFromCamera(mouse,camera);const terrainHit=raycaster.intersectObjects(terrainGroup.children,true)[0];if(!terrainHit){toast('ไม่พบผิว DEM ที่ตำแหน่งนี้ กรุณาคลิกใหม่',true);return}const actual=Number($('#controlElevation').value),displayed=terrainHit.point.z+state.origin.z,newOffset=terrainVerticalOffset+actual-displayed;state.calibratingTerrain=false;renderer.domElement.classList.remove('terrain-calibrating');applyTerrainOffset(newOffset,'control');$('#verticalStatus').textContent+=` · DEM ${displayed.toFixed(3)} → Control ${actual.toFixed(3)} m`;return}if(state.pivotMode){choosePivotAt(e);return}if(!measurementWorkspaceActive()){selectDxfAt(e);return}if(state.volumeMode){const volumePick=pickModelPoint(e,'surface',false,true);if(!volumePick){toast('ไม่พบพื้นผิวสำหรับจุดขอบเขต',true);return}state.volumePoints.push(volumePick.point);updateVolumeGraphics();return}if(state.earthworkDrawing){const boundaryPick=pickModelPoint(e,'surface',false,true);if(!boundaryPick){toast('ไม่พบพื้นผิวสำหรับจุดขอบเขต',true);return}state.earthworkPoints.push(boundaryPick.point);updateEarthworkGraphics();return}if(state.profileMode){const profilePick=pickModelPoint(e,'surface',false,true);if(!profilePick){toast('ไม่พบพื้นผิวสำหรับ Alignment',true);return}state.profilePoints.push(profilePick.point);updateProfileGraphics();return}if(!state.measuring){selectDxfAt(e);return}const pick=pickModelPoint(e,state.measureTarget,false);if(!pick){toast('ไม่พบพื้นผิวใกล้ตำแหน่งเมาส์',true);return}const point=pick.point;if(!state.measureStart){clearMeasureGraphics();state.measureStart=point;measureGroup.add(marker(point,0xffffff));$('#measureHint').textContent=`${pick.kind} · จุดเริ่ม E ${fmt(point.x+state.origin.x)} · N ${fmt(point.y+state.origin.y)} · Z ${fmt(point.z+state.origin.z)} · เลื่อนเมาส์ไปยังจุดปลาย`;invalidate()}else finishMeasure(point)});
function fmt(v){return Number(v).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3})}

async function readClassificationMasks(file) {
  const {text} = normalizeDxfText(await file.text());
  const drawing = new DxfParser().parseSync(text);
  const masks = new Map();
  for (const entity of drawing.entities || []) {
    const {vertices: v, extrusionDirection: normal} = entity;
    if (!['LWPOLYLINE','POLYLINE'].includes(entity.type) || entity.inPaperSpace ||
        entity.is3dPolyline || entity.is3dPolygonMesh || entity.isPolyfaceMesh || !v || v.length < 3) continue;
    const closed = v.length > 3 && Math.hypot(v[0].x-v.at(-1).x,v[0].y-v.at(-1).y) < 1e-7;
    if (!(entity.shape || entity.closed || closed)) continue;
    const x = entity.extrusionDirectionX ?? normal?.x ?? 0;
    const y = entity.extrusionDirectionY ?? normal?.y ?? 0;
    const z = entity.extrusionDirectionZ ?? normal?.z ?? 1;
    if (x || y || z !== 1 || !v.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
    const points = dxfPolylinePoints(v, !closed, entity.elevation).map(p => [p.x,p.y]);
    if (Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1]) < 1e-7) points.pop();
    const key = entity.layer || '0';
    if (!masks.has(key)) masks.set(key,[]);
    masks.get(key).push(points);
  }
  return masks;
}

function showOnlyClassificationVersion(source,active){
  for(const layer of state.layers){
    const input=layer.classificationJob?.source||layer.sourceFile;
    if(input && (input===source || (input.name===source.name &&
        input.size===source.size && input.lastModified===source.lastModified))){
      layer.object.visible=layer===active;
    }
  }
  invalidate();
}

function showClassificationPreview(name, {positions, classes, anchor, inScope, skip, counts}, classificationJob) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.computeBoundingBox();
  geometry.userData.pointClasses=classes;
  const colors = classificationColors(classes,classes.length,65535);
  geometry.userData.colorSets = {rgb:null, elevation:elevationColors(positions,geometry.boundingBox), classification:colors,classesPresent:counts,possibleStockpile:classes.includes(POSSIBLE_STOCKPILE)};
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
  const pointMaterial = new THREE.PointsMaterial({size:1.2,sizeAttenuation:false,vertexColors:true});
  const object = new THREE.Points(geometry,pointMaterial);
  const base = new THREE.Vector3(...anchor);
  object.position.copy(base);
  showOnlyClassificationVersion(classificationJob.source);
  addLayer(name+' · Preview',{object,type:'point',count:classes.length,totalCount:inScope,skip,anchor:base,colorMode:'classification',classificationJob});
  const layer=selected();
  fitLayer(layer);
  return layer;
}

function showCreatedSurface({name,fileName,positions,indices,file,sourceLayerId,maxEdge,omittedFaces}){
  const anchor=new THREE.Vector3(positions[0],positions[1],positions[2]);
  const local=new Float32Array(positions.length);
  for(let i=0;i<positions.length;i+=3){
    local[i]=positions[i]-anchor.x;
    local[i+1]=positions[i+1]-anchor.y;
    local[i+2]=positions[i+2]-anchor.z;
  }
  const mesh=createTinMesh(name,local,indices);
  mesh.position.copy(anchor);
  const sourceLayer=state.layers.find(layer=>layer.id===sourceLayerId);
  const url=URL.createObjectURL(file);
  if(sourceLayer)sourceLayer.object.visible=false;
  addLayer(name,{object:mesh,anchor,type:'mesh',isSurface:true,surfaceName:name,
    count:indices.length/3,totalCount:positions.length/3,surfaceDownload:{url,fileName,maxEdge,omittedFaces}});
  fitLayer(selected());
  selectWorkspaceTab($('#layersTab'));
}

const pointEditor=setupPointEditor({scene,canvas:renderer.domElement,camera,controls,selected,origin:state.origin,
  refreshPoints:rebuildPointVisibility,invalidate,download:downloadBlob,toast});

const workspaceTabs=[...document.querySelectorAll('.workspace-tabs [role="tab"]')];
function zoomParcel(layer,box){
  const bounds=box?new THREE.Box3(new THREE.Vector3(box[0],box[1],0),new THREE.Vector3(box[2],box[3],0)):layer.focusBox;
  const center=bounds.getCenter(new THREE.Vector3()).sub(state.origin);
  const size=bounds.getSize(new THREE.Vector3());
  const distance=Math.max(5,Math.max(size.x/camera.aspect,size.y)*.62/Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
  controls.target.copy(center);controls.cursor.copy(center);
  camera.position.copy(center).add(new THREE.Vector3(0,-distance*1e-6,distance));
  camera.near=.01;camera.far=Math.max(1e6,distance*10);camera.updateProjectionMatrix();
  pivotVisual.visible=false;
  document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view==='top'));
  controls.update();invalidate();
}
let parcelLayer=null;
const parcelInspector=parcelPanel({
  panel:$('#parcelPanel'),invalidate,download:downloadBlob,
  zoom:box=>{
    if(!parcelLayer)return;
    if(!parcelLayer.object.visible)setLayerVisibility(parcelLayer,true);
    zoomParcel(parcelLayer,box);
  }
});
function syncParcelLayers(){
  const layers=state.layers.filter(l=>l.type==='gis');
  const next=selected()?.type==='gis'?selected():layers.includes(parcelLayer)?parcelLayer:layers[0]||null;
  const source=$('#parcelSource');
  source.replaceChildren(...layers.map(l=>new Option(l.name,String(l.id),false,l===next)));
  $('#parcelSourceLabel').hidden=!next;
  $('#parcelEmpty').hidden=!!next;
  $('#parcelReveal').hidden=!next||next.object.visible;
  if(next!==parcelLayer){
    parcelLayer=next;
    parcelInspector.render(next);
  }
}
$('#parcelSource').addEventListener('change',e=>selectLayer(Number(e.target.value)));
$('#parcelReveal').addEventListener('click',()=>setLayerVisibility(parcelLayer,true));
$('#parcelImport').addEventListener('click',()=>$('#parcelFile').click());
$('#parcelFile').addEventListener('change',e=>{
  const files=[...e.target.files];e.target.value='';
  importFiles(files,true);
});
$('#uiLanguage').addEventListener('change',()=>parcelInspector.render(parcelLayer));
function selectWorkspaceTab(tab,focus=false){
  if(tab.id!=='layersTab')pointEditor.cancelDraft();
  for(const button of workspaceTabs){
    const active=button===tab;
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
    document.getElementById(button.getAttribute('aria-controls')).hidden=!active;
  }
  const measuring=measurementWorkspaceActive();
  for(const group of [measureGroup,volumeGroup,earthworkGroup,profileGroup])group.visible=measuring;
  renderer.domElement.classList.toggle('measuring',measuring&&state.measuring);
  renderer.domElement.classList.toggle('voluming',measuring&&(state.volumeMode||state.earthworkDrawing));
  renderer.domElement.classList.toggle('profiling',measuring&&state.profileMode);
  renderer.domElement.classList.toggle('terrain-calibrating',tab.id==='coordinatesTab'&&state.calibratingTerrain);
  if(tab.id==='parcelTab')$('.workspace-tools').scrollTop=0;
  if(((measuring&&hasMeasurementMode())||tab.id==='parcelTab')&&state.pivotMode){
    state.pivotMode=false;
    $('#pivotBtn').classList.remove('active');
    renderer.domElement.classList.remove('pivoting');
  }
  invalidate();
  if(focus)tab.focus();
}
for(const tab of workspaceTabs){
  tab.addEventListener('click',()=>selectWorkspaceTab(tab));
  tab.addEventListener('keydown',event=>{
    const i=workspaceTabs.indexOf(tab),n=workspaceTabs.length;
    const key=event.key;
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
    event.preventDefault();
    const next=key==='Home'?0:key==='End'?n-1:(i+(key==='ArrowRight'?1:n-1))%n;
    selectWorkspaceTab(workspaceTabs[next],true);
  });
}
const narrowWorkspace=matchMedia('(max-width: 980px)');
function mountLayerManager(){
  const host=narrowWorkspace.matches?$('#mobileLayerManager'):$('#layerSidebar');
  host.append($('#layerManager'));
}
narrowWorkspace.addEventListener('change',mountLayerManager);
mountLayerManager();

refreshClassifySource=setupClassification({
  readMasks:readClassificationMasks,showPreview:showClassificationPreview,showSurface:showCreatedSurface,palette:classPalette,
  getSelectedFile:()=>selected()?.sourceFile,
  openTab:()=>selectWorkspaceTab($('#classifyTab')),
  getSelectedExport:()=>{
    const layer=selected(),filter=getClassFilter(layer);
    if(!filter||!(layer.classificationJob||layer.sourceFile))return null;
    return {
      ...layer.classificationJob,
      source:layer.classificationJob?.source||layer.sourceFile,
      editOnly:!layer.classificationJob,
      layerId:layer.id,
      pointEdits:layer.pointEdits?.slice(),
      exportCodes:[...filter.counts.keys()].filter(code=>!filter.hidden.has(code)),
    };
  },
  focusPreview:layer=>{
    if(!state.layers.includes(layer))return false;
    showOnlyClassificationVersion(layer.classificationJob.source,layer);
    selectLayer(layer.id);
    fitLayer(layer);
    return true;
  },
});
