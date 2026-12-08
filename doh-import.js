/* ============================================================
   นำเข้าไฟล์ CSV จากระบบกรม (rmms.doh.go.th) → สร้างรายการ "ใบสั่งการรายวัน" ของระบบเดิม (choengnoen2-statistics.html)
   - ผู้ใช้เลือก Export_CSV (ผลงานรายกิจกรรม) ของเดือนเดียว → ระบบแตกเป็นใบสั่งการรายวัน บันทึกลง daily_work_orders
     พร้อมตัดคลังน้ำมัน/วัสดุให้ด้วยกลไกเดียวกับการบันทึกจากฟอร์ม (ใบเดียว = batch เดียว สำเร็จครบหรือไม่เปลี่ยนอะไรเลย)
   - ยกเว้นรหัส 21660 (8 ธ.ค. 2569): รวมเป็นใบรายเดือนใบเดียวต่อแผน ลงวันทำการแรกที่กรมลง ; เก็บว่าใครทำวันไหนใน staffDays (ดู dw-monthly.js)
   - กรมให้ยอดรวมทั้งช่วง: แบ่งเท่ากันทุกวันที่ปฏิบัติงาน (ปริมาณ/ค่าแรง), ค่าเช่าแบ่งเฉพาะวันทำการ, น้ำมันลงวันทำการแรก วัสดุลงวันแรก (รถ/เครื่องจักรไม่ลงวันหยุด) — ผู้ตรวจเทียบกระดาษแล้วแก้ในฟอร์มเดิม
   - ถ้ามีใบสั่งการ วัน+รหัสงาน+สายทาง เดียวกันที่คีย์เองอยู่แล้ว → แทนที่ใบเดิม (ลบพร้อมรายการตัดคลังของใบนั้น)
     ใบที่มาจากการนำเข้า (note มี [กรม:เดือน:แผน]) ไม่ถูกแทนที่/ไม่สร้างซ้ำ — นำเข้าไฟล์เดิมซ้ำได้ปลอดภัย
   - ต้องใช้ของหน้า: jobCodeReference, controlledRoutes, dailyWorkOrders, ledgerLocks, getStaffX, getVehiclesX, getMaterialsX,
     getLeaveHistoryX, crewLabelOf, findJob, fyOfDate, loadDailyWorkOrdersForFy, dwoToApi, buildSubsys3AddOps,
     buildSubsys3DeleteOps, applySubsys3BatchResult, apiBatch, editDailyEntry, renderAll, fmtDateShort, requireAdmin
   ============================================================ */
