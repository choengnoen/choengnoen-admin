/* ============================================================
   staff-export.js — หน้าต่าง "ดาวน์โหลดข้อมูลบุคลากร" (Excel) ของ choengnoen1-saraban.html
   ------------------------------------------------------------
   เลือกชุดข้อมูลตามการใช้งาน → เลือกคน → ปรับหัวข้อ → ดูตัวอย่าง → ดาวน์โหลด
   รูปแบบไฟล์ตามที่ผู้ใช้จัดเอง (27 พ.ย. 2569): TH SarabunPSK 18, หัวเรื่อง 3 บรรทัด, ตารางเส้นบาง
   ใช้ข้อมูล/ฟังก์ชันของหน้า: staff, PTYPE_ORDER, execRoleOfStaff, LaborCalc ฯลฯ (เรียกตอนกดปุ่มเท่านั้น)
   ข้อมูลอ่อนไหว: เลือกได้เฉพาะผู้มีสิทธิ์แก้ไขแท็บบุคลากร (__canSeeIdCard)
   — เป็นการกันการดาวน์โหลดทีละมาก ๆ ในหน้าเว็บ ; การกันการอ่านจริงอยู่ที่ firestore.rules
   ============================================================ */
(function(){
  const STATS = [['ok','ปฏิบัติงาน'],['resigned','ลาออก'],['retired','เกษียณอายุ']];
  const STATUS_TEXT = Object.fromEntries(STATS);
  const EXEC_ABBR = {head:'หน.หมวด', assist:'ผช.หมวด'};
  const ORG = 'หมวดทางหลวงเชิงเนิน';
  const SIZES = ['S','M','L','XL','2XL','3XL','4XL','5XL'];

  const thDate = iso => iso ? __fmtDateBE(iso) : '';
  function posText(s){
    const r = execRoleOfStaff(s), tags = [];
    if(r) tags.push(EXEC_ABBR[r]);
    if(__isGuard(s)) tags.push('ยาม');
    else if(s.duty) tags.push(String(s.duty).trim());       // หน้าที่พิเศษแบบเก่า (ข้อมูลเดิม) ที่ไม่ใช่ยาม
    if(s.dutyNote) tags.push(String(s.dutyNote).trim());
    const base = String(s.role||'').trim();
    return [base, ...tags.filter(Boolean).map(t=>`(${t})`)].filter(Boolean).join(' ');
  }
  function serviceText(s){
    if(!s.startDate) return '';
    const end = s.status==='resigned' ? s.resignedDate : s.status==='retired' ? s.retiredDate : null;
    if(s.status!=='ok' && !end) return '';
    if(s.startDate > (end || __todayISO())) return '';
    return execDuration(s.startDate, end);
  }

  /* หัวข้อ: g=กลุ่ม, w=ความกว้างคอลัมน์ Excel, lock=ข้อมูลอ่อนไหว, blank=ช่องว่างไว้เขียน, nocheck=ไม่นับว่า "ยังว่าง" */
  const COLS = [
    {k:'nick',   g:0, t:'ชื่อเล่น', w:14, v:s=>s.nickname},
    {k:'pos',    g:0, t:'ตำแหน่ง', w:38, v:posText},
    {k:'type',   g:0, t:'ประเภทบุคลากร', w:20, v:s=>s.ptype},
    {k:'status', g:0, t:'สถานะ', w:15, v:s=>STATUS_TEXT[s.status] || ''},
    {k:'edu',    g:0, t:'วุฒิการศึกษา', w:20, v:s=>s.education},
    {k:'start',  g:1, t:'วันที่เริ่มงาน', w:18, v:s=>thDate(s.startDate)},
    {k:'service',g:1, t:'อายุงาน', w:24, v:serviceText, nocheck:true},
    {k:'rate',   g:1, t:'ค่าจ้าง/วัน', w:15, lock:true, nocheck:true, center:true, v:s=>Number(LaborCalc.rateOn(s, __todayISO())) || ''},
    {k:'birth',  g:1, t:'วันเกิด', w:18, lock:true, v:s=>thDate(s.birth)},
    {k:'age',    g:1, t:'อายุ (ปี)', w:11, center:true, nocheck:true, v:s=>{ const a = ageFromBirth(s.birth); return a===null ? '' : a; }},
    {k:'retire', g:1, t:'วันเกษียณ', w:18, v:s=>thDate(__retirementDate(s))},
    {k:'phone',  g:2, t:'เบอร์โทร', w:18, v:s=>s.phone ? __fmtPhone(s.phone) : ''},
    {k:'ec',     g:2, t:'ผู้ติดต่อฉุกเฉิน', w:30, lock:true, v:s=>s.emergencyContact},
    {k:'ecp',    g:2, t:'เบอร์ฉุกเฉิน', w:18, lock:true, v:s=>s.emergencyPhone ? __fmtPhone(s.emergencyPhone) : ''},
    {k:'addr',   g:2, t:'ที่อยู่', w:48, lock:true, v:s=>s.address},
    {k:'blood',  g:3, t:'กรุ๊ปเลือด', w:12, lock:true, center:true, v:s=>s.bloodType},
    {k:'shirt',  g:3, t:'ไซส์เสื้อ', w:12, center:true, v:s=>s.shirt},
    {k:'med',    g:3, t:'การรักษาพยาบาล', w:28, lock:true, v:s=>s.med},
    {k:'sign',   g:3, t:'ลายมือชื่อ', w:28, blank:true},
    {k:'note',   g:3, t:'หมายเหตุ', w:20, blank:true},
    {k:'idcard', g:4, t:'เลขบัตรประชาชน', w:23, lock:true, v:s=>s.idCard ? __fmtIdCard(s.idCard) : ''},
    {k:'bank',   g:4, t:'เลขบัญชีธนาคาร', w:22, lock:true, v:s=>s.bankAcc}
  ];
  const GROUPS = ['ทั่วไป','การจ้างงาน','การติดต่อ','สวัสดิการ / ช่องว่าง','เลขสำคัญ'];

  const PRESETS = [
    {k:'roster', n:'รายชื่อเจ้าหน้าที่', d:'ชื่อ ตำแหน่ง ประเภท', cols:['pos','type'], title:'รายชื่อเจ้าหน้าที่'},
    {k:'phone',  n:'เบอร์โทรติดต่อ', d:'ชื่อเล่น เบอร์โทร', cols:['nick','pos','phone'], title:'เบอร์โทรศัพท์เจ้าหน้าที่'},
    {k:'emer',   n:'ติดต่อฉุกเฉิน', d:'กรุ๊ปเลือด ผู้ติดต่อ', cols:['nick','phone','ec','ecp','blood','med'], title:'ข้อมูลติดต่อกรณีฉุกเฉิน', lock:true},
    {k:'sign',   n:'ใบลงลายมือชื่อ', d:'ประชุม อบรม รับของ', cols:['pos','sign','note'], title:'ใบลงลายมือชื่อ'},
    {k:'shirt',  n:'สั่งเสื้อ', d:'ไซส์ และยอดรวม', cols:['nick','shirt','note'], title:'รายชื่อและขนาดเสื้อ'},
    {k:'wage',   n:'ค่าจ้างและบัญชี', d:'ค่าจ้าง เลขบัญชี', cols:['pos','start','rate','bank'], title:'อัตราค่าจ้างและบัญชีธนาคาร', lock:true, types:['ลูกจ้างชั่วคราว']},
    {k:'retire', n:'อัตรากำลังและเกษียณ', d:'อายุ อายุงาน', cols:['pos','type','edu','service','age','retire'], title:'อัตรากำลังและกำหนดเกษียณอายุ'},
    {k:'custom', n:'กำหนดเอง', d:'เลือกหัวข้อเอง', title:'ข้อมูลบุคลากร'}
  ];

  let st = null;   // สถานะของหน้าต่าง {preset, cols:Set, types:Set, stats:Set, title, titleEdited, busy}
  const $ = id => document.getElementById(id);
  const canSensitive = () => __canSeeIdCard();
  const onlyActive = () => st.stats.size===1 && st.stats.has('ok');
  const useCols = () => COLS.filter(c=>st.cols.has(c.k) && (!c.lock || canSensitive()));
  const typeOk = s => st.types.has(s.ptype) || (!PTYPE_ORDER.includes(s.ptype) && st.types.size===PTYPE_ORDER.length);

  // ลำดับเดิมของระบบ: ผู้บริหาร (หัวหน้า → ผู้ช่วย) แล้วตามประเภท — ภายในกลุ่มคงลำดับเดิมในฐานข้อมูล
  function people(){
    const rank = s=>{ const r = s.status==='ok' && execRoleOfStaff(s); return r==='head' ? 0 : r==='assist' ? 1 : 2; };
    const tier = s=>{ const i = PTYPE_ORDER.indexOf(s.ptype); return i===-1 ? PTYPE_ORDER.length : i; };
    return staff.filter(s=>st.stats.has(s.status) && typeOk(s)).sort((a,b)=> rank(a)-rank(b) || tier(a)-tier(b));
  }
  function defaultTitle(){
    const p = PRESETS.find(x=>x.k===st.preset);
    return `${p.title} ${ORG}` + (st.preset==='roster' && onlyActive() ? ' (ปฏิบัติงานอยู่ปัจจุบัน)' : '');
  }
  const subTitle = list => `ข้อมูล ณ วันที่ ${__fmtDateBE(__todayISO())} · รวม ${list.length} คน`;
  const countText = list => '(' + PTYPE_ORDER.map(p=>`${p} ${list.filter(s=>s.ptype===p).length}`).join(' · ') + ')';
  function sizeSummary(list){
    const known = list.map(s=>String(s.shirt||'').trim() || 'ไม่ระบุ');
    const keys = [...SIZES, ...new Set(known.filter(x=>!SIZES.includes(x) && x!=='ไม่ระบุ')), 'ไม่ระบุ'];
    return keys.map(k=>[k, known.filter(x=>x===k).length]).filter(x=>x[1]);
  }
  const cellValue = (c, s) => c.blank ? '' : (c.v(s) ?? '');
  const widths = cols => [8.5, 34, ...cols.map(c=>c.w)];
  const isLandscape = cols => widths(cols).reduce((a,b)=>a+b,0) > 105;

  /* ---------- หน้าต่าง ---------- */
  const CSS = `
  #staff-export-modal .sx-presets{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding-bottom:12px;}
  #staff-export-modal .sx-preset{text-align:left;border:1.5px solid var(--line);background:#fff;border-radius:10px;padding:9px 11px;min-height:58px;cursor:pointer;font-family:inherit;}
  #staff-export-modal .sx-preset b{display:block;font:600 13.5px 'Kanit',sans-serif;color:var(--navy-900);}
  #staff-export-modal .sx-preset span{font-size:11.5px;color:var(--ink-400);}
  #staff-export-modal .sx-preset.on{border-color:var(--orange-500);background:#fff8f2;box-shadow:0 0 0 3px rgba(224,98,15,.12);}
  #staff-export-modal .sx-preset:disabled{opacity:.45;cursor:not-allowed;}
  #staff-export-modal .sx-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding-bottom:10px;}
  #staff-export-modal .sx-lb{font-size:12.5px;color:var(--ink-400);min-width:56px;}
  #staff-export-modal details{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin-top:12px;}
  #staff-export-modal summary{cursor:pointer;font-weight:700;font-size:14px;}
  #staff-export-modal .sx-cols{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-top:10px;}
  #staff-export-modal .sx-cols h5{margin:0 0 4px;font-size:12px;color:var(--ink-400);}
  #staff-export-modal .sx-cols label{display:flex;gap:6px;align-items:center;font-size:13px;padding:4px 0;cursor:pointer;}
  #staff-export-modal .sx-cols label.lock{color:var(--ink-400);cursor:not-allowed;}
  #staff-export-modal .sx-cols input{width:15px;height:15px;accent-color:var(--navy-700);margin:0;flex-shrink:0;}
  #staff-export-modal .sx-title{margin-bottom:10px;}
  #staff-export-modal .sx-sheet{border:1px solid var(--line);border-radius:8px;overflow:auto;max-height:300px;padding:10px 12px;margin-bottom:8px;background:#fff;}
  #staff-export-modal .sx-sheet p{margin:0;font-size:13.5px;}
  #staff-export-modal .sx-sheet table{width:100%;border-collapse:collapse;margin:6px 0 0;font-size:12.5px;white-space:nowrap;}
  #staff-export-modal .sx-sheet th,#staff-export-modal .sx-sheet td{border:1px solid #666;padding:3px 8px;background:#fff;color:#000;}
  #staff-export-modal .sx-sheet th{text-align:center;}
  #staff-export-modal .sx-sheet td.c{text-align:center;}
  #staff-export-modal .sx-sheet td.blank{min-width:140px;}
  #staff-export-modal .sx-sheet table.sx-size{width:auto;}
  #staff-export-modal .sx-notes{display:flex;flex-wrap:wrap;gap:6px;padding-bottom:12px;}
  #staff-export-modal .sx-count{margin-right:auto;font-size:13px;color:var(--ink-600);align-self:center;}
  @media (max-width:860px){ #staff-export-modal .sx-presets{grid-template-columns:repeat(2,1fr);} #staff-export-modal .sx-cols{grid-template-columns:repeat(3,1fr);} }`;

  function buildModal(){
    if($('staff-export-modal')) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const wrap = document.createElement('div');
    wrap.id = 'staff-export-modal';
    wrap.className = 'modal-overlay hidden no-print';
    wrap.innerHTML = `
      <div class="modal-box" style="max-width:960px;">
        <div class="modal-head">
          <div class="modal-head-icon" data-ic="down"></div>
          <h3>ดาวน์โหลดข้อมูลบุคลากร</h3>
          <button type="button" class="modal-close" data-close>✕</button>
        </div>
        <div class="modal-body sf-body">
          <div class="sf-sec"><h4><span class="n">1</span>ใช้ทำอะไร</h4><div class="sx-presets" id="sx-presets"></div></div>
          <div class="sf-sec"><h4><span class="n">2</span>เลือกคน</h4>
            <div class="sx-row" id="sx-types"></div><div class="sx-row" id="sx-stats"></div>
          </div>
          <details id="sx-colbox"><summary>ปรับหัวข้อข้อมูล (<span id="sx-ncol"></span>)</summary><div class="sx-cols" id="sx-cols"></div></details>
          <div class="sf-sec"><h4><span class="n">3</span>ตัวอย่างไฟล์</h4>
            <input class="edit-input sx-title" id="sx-title" aria-label="หัวเรื่องในไฟล์" maxlength="120">
            <div class="sx-sheet" id="sx-sheet"></div>
            <div class="sx-notes" id="sx-notes"></div>
          </div>
        </div>
        <div class="modal-foot">
          <span class="sx-count" id="sx-count"></span>
          <button type="button" class="btn btn-ghost" data-close>ยกเลิก</button>
          <button type="button" class="btn btn-primary" id="sx-dl">ดาวน์โหลด Excel</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);

    wrap.addEventListener('click', e=>{
      const b = e.target.closest('button');
      if(!b || b.disabled) return;
      const flip = (set, v)=> set.has(v) ? set.delete(v) : set.add(v);
      if(b.hasAttribute('data-close')) wrap.classList.add('hidden');
      else if(b.id==='sx-dl') download();
      else if(b.dataset.p) setPreset(b.dataset.p);
      else if(b.dataset.t){ flip(st.types, b.dataset.t); render(); }
      else if(b.dataset.s){
        flip(st.stats, b.dataset.s);
        // มีคนที่พ้นสภาพปนอยู่ → ใส่คอลัมน์สถานะให้เอง ไม่งั้นแยกไม่ออก
        if(onlyActive()) st.cols.delete('status'); else st.cols.add('status');
        render();
      }
    });
    wrap.addEventListener('change', e=>{
      const k = e.target.dataset.c;
      if(!k) return;
      if(e.target.checked) st.cols.add(k); else st.cols.delete(k);
      st.preset = 'custom';
      render();
    });
    $('sx-title').addEventListener('input', e=>{ st.title = e.target.value; st.titleEdited = true; renderSheet(); });
  }

  function setPreset(k){
    const p = PRESETS.find(x=>x.k===k);
    if(!p || (p.lock && !canSensitive())) return;
    st.preset = k;
    st.titleEdited = false;
    if(p.cols){
      st.cols = new Set(p.cols);
      st.types = new Set(p.types || PTYPE_ORDER);
      if(!onlyActive()) st.cols.add('status');
    }
    $('sx-colbox').open = k==='custom';
    render();
  }

  function render(){
    const chip = (attr, val, text, on)=> `<button type="button" class="lr-filter-btn${on?' active':''}" data-${attr}="${esc(val)}" aria-pressed="${on}">${text}</button>`;
    $('sx-presets').innerHTML = PRESETS.map(p=>{
      const off = p.lock && !canSensitive();
      return `<button type="button" class="sx-preset${p.k===st.preset?' on':''}" data-p="${p.k}"${off?' disabled title="เฉพาะผู้มีสิทธิ์แก้ไขแท็บบุคลากร"':''}><b>${p.n}${off?' 🔒':''}</b><span>${p.d}</span></button>`;
    }).join('');
    $('sx-types').innerHTML = '<span class="sx-lb">ประเภท</span>' + PTYPE_ORDER.map(t=>
      chip('t', t, `${t} <span class="n">${staff.filter(s=>s.ptype===t && st.stats.has(s.status)).length}</span>`, st.types.has(t))).join('');
    $('sx-stats').innerHTML = '<span class="sx-lb">สถานะ</span>' + STATS.map(([k,t])=>chip('s', k, t, st.stats.has(k))).join('');
    $('sx-cols').innerHTML = GROUPS.map((g,i)=>`<div><h5>${g}</h5>${COLS.filter(c=>c.g===i).map(c=>{
      const off = c.lock && !canSensitive();
      return `<label class="${off?'lock':''}"${off?' title="เฉพาะผู้มีสิทธิ์แก้ไขแท็บบุคลากร"':''}><input type="checkbox" data-c="${c.k}"${st.cols.has(c.k)&&!off?' checked':''}${off?' disabled':''}>${c.t}${off?' 🔒':''}</label>`;
    }).join('')}</div>`).join('');
    $('sx-ncol').textContent = useCols().length + ' หัวข้อ';
    if(!st.titleEdited) st.title = defaultTitle();
    $('sx-title').value = st.title;
    renderSheet();
  }

  function renderSheet(){
    const list = people(), cols = useCols();
    let html = '';
    if(st.cols.has('shirt') && list.length){
      const sz = sizeSummary(list);
      html += `<p>แผ่นงานที่ 2 : สรุปไซส์เสื้อ</p><table class="sx-size"><tr><th>ไซส์</th>${sz.map(x=>`<th>${esc(x[0])}</th>`).join('')}</tr><tr><td>จำนวน</td>${sz.map(x=>`<td class="c">${x[1]}</td>`).join('')}</tr></table><br>`;
    }
    html += `<p>${esc(st.title)}</p><p>${subTitle(list)}</p><p>${countText(list)}</p>
      <table><tr><th>ลำดับ</th><th>ชื่อ-สกุล</th>${cols.map(c=>`<th>${c.t}</th>`).join('')}</tr>
      ${list.map((s,i)=>`<tr><td class="c">${i+1}</td><td>${esc(s.name||'')}</td>${cols.map(c=>`<td class="${c.blank?'blank':c.center?'c':''}">${esc(String(cellValue(c,s)))}</td>`).join('')}</tr>`).join('')}</table>`;
    $('sx-sheet').innerHTML = html;
    const notes = cols.filter(c=>!c.blank && !c.nocheck)
      .map(c=>[c.t, list.filter(s=>!cellValue(c,s)).length]).filter(x=>x[1])
      .map(x=>`<span class="pill pill-warn">${x[0]} ยังว่าง ${x[1]} คน</span>`);
    if(cols.some(c=>c.lock)) notes.unshift('<span class="pill pill-danger">มีข้อมูลส่วนบุคคล</span>');
    $('sx-notes').innerHTML = notes.join('');
    $('sx-count').textContent = `${list.length} คน · ${cols.length+2} คอลัมน์ · กระดาษ${isLandscape(cols)?'แนวนอน':'แนวตั้ง'}`;
    $('sx-dl').disabled = st.busy || !list.length;
  }

  /* ---------- ไฟล์ Excel ---------- */
  // ใช้ ExcelJS (SheetJS รุ่นฟรีเขียนฟอนต์/เส้นขอบไม่ได้) โหลดเมื่อกดดาวน์โหลดครั้งแรกเท่านั้น
  function loadExcelJS(){
    if(typeof ExcelJS!=='undefined') return Promise.resolve();
    return new Promise((ok, fail)=>{
      const sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
      sc.onload = ()=> typeof ExcelJS!=='undefined' ? ok() : fail(new Error('no ExcelJS'));
      sc.onerror = ()=>{ sc.remove(); fail(new Error('load failed')); };
      document.head.appendChild(sc);
    });
  }

  const FONT = {name:'TH SarabunPSK', size:18};
  const THIN = {style:'thin', color:{argb:'FF000000'}};
  const BORDER = {top:THIN, left:THIN, bottom:THIN, right:THIN};

  /* หัวเรื่อง 3 บรรทัดผสานเซลล์ + แถวว่าง + ตาราง ; TH SarabunPSK 18 ต้องสูงแถว ~28 จึงไม่ชิดเส้น */
  function addSheet(wb, name, headLines, header, rows, colDefs, landscape){
    const ws = wb.addWorksheet(name, {
      properties:{defaultRowHeight:28},
      pageSetup:{paperSize:9, orientation:landscape?'landscape':'portrait', fitToPage:true, fitToWidth:1, fitToHeight:0,
        margins:{left:0.7, right:0.7, top:0.75, bottom:0.75, header:0.3, footer:0.3}}
    });
    ws.columns = colDefs.map(c=>({width:c.w}));
    const HDR = headLines.length + 2; // แถวหัวตาราง
    headLines.forEach((t,i)=>{ ws.addRow([t]); ws.mergeCells(i+1, 1, i+1, colDefs.length); });
    ws.addRow([]);
    ws.addRow(header);
    rows.forEach(r=>ws.addRow(r));
    ws.eachRow({includeEmpty:true}, (row, rn)=>{
      row.height = rn===HDR-1 ? 12 : (rn<HDR ? 27 : 28);
      colDefs.forEach((def, i)=>{
        const cell = row.getCell(i+1);
        cell.font = FONT;
        if(rn<HDR-1) cell.alignment = {vertical:'middle', horizontal:'left'};
        if(rn>=HDR){
          cell.border = BORDER;
          cell.alignment = (rn===HDR || def.center) ? {vertical:'middle', horizontal:'center'} : {vertical:'middle', horizontal:'left', indent:1};
          // ข้อความยาว (เช่น ที่อยู่) ตัดขึ้นบรรทัดใหม่ และปล่อยให้แถวสูงตามจำนวนบรรทัด
          if(rn>HDR && String(cell.value??'').length > def.w){
            cell.alignment = Object.assign({}, cell.alignment, {wrapText:true});
            row.height = Math.max(row.height, 28 * Math.ceil(String(cell.value).length / def.w));
          }
        }
      });
    });
    ws.pageSetup.printTitlesRow = `${HDR}:${HDR}`; // หัวตารางซ้ำทุกหน้าเมื่อพิมพ์
    return ws;
  }

  function buildWorkbook(){
    const list = people(), cols = useCols();
    const wb = new ExcelJS.Workbook();
    const title = st.title.trim() || defaultTitle();
    const defs = [{w:8.5, center:true}, {w:34}, ...cols];
    addSheet(wb, st.preset==='roster' ? 'รายชื่อเจ้าหน้าที่' : PRESETS.find(p=>p.k===st.preset).n,
      [title, subTitle(list), countText(list)],
      ['ลำดับ','ชื่อ-สกุล', ...cols.map(c=>c.t)],
      list.map((s,i)=>[i+1, s.name||'', ...cols.map(c=>cellValue(c,s))]),
      defs, isLandscape(cols));
    if(cols.some(c=>c.k==='shirt')){
      const sz = sizeSummary(list);
      addSheet(wb, 'สรุปไซส์เสื้อ', [`สรุปไซส์เสื้อ ${ORG}`, subTitle(list)], ['ไซส์','จำนวน (คน)'],
        [...sz, ['รวม', list.length]], [{w:24, center:true}, {w:24, center:true}], false);
    }
    return wb;
  }
  function fileName(){
    const base = st.preset==='roster'
      ? 'รายชื่อเจ้าหน้าที่' + (onlyActive() ? '-ปฏิบัติงาน' : '')
      : PRESETS.find(p=>p.k===st.preset).n;
    return `${base}-${__todayISO()}.xlsx`;
  }

  async function download(){
    if(!st || st.busy || !people().length) return;
    st.busy = true;
    $('sx-dl').disabled = true;
    try{
      try{ await loadExcelJS(); }
      catch(e){ alert('โหลดไลบรารี Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); return; }
      const buf = await buildWorkbook().xlsx.writeBuffer();
      const blob = new Blob([buf], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName();
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
    }catch(err){
      console.error(err);
      alert('สร้างไฟล์ Excel ไม่สำเร็จ: ' + err.message);
    }finally{
      st.busy = false;
      $('sx-dl').disabled = !people().length;
    }
  }

  window.openStaffExport = function(){
    if(!staff.length){ alert('ยังไม่มีข้อมูลบุคลากร'); return; }
    buildModal();
    st = {preset:'roster', cols:new Set(), types:new Set(PTYPE_ORDER), stats:new Set(['ok']), title:'', titleEdited:false, busy:false};
    setPreset('roster');
    $('staff-export-modal').classList.remove('hidden');
  };
})();