(function(){
  'use strict';
  const TH_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  const TOKEN_RE = /\[กรม:/;
  const S = { parsed:[], skipped:[], plan:null, importMk:'', mixed:false, busy:false, result:null, ec1w:true, mode:'import', cmp:[], sel:{}, cmpMsg:'', opt:{ mats:true, fuel:true } };

  const H = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = x => { const v = parseFloat(String(x==null?'':x).replace(/,/g,'')); return isNaN(v)?0:v; };
  const r2 = x => Math.round((x+Number.EPSILON)*100)/100;
  const digits = s => String(s||'').replace(/\D/g,'');
  /* ชื่อวัสดุเทียบกันได้แม้เขียนต่างกัน: ตัดช่องว่าง/เครื่องหมายนิ้ว/คำว่า ขนาด-นิ้ว, x=×, แก้ตัวอักษรไทยที่พิมพ์สลับลำดับ (น้ำ) */
  const normText = s => String(s||'').toLowerCase()
    .replace(/ขนาด|นิ้ว/g,'')
    .replace(/ํา/g,'ำ').replace(/[่-๋]/g,'')   /* ตัดไม้เอก-จัตวาทิ้ง (ต้องทำหลังตัดคำว่า นิ้ว): ออโต้ลูป = ออโตลูป, น้ำ/นำ้ เท่ากัน */
    .replace(/["'“”‘’″′]/g,'').replace(/[×✕]/g,'x').replace(/\s+/g,'');
  const ALIAS_KEY = 'dohMatAlias';
  const aliasLoad = () => { try{ return JSON.parse(localStorage.getItem(ALIAS_KEY)||'{}')||{}; }catch(e){ return {}; } };
  const aliasSave = o => { try{ localStorage.setItem(ALIAS_KEY, JSON.stringify(o)); }catch(e){} };
  const mkLabel = mk => { const p = String(mk).split('-').map(Number); return TH_MONTHS[p[1]-1]+' '+(p[0]+543); };
  const mkShort = mk => { const p = String(mk).split('-').map(Number); return ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'][p[1]-1]+String(p[0]+543).slice(-2); };
  const iso = d => { const p = String(d||'').trim().split('-'); return p.length===3 ? (+p[2]-543)+'-'+p[1].padStart(2,'0')+'-'+p[0].padStart(2,'0') : ''; };
  const dateTh = d => (typeof fmtDateShort==='function') ? fmtDateShort(d) : d;
  const normPerson = s => String(s||'').replace(/^\s*(นางสาว|น\.ส\.|นาง|นาย|ว่าที่ร้อยตรี|ด\.ช\.|ด\.ญ\.)\s*/,'').replace(/\s+/g,'');
  const normKm = k => { k = String(k||'').trim(); return k.charAt(0)==='+' ? '0'+k : k; };
  const vehicleReg = label => { const m = String(label||'').match(/\(([^)]+)\)/); return m ? m[1] : ''; };

  /* ---------- อ่าน CSV ---------- */
  function parseCsv(text){
    if(text.charCodeAt(0)===0xFEFF) text = text.slice(1);
    const rows=[]; let row=[], cell='', q=false;
    for(let i=0;i<text.length;i++){
      const c = text[i];
      if(q){ if(c==='"'){ if(text[i+1]==='"'){ cell+='"'; i++; } else q=false; } else cell+=c; }
      else if(c==='"') q=true;
      else if(c===','){ row.push(cell); cell=''; }
      else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; }
      else cell+=c;
    }
    if(cell!==''||row.length){ row.push(cell); rows.push(row); }
    return rows;
  }
  function parseActivity(rows, fname){
    if(!rows.length || String(rows[0][0]||'').trim()!=='รหัสหน่วยงาน') return null;
    const a = { file:fname, plan:'', qty:0, jobCode:'', jobName:'', route:'', control:'', kmStart:'', kmEnd:'', dates:[], labor:[], laborHrs:[], extra:0, machines:[], mats:[], sum:{} };
    let mode='';
    for(const r of rows){
      const k = String(r[0]||'').trim();
      if(r[2]==='บาท' && k){ a.sum[k] = num(r[1]); continue; }
      if(k==='แผนปฏิบัติการ'){ a.plan = String(r[1]||'').trim(); a.qty = num(r[3]); }
      else if(k==='รหัสงาน'){ a.jobCode = String(r[1]||'').trim(); a.jobName = r[2]||''; }
      else if(k==='หมายเลขสายทาง'){ a.route = String(r[1]||'').trim(); a.control = String(r[3]||'').trim(); }
      else if(k==='กม.เริ่มต้น'){ a.kmStart = normKm(r[1]); a.kmEnd = normKm(r[3]); }
      else if(k==='วันที่ปฏิบัติงาน') a.dates = String(r[1]||'').split(',').map(s=>s.trim()).filter(Boolean);
      else if(k==='แรงงาน') mode='lab';
      else if(k==='รายการวัสดุ') mode='mat';
      else if(k==='หมายเลขเครื่องจักร') mode='mach';
      else if(k==='ค่าใช้สอย') mode='';
      else if(mode==='lab' && k && k!=='รวม'){ a.labor.push(k); a.laborHrs.push(num(r[2])); a.extra += num(r[4]) + num(r[5]) + num(r[6]); }   /* ชั่วโมงล่วงเวลา/ค่าตอบแทน/เบี้ยเลี้ยงรายคน */
      else if(mode==='mat' && k) a.mats.push({ name:k, unit:String(r[2]||'').trim(), price:num(r[3]), qty:num(r[4]) });
      else if(mode==='mach' && /^[\d-]{6,}$/.test(k)) a.machines.push({ no:k, hours:num(r[2]), liters:num(r[5]) });
      else if(!k && mode && (r[3]==='รวม' || r[1]==='รวม')) mode='';
    }
    return a;
  }
  async function readFile(f){
    const buf = await f.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if(t.indexOf('รหัส')<0){ try{ t = new TextDecoder('windows-874').decode(buf); }catch(e){} }
    return t;
  }

  /* ---------- จับคู่กับข้อมูลในระบบ ---------- */
  function findRouteDoh(routeNo, control){
    const list = (typeof controlledRoutes!=='undefined') ? controlledRoutes : [];
    return list.find(r=>String(r.routeNo)===routeNo && String(r.controlNo||'')===control) || list.find(r=>String(r.routeNo)===routeNo) || null;
  }
  function matchStaff(name){
    const n = normPerson(name);
    const hit = getStaffX().find(s=>normPerson(s.name)===n);
    return hit ? hit.name : null;
  }
  function matchVehicle(no){
    const d = digits(no);
    return getVehiclesX().find(v=>digits(vehicleReg(v.label))===d || (v.regNumber && digits(v.regNumber)===d)) || null;
  }
  function matchMaterial(name){
    const list = getMaterialsX(); const n = normText(name);
    const code = aliasLoad()[n];                       /* ผู้ใช้เคยเลือกจับคู่เองไว้ */
    if(code){ const a = list.find(m=>m.code===code); if(a) return { m:a, approx:false }; }
    let hit = list.find(m=>normText(m.name)===n);
    if(hit) return { m:hit, approx:false };
    if(n.length>=4){ hit = list.find(m=>{ const k = normText(m.name); return k.length>=4 && (k.indexOf(n)>=0 || n.indexOf(k)>=0); }); if(hit) return { m:hit, approx:true }; }
    /* ชื่อกรมสั้นกว่า/คนละลำดับ: ทุกคำในชื่อกรมต้องอยู่ในชื่อทะเบียน และต้องเจอรายการเดียวเท่านั้น (ถ้าซ้ำหลายรายการ ไม่เดา) */
    const toks = String(name||'').split(/[\s()（）,]+/).map(normText).filter(t=>t.length>=2);
    if(toks.length>=2){
      const c = list.filter(m=>{ const k = normText(m.name); return toks.every(t=>k.indexOf(t)>=0); });
      if(c.length===1) return { m:c[0], approx:true };
    }
    return null;
  }
  /* วัสดุในไฟล์กรมที่ยังไม่มีในทะเบียนพัสดุ (ไม่ซ้ำชื่อ) */
  function missingMats(){
    if(!S.opt.mats) return [];
    const seen = {}, out = [];
    S.parsed.forEach(a=>a.mats.forEach(m=>{ const k = normText(m.name); if(!k || seen[k] || matchMaterial(m.name)) return; seen[k] = 1; out.push({ name:String(m.name).trim(), unit:m.unit, price:m.price }); }));
    return out;
  }
  /* ป้ายชื่อวัสดุในทะเบียนสำหรับช่องค้นหา (ชื่อซ้ำ → ต่อท้ายรหัสให้เลือกได้ไม่สับสน) */
  function matLabels(){
    const arr = getMaterialsX().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'th')).map(m=>({ m, label:String(m.name)+(m.unit?' ('+m.unit+')':'') }));
    const cnt = {}; arr.forEach(o=>{ cnt[o.label] = (cnt[o.label]||0)+1; });
    arr.forEach(o=>{ if(cnt[o.label]>1) o.label += ' ['+o.m.code+']'; });
    return arr;
  }
  function missNote(){
    const ms = missingMats(); if(!ms.length) return '';
    const rows = ms.map((m,i)=>'<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px"><span style="flex:1 1 100%">• <b>'+H(m.name)+'</b>'+(m.unit?' ('+H(m.unit)+')':'')+' ตรงกับรายการที่มีอยู่:</span>'
      + '<input id="dohPick'+i+'" class="dohi-pick-in" autocomplete="off" placeholder="พิมพ์ชื่อวัสดุเพื่อค้นหาในทะเบียน…" oninput="DohImp.pickInput('+i+')" onfocus="DohImp.pickInput('+i+')" onkeydown="DohImp.pickKey(event,'+i+')" onblur="setTimeout(DohImp.pickClose,180)">'
      + '<button class="btn btn-sm" onclick="DohImp.pickExisting('+i+')">ใช้รายการนี้</button></div>').join('');
    return '<div class="dohi-note warn"><b>วัสดุที่ระบบยังจับคู่กับทะเบียนพัสดุไม่ได้ ('+ms.length+')</b>'
      + '<div style="font-size:.85em;margin-top:4px">ถ้ามีในทะเบียนอยู่แล้ว ให้เลือก "ใช้รายการนี้" (ระบบจำการจับคู่ไว้ ครั้งหน้าไม่ถามอีก) — กดเพิ่มใหม่ต่อเมื่อไม่มีในทะเบียนจริง ๆ</div>'
      + rows
      + '<div style="margin-top:10px"><button class="btn btn-primary btn-sm" data-ic="plus" onclick="DohImp.addMissing()">ไม่มีในทะเบียนจริง — เพิ่มรายการใหม่ แล้วตัดคลังให้เลย</button></div></div>';
  }
  /* หลังจับคู่/เพิ่มวัสดุ: สร้างแผนใหม่ แล้วเตรียมตัดคลังต่อ */
  async function afterMatsChanged(pre){
    await rebuild();
    const parts = [];
    S.cmp.forEach((c,i)=>c.actions.forEach(a=>{ if(a.type==='parts') parts.push(i+':parts'); }));
    S.sel = {}; parts.forEach(k=>{ S.sel[k] = true; });
    S.result = null; S.mode = 'compare';
    if(parts.length){ await runCompare(true); S.cmpMsg = pre+' · '+S.cmpMsg; }
    else { S.mode = S.cmp.some(c=>c.exN>0) ? 'compare' : 'import'; S.cmpMsg = pre+(S.mode==='import'?' — กดนำเข้าได้เลย ระบบจะตัดคลังตามใบ':''); }
    render();
  }
  /* ช่องค้นหาวัสดุแบบเดียวกับหน้าแก้ไขใบเบิก: พิมพ์กรอง → รายการลอยใต้ช่อง (ขาว ไฮไลต์ส้ม) → คลิกแล้วกด "ใช้รายการนี้" */
  const PK = { i:-1, hi:0, res:[] };
  function pickBox(){
    let b = document.getElementById('dohi-pick-list');
    if(!b){ b = document.createElement('div'); b.id = 'dohi-pick-list'; b.className = 'dohi-combo-list'; b.style.display = 'none'; document.body.appendChild(b); }
    return b;
  }
  function pickPlace(){
    const b = pickBox(), inp = document.getElementById('dohPick'+PK.i); if(!inp || b.style.display==='none') return;
    const r = inp.getBoundingClientRect(), vh = window.innerHeight, gap = 6;
    const below = vh - r.bottom - gap - 8, above = r.top - gap - 8, up = below < 200 && above > below;
    b.style.left = r.left+'px'; b.style.width = r.width+'px'; b.style.maxHeight = Math.max(120, Math.min(320, up?above:below))+'px';
    if(up){ b.style.top = 'auto'; b.style.bottom = (vh - r.top + gap)+'px'; } else { b.style.bottom = 'auto'; b.style.top = (r.bottom + gap)+'px'; }
  }
  function pickRender(){
    const b = pickBox();
    b.innerHTML = PK.res.length ? PK.res.map((o,k)=>'<div class="dohi-opt'+(k===PK.hi?' hi':'')+'" onmousedown="DohImp.pickChoose('+k+')">'+H(o.label)+'</div>').join('')
      : '<div class="dohi-opt" style="cursor:default;color:#8a94a0">ไม่พบในทะเบียน</div>';
    b.style.display = 'block'; pickPlace();
  }
  function pickClose(){ const b = document.getElementById('dohi-pick-list'); if(b) b.style.display = 'none'; }
  function pickInput(i){
    const inp = document.getElementById('dohPick'+i); if(!inp) return;
    PK.i = i; PK.hi = 0; const q = normText(inp.value);
    if(!q){ pickClose(); return; }
    PK.res = matLabels().filter(o=>normText(o.label).indexOf(q)>=0).slice(0,60);
    pickRender();
  }
  function pickChoose(k){
    const o = PK.res[k], inp = document.getElementById('dohPick'+PK.i); if(!o || !inp) return;
    inp.value = o.label; pickClose();
  }
  function pickKey(e, i){
    const b = document.getElementById('dohi-pick-list'), open = b && b.style.display!=='none';
    if(e.key==='ArrowDown' && open){ PK.hi = Math.min(PK.res.length-1, PK.hi+1); pickRender(); e.preventDefault(); }
    else if(e.key==='ArrowUp' && open){ PK.hi = Math.max(0, PK.hi-1); pickRender(); e.preventDefault(); }
    else if(e.key==='Enter'){ if(open && PK.res[PK.hi]) pickChoose(PK.hi); else pickExisting(i); e.preventDefault(); }
    else if(e.key==='Escape'){ pickClose(); }
  }
  window.addEventListener('resize', pickPlace);
  document.addEventListener('scroll', pickPlace, true);
  async function pickExisting(i){
    if(S.busy) return;
    const ms = missingMats(), m = ms[i]; if(!m) return;
    const inp = document.getElementById('dohPick'+i); const v = inp ? inp.value.trim() : '';
    const hit = matLabels().find(o=>o.label===v);
    if(!hit){ alert(v ? 'ไม่พบชื่อนี้ในทะเบียน — พิมพ์ค้นหาแล้วเลือกจากรายการที่ขึ้นมา' : 'กรุณาพิมพ์ค้นหาและเลือกรายการในทะเบียนก่อน'); return; }
    const mat = hit.m, code = mat.code;
    const al = aliasLoad(); al[normText(m.name)] = code; aliasSave(al);
    await afterMatsChanged('จับคู่ "'+m.name+'" กับ "'+mat.name+'" แล้ว');
  }
  async function addMissing(){
    if(S.busy) return;
    const ms = missingMats(); if(!ms.length) return;
    if(!(window.FBL && FBL.canWriteTable && FBL.canWriteTable('materials'))){ alert('บัญชีนี้ไม่มีสิทธิ์เพิ่มรายการในทะเบียนพัสดุ'); return; }
    if(!confirm('จะเพิ่มวัสดุเหล่านี้เข้าทะเบียนพัสดุ (ประเภท "ในบัญชี" ยอดยกมา 0 ใช้หน่วยและราคาตามไฟล์กรม) แล้วตัดคลังให้ใบที่เกี่ยวข้อง:\n\n'+ms.map(m=>'• '+m.name+' ('+(m.unit||'หน่วย')+')').join('\n')+'\n\nต้องการดำเนินการต่อหรือไม่?')) return;
    const r = await addMatsToRegister(ms);
    await afterMatsChanged('เพิ่มวัสดุเข้าทะเบียน '+r.added+' รายการ'+(r.failed.length?' (ไม่สำเร็จ '+r.failed.length+': '+r.failed.join(' ; ')+')':''));
  }
  /* เพิ่มวัสดุใหม่เข้าทะเบียนพัสดุ (ในบัญชี ยอดยกมา 0) — ใช้ทั้งปุ่มเพิ่มเอง และเพิ่มอัตโนมัติตอนเลือกไฟล์ */
  async function addMatsToRegister(ms){
    S.busy = true;
    const used = new Set(); getMaterialsX().forEach(x=>{ const t = String(x.code||'').match(/^M(\d+)$/); if(t) used.add(parseInt(t[1],10)); });
    let added = 0; const failed = [];
    for(const m of ms){
      let n = 1; while(used.has(n)) n++; used.add(n);
      const rec = { code:'M'+String(n).padStart(2,'0'), name:m.name, unit:m.unit||'หน่วย', accountType:'ในบัญชี', stock:0, reorder:0, unitPrice:(m.price>0?m.price:undefined) };
      try{
        await apiPost('add', 'materials', { code:rec.code, itemName:rec.name, category:rec.accountType, unit:rec.unit, openingStock:0, reorderPoint:0, unitPrice:rec.unitPrice, status:'ใช้งาน' });
        getMaterialsX().push(rec); added++;
      }catch(e){ failed.push(m.name+' — '+(e&&e.message?e.message:e)); }
    }
    S.busy = false;
    return { added, failed };
  }
  /* เอาเฉพาะข้อความเตือนเรื่องวัสดุไม่พบออกจากหมายเหตุ เก็บเตือนเรื่องอื่นไว้ */
  function stripMatFlag(note){
    const FL = '⚠ต้องตรวจ:'; note = String(note||''); const at = note.indexOf(FL); if(at<0) return note;
    const keep = note.slice(at+FL.length).split(' ; ').map(s=>s.trim()).filter(s=>s && s.indexOf('ไม่พบวัสดุในทะเบียน')!==0);
    return (note.slice(0,at).replace(/\s+$/,'') + (keep.length ? ' '+FL+' '+keep.join(' ; ') : '')).slice(0,700);
  }
  function splitEven(total, n){
    const base = r2(total/n), arr = new Array(n).fill(base);
    arr[n-1] = r2(total - base*(n-1));
    return arr;
  }

  /* ---------- 21660 = ใบรายเดือน ---------- */
  const MONTHLY_CODE = '21660';
  /* รวมไฟล์ 21660 ของเดือน/แผน/สายเดียวกันเป็นกิจกรรมเดียว ; รหัสอื่นคงเดิม
     ไฟล์วันเดียว = คนในไฟล์ทำวันนั้น ; ไฟล์หลายวันที่ชั่วโมงไม่ครบทุกวัน (วันละ 7 ชม.) ระบบกำหนดวันให้ และติดธงให้ตรวจ */
  function activities(){
    const out = [], groups = {};
    const leaves = getLeaveHistoryX();
    S.parsed.forEach(a=>{
      const dates = Array.from(new Set(a.dates.map(iso).filter(Boolean))).sort();
      if(a.jobCode!==MONTHLY_CODE || !dates.length){ out.push(a); return; }
      const mk = dates[0].slice(0,7), key = [mk, a.plan, a.route, a.control].join('|');
      let g = groups[key];
      if(!g){
        g = groups[key] = Object.assign({}, a, { monthly:true, qty:0, extra:0, dates:[], labor:[], laborHrs:[], machines:[], mats:[], sum:{}, personDays:{}, guessed:[] });
        out.push(g);
      }
      g.qty = r2(g.qty + a.qty); g.extra = r2(g.extra + a.extra);
      a.dates.forEach(d=>{ if(iso(d).slice(0,7)===mk && g.dates.indexOf(d)<0) g.dates.push(d); });
      Object.keys(a.sum).forEach(k=>{ g.sum[k] = r2((g.sum[k]||0) + a.sum[k]); });
      a.machines.forEach(m=>{ const t = g.machines.find(x=>x.no===m.no); if(t){ t.hours = r2(t.hours+m.hours); t.liters = r2(t.liters+m.liters); } else g.machines.push(Object.assign({}, m)); });
      a.mats.forEach(m=>{ const t = g.mats.find(x=>x.name===m.name && x.unit===m.unit); if(t) t.qty = r2(t.qty+m.qty); else g.mats.push(Object.assign({}, m)); });
      const inMonth = dates.filter(d=>d.slice(0,7)===mk);
      a.labor.forEach((name, k)=>{
        let j = g.labor.findIndex(x=>normPerson(x)===normPerson(name));
        if(j<0){ j = g.labor.push(name)-1; g.laborHrs.push(0); }
        g.laborHrs[j] += a.laborHrs[k]||0;
        const n = Math.round((a.laborHrs[k]||0)/7);
        let mine = inMonth;
        if(inMonth.length>1 && n>0 && n<inMonth.length){
          const who = matchStaff(name) || name;
          const rank = d => (leaves.some(l=>l.name===who && l.from<=d && d<=l.to) ? 2 : 0) + (dwIsOffDay(d) ? 1 : 0);
          mine = inMonth.slice().sort((x,y)=>rank(x)-rank(y) || x.localeCompare(y)).slice(0, n);
          if(g.guessed.indexOf(who)<0) g.guessed.push(who);
        }
        const set = g.personDays[g.labor[j]] = g.personDays[g.labor[j]] || [];
        mine.forEach(d=>{ const day = +d.slice(8,10); if(set.indexOf(day)<0) set.push(day); });
        set.sort((x,y)=>x-y);
      });
    });
    return out;
  }

  /* ---------- แตกเป็นใบสั่งการรายวัน (ยังไม่บันทึก) ---------- */
  async function buildPlan(){
    const out = { items:[], skipNoDate:[], skipNoJob:[], skipLocked:[], skipMonthly:[], skipDone:0, plans:S.parsed.length };
    const leaves = getLeaveHistoryX();
    const fys = Array.from(new Set(S.parsed.flatMap(a=>a.dates.map(iso).filter(Boolean).map(d=>fyOfDate(d))).concat([fyOfDate(S.importMk+'-01')])));
    await loadDailyWorkOrdersForFy(fys);
    activities().forEach(a=>{
      let dates = Array.from(new Set(a.dates.map(iso).filter(Boolean))).sort();
      const label = 'แผน '+a.plan+' '+a.jobName+' (สาย '+a.route+')';
      if(!dates.length){ out.skipNoDate.push(label); return; }
      const job = findJob(a.jobCode);
      if(!job){ out.skipNoJob.push(a.jobCode+' '+a.jobName); return; }
      const route = findRouteDoh(a.route, a.control);
      const routeValue = route ? route.routeNo : '__other__';
      const kmText = a.kmStart ? (a.kmEnd ? 'กม.'+a.kmStart+' - '+a.kmEnd : 'กม.'+a.kmStart) : '';
      const loc = ((route ? 'ทล.'+route.routeNo+' ('+route.section+') ' : '') + kmText).trim();
      const allDates = dates;
      if(a.monthly){
        const mk = dates[0].slice(0,7), token = '[กรม:'+mk+':'+a.plan+']';
        const had = dailyWorkOrders.filter(d=>String(d.date).slice(0,7)===mk && String(d.note||'').indexOf(token)>=0);
        if(had.length){
          const covered = new Set(had.reduce((s,d)=>s.concat(dwCoveredDates(d)), []));
          if(allDates.every(d=>covered.has(d))) out.skipDone++;
          else out.skipMonthly.push(label+' · มีใบของเดือนนี้อยู่แล้วแต่ยังไม่ครบวัน — ลบใบเดิมแล้วนำเข้าไฟล์ทั้งเดือนใหม่');
          return;
        }
        dates = [dates.find(d=>!dwIsOffDay(d)) || dates[0]];   /* ใบเดียว ยอดทั้งเดือน */
      }
      const days = dates.length;
      const staffNames = a.labor.map(n=>matchStaff(n) || n);
      const staffUnmatched = a.labor.filter(n=>!matchStaff(n));
      // เครื่องจักร / วัสดุ ที่จับคู่ได้
      const missVeh = [], missMat = [], approx = [];
      const vehBase = a.machines.map(m=>{ const v = matchVehicle(m.no); if(!v){ missVeh.push(m.no); return null; } return { v, liters:m.liters }; }).filter(Boolean);
      const partsAll = [];
      (S.opt.mats ? a.mats : []).forEach(m=>{
        const hit = matchMaterial(m.name);
        if(!hit){ missMat.push(m.name); return; }
        if(hit.approx) approx.push(m.name+' ≈ '+hit.m.name);
        const ex = partsAll.find(p=>p.code===hit.m.code);
        if(ex) ex.qty = r2(ex.qty + m.qty); else partsAll.push({ code:hit.m.code, qty:m.qty });
      });
      const qtyArr = splitEven(a.qty, days), laborArr = splitEven(a.sum['ค่าแรงงาน']||0, days);
      /* รถ/เครื่องจักร ค่าเช่า น้ำมัน ลงเฉพาะวันทำการ (8 ธ.ค. 2569) — วันหยุดมีแต่คนและค่าแรง
         น้ำมันไม่แบ่งเท่ากันทุกวัน (จะเป็นตัวเลขเฉลี่ยที่ไม่ตรงการเบิกจริง) ทุกชนิดน้ำมัน — ไฟล์กรมไม่มีวันเบิกจริง จึงลงยอดเต็มวันทำการแรกของแผนวันเดียว
         แล้วให้ผู้ตรวจย้าย/แก้เป็นวันที่เบิกจริงที่หน้า พ.1-03 */
      const vehDays = dates.map((d,i)=>dwIsOffDay(d) ? -1 : i).filter(i=>i>=0);
      const onVehDays = shares => { const arr = new Array(days).fill(0); vehDays.forEach((di,k)=>{ arr[di] = shares[k]; }); return arr; };
      const splitVeh = total => onVehDays(vehDays.length ? splitEven(total, vehDays.length) : []);
      const firstDayOnly = total => onVehDays([r2(total)].concat(new Array(Math.max(vehDays.length-1, 0)).fill(0)));
      const rentArr = splitVeh(a.sum['ค่าเช่าเครื่องจักร']||0), fuelArr = firstDayOnly(a.sum['ค่าน้ำมันเชื้อเพลิง']||0);
      const litersArr = vehBase.map(x=> S.opt.fuel ? firstDayOnly(x.liters) : new Array(days).fill(0));
      const vehDropped = !vehDays.length && (a.machines.length || a.sum['ค่าเช่าเครื่องจักร']>0 || a.sum['ค่าน้ำมันเชื้อเพลิง']>0);
      dates.forEach((date, i)=>{
        const mk = date.slice(0,7);
        const token = '[กรม:'+mk+':'+a.plan+']';
        if((typeof ledgerLocks!=='undefined' && ledgerLocks[mk]) || (typeof dwDayLocked==='function' && dwDayLocked(date))){ out.skipLocked.push(dateTh(date)+' · '+label); return; }
        if(dailyWorkOrders.some(d=>d.date===date && String(d.note||'').indexOf(token)>=0)){ out.skipDone++; return; }
        const issues = [];
        const vehHere = vehDays.indexOf(i)>=0 ? vehBase : [];
        if(vehDropped && i===0) issues.push({ t:'attn', s:'กรมลงรถ/เครื่องจักรในแผนที่มีแต่วันหยุด ไม่ได้นำเข้ารถ ค่าเช่า น้ำมัน', msg:'แผนนี้ไม่มีวันทำการ จึงไม่ได้นำเข้ารถ/เครื่องจักร ค่าเช่า และน้ำมัน (ตรวจวันที่กับระบบกรม)' });
        /* s =ข้อความสั้นที่เก็บลงหมายเหตุของใบ (ใช้แสดงในหน้าต่าง "ตรวจสอบ" ภายหลัง) */
        if(missVeh.length) issues.push({ t:'attn', s:'ไม่พบเครื่องจักรในทะเบียน(ไม่ตัดน้ำมัน) '+missVeh.join(','), msg:'ไม่พบเครื่องจักรในทะเบียน (ไม่ได้ตัดน้ำมัน): '+missVeh.join(', ') });
        if(missMat.length && i===0) issues.push({ t:'attn', s:'ไม่พบวัสดุในทะเบียน(ไม่ตัดคลัง) '+missMat.join(','), msg:'ไม่พบวัสดุในทะเบียนพัสดุ (ไม่ได้ตัดคลัง): '+missMat.join(', ') });
        /* ไฟล์กรมบอกแค่ชั่วโมงรวมต่อคน (วันละ 7 ชม.) ไม่บอกว่าทำวันไหน → ถือว่าชนวันลาก็ต่อเมื่อวันทำงานของคนนั้นมากกว่าวันที่ไม่ได้ลาในแผนนี้ */
        const onLeave = a.monthly ? [] : staffNames.filter((n,k)=>{
          const lvOn = d=>leaves.some(l=>l.name===n && l.from<=d && d<=l.to);
          if(!lvOn(date)) return false;
          const workDays = Math.round((a.laborHrs[k]||0)/7);
          return workDays > dates.filter(d=>!lvOn(d)).length;
        }).filter(n=>dwLeaveBlockers(a.jobCode, [n], date).length);   // รหัส 21660 ลาได้ค่าจ้างลงชื่อได้
        if(a.monthly && a.guessed.length) issues.push({ t:'attn', s:'กรมให้ชั่วโมงรวมหลายวัน ระบบกำหนดวันให้ ตรวจกับบัญชีแรงงาน '+a.guessed.join(','), msg:'ไฟล์กรมให้ชั่วโมงรวมหลายวัน ระบบกำหนดวันทำงานให้ ควรตรวจกับบัญชีแรงงาน: '+a.guessed.join(', ') });
        if(onLeave.length) issues.push({ t:'attn', s:'มีบันทึกลาวันนี้แต่กรมลงว่าทำงาน '+onLeave.join(','), msg:'มีบันทึกการลาในวันนี้ แต่กรมลงว่าทำงาน: '+onLeave.join(', ') });
        if(i===0 && (a.extra>0 || (a.sum['ค่าตอบแทน']||0)>0 || (a.sum['ค่าใช้สอย']||0)>0)) issues.push({ t:'attn', s:'กรมมีค่าตอบแทน/ค่าใช้สอย/ล่วงเวลา ไม่ได้นำเข้า ให้ตรวจกับระบบกรม', msg:'กรมมีค่าตอบแทน '+(a.sum['ค่าตอบแทน']||0)+' / ค่าใช้สอย '+(a.sum['ค่าใช้สอย']||0)+' / ล่วงเวลา-เบี้ยเลี้ยงรายคน — ใบสั่งการไม่มีช่องเหล่านี้ จึงไม่ได้นำเข้า (ตรวจกับแผนนี้ในระบบกรม)' });
        if(approx.length && i===0) issues.push({ t:'info', msg:'จับคู่วัสดุโดยประมาณ: '+approx.join(' · ') });
        if(staffUnmatched.length) issues.push({ t:'info', msg:'ชื่อแรงงานที่ไม่พบในทะเบียนบุคลากร: '+staffUnmatched.join(', ') });
        if(!route) issues.push({ t:'info', msg:'สาย '+a.route+' ตอน '+a.control+' ไม่อยู่ในทางหลวงควบคุม (บันทึกเป็น "อื่นๆ")' });
        const attnTxt = issues.filter(x=>x.t==='attn').length ? ' ⚠ต้องตรวจ: '+issues.filter(x=>x.t==='attn').map(x=>x.s).join(' ; ') : '';
        const rec = {
          no:0, __backendId:null, date, code:a.jobCode, kmStart:a.kmStart, kmEnd:a.kmEnd, route:routeValue, loc,
          staff:staffNames.slice(), staffLabel:staffNames.map(n=>{ const c = crewLabelOf(n); return c?n+' ('+c+')':n; }).join(', '),
          vehicles:vehHere.map((x,j)=>({ label:x.v.label, liters:litersArr[j][i], fuelType:x.v.fuelType||'' })),
          vehicle:vehHere.map(x=>x.v.label).join(', '),
          parts: i===0 ? partsAll.map(p=>({ code:p.code, qty:p.qty })) : [],
          qty:qtyArr[i], qtyPending:false, unit:job.unit||'',
          material: i===0 ? (a.sum['ค่าวัสดุ']||0) : 0, labor:laborArr[i], rent:rentArr[i], fuel:fuelArr[i],
          note:('นำเข้าจากกรม '+mkLabel(mk)+' แผน '+a.plan+(a.monthly ? ' (ใบรายเดือน) ' : ' (วันที่ '+(i+1)+'/'+days+') ')+token+attnTxt).slice(0,700)
        };
        if(a.monthly){ rec.staffDays = {}; a.labor.forEach((n,k)=>{ rec.staffDays[staffNames[k]] = a.personDays[n].slice(); }); }
        out.items.push({ rec, issues, label, planNo:a.plan });
      });
    });
    // จำนวนใบเดิมที่จะถูกแทนที่ (ใบที่คีย์เอง วัน/รหัสงาน/สายทางเดียวกัน ไม่รวมใบที่มาจากการนำเข้า)
    const seen = new Set();
    out.items.forEach(it=>{
      dailyWorkOrders.filter(d=>d.date===it.rec.date && d.code===it.rec.code && String(d.route||'')===String(it.rec.route||'') && !TOKEN_RE.test(String(d.note||''))).forEach(d=>seen.add(d.__backendId));
    });
    out.replaceCount = seen.size;
    return out;
  }

  /* ---------- หน้าต่าง ---------- */
  function ensureCss(){
    if(document.getElementById('doh-imp-css')) return;
    const st = document.createElement('style'); st.id = 'doh-imp-css';
    st.textContent = `
      .dohi-box{width:96%;padding:0;}
      .dohi-head{background:var(--modal-head-bg,radial-gradient(1100px 420px at 15% -30%,#1c4b73 0%,#0a2540 70%,#071b30 100%));border-bottom:none;padding:18px 20px;border-radius:0;display:flex;align-items:center;gap:12px;}
      .dohi-head h3{color:#fff;font-family:'Kanit',sans-serif;font-size:15.5px;margin:0;}
      .dohi-head-icon{width:38px;height:38px;border-radius:10px;background:rgba(255,255,255,.14);display:flex;align-items:center;justify-content:center;flex-shrink:0;}
      .dohi-head-icon svg{width:19px;height:19px;}
      .dohi-sub{color:#a9bbcc;font-size:11.5px;margin-top:2px;}
      .dohi-head .modal-close{color:#a9bbcc;margin-left:auto;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:none;border:none;cursor:pointer;}
      .dohi-head .modal-close:hover{background:rgba(255,255,255,.14);color:#fff;}
      .dohi-box .modal-body{padding:20px 22px 8px;}
      .dohi-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end;padding:14px 22px;border-top:1px solid #e3e6ea;background:#fff;}
      .dohi-foot:empty{display:none;}
      .dohi-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:0 0 16px;}
      .dohi-steps>div{border:1px solid #dfe2dd;border-radius:12px;padding:12px 14px;background:#fff;}
      .dohi-steps i{display:inline-flex;width:22px;height:22px;border-radius:50%;background:linear-gradient(135deg,#f07a1f,#e0620f);color:#fff;font-style:normal;font-size:12px;font-weight:700;align-items:center;justify-content:center;margin-right:8px;}
      .dohi-steps b{font-family:'Kanit',sans-serif;font-size:14px;color:#0a2540;}
      .dohi-steps span{display:block;margin-top:6px;font-size:12.5px;line-height:1.55;color:#4d5a66;}
      .dohi-rules{margin:0 0 16px;padding:12px 16px 12px 32px;background:#f5f6f4;border-radius:12px;font-size:12.5px;line-height:1.7;color:#4d5a66;}
      .dohi-rules b{color:#182430;}
      .dohi-pick{border:2px dashed #dfe2dd;border-radius:14px;padding:22px;text-align:center;margin:0 0 12px;}
      .dohi-pick small{display:block;margin-top:8px;color:#8792a0;font-size:12px;}
      @media(max-width:700px){.dohi-steps{grid-template-columns:1fr;}}
      .dohi-pick-in{flex:1 1 220px;min-width:0;box-sizing:border-box;font-family:inherit;font-size:14px;padding:7px 10px;border:1px solid #d9dde3;border-radius:8px;background:#fff;color:#1d2733;}
      .dohi-combo-list{position:fixed;z-index:2147483000;border:1px solid #d9dde3;border-radius:10px;overflow-y:auto;overscroll-behavior:contain;background:#fff;box-shadow:0 8px 24px rgba(10,37,64,.14);}
      .dohi-opt{padding:8px 12px;cursor:pointer;border-bottom:1px solid #f1f2f5;font-size:14px;color:#1d2733;}
      .dohi-opt:hover,.dohi-opt.hi{background:#fff4ea;}
      .dohi-note{background:#f5f6f4;border:1px solid #dfe2dd;border-radius:10px;padding:10px 14px;font-size:13px;color:#4d5a66;line-height:1.65;margin:0 0 12px;}
      .dohi-note.warn{background:#fdf1d9;color:#7a5000;border-color:#f2d28c;}
      .dohi-note.bad{background:#fbeae7;color:#c1402f;border-color:#f0b9b0;}
      .dohi-note.ok{background:#e5f4ec;color:#1c8a53;border-color:#b6dfc8;}
      .dohi-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:0 0 14px;}
      .dohi-kpi div{background:#fff;border:1px solid #e3e6ea;border-radius:12px;padding:10px 14px 10px 16px;font-size:12.5px;color:#4d5a66;position:relative;overflow:hidden;box-shadow:0 1px 2px rgba(10,37,64,.04);}
      .dohi-kpi div::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:#c9d0d8;}
      .dohi-kpi div:has(b[style*="1c8a53"])::before{background:#1c8a53;}
      .dohi-kpi div:has(b[style*="c1402f"])::before{background:#c1402f;}
      .dohi-kpi b{display:block;font-family:'Kanit',sans-serif;font-size:24px;line-height:1.2;color:#182430;}
      .dohi-seg{display:inline-flex;gap:4px;padding:4px;margin:0 0 14px;background:#eef0ed;border-radius:12px;max-width:100%;flex-wrap:wrap;}
      .dohi-seg button{border:none;background:transparent;padding:8px 16px;border-radius:9px;font-family:inherit;font-size:13.5px;font-weight:600;color:#4d5a66;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s;}
      .dohi-seg button:hover{background:rgba(255,255,255,.7);}
      .dohi-seg button.on{background:#fff;color:#c9560b;box-shadow:0 1px 4px rgba(10,37,64,.16);}
      .dohi-tool{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 14px;margin:0 0 14px;background:#fafaf8;border:1px solid #e3e6ea;border-radius:14px;}
      .dohi-tool .dohi-mon{display:flex;align-items:center;gap:8px;margin-left:auto;font-size:13px;color:#4d5a66;}
      .dohi-tool .dohi-mon select{min-width:150px;}
      .dohi-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 12px;}
      .dohi-bar select{font-family:inherit;font-size:14px;padding:6px 10px;border:1px solid #dfe2dd;border-radius:8px;background:#fff;}
      .dohi-table{width:100%;border-collapse:collapse;font-size:13px;}
      .dohi-table th,.dohi-table td{padding:6px 8px;border-bottom:1px solid #dfe2dd;text-align:left;vertical-align:top;}
      .dohi-table th{color:#4d5a66;font-size:12.5px;background:#f5f6f4;}
      .dohi-list{margin:4px 0 0;padding-left:18px;}
      .dohi-sec{background:#fff;border:1px solid #e3e6ea;border-radius:14px;margin:0 0 14px;overflow:hidden;box-shadow:0 1px 2px rgba(10,37,64,.04);}
      .dohi-sec-h{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #eef0f2;}
      .dohi-sec-h i{display:inline-flex;width:24px;height:24px;border-radius:50%;background:#c1402f;color:#fff;font-style:normal;font-size:12.5px;font-weight:700;align-items:center;justify-content:center;flex-shrink:0;}
      .dohi-sec.low .dohi-sec-h i{background:#8792a0;}
      .dohi-sec-h b{font-family:'Kanit',sans-serif;font-size:14.5px;color:#182430;}
      .dohi-sec-h .n{margin-left:auto;background:#fbeae7;color:#c1402f;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;white-space:nowrap;}
      .dohi-sec.low .dohi-sec-h .n{background:#eef0ed;color:#4d5a66;}
      .dohi-sec-h .cp{width:36px;height:36px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid #dfe2dd;background:#fff;color:#4d5a66;border-radius:10px;cursor:pointer;flex:none;transition:.15s;}
      .dohi-sec-h .cp svg{width:18px;height:18px;}
      .dohi-sec-h .cp:hover{border-color:#f07a1f;color:#e0620f;background:#fff7f0;}
      .dohi-sec-h .cp:disabled{opacity:.6;cursor:progress;}
      .dohi-sec-h .cp.ok{border-color:#1c8a53;color:#1c8a53;background:#e5f4ec;}
      .dohi-how{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:0;padding:9px 16px;background:#fafaf8;border-bottom:1px solid #eef0f2;font-size:12.5px;line-height:1.6;color:#4d5a66;}
      .dohi-how dt{font-weight:700;color:#182430;}
      .dohi-how dd{margin:0;}
      .dohi-sec-b{padding:4px 16px 10px;}
      .dohi-row{display:flex;gap:14px;align-items:flex-start;padding:9px 0;border-bottom:1px dashed #e6e8eb;font-size:13.5px;}
      .dohi-row:last-child{border-bottom:none;}
      .dohi-row>.who{flex:0 0 230px;font-weight:600;color:#182430;line-height:1.6;}
      .dohi-row>.what{flex:1;min-width:0;}
      .dohi-row .ln{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:2px 0;line-height:1.6;}
      .dohi-row .ln:only-child,.dohi-row .what>.dohi-chip{margin-top:0;}
      .dohi-row .what>.dohi-chip{margin:0 6px 6px 0;}
      .dohi-row .lbl{font-size:12.5px;color:#4d5a66;margin-right:2px;}
      .dohi-chip{display:inline-flex;align-items:baseline;gap:5px;border:1px solid #f0b9b0;background:#fff7f5;color:#a5311f;border-radius:8px;padding:3px 9px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;line-height:1.4;}
      .dohi-chip:hover{background:#fbeae7;border-color:#e59a8e;}
      .dohi-chip.plain{cursor:default;background:#f5f6f4;border-color:#dfe2dd;color:#4d5a66;}
      .dohi-chip small{font-size:11.5px;font-weight:400;color:#8792a0;}
      .dohi-tag{display:inline-block;border-radius:6px;padding:1px 7px;font-size:11.5px;font-weight:600;background:#eef0ed;color:#4d5a66;}
      .dohi-tag.warn{background:#fdf1d9;color:#7a5000;}
      .dohi-act{display:flex;gap:6px;align-items:center;margin-top:6px;font-size:13px;color:#1c4f8a;}
      .dohi-okall{background:#e5f4ec;border:1px solid #b6dfc8;border-radius:10px;padding:10px 14px;margin:0 0 12px;font-size:13px;color:#1c8a53;}
      .dohi-okall summary{cursor:pointer;font-weight:700;}
      .dohi-okall ul{color:#2f4a3c;}
      @media(max-width:700px){.dohi-row{flex-direction:column;gap:4px;}.dohi-row>.who{flex:none;}.dohi-how{grid-template-columns:1fr;}}
      .dohi-badge{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#c1402f;color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center;box-sizing:border-box;}
    `;
    document.head.appendChild(st);
  }
  function overlay(){
    let ov = document.getElementById('doh-imp-overlay');
    if(!ov){
      ov = document.createElement('div'); ov.id = 'doh-imp-overlay'; ov.className = 'modal-overlay no-print hidden';
      ov.innerHTML = '<div class="modal-box modal-l dohi-box"><div class="modal-head dohi-head">'
        + '<div class="dohi-head-icon"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></div>'
        + '<div><h3>นำเข้าข้อมูลจากกรม (rmms)</h3><div class="dohi-sub">สร้างเป็นใบสั่งการรายวัน พร้อมตัดคลังน้ำมัน/วัสดุให้อัตโนมัติ</div></div>'
        + '<button class="modal-close" onclick="DohImp.close()" aria-label="ปิด">✕</button></div>'
        + '<div class="modal-body" id="doh-imp-body"></div><div class="modal-foot dohi-foot" id="doh-imp-foot"></div></div>';
      document.body.appendChild(ov);
    }
    return ov;
  }
  function close(){ if(S.busy && !confirm('กำลังนำเข้าอยู่ ปิดหน้าต่างไม่หยุดการนำเข้า ต้องการปิดจริงหรือไม่?')) return; const ov = document.getElementById('doh-imp-overlay'); if(ov) ov.classList.add('hidden'); }
  function openImport(){
    if(typeof requireAdmin==='function' && !requireAdmin()) return;
    ensureCss();
    /* กลับมาจากการเปิดใบสั่งการจากหน้าผลเทียบ → คงไฟล์เดิมไว้ แล้วเทียบใหม่กับข้อมูลที่เพิ่งแก้ */
    const back = S.keep && S.parsed.length && !S.busy; S.keep = false;
    if(!S.busy && !back){ S.parsed = []; S.skipped = []; S.plan = null; S.result = null; S.cmp = []; S.sel = {}; S.cmpMsg = ''; S.mode = 'import'; }
    overlay().classList.remove('hidden');
    if(back){ S.mode = 'compare'; S.result = null; rebuild().then(()=>{ S.cmpMsg = 'เทียบใหม่แล้ว หลังแก้ใบสั่งการ'; render(); }); }
    else render();
  }
  const pickHtml = () => '<label class="btn btn-primary" data-ic="folder" style="cursor:pointer;">เลือกไฟล์ CSV จากกรม<input type="file" accept=".csv,text/csv" multiple style="display:none" onchange="DohImp.onFiles(this)"></label>';
  function monthOptions(sel){
    const keys = []; const now = new Date();
    for(let i=0;i<14;i++){ const d = new Date(now.getFullYear(), now.getMonth()-i, 1); keys.push(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')); }
    if(sel && keys.indexOf(sel)<0) keys.unshift(sel);
    return keys.map(k=>'<option value="'+k+'" '+(k===sel?'selected':'')+'>'+mkShort(k)+'</option>').join('');
  }
  function render(msg, progress){
    const body = document.getElementById('doh-imp-body'); if(!body) return;
    const foot = document.getElementById('doh-imp-foot');
    const setFoot = h => { if(foot) foot.innerHTML = h || ''; };
    if(progress){ body.innerHTML = '<div class="dohi-note">'+H(progress)+'</div>'; setFoot(''); return; }
    if(S.result){ body.innerHTML = renderResult(); setFoot('<button class="btn btn-ghost" onclick="DohImp.again()">นำเข้าไฟล์เพิ่ม</button><button class="btn btn-primary" onclick="DohImp.close()">ปิด</button>'); return; }
    const intro = '<div class="dohi-steps">'
      + '<div><i>1</i><b>เลือกไฟล์</b><span>Export_CSV <b>ทุกไฟล์ของเดือนเดียวกัน</b> จากระบบกรม เลือกพร้อมกันหลายไฟล์ได้</span></div>'
      + '<div><i>2</i><b>ตรวจสรุป</b><span>ระบบอ่านไฟล์ในเครื่องคุณเท่านั้น แล้วแสดงจำนวนใบที่จะสร้างให้ตรวจก่อน</span></div>'
      + '<div><i>3</i><b>นำเข้า</b><span>สร้างเป็นใบสั่งการรายวัน เปิดเทียบกับกระดาษและแก้ในฟอร์มเดิมได้</span></div></div>'
      + '<ul class="dohi-rules"><li>รหัส 21660 สร้างเป็นใบรายเดือนใบเดียว</li><li>ยอดรวมทั้งช่วงของกรมแบ่งเท่ากันทุกวันที่ปฏิบัติงาน · รถ/เครื่องจักร ค่าเช่า น้ำมัน ลงเฉพาะวันทำการ · น้ำมันลงยอดเต็มวันทำการแรก วัสดุลงวันแรกของแผน (ย้ายน้ำมันไปวันเบิกจริงได้ที่หน้า พ.1-03)</li>'
      + '<li>ใบที่คีย์เองไว้แล้ว (วัน/รหัสงาน/สายทางเดียวกัน) จะถูก<b>แทนที่</b></li>'
      + '<li>นำเข้าไฟล์เดิมซ้ำได้ ระบบข้ามใบที่เคยนำเข้าแล้ว</li></ul>';
    if(!S.parsed.length){
      body.innerHTML = (msg?'<div class="dohi-note bad">'+H(msg)+'</div>':'') + intro + '<div class="dohi-pick">'+pickHtml()+'<small>รองรับไฟล์ .csv</small></div>';
      setFoot('<button class="btn btn-ghost" onclick="DohImp.close()">ปิด</button>'); return;
    }
    const p = S.plan;
    const modeBar = '<div class="dohi-seg"><button class="'+(S.mode==='compare'?'on':'')+'" onclick="DohImp.setMode(\'compare\')">🔍 เทียบกับข้อมูลในระบบ <small style="font-weight:400;opacity:.75">(ไม่แก้ใบเดิม)</small></button>'
      + '<button class="'+(S.mode==='import'?'on':'')+'" onclick="DohImp.setMode(\'import\')">📥 นำเข้าสร้างใบสั่งการ</button></div>';
    const toolBar = '<div class="dohi-tool">'+pickHtml()+'<label class="dohi-mon">เดือนของไฟล์ <select onchange="DohImp.setMonth(this.value)">'+monthOptions(S.importMk)+'</select></label></div>';
    if(S.mode==='compare'){
      const nAct = Object.keys(S.sel).filter(k=>S.sel[k]).length;
      body.innerHTML = (S.cmpMsg?'<div class="dohi-note ok">'+H(S.cmpMsg)+'</div>':'')
        + (S.skipped.length?'<div class="dohi-note warn">ข้าม '+S.skipped.length+' ไฟล์ที่ไม่ใช่ผลงานรายกิจกรรม: '+H(S.skipped.join(', '))+'</div>':'')
        + modeBar + toolBar + optBar(false)
        + missNote() + renderCompare();
      setFoot('<button class="btn btn-ghost" onclick="DohImp.close()">ปิด</button><button class="btn btn-ghost" data-ic="copy" onclick="DohImp.copyCompare()">คัดลอกผลเทียบ</button><button class="btn btn-primary" '+(nAct?'':'disabled')+' onclick="DohImp.runCompare()">ดำเนินการที่เลือก ('+nAct+')</button>');
      return;
    }
    const kpi = p ? '<div class="dohi-kpi"><div><b>'+S.parsed.length+'</b>ไฟล์กิจกรรมที่อ่าน</div><div><b>'+p.items.length+'</b>ใบสั่งการที่จะสร้าง</div>'
      + '<div><b>'+p.replaceCount+'</b>ใบเดิมที่จะถูกแทนที่</div>'
      + '<div><b style="color:#c1402f">'+p.items.filter(x=>x.issues.some(i=>i.t==='attn')).length+'</b>ใบที่ควรตรวจหลังนำเข้า</div>'
      + '<div><b>'+p.skipDone+'</b>ข้าม (เคยนำเข้าแล้ว)</div></div>' : '';
    const skipBlocks = p ? [['ข้าม: ไฟล์กรมไม่ระบุวันที่ปฏิบัติงาน (ต้องคีย์เอง)', p.skipNoDate],['ข้าม: ไม่พบรหัสงานในข้อมูลอ้างอิง', p.skipNoJob],['ข้าม: เดือนถูกล็อกบัญชีพัสดุแล้ว', p.skipLocked],['ข้าม: ใบรายเดือน 21660', p.skipMonthly]]
      .filter(x=>x[1].length).map(x=>'<div class="dohi-note warn"><b>'+x[0]+' ('+x[1].length+')</b><ul class="dohi-list">'+x[1].slice(0,12).map(s=>'<li>'+H(s)+'</li>').join('')+(x[1].length>12?'<li>… อีก '+(x[1].length-12)+'</li>':'')+'</ul></div>').join('') : '';
    body.innerHTML = (msg?'<div class="dohi-note bad">'+H(msg)+'</div>':'')
      + (S.cmpMsg?'<div class="dohi-note ok">'+H(S.cmpMsg)+'</div>':'')
      + (S.skipped.length?'<div class="dohi-note warn">ข้าม '+S.skipped.length+' ไฟล์ที่ไม่ใช่ผลงานรายกิจกรรม: '+H(S.skipped.join(', '))+'</div>':'')
      + (S.mixed?'<div class="dohi-note warn">ไฟล์มีวันที่ปฏิบัติงานหลายเดือนปนกัน — ควรเลือกไฟล์ทีละเดือน</div>':'')
      + modeBar + toolBar
      + kpi + missNote() + skipBlocks
      + (p ? optBar(true) : '')
      ;
    setFoot('<button class="btn btn-ghost" onclick="DohImp.close()">ยกเลิก</button><button class="btn btn-primary" '+(p&&p.items.length?'':'disabled')+' onclick="DohImp.run()">นำเข้า '+(p?p.items.length:0)+' ใบสั่งการ</button>');
  }
  /* เลือกว่าจะนำเข้าส่วนไหนบ้าง: วัสดุ→ตัดคลัง พ.1-02 · น้ำมัน→ตัดคลัง พ.1-03 · ชั่วโมงเครื่องจักร EC 1-W · "ทั้งหมด" ติ๊ก/เอาออกทีเดียว
     (ใบสั่งการสร้างเสมอ — ส่วนที่ไม่ติ๊กจะไม่ถูกสร้าง/ตัดคลัง) */
  function optBar(withEc){
    const lb = 'display:inline-flex;gap:6px;align-items:center;font-size:13.5px;';
    const all = S.opt.mats && S.opt.fuel && (!withEc || S.ec1w);
    const ck = (v, k, txt) => '<label style="'+lb+'"><input type="checkbox" '+(v?'checked':'')+' onchange="DohImp.setOpt(\''+k+'\',this.checked)"> '+txt+'</label>';
    return '<div class="dohi-bar" style="gap:6px 18px"><b style="font-size:13.5px">นำเข้าส่วนที่เลือก:</b>'
      + '<label style="'+lb+'"><input type="checkbox" '+(all?'checked':'')+' onchange="DohImp.setOpt(\'all\',this.checked)"> <b>ทั้งหมด</b></label>'
      + ck(S.opt.mats, 'mats', 'วัสดุ → ตัดคลัง พ.1-02')
      + ck(S.opt.fuel, 'fuel', 'น้ำมัน → ตัดคลัง พ.1-03')
      + (withEc ? ck(S.ec1w, 'ec1w', 'ชั่วโมงเครื่องจักร EC 1-W ('+buildEc1w().length+' แถว ลงช่อง W)') : '')
      + '</div>';
  }
  async function setOpt(k, v){
    v = !!v;
    if(k==='all'){ S.opt.mats = v; S.opt.fuel = v; S.ec1w = v; }
    else if(k==='ec1w'){ S.ec1w = v; render(); return; }
    else S.opt[k] = v;
    if(S.busy) return;
    await rebuild();
  }
  function renderResult(){
    const r = S.result;
    const attn = r.attn.length ? '<div class="dohi-note warn"><b>ใบที่ควรตรวจ/แก้ ('+r.attn.length+')</b> — กดแก้ไขเพื่อเปิดฟอร์มใบสั่งการเดิม'
      + '<div style="overflow:auto"><table class="dohi-table tbl-sm"><thead><tr><th>วันที่</th><th>รหัสงาน</th><th>สิ่งที่ต้องตรวจ</th><th></th></tr></thead><tbody>'
      + r.attn.map(a=>'<tr><td>'+H(dateTh(a.date))+'</td><td>'+H(a.code)+'</td><td>'+a.msgs.map(m=>H(m)).join('<br>')+'</td><td><button class="btn btn-ghost btn-sm" onclick="DohImp.editOrder(\''+H(a.id)+'\')">✎ แก้ไข</button></td></tr>').join('')
      + '</tbody></table></div></div>' : '';
    const fail = r.failed.length ? '<div class="dohi-note bad"><b>นำเข้าไม่สำเร็จ ('+r.failed.length+' ใบ — ไม่มีข้อมูลของใบเหล่านี้ถูกบันทึก)</b><ul class="dohi-list">'+r.failed.slice(0,15).map(f=>'<li>'+H(f)+'</li>').join('')+'</ul>นำเข้าไฟล์เดิมซ้ำเพื่อลองใหม่ได้ ระบบข้ามใบที่สำเร็จแล้ว</div>' : '';
    return '<div class="dohi-note ok"><b>นำเข้าเสร็จแล้ว:</b> สร้างใบสั่งการ '+r.created+' ใบ'+(r.replaced?' · แทนที่ใบเดิม '+r.replaced+' ใบ':'')+' (ตัดคลังน้ำมัน/วัสดุตามใบแล้ว) — เปิดดูได้ที่รายการใบสั่งการรายวัน (หมายเหตุของใบจะขึ้นว่า "นำเข้าจากกรม")</div>'
      + (r.ec1w ? '<div class="dohi-note '+(r.ec1w.note?'warn':'ok')+'"><b>EC 1-W:</b> บันทึกชั่วโมงเครื่องจักร (ช่อง W) '+r.ec1w.n+' แถว'+(r.ec1w.note?'<br>'+H(r.ec1w.note):'')+'</div>' : '')
      + fail + missNote() + attn;
  }
  async function onFiles(input){
    const files = Array.from(input.files||[]); if(!files.length || S.busy) return;
    S.parsed = []; S.skipped = []; S.plan = null;
    for(const f of files){
      try{ const a = parseActivity(parseCsv(await readFile(f)), f.name); if(a) S.parsed.push(a); else S.skipped.push(f.name); }
      catch(e){ S.skipped.push(f.name); }
    }
    if(!S.parsed.length){ render('ไม่พบไฟล์ผลงานรายกิจกรรมในที่เลือก (ต้องเป็นไฟล์ที่บรรทัดแรกขึ้นต้นด้วย "รหัสหน่วยงาน")'); return; }
    const cnt = {};
    S.parsed.forEach(a=>a.dates.forEach(d=>{ const x = iso(d); if(x){ const m = x.slice(0,7); cnt[m] = (cnt[m]||0)+1; } }));
    const ks = Object.keys(cnt).sort((x,y)=>cnt[y]-cnt[x]);
    S.mixed = ks.length>1;
    S.importMk = ks[0] || new Date().toISOString().slice(0,7);
    S.cmpMsg = '';
    /* วัสดุที่ชื่อไม่ตรงทะเบียนและไม่เคยจับคู่ไว้ → เพิ่มเข้าทะเบียนให้เลย (เหมือนน้ำมันที่ขึ้น พ.1-03 เอง) แล้วตัดคลังตามใบ
       ถ้าอยากให้ไปผูกกับรายการเดิมแทน ให้แก้ชื่อในทะเบียนหรือจับคู่ก่อนเลือกไฟล์ (ระบบจำการจับคู่ไว้) · ไม่มีสิทธิ์เขียนทะเบียน → ใช้ช่องจับคู่เดิม */
    let autoMsg = '';
    const ms0 = missingMats();
    if(ms0.length && window.FBL && FBL.canWriteTable && FBL.canWriteTable('materials')){
      render(null, 'กำลังเพิ่มวัสดุใหม่เข้าทะเบียนพัสดุ...');
      const r0 = await addMatsToRegister(ms0);
      autoMsg = 'เพิ่มวัสดุใหม่เข้าทะเบียนอัตโนมัติ '+r0.added+' รายการ ('+ms0.slice(0,5).map(m=>m.name).join(', ')+(ms0.length>5?' ฯลฯ':'')+')'+(r0.failed.length?' · ไม่สำเร็จ '+r0.failed.length+': '+r0.failed.join(' ; '):'');
    }
    await rebuild();
    if(autoMsg) S.cmpMsg = autoMsg;
    /* ถ้าในระบบมีใบของเดือน/รหัสงานเหล่านี้อยู่แล้ว → เข้าโหมดเทียบ (ไม่ลบ/แทนที่ใบเดิม) */
    S.mode = S.cmp.some(c=>c.exN>0) ? 'compare' : 'import';
    render();
  }
  async function rebuild(){
    render(null, 'กำลังอ่านข้อมูลอ้างอิงและจับคู่...');
    try{ S.plan = await buildPlan(); S.cmp = buildCompare(); S.fuel = buildFuelCompare(); }catch(e){ S.plan = null; S.cmp = []; S.fuel = []; render('จับคู่ข้อมูลไม่สำเร็จ: '+(e&&e.message?e.message:e)); return; }
    S.sel = {};
    S.cmp.forEach((c,i)=>c.actions.forEach(a=>{ S.sel[i+':'+a.type] = true; }));
    render();
  }
  function setMode(m){ S.mode = m; S.cmpMsg = ''; render(); }
  function togAct(k, v){ S.sel[k] = !!v; render(); }

  /* ---------- โหมดเทียบกับข้อมูลในระบบ (ไม่ลบ/ไม่แทนที่ใบเดิม) ---------- */
  /* กรมแยกงานเดียวกัน (รหัสงาน+สายทางเดียวกัน) เป็นหลายแผนได้ เช่น ทำความสะอาด สาย 36 แผน 8 กับแผน 9
     → ใบในระบบต้องแบ่งให้แผนเดียว ไม่งั้นทุกแผนนับใบชุดเดียวกันซ้ำ (ยอดระบบ = ผลรวมทุกแผน)
     ลำดับ: ใบที่นำเข้าจากกรม (หมายเหตุ [กรม:เดือน:แผน]) → แผนนั้น · วันที่อยู่ในแผนเดียว → แผนนั้น
     · วันที่อยู่หลายแผน → ใช้ร่วม (เทียบยอดรายแผนไม่ได้) · ไม่อยู่ในแผนใดเลย → แผนที่มีวันใกล้ที่สุด */
  const tokenPlan = d => { const m = String(d.note||'').match(/\[กรม:[^:\]]*:([^\]]+)\]/); return m ? m[1].trim() : ''; };
  const dayDist = (x, y) => Math.abs(new Date(x) - new Date(y));
  function splitSheets(pre){
    const owners = new Map();
    pre.forEach((p,i)=>p.cand.forEach(d=>{ if(!owners.has(d)) owners.set(d, []); owners.get(d).push(i); }));
    const pick = (d, idx) => {
      if(idx.length===1) return idx;
      const tp = tokenPlan(d), byTok = idx.filter(i=>pre[i].a.plan===tp);
      if(tp && byTok.length) return byTok.slice(0,1);
      const inDates = idx.filter(i=>pre[i].dates.indexOf(d.date)>=0);
      if(inDates.length) return inDates;
      let best = idx[0], bd = Infinity;
      idx.forEach(i=>pre[i].dates.forEach(x=>{ const v = dayDist(x, d.date); if(v<bd){ bd = v; best = i; } }));
      return [best];
    };
    pre.forEach(p=>{ p.ex = []; p.shared = false; });
    owners.forEach((idx, d)=>{ const own = pick(d, idx); own.forEach(i=>{ pre[i].ex.push(d); if(own.length>1) pre[i].shared = true; }); });
    pre.forEach(p=>p.ex.sort((x,y)=>x.date<y.date?-1:1));
  }
  function buildCompare(){
    const leaves = getLeaveHistoryX();
    const planItems = (S.plan && S.plan.items) || [];
    const pre = activities().map(a=>{
      const dates = Array.from(new Set(a.dates.map(iso).filter(Boolean))).sort();
      const p = { a, dates, label:'แผน '+a.plan+' '+a.jobName+' (สาย '+a.route+')', cand:[], skip:'' };
      if(!dates.length){ p.skip = 'กรมไม่ระบุวันที่ปฏิบัติงาน'; return p; }
      if(!findJob(a.jobCode)){ p.skip = 'ไม่พบรหัสงาน '+a.jobCode+' ในข้อมูลอ้างอิง'; return p; }
      const route = findRouteDoh(a.route, a.control), rv = route ? route.routeNo : '__other__';
      const mks = new Set(dates.map(d=>d.slice(0,7)));
      p.cand = dailyWorkOrders.filter(d=>d.code===a.jobCode && mks.has(String(d.date).slice(0,7)) && (String(d.route||'')===String(rv) || new RegExp('ทล\\.\\s*'+a.route+'(?!\\d)').test(String(d.loc||''))));
      return p;
    });
    splitSheets(pre);
    return pre.map(p=>{
      const a = p.a, dates = p.dates, label = p.label;
      /* iss = จุดต่างแยกตามชนิด (ใช้จัดกลุ่มตามต้นเหตุตอนแสดงผล) · diffs = ข้อความเดิม ใช้นับจำนวน */
      const c = { label, plan:a.plan, code:a.jobCode, diffs:[], oks:[], actions:[], exN:0, skip:p.skip, iss:[] };
      if(p.skip) return c;
      const ex = p.ex;
      c.exN = ex.length; c.ex = ex;
      const add = (k, text, o) => { c.diffs.push(text); c.iss.push(Object.assign({ k, text }, o||{})); };
      const cmpNum = (name, sys, dept, tol, k)=>{ if(Math.abs(sys-dept) > (tol||0.01)) add(k||'num', name+': ระบบ '+r2(sys)+' / กรม '+r2(dept), { name, sys:r2(sys), dept:r2(dept) }); else c.oks.push(name); };
      const exDates = Array.from(new Set(ex.reduce((s,d)=>s.concat(dwCoveredDates(d)), []))).sort();
      const missing = dates.filter(d=>exDates.indexOf(d)<0), extra = exDates.filter(d=>dates.indexOf(d)<0);
      if(missing.length) add('dayDept', 'กรมลงวันที่ '+missing.map(dateTh).join(', ')+' แต่ระบบไม่มีใบ', { dates:missing });
      if(extra.length) add('daySys', 'ระบบมีใบวันที่ '+extra.map(dateTh).join(', ')+' แต่กรมไม่ได้ลง', { sheets:ex.filter(d=>dwCoveredDates(d).some(x=>extra.indexOf(x)>=0)).map(d=>({ date:d.date, id:d.__backendId })) });
      if(!missing.length && !extra.length) c.oks.push('วันที่ปฏิบัติงาน');
      /* ใบรายเดือน: สร้างได้เมื่อเดือนนั้นยังไม่มีใบเลยเท่านั้น (กันยอดซ้ำกับใบรายวันเดิม) */
      const missItems = planItems.filter(it=>it.planNo===a.plan && it.label===label && (a.monthly ? !ex.length : missing.indexOf(it.rec.date)>=0));
      if(missItems.length) c.actions.push({ type:'days', text:a.monthly ? 'สร้างใบรายเดือน 1 ใบ (จากยอดของกรม)' : 'สร้างใบสั่งการวันที่ขาด '+missItems.length+' ใบ (จากยอดของกรม)', items:missItems });
      if(ex.length){
        const sum = k => ex.reduce((s,d)=>s+(d[k]||0),0);
        if(p.shared) c.iss.push({ k:'info', text:'บางวันใช้ใบเดียวกันกับแผนอื่นของงานเดียวกัน จึงเทียบยอดเงิน/ปริมาณรายแผนไม่ได้' });
        else {
          cmpNum('ปริมาณงาน', sum('qty'), a.qty);
          cmpNum('ค่าแรงงาน', sum('labor'), a.sum['ค่าแรงงาน']||0);
          cmpNum('ค่าเช่าเครื่องจักร', sum('rent'), a.sum['ค่าเช่าเครื่องจักร']||0);
          cmpNum('ค่าน้ำมัน', sum('fuel'), a.sum['ค่าน้ำมันเชื้อเพลิง']||0);
          cmpNum('ค่าวัสดุ', sum('material'), a.sum['ค่าวัสดุ']||0);
        }
        // วัสดุ
        const newParts = [];
        (S.opt.mats ? a.mats : []).forEach(m=>{
          const hit = matchMaterial(m.name);
          if(!hit){ add('matReg', 'วัสดุ "'+m.name+'" ไม่อยู่ในทะเบียนพัสดุ — ให้เพิ่มเข้าทะเบียนก่อน'); return; }
          const sq = ex.reduce((s,d)=>s+(d.parts||[]).filter(p=>p.code===hit.m.code).reduce((t,p)=>t+(p.qty||0),0),0);
          if(sq===0 && m.qty>0){ add('mat', 'วัสดุ '+m.name+' กรมลง '+m.qty+' '+m.unit+' แต่ใบของระบบไม่มี'); newParts.push({ code:hit.m.code, qty:m.qty }); }
          else cmpNum('วัสดุ '+m.name, sq, m.qty, 0.001, 'mat');
        });
        if(newParts.length) c.actions.push({ type:'parts', text:'เติมวัสดุที่ไม่มีในใบ '+newParts.length+' รายการ ลงใบวันแรก ('+dateTh(ex[0].date)+') และตัดคลังตาม', parts:newParts, target:ex[0] });
        // เครื่องจักร/น้ำมัน: เทียบรวมต่อเครื่องทั้งเดือนที่ส่วนบนของหน้า (กรมแบ่งน้ำมันไปลงทีละแผน เทียบทีละแผนไม่ได้)
        a.machines.forEach(m=>{ if(!matchVehicle(m.no)) add('mach', 'เครื่องจักร '+m.no+' ไม่พบในทะเบียน'); });
        // คนทำงาน
        const sysStaff = Array.from(new Set(ex.reduce((arr,d)=>arr.concat(d.staff||[]),[])));
        const inDept = n => a.labor.some(x=>normPerson(x)===normPerson(n));
        const lackStaff = a.labor.filter(n=>!sysStaff.some(s=>normPerson(s)===normPerson(n)));
        if(lackStaff.length) add('staffDept', 'คนที่กรมลงแต่ใบของระบบไม่มี: '+lackStaff.join(', '), { names:lackStaff }); else c.oks.push('รายชื่อคนทำงาน');
        const moreStaff = sysStaff.filter(s=>!inDept(s));
        if(moreStaff.length) add('staffSys', 'คนที่อยู่ในใบของระบบแต่กรมไม่ได้ลง: '+moreStaff.join(', '), { names:moreStaff });
        // ลางาน (ใบลาในระบบ แต่ใบสั่งการของระบบลงชื่อว่าทำงาน)
        ex.forEach(d=>{ const lv = dwIsMonthly(d) ? (d.staff||[]).filter(n=>dwOrderDates(d, n).some(x=>dwLeaveBlockers(d.code, [n], x).length)) : dwLeaveBlockers(d.code, d.staff||[], d.date); if(lv.length) add('leave', 'วันที่ '+dateTh(d.date)+' มีบันทึกลาแต่ลงว่าทำงาน: '+lv.join(', '), { date:d.date, id:d.__backendId, names:lv, inDept:lv.filter(inDept) }); });
      }
      return c;
    });
  }
  /* น้ำมันรวมต่อเครื่อง ทั้งเดือน (ทุกแผน/ทุกรหัสงาน) — เทียบกับยอดที่ใบสั่งการของระบบเบิกไว้ (ซึ่งตรงกับใบเบิกที่ลงนาม)
     จับคู่ด้วยเลขทะเบียนรถ ไม่ใช่ชื่อ (ใบเก่าอาจเก็บชื่อคนขับเดิม/สะกดต่างจากทะเบียน) */
  const fuelKey = label => { const v = matchVehicle(vehicleReg(label)); return v ? v.label : String(label||''); };
  function buildFuelCompare(){
    const months = new Set(); const dept = {}, sys = {}, alias = {}, unk = [];
    S.parsed.forEach(a=>{
      const dates = Array.from(new Set(a.dates.map(iso).filter(Boolean)));
      dates.forEach(d=>months.add(d.slice(0,7)));
      a.machines.forEach(m=>{
        const v = matchVehicle(m.no);
        if(!v){ if(unk.indexOf(m.no)<0) unk.push(m.no); return; }
        dept[v.label] = r2((dept[v.label]||0) + m.liters);
      });
    });
    dailyWorkOrders.filter(d=>months.has(String(d.date).slice(0,7))).forEach(d=>{
      (d.vehicles||[]).forEach(x=>{
        const k = fuelKey(x.label);
        sys[k] = r2((sys[k]||0) + (x.liters||0));
        if(x.label && x.label!==k){ alias[k] = alias[k] || []; if(alias[k].indexOf(x.label)<0) alias[k].push(x.label); }
      });
    });
    const labels = Array.from(new Set(Object.keys(dept).concat(Object.keys(sys)))).sort();
    return { rows: labels.map(l=>({ label:l, sys:sys[l]||0, dept:dept[l]||0, diff:r2((sys[l]||0)-(dept[l]||0)), alias:alias[l]||[] })), unk };
  }
  function togFuel(i){ S.fuelOpen = (S.fuelOpen===i) ? -1 : i; render(); }
  function togFuelAll(){ S.fuelAll = !S.fuelAll; render(); }
  /* รายวันของเครื่องหนึ่งคัน: ฝั่งระบบ (ใบสั่งการที่คีย์) และฝั่งกรม (ยอดต่อแผน + วันที่ปฏิบัติงานของแผน) */
  function fuelDetail(label){
    const months = new Set(); S.parsed.forEach(a=>a.dates.map(iso).filter(Boolean).forEach(d=>months.add(d.slice(0,7))));
    const sysRows = [];
    dailyWorkOrders.filter(d=>months.has(String(d.date).slice(0,7))).sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:0).forEach(d=>{
      (d.vehicles||[]).forEach(x=>{ if(fuelKey(x.label)===label){ const j = findJob(d.code); sysRows.push({ date:d.date, job:d.code+' '+((j&&j.name)||''), loc:d.loc||'', liters:x.liters||0 }); } });
    });
    const deptRows = [];
    S.parsed.forEach(a=>{
      const dates = Array.from(new Set(a.dates.map(iso).filter(Boolean))).sort();
      let lit = 0, hit = false;
      a.machines.forEach(m=>{ const v = matchVehicle(m.no); if(v && v.label===label){ lit += m.liters; hit = true; } });
      if(hit) deptRows.push({ plan:'แผน '+a.plan+' '+a.jobName+' (สาย '+a.route+')', liters:r2(lit), dates:dates.map(dateTh).join(', ') });
    });
    const sysTot = r2(sysRows.reduce((s,x)=>s+x.liters,0)), deptTot = r2(deptRows.reduce((s,x)=>s+x.liters,0));
    return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;">'
      + '<div><b>ระบบเรา (ใบสั่งการที่คีย์)</b><table class="dohi-table tbl-sm"><thead><tr><th>วันที่</th><th>งาน / สายทาง</th><th style="text-align:right">ลิตร</th></tr></thead><tbody>'
      + (sysRows.length ? sysRows.map(x=>'<tr><td style="white-space:nowrap">'+H(dateTh(x.date))+'</td><td>'+H(x.job)+(x.loc?'<br><small>'+H(x.loc)+'</small>':'')+'</td><td style="text-align:right">'+x.liters+'</td></tr>').join('') : '<tr><td colspan="3">ไม่มี</td></tr>')
      + '<tr><td colspan="2"><b>รวม</b></td><td style="text-align:right"><b>'+sysTot+'</b></td></tr></tbody></table></div>'
      + '<div><b>กรม (ยอดต่อแผน)</b><table class="dohi-table tbl-sm"><thead><tr><th>แผน / วันที่ปฏิบัติงาน</th><th style="text-align:right">ลิตร</th></tr></thead><tbody>'
      + (deptRows.length ? deptRows.map(x=>'<tr><td>'+H(x.plan)+'<br><small>'+H(x.dates)+'</small></td><td style="text-align:right">'+x.liters+'</td></tr>').join('') : '<tr><td colspan="2">ไม่มี</td></tr>')
      + '<tr><td><b>รวม</b></td><td style="text-align:right"><b>'+deptTot+'</b></td></tr></tbody></table></div></div>';
  }
  function fuelTable(rows){
    return '<div style="overflow:auto"><table class="dohi-table tbl-sm"><thead><tr><th>เครื่องจักร</th><th style="text-align:right">ระบบเรา (ลิตร)</th><th style="text-align:right">กรม (ลิตร)</th><th style="text-align:right">ต่าง</th></tr></thead><tbody>'
      + rows.map(r=>{ const b = Math.abs(r.diff)>0.05, open = S.fuelOpen===r.i;
          return '<tr onclick="DohImp.togFuel('+r.i+')" style="cursor:pointer;'+(b?'background:#fdf1d9':'')+'" title="กดดูรายวัน"><td>'+(open?'▾ ':'▸ ')+H(String(r.label).split(' — ')[0])+'</td><td style="text-align:right">'+r.sys+'</td><td style="text-align:right">'+r.dept+'</td><td style="text-align:right;'+(b?'color:#c1402f;font-weight:700':'')+'">'+(r.diff>0?'+':'')+r.diff+'</td></tr>'
            + (open ? '<tr><td colspan="4" style="background:#fff">'+fuelDetail(r.label)+'</td></tr>' : ''); }).join('')
      + '</tbody></table></div>';
  }
  /* รวมจุดต่างของทุกแผนเป็นกลุ่มตามต้นเหตุ (ใช้ทั้งหน้าจอและข้อความคัดลอก) — คนลา 1 คน 1 วันนับครั้งเดียวแม้อยู่หลายแผน */
  function cmpModel(){
    const m = { leave:[], leaveDays:0, fuelAll:[], fuelBad:[], day:[], staff:[], mat:[], num:[], other:[], ok:[] };
    const byP = {};
    S.cmp.forEach((c,i)=>{
      if(c.skip){ m.other.push(c.label+' — ข้าม: '+c.skip); return; }
      if(!c.diffs.length) m.ok.push(c.label);
      const g = k => c.iss.filter(x=>x.k===k);
      g('leave').forEach(x=>x.names.forEach(n=>{
        const p = byP[n] = byP[n] || { name:n, days:{}, dept:false };
        const d = p.days[x.date] = p.days[x.date] || { codes:[], id:x.id };
        if(c.code && d.codes.indexOf(c.code)<0) d.codes.push(c.code);
        if(x.inDept.indexOf(n)>=0) p.dept = true;
      }));
      const dd = g('dayDept')[0], ds = g('daySys')[0], dAct = c.actions.find(a=>a.type==='days');
      if(dd || ds || dAct) m.day.push({ i, c, dept:dd, sys:ds, act:dAct });
      const sd = g('staffDept')[0], ss = g('staffSys')[0];
      if(sd || ss) m.staff.push({ c, dept:sd, sys:ss });
      const mt = g('mat').concat(g('matReg')), pAct = c.actions.find(a=>a.type==='parts');
      if(mt.length || pAct) m.mat.push({ i, c, list:mt, act:pAct });
      const nm = g('num'); if(nm.length) m.num.push({ c, list:nm, byDay:!!(dd||ds) });
      g('mach').concat(g('info')).forEach(x=>m.other.push(c.label+' — '+x.text));
    });
    m.leave = Object.keys(byP).map(k=>{ const p = byP[k]; p.dates = Object.keys(p.days).sort(); return p; })
      .sort((x,y)=>y.dates.length-x.dates.length || x.name.localeCompare(y.name,'th'));
    m.leaveDays = m.leave.reduce((s,p)=>s+p.dates.length,0);
    const f = (S.fuel && S.fuel.rows) ? S.fuel : { rows:[], unk:[] };
    m.fuelAll = f.rows.map((r,i)=>Object.assign({ i }, r));
    m.fuelBad = m.fuelAll.filter(r=>Math.abs(r.diff)>0.05);
    f.rows.forEach(r=>r.alias.forEach(al=>m.other.push('ชื่อเครื่องจักรในใบสั่งการ "'+al+'" ไม่ตรงกับทะเบียน "'+r.label+'" — เทียบน้ำมันด้วยเลขทะเบียนรถแล้ว ควรแก้ชื่อให้ตรงกัน')));
    if(f.unk.length) m.other.push('เครื่องจักรในไฟล์กรมที่ไม่พบในทะเบียน: '+f.unk.join(', '));
    m.total = m.leaveDays + m.fuelBad.length + m.day.length + m.staff.length + m.mat.length + m.num.length;
    return m;
  }
  const jsId = id => String(id||'').replace(/[^\w-]/g,'');
  /* ชิปวันที่: ถ้ารู้ใบ → กดเปิดใบสั่งการนั้น */
  const chip = (date, sub, id) => id
    ? '<button type="button" class="dohi-chip" title="เปิดใบสั่งการ" onclick="DohImp.editOrder(\''+jsId(id)+'\')">'+H(dateTh(date))+(sub?'<small>'+H(sub)+'</small>':'')+'</button>'
    : '<span class="dohi-chip plain">'+H(dateTh(date))+(sub?'<small>'+H(sub)+'</small>':'')+'</span>';
  const actBox = (i, a) => a ? '<label class="dohi-act"><input type="checkbox" '+(S.sel[i+':'+a.type]?'checked':'')+' onchange="DohImp.togAct(\''+i+':'+a.type+'\',this.checked)"> '+H(a.text)+'</label>' : '';
  const shortLabel = c => String(c.label).length>70 ? String(c.label).slice(0,68)+'…' : c.label;
  const row = (who, what) => '<div class="dohi-row"><div class="who">'+who+'</div><div class="what">'+what+'</div></div>';
  const ln = (lbl, inner) => '<div class="ln"><span class="lbl">'+lbl+'</span>'+inner+'</div>';
  function renderCompare(){
    if(!S.cmp.length) return '';
    const m = cmpModel();
    const fuelOk = m.fuelAll.length - m.fuelBad.length;
    const head = '<div class="dohi-kpi">'
      + '<div><b style="color:'+(m.total?'#c1402f':'#1c8a53')+'">'+m.total+'</b>รายการที่ต้องตรวจ</div>'
      + '<div><b style="color:#1c8a53">'+m.ok.length+'<small style="font-size:14px;color:#8792a0"> / '+S.cmp.length+'</small></b>แผนที่ตรงกับกรม</div>'
      + (m.fuelAll.length ? '<div><b style="color:'+(m.fuelBad.length?'#c1402f':'#1c8a53')+'">'+fuelOk+'<small style="font-size:14px;color:#8792a0"> / '+m.fuelAll.length+'</small></b>เครื่องจักรที่น้ำมันตรง</div>' : '')
      + '</div>';
    let n = 0; const out = [];
    const sec = (title, count, how, body, low) => { n++;
      out.push('<div class="dohi-sec'+(low?' low':'')+'"><div class="dohi-sec-h"><i>'+n+'</i><b>'+title+'</b><span class="n">'+count+'</span>'
        + '<button type="button" class="cp" title="คัดลอกกล่องนี้เป็นรูปภาพ ไปวางส่งให้เจ้าหน้าที่ที่เกี่ยวข้อง" aria-label="คัดลอกกล่องนี้เป็นรูป" onclick="DohImp.copySecImg(this)">'+IMG_ICON+'</button></div>'
        + (how ? '<dl class="dohi-how">'+how.map(h=>'<dt>'+h[0]+'</dt><dd>'+h[1]+'</dd>').join('')+'</dl>' : '')
        + '<div class="dohi-sec-b">'+body+'</div></div>');
      return n; };
    if(m.leave.length) sec('ลาแต่ลงชื่อทำงาน', m.leave.length+' คน · '+m.leaveDays+' วัน',
      [['ตรวจ','ใบลาตัวจริง เทียบกับใบสั่งการของวันนั้น (กดวันที่เพื่อเปิดใบ)'],
       ['แก้','ลาจริง → เอาชื่อออกจากใบสั่งการ ถ้ามีป้าย <b>กรมก็ลงชื่อ</b> ให้แจ้งแขวงแก้ rmms ด้วย · ไม่ได้ลา → แก้หรือยกเลิกใบลาในระบบ']],
      m.leave.map(p=>row(H(p.name)+' '+(p.dept?'<span class="dohi-tag warn">กรมก็ลงชื่อ</span>':'<span class="dohi-tag">เฉพาะระบบเรา</span>'),
        p.dates.map(d=>chip(d, p.days[d].codes.length ? 'รหัส '+p.days[d].codes.join(', ') : '', p.days[d].id)).join(''))).join(''));
    if(m.fuelBad.length) sec('น้ำมันรวมต่อเครื่องไม่ตรง', m.fuelBad.length+' เครื่อง',
      [['ตรวจ','ใบเบิกน้ำมันที่ลงนาม (กดแถวเพื่อดูรายวัน ระบบเรา/กรม)'],['แก้','ระบบผิด → แก้ใบสั่งการ · กรมผิด → แจ้งแขวงแก้ rmms']],
      fuelTable(m.fuelBad));
    const dayN = m.day.length ? sec('วันปฏิบัติงานไม่ตรงกัน', m.day.length+' แผน',
      [['ตรวจ','บัญชีลงเวลา/ใบสั่งการตัวจริงของวันที่ระบุ'],
       ['แก้','กรมลงแต่ระบบไม่มีใบ → ติ๊กสร้างใบจากยอดกรม แล้วกด "ดำเนินการที่เลือก" · ระบบมีใบแต่กรมไม่ได้ลง → ใบผิดวัน/ผิดงานให้แก้ใบ ถ้าทำงานจริงให้แจ้งแขวงเพิ่มใน rmms']],
      m.day.map(x=>row(H(shortLabel(x.c)),
        (x.dept ? ln('กรมลง แต่ระบบไม่มีใบ', x.dept.dates.map(d=>chip(d)).join('')) : '')
        + (x.sys ? ln('ระบบมีใบ แต่กรมไม่ได้ลง', x.sys.sheets.map(s=>chip(s.date, '', s.id)).join('')) : '')
        + actBox(x.i, x.act))).join('')) : 0;
    if(m.staff.length) sec('รายชื่อคนทำงานไม่ตรง', m.staff.length+' แผน',
      [['ตรวจ','บัญชีลงเวลาของแผนนั้น'],['แก้','ระบบขาดชื่อ → เพิ่มชื่อในใบสั่งการ · กรมขาดชื่อ → แจ้งแขวงแก้ rmms']],
      m.staff.map(x=>row(H(shortLabel(x.c)),
        (x.dept ? ln('กรมลง แต่ใบระบบไม่มี', x.dept.names.map(s=>'<span class="dohi-tag">'+H(s)+'</span>').join('')) : '')
        + (x.sys ? ln('อยู่ในใบระบบ แต่กรมไม่ได้ลง', x.sys.names.map(s=>'<span class="dohi-tag">'+H(s)+'</span>').join('')) : ''))).join(''));
    if(m.mat.length) sec('วัสดุไม่ตรง', m.mat.length+' แผน',
      [['ตรวจ','ใบเบิกวัสดุที่ลงนาม'],['แก้','ใบระบบไม่มีวัสดุ → ติ๊กเติมวัสดุ แล้วกด "ดำเนินการที่เลือก" · ไม่อยู่ในทะเบียน → เพิ่มเข้าทะเบียนพัสดุก่อน']],
      m.mat.map(x=>row(H(shortLabel(x.c)), x.list.map(t=>'<div class="ln">'+H(t.text)+'</div>').join('') + actBox(x.i, x.act))).join(''));
    if(m.num.length) sec('ยอดปริมาณงาน/เงินไม่ตรง', m.num.length+' แผน',
      [['หมายเหตุ','ถ้าแผนนั้นมีวันไม่ตรงอยู่ด้วย ให้แก้เรื่องวันก่อน ยอดมักตรงเอง']],
      m.num.map(x=>row(H(shortLabel(x.c))+(x.byDay && dayN ? '<br><span class="dohi-tag warn">น่าจะมาจากวันไม่ตรง (ข้อ '+dayN+')</span>' : ''),
        x.list.map(t=>'<div class="ln">'+H(t.name)+': ระบบ <b>'+t.sys+'</b> / กรม <b>'+t.dept+'</b> <span style="color:#c1402f">('+(t.sys-t.dept>0?'+':'')+r2(t.sys-t.dept)+')</span></div>').join(''))).join(''), true);
    if(m.other.length) sec('อื่น ๆ', m.other.length+' เรื่อง', null, m.other.map(t=>'<div class="ln">• '+H(t)+'</div>').join(''), true);
    const okBox = '<details class="dohi-okall"><summary>✓ แผนที่ตรงกับกรม '+m.ok.length+' แผน (กดดูรายชื่อ)</summary>'
      + (m.ok.length ? '<ul class="dohi-list">'+m.ok.map(l=>'<li>'+H(l)+'</li>').join('')+'</ul>' : '<div>ยังไม่มี</div>') + '</details>'
      + (m.fuelAll.length ? '<div style="margin:0 0 12px"><button type="button" class="btn btn-ghost btn-sm" onclick="DohImp.togFuelAll()">'+(S.fuelAll?'ซ่อน':'ดู')+'น้ำมันทุกเครื่อง ('+m.fuelAll.length+')</button></div>'
        + (S.fuelAll ? '<div class="dohi-sec"><div class="dohi-sec-b">'+fuelTable(m.fuelAll)+'</div></div>' : '') : '');
    return head + (out.length ? out.join('') : '<div class="dohi-note ok"><b>ตรงกันทั้งหมด</b> ไม่มีจุดที่ต้องตรวจ</div>') + okBox;
  }
  /* ข้อความรายหัวข้อ (key -> {title, arr}) สำหรับ "คัดลอกผลเทียบ" */
  function compareSecs(m){
    const secs = {};
    const sec = (key, title, arr) => { if(arr.length) secs[key] = { title, arr }; };
    const dates = ds => ds.map(dateTh).join(', ');
    const dayNoYr = d => String(dateTh(d)).replace(/\s+\d{2,4}$/,'');   // ปีอยู่ในหัวข้อแล้ว
    const nDept = m.leave.filter(p=>p.dept).length;
    sec('leave', 'มีใบลาในระบบ แต่มีชื่ออยู่ในใบสั่งการวันเดียวกัน ('+m.leave.length+' คน '+m.leaveDays+' วัน)',
      m.leave.map(p=>p.name.replace(/\s+/g,' ')+': '+p.dates.map(d=>dayNoYr(d)+(p.days[d].codes.length?' (รหัส '+p.days[d].codes.join(', ')+')':'')).join(', ')
        +(p.dept && nDept<m.leave.length?' (rmms มีชื่อ)':'')));   // บอกเฉพาะตอนที่บางคนมีในกรม บางคนไม่มี
    sec('fuel', 'น้ำมันรวมต่อเครื่องทั้งเดือนไม่ตรง (ลิตร ระบบเรา / กรม)',
      m.fuelBad.map(r=>String(r.label).split(' — ')[0]+': '+r.sys+' / '+r.dept+' (ต่าง '+(r.diff>0?'+':'')+r.diff+')'));
    const dayL = [];
    m.day.forEach(x=>{ if(x.dept) dayL.push(x.c.label+': กรมลงวันที่ '+dates(x.dept.dates)+' แต่ระบบไม่มีใบ'); if(x.sys) dayL.push(x.c.label+': ระบบมีใบวันที่ '+dates(x.sys.sheets.map(s=>s.date))+' แต่กรมไม่ได้ลง'); });
    sec('day', 'วันปฏิบัติงานไม่ตรงกัน', dayL);
    const stL = [];
    m.staff.forEach(x=>{ if(x.dept) stL.push(x.c.label+': กรมลงแต่ใบระบบไม่มี '+x.dept.names.join(', ')); if(x.sys) stL.push(x.c.label+': อยู่ในใบระบบแต่กรมไม่ได้ลง '+x.sys.names.join(', ')); });
    sec('staff', 'รายชื่อคนทำงานไม่ตรง', stL);
    const mtL = [];
    m.mat.forEach(x=>x.list.filter(t=>t.k==='mat').forEach(t=>mtL.push(x.c.label+': '+t.text)));
    sec('mat', 'วัสดุไม่ตรง', mtL);
    return secs;
  }
  function secLines(list){
    const lines = ['ผลเทียบใบสั่งการ (ระบบหมวด) กับไฟล์กรม (rmms)', 'เดือน '+mkLabel(S.importMk)];
    const many = list.length > 1;
    list.forEach((s,i)=>{
      if(i) lines.push('');
      lines.push((many?'เรื่องที่ '+(i+1)+': ':'เรื่อง: ')+s.title, '');
      s.arr.forEach(t=>lines.push('- '+t));
    });
    lines.push('', list.length ? 'กรุณาตรวจสอบและรายงานผลค่ะ' : 'ตรงกันทุกแผน ไม่มีจุดที่ต้องตรวจ');
    return lines.join('\n');
  }
  function compareText(){
    /* คัดลอกเฉพาะเรื่องที่เจ้าหน้าที่ต้องตรวจกับเอกสาร — ไม่รวมยอดเงินที่กรมแบ่งตามแผน และวัสดุที่ไม่อยู่ในทะเบียน (งานของคนดูแลทะเบียน)
       รูปแบบตามที่ผู้ใช้กำหนด: หัว 2 บรรทัด · "เรื่อง:" + รายการ · ปิดท้ายขอให้รายงานผล */
    const all = compareSecs(cmpModel());
    return secLines(['leave','fuel','day','staff','mat'].filter(k=>all[k]).map(k=>all[k]));
  }
  async function copyText(t){
    try{ await navigator.clipboard.writeText(t); return true; }
    catch(e){ const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText='position:fixed;opacity:0;'; document.body.appendChild(ta); ta.select(); let ok = false; try{ ok = document.execCommand('copy'); }catch(e2){} ta.remove(); return ok; }
  }
  /* ปุ่มที่หัวกล่องแต่ละหัวข้อ — จับภาพกล่องนั้นเป็นรูป PNG แล้วคัดลอกลงคลิปบอร์ด (วางในไลน์ได้ทันที)
     ไลบรารี html2canvas โหลดจาก cdnjs เฉพาะตอนกดครั้งแรก · ในรูปซ่อนปุ่มเอง และเติมเดือนที่เทียบไว้ใต้หัวข้อ
     เบราว์เซอร์ที่คัดลอกรูปไม่ได้ → ดาวน์โหลดเป็นไฟล์ .png แทน */
  /* ไอคอนปุ่มคัดลอกเป็นรูป (ชุดเดียวกับปุ่มในโมดัลรายละเอียดสัญญา) · ✓ = คัดลอกแล้ว · ลูกศรลง = บันทึกเป็นไฟล์ */
  const icoSvg = (inner, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(w||2)+'" stroke-linecap="round" stroke-linejoin="round">'+inner+'</svg>';
  const IMG_ICON = icoSvg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>');
  const OK_ICON = icoSvg('<path d="m5 12 5 5 9-10"/>', 2.4), DL_ICON = icoSvg('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', 2.4);
  let h2cP = null;
  function loadH2C(){
    if(window.html2canvas) return Promise.resolve(window.html2canvas);
    return h2cP || (h2cP = new Promise((ok, no)=>{
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
      s.onload = ()=>ok(window.html2canvas); s.onerror = ()=>{ h2cP = null; no(new Error('โหลดตัวจับภาพไม่สำเร็จ')); };
      document.head.appendChild(s);
    }));
  }
  async function copySecImg(btn){
    const box = btn && btn.closest('.dohi-sec');
    if(!box || btn.disabled) return;
    const label = btn.innerHTML, tip = btn.title, done = (ico, cls, t)=>{ btn.innerHTML = ico; if(cls) btn.classList.add(cls); if(t) btn.title = t; setTimeout(()=>{ btn.innerHTML = label; btn.title = tip; btn.classList.remove('ok'); btn.disabled = false; }, 1800); };
    btn.disabled = true; btn.title = 'กำลังจับภาพ…';
    try{
      const h2c = await loadH2C();
      box.setAttribute('data-dohi-cap', '1');
      const canvas = await h2c(box, { scale:2, backgroundColor:'#ffffff', logging:false, useCORS:true,
        ignoreElements: el => el.classList && el.classList.contains('cp'),
        onclone: doc => {
          const c = doc.querySelector('[data-dohi-cap]'); if(!c) return;
          c.style.margin = '0'; c.style.boxShadow = 'none';
          const h = c.querySelector('.dohi-sec-h b');
          if(h){ const sub = doc.createElement('div'); sub.textContent = 'ผลเทียบกับไฟล์กรม (rmms) · เดือน '+mkLabel(S.importMk);
            sub.style.cssText = 'font-family:Sarabun,sans-serif;font-size:12px;font-weight:400;color:#8792a0;margin-top:1px;';
            const wrap = doc.createElement('span'); h.parentNode.insertBefore(wrap, h); wrap.appendChild(h); wrap.appendChild(sub); }
        } });
      box.removeAttribute('data-dohi-cap');
      const blob = await new Promise(r=>canvas.toBlob(r, 'image/png'));
      let copied = false;
      try{ if(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write){ await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]); copied = true; } }catch(e){}
      if(copied){ done(OK_ICON, 'ok', 'คัดลอกรูปแล้ว'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ผลเทียบ-rmms-'+S.importMk+'-'+((box.querySelector('.dohi-sec-h b')||{}).textContent||'หัวข้อ').trim()+'.png';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
      done(DL_ICON, 'ok', 'บันทึกเป็นไฟล์รูปแล้ว');
    }catch(err){
      box.removeAttribute('data-dohi-cap');
      alert('คัดลอกเป็นรูปไม่สำเร็จ: '+err.message);
      done(label);
    }
  }
  async function copyCompare(){
    const ok = await copyText(compareText());
    S.cmpMsg = ok ? '✓ คัดลอกผลเทียบแล้ว นำไปวางในไลน์/ข้อความได้เลย' : ''; render(); if(!ok) alert('คัดลอกไม่สำเร็จ');
  }
  async function runCompare(silent){
    if(S.busy) return;
    const todo = [];
    S.cmp.forEach((c,i)=>c.actions.forEach(a=>{ if(S.sel[i+':'+a.type]) todo.push({ c, a }); }));
    if(!todo.length) return;
    if(silent!==true && !confirm('จะดำเนินการ '+todo.length+' รายการที่เลือก (สร้างใบที่ขาด / เติมวัสดุที่ไม่มีในใบ พร้อมตัดคลัง)\nใบเดิมไม่ถูกลบหรือแก้ส่วนอื่น\n\nต้องการดำเนินการต่อหรือไม่?')) return;
    S.busy = true;
    let made = 0, filled = 0; const failed = [];
    for(const t of todo){
      try{
        if(t.a.type==='days'){
          for(const it of t.a.items){
            const rec = it.rec; const orderId = FBL.newId('daily_work_orders'); rec.__backendId = orderId;
            const ops = [{ action:'add', table:'daily_work_orders', data:dwoToApi(rec) }].concat(stockOps(rec, orderId));
            const results = await apiBatch(ops); applySubsys3BatchResult(ops, results);
            dailyWorkOrders.push(rec); made++;
          }
        } else {
          const old = t.a.target;
          if(!dailyWorkOrders.some(d=>d.__backendId===old.__backendId)) throw new Error('ไม่พบใบเดิม');
          const merged = Object.assign({}, old, { parts:(old.parts||[]).concat(t.a.parts), note:stripMatFlag(old.note) });
          const newId = FBL.newId('daily_work_orders'); merged.__backendId = newId;
          const delOps = [{ action:'delete', table:'daily_work_orders', id:old.__backendId }]; (await buildSubsys3DeleteOps(old.__backendId, true)).forEach(o=>delOps.push(o));
          const prevRef = await previousRefs([old]);
          const ops = [{ action:'add', table:'daily_work_orders', data:dwoToApi(merged) }].concat(stockOps(merged, newId, prevRef), delOps);
          const results = await apiBatch(ops); applySubsys3BatchResult(ops, results);
          const k = dailyWorkOrders.findIndex(x=>x.__backendId===old.__backendId); if(k>-1) dailyWorkOrders.splice(k,1);
          dailyWorkOrders.push(merged); filled += t.a.parts.length;
        }
      }catch(e){ failed.push(t.c.label+' — '+(e&&e.message?e.message:e)); }
    }
    dailyWorkOrders.forEach((r,i)=>{ r.no = i+1; });
    S.busy = false; renderAll();
    await rebuild();
    S.cmpMsg = 'ดำเนินการแล้ว: สร้างใบที่ขาด '+made+' ใบ · เติมวัสดุ '+filled+' รายการ'+(failed.length?' · ไม่สำเร็จ '+failed.length+' ('+failed.join(' ; ')+')':'');
    render();
  }
  function setMonth(v){ S.importMk = v; rebuild(); }
  function again(){ S.parsed = []; S.skipped = []; S.plan = null; S.result = null; render(); }

  /* ---------- บันทึก ---------- */
  /* prevRef = เลขที่ใบเดิมของใบที่ถูกแทนที่ (วัน+เครื่อง/วัสดุเดียวกัน) เก็บไว้ใส่กลับ จะได้ไม่ต้องคีย์เลขที่ใบใหม่ */
  function stockOps(rec, orderId, prevRef){
    prevRef = prevRef || { fuel:{}, mat:{} };
    const fuelTx = rec.vehicles.filter(r=>r.liters>0).map(r=>({ date:rec.date, fuelType:r.fuelType, kind:'issue', liters:r.liters, vehicle:r.label, note:'เบิกตามใบสั่งการรายวัน', sourceDailyId:orderId, ref:prevRef.fuel[r.label+'|'+rec.date] }));
    const materialTx = rec.parts.map(p=>({ date:rec.date, itemCode:p.code, kind:'issue', qty:p.qty, note:'เบิกตามใบสั่งการรายวัน', sourceDailyId:orderId, ref:prevRef.mat[p.code+'|'+rec.date] }));
    return buildSubsys3AddOps(fuelTx, materialTx);
  }
  async function previousRefs(targets){
    const out = { fuel:{}, mat:{} };
    for(const t of targets){
      const found = await FBL.findDailyOrderTx(t.__backendId);
      found.fuel.forEach(x=>{ if(x.ref) out.fuel[x.vehicleId+'|'+x.date] = x.ref; });
      found.material.forEach(x=>{ if(x.refNo) out.mat[x.materialId+'|'+x.date] = x.refNo; });
    }
    return out;
  }
  /* EC 1-W: ชั่วโมงเครื่องจักรของกรม (รวมทั้งช่วง) แบ่งเท่ากันทุกวัน บันทึกเป็นชั่วโมงปฏิบัติงาน "W" ของเครื่อง/วันนั้น
     (รวมทุกแผนที่ใช้เครื่องเดียวกันวันเดียวกัน) — ใส่ทับเฉพาะช่อง W ไม่แตะช่องอื่นของแถวเดิม */
  function buildEc1w(){
    const map = {};
    S.parsed.forEach(a=>{
      const dates = Array.from(new Set(a.dates.map(iso).filter(Boolean))).filter(d=>!dwIsOffDay(d)).sort();   /* ชั่วโมงเครื่องจักรลงเฉพาะวันทำการ */
      if(!dates.length) return;
      a.machines.forEach(m=>{
        const v = matchVehicle(m.no); if(!v || !(m.hours>0)) return;
        const arr = splitEven(m.hours, dates.length);
        dates.forEach((d,i)=>{
          if(typeof ledgerLocks!=='undefined' && ledgerLocks[d.slice(0,7)]) return;
          const k = v.label+'|'+d; const o = map[k] || (map[k] = { vehicleId:v.label, date:d, hrW:0 });
          o.hrW = r2(o.hrW + arr[i]);
        });
      });
    });
    return Object.values(map);
  }
  async function writeEc1w(rows){
    if(!rows.length) return { n:0 };
    if(!(FBL.canWriteTable && FBL.canWriteTable('machinery_logs'))) return { n:0, note:'บัญชีนี้ไม่มีสิทธิ์แก้ไข EC 1-W (ระบบที่ 3) — ข้ามขั้นตอนบันทึกชั่วโมงเครื่องจักร' };
    const dates = rows.map(r=>r.date).sort();
    let existing = [];
    try{ existing = await FBL.apiQueryRange('machinery_logs', 'date', dates[0], dates[dates.length-1]+''); }
    catch(e){ return { n:0, note:'อ่านข้อมูล EC 1-W เดิมไม่ได้ — ข้ามขั้นตอนบันทึกชั่วโมงเครื่องจักร ('+(e&&e.message?e.message:e)+')' }; }
    const byKey = {}; existing.forEach(l=>{ byKey[l.vehicleId+'|'+l.date] = l; });
    const ops = rows.map(r=>{
      const ex = byKey[r.vehicleId+'|'+r.date];
      return ex ? { action:'update', table:'machinery_logs', data:{ id:ex.id, hrW:r.hrW } }
                : { action:'add', table:'machinery_logs', data:{ vehicleId:r.vehicleId, date:r.date, hrW:r.hrW, dayOff:false } };
    });
    let n = 0;
    try{ for(let i=0;i<ops.length;i+=120){ await apiBatch(ops.slice(i,i+120)); n += Math.min(120, ops.length-i); } }
    catch(e){ return { n, note:'บันทึก EC 1-W ได้ '+n+' จาก '+ops.length+' แถว แล้วหยุด: '+(e&&e.message?e.message:e) }; }
    return { n };
  }
  async function run(){
    if(S.busy || !S.plan || !S.plan.items.length) return;
    const p = S.plan;
    if(p.replaceCount && !confirm('มีใบสั่งการเดิมที่คีย์เองไว้ '+p.replaceCount+' ใบ (วัน/รหัสงาน/สายทางเดียวกัน) จะถูกลบและแทนที่ด้วยข้อมูลจากกรม พร้อมรายการตัดคลังของใบเดิม\n\nต้องการนำเข้าต่อหรือไม่?')) return;
    S.busy = true;
    const created = new Set();
    const res = { created:0, replaced:0, failed:[], attn:[] };
    for(let i=0;i<p.items.length;i++){
      const it = p.items[i], rec = it.rec;
      render(null, 'กำลังนำเข้า '+(i+1)+' / '+p.items.length+' ... ('+dateTh(rec.date)+' '+it.label+')');
      try{
        const orderId = FBL.newId('daily_work_orders');
        rec.__backendId = orderId;
        // ใบเดิมที่คีย์เอง (ไม่ใช่ที่นำเข้ามา และไม่ใช่ที่เพิ่งสร้างในรอบนี้) ที่ซ้ำ วัน/รหัสงาน/สายทาง
        const targets = dailyWorkOrders.filter(d=>d.date===rec.date && d.code===rec.code && String(d.route||'')===String(rec.route||'') && !created.has(d.__backendId) && !TOKEN_RE.test(String(d.note||'')));
        const delOps = [];
        for(const t of targets){ delOps.push({ action:'delete', table:'daily_work_orders', id:t.__backendId }); (await buildSubsys3DeleteOps(t.__backendId, true)).forEach(o=>delOps.push(o)); }
        const prevRef = targets.length ? await previousRefs(targets) : undefined;
        const ops = [{ action:'add', table:'daily_work_orders', data:dwoToApi(rec) }].concat(stockOps(rec, orderId, prevRef), delOps);
        const results = await apiBatch(ops);
        applySubsys3BatchResult(ops, results);
        targets.forEach(t=>{ const k = dailyWorkOrders.findIndex(x=>x.__backendId===t.__backendId); if(k>-1) dailyWorkOrders.splice(k,1); });
        dailyWorkOrders.push(rec);
        created.add(orderId); res.created++; res.replaced += targets.length;
        const msgs = it.issues.filter(x=>x.t==='attn').map(x=>x.msg);
        if(msgs.length) res.attn.push({ id:orderId, date:rec.date, code:rec.code, msgs });
      }catch(e){
        res.failed.push(dateTh(rec.date)+' · '+it.label+' — '+(e&&e.message?e.message:e));
      }
    }
    dailyWorkOrders.forEach((r,i)=>{ r.no = i+1; });
    if(S.ec1w){
      render(null, 'กำลังบันทึกชั่วโมงเครื่องจักร (EC 1-W)...');
      try{ res.ec1w = await writeEc1w(buildEc1w()); }catch(e){ res.ec1w = { n:0, note:'บันทึก EC 1-W ไม่สำเร็จ: '+(e&&e.message?e.message:e) }; }
    }
    S.busy = false; S.result = res; S.plan = null;
    renderAll();
    render();
  }
  function editOrder(id, fromCheck){
    const rec = dailyWorkOrders.find(d=>d.__backendId===id); if(!rec){ alert('ไม่พบใบสั่งการนี้ (อาจถูกแก้ไขหรือลบไปแล้ว)'); return; }
    if(fromCheck) closeCheck(); else { if(S.mode==='compare') S.keep = true; document.getElementById('doh-imp-overlay').classList.add('hidden'); }
    editDailyEntry(rec.no);
  }

  /* ---------- ข้อสังเกตของใบที่นำเข้าจากกรม (อ่านจากหมายเหตุของใบ) ---------- */
  const FLAG = '⚠ต้องตรวจ: ';
  const CK = { mk:'' };
  /* ผู้ที่มีบันทึกลาในวันนั้น แต่ถูกลงว่าทำงานในใบ — ตรวจสดจากข้อมูลการลาปัจจุบัน (ครอบคลุมใบที่นำเข้าไว้ก่อนด้วย) */
  function leaveConflicts(d){
    const names = Array.isArray(d.staff) ? d.staff : [];
    try{ return dwLeaveBlockers(d.code, names, d.date); }catch(e){ return []; }
  }
  /* ข้อความ "ไม่พบวัสดุ …" ในหมายเหตุ: ตรวจสดกับทะเบียนพัสดุ+การจับคู่ที่จำไว้ — วัสดุที่จับคู่/เพิ่มเข้าทะเบียนแล้วไม่ถือเป็นจุดต้องตรวจอีก
     (ชื่อวัสดุคั่นด้วย "," แต่ชื่ออาจมีจุลภาคในตัวเลข เช่น "แบบที่ 7,8,9" → ท่อนที่ขึ้นต้นด้วยตัวเลขต่อกลับเข้าท่อนก่อนหน้า) */
  function stillMissingMats(txt){
    const parts = [];
    String(txt).split(',').forEach(s=>{ if(parts.length && /^\s*\d/.test(s)) parts[parts.length-1] += ','+s; else parts.push(s); });
    return parts.map(s=>s.trim()).filter(Boolean).filter(nm=>{ try{ return !matchMaterial(nm); }catch(e){ return true; } });
  }
  function ckProbs(d){
    const n = String(d.note||''), at = n.indexOf(FLAG);
    const probs = [];
    (at<0 ? [] : n.slice(at+FLAG.length).split(' ; ')).map(s=>s.trim()).filter(Boolean).forEach(p=>{
      const m = p.match(/^ไม่พบวัสดุ(?:ในทะเบียน\(ไม่ตัดคลัง\))?\s+([\s\S]+)$/);
      if(!m){ probs.push(p); return; }
      const left = stillMissingMats(m[1]);
      if(left.length) probs.push('ไม่พบวัสดุ '+left.join(', '));
    });
    /* ใบที่นำเข้าจากกรม: ธงเปล่า (เวอร์ชันเก่า) เดิมเกิดจากเทียบวันลากับรายชื่อทั้งแผนที่ใส่ทุกวัน จึงไม่ถือเป็นจุดต้องตรวจ · เรื่องลาของใบนำเข้าใช้ข้อความที่ระบบเขียนตอนนำเข้าเท่านั้น */
    if(TOKEN_RE.test(n)) return probs;
    const lv = leaveConflicts(d);
    if(lv.length && !probs.some(p=>p.indexOf('บันทึกลา')>=0)) probs.push('มีบันทึกลาวันนี้แต่ลงว่าทำงาน: '+lv.join(', '));
    return probs;
  }
  /* ข้อสังเกตของใบที่นำเข้าจากกรม (22 พ.ย. 2569): หน้าต่าง/ปุ่ม "จุดที่ต้องตรวจสอบ" ถูกยุบรวมเข้าการตรวจรายวันของหน้าใบสั่งการ
     หน้าใบสั่งการเรียก DohImp.orderProbs(d) แล้วรวมกับข้อสังเกตอื่น (ลา/ชื่อซ้ำ) → กรอบแดง + ต้องกรอกเหตุผลรับทราบก่อนติ๊กตรวจ
     คืนเฉพาะเรื่องที่เขียนไว้ตอนนำเข้า (ไม่พบเครื่องจักร/วัสดุในทะเบียน, กรมมีค่าตอบแทน-ค่าใช้สอย-ล่วงเวลา) ; ไม่รวมเรื่องลา เพราะหน้าใบสั่งการตรวจเองอยู่แล้ว ;
     วัสดุที่จับคู่/เพิ่มเข้าทะเบียนแล้วจะหายไปเอง */
  function orderProbs(d){
    if(!d || !TOKEN_RE.test(String(d.note||''))) return [];
    return ckProbs(d).filter(p=>p.indexOf('บันทึกลา')<0);
  }

  function setEc1w(v){ S.ec1w = !!v; }
  window.DohImp = { openImport, close, onFiles, setMonth, run, again, editOrder, setEc1w, setOpt, orderProbs, setMode, togAct, copyCompare, copySecImg, runCompare, togFuel, togFuelAll,addMissing, pickExisting, pickInput, pickKey, pickChoose, pickClose };
})();
