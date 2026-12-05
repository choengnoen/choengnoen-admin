/* ============================================================
   day-register.js — พ.1-02 / พ.1-03 แบบเดียวกับใบสั่งการรายวัน (5 ธ.ค. 2569)
   ทะเบียนรายวันทั้งเดือน → หน้าต่างเดียว (รายการของวัน ↔ รายละเอียด ↔ แก้ไข)
   ใช้ข้อมูล การคำนวณ ฉบับร่าง และการตรวจ/ล็อกวัน ของ choengnoen3-supplies.html ทั้งหมด
   (ตารางของวันยังวาดโดย renderReportMaterial / renderReportFuel เดิม)
   ============================================================ */
(function(){
  const $ = id => document.getElementById(id);
  const modal = $('ldr-overlay');
  if(!modal) return;
  const el = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  const isoOf = (mk, d) => mk+'-'+String(d).padStart(2,'0');
  const isOff = iso => { const w = new Date(iso+'T00:00:00').getDay(); return w===0 || w===6 || !!THAI_HOLIDAYS[iso]; };
  const dayText = iso => { const d = new Date(iso+'T00:00:00'); return `วัน${FUEL_WEEKDAY_FULL[d.getDay()]}ที่ ${d.getDate()} ${monthNamesTh[d.getMonth()]} ${d.getFullYear()+543}`; };
  const PILL = {ok:'pill-ok', bad:'pill-danger', wait:'pill-warn', none:'pill-neutral'};
  const LABEL = {ok:'ยืนยันแล้ว', bad:'ผิดปกติ', wait:'ยังไม่เสร็จ', none:'ไม่มีรายการ'};

  /* ---------- ตั้งค่าของแต่ละแท็บ ---------- */
  const TABS = {
    mat: {
      panel:'panel-report', short:'พ.1-02', wrap:'rep-mat-grid-wrap', chip:'draft-mat-chip', rowAttr:'mlabel', delSel:'[data-mdel]',
      cols:['รายการเบิก','ตรวจแล้ว'],
      mk:()=>currentMatMk(), day:()=>matCheckDay, go:iso=>matGoDate(iso), rec:iso=>matDayRec(iso), status:iso=>matCalDayStatus(iso),
      cells:(iso, s)=>[s.total+' รายการ', s.ck+'/'+s.total],
      toggle:(iso, id)=>toggleMatRowCheck(iso, id), confirm:iso=>confirmMatDay(iso), unlock:iso=>unlockMatDay(iso),
      rerender:()=>renderReportMaterial(currentMatMk()),
      figs:[[2,'พัสดุ'],[6,'เบิกวันนี้'],[5,'เบิกครั้งล่าสุด'],[7,'คงเหลือหลังเบิก']],
      list:[[1,'ผู้เบิก'],[3,'หน่วย'],[4,'ประเภทบัญชี'],[6,'จำนวนเบิก'],[8,'ผลตรวจ']]
    },
    fuel: {
      panel:'panel-reportfuel', short:'พ.1-03', wrap:'rep-fuel-grid-wrap', chip:'draft-fuel-chip', rowAttr:'flabel', delSel:'[data-fdel]',
      cols:['รถที่เบิก','ตรวจแล้ว','ดีเซล (ล.)','เบนซิน (ล.)'],
      mk:()=>currentFuelMk(), day:()=>fuelCheckDay, go:iso=>fuelGoDate(iso), rec:iso=>fuelDayRec(iso), status:iso=>fuelCalDayStatus(iso),
      cells:(iso, s)=>{
        const rows = fuelDayRows(iso, ['ดีเซล','เบนซิน'], '', false).filter(r=>r.lit>0);
        const lit = ft => { const v = rows.filter(r=>r.ft===ft).reduce((a,r)=>a+r.lit,0); return v ? fmtNum(v,1) : '—'; };
        return [s.total+' คัน', s.ck+'/'+s.total, lit('ดีเซล'), lit('เบนซิน')];
      },
      toggle:(iso, id)=>toggleFuelRowCheck(iso, id), confirm:iso=>confirmFuelDay(iso), unlock:iso=>unlockFuelDay(iso),
      rerender:()=>renderReportFuel(currentFuelMk()),
      figs:[[2,'รถ / เครื่องจักร'],[4,'เบิกครั้งนี้ (ลิตร)'],[7,'ระยะทาง'],[3,'เบิกครั้งล่าสุด']],
      list:[[1,'ผู้เบิก'],[4,'จำนวน (ลิตร)'],[5,'เลขไมล์ครั้งก่อน'],[6,'เลขไมล์ครั้งนี้'],[8,'ผลตรวจ']]
    }
  };

  /* ---------- สไตล์ ---------- */
  const M = '#ldr-overlay';
  document.head.appendChild(el(`<style>
    .ldr-reg table{width:100%;border-collapse:collapse;}
    .ldr-reg th,.ldr-reg td{text-align:center;}
    .ldr-reg th.l,.ldr-reg td.l{text-align:left;}
    .ldr-reg tbody tr[data-iso]{cursor:pointer;}
    .ldr-reg tbody td{height:44px;}
    .ldr-reg tbody tr:hover td{background:#fdf1de;}
    .ldr-reg tbody tr.off td{background:var(--paper-50);color:var(--ink-400);height:30px;padding-top:4px;padding-bottom:4px;}
    .ldr-reg tbody tr.today td{background:#fff6ec;}
    .ldr-reg tbody tr.today td:first-child{box-shadow:inset 4px 0 0 var(--orange-500);}
    .ldr-date{white-space:nowrap;}
    .ldr-wd{display:inline-block;width:78px;margin-right:12px;text-align:left;}
    .ldr-reg td .ldr-wd{padding:2px 0;border-radius:7px;text-align:center;font-size:12.5px;font-weight:600;background:var(--paper-100);color:var(--ink-600);}
    .ldr-reg tr.off td .ldr-wd{background:transparent;color:var(--ink-400);font-weight:400;}
    .ldr-reg tr.today td .ldr-wd{background:var(--orange-500);color:#fff;}
    .ldr-reg td.ldr-note{font-size:12.5px;white-space:normal;min-width:150px;}
    .ldr-draft{color:#8a5a10;font-weight:700;}
    .ldr-foot{padding:10px 20px 14px;font-size:12px;color:var(--ink-400);}

    ${M}{z-index:45;align-items:flex-start;padding:20px;overflow:hidden;}
    .ldr-box{width:100%;max-width:1180px;max-height:calc(100vh - 40px);min-height:min(420px, calc(100vh - 40px));display:flex;flex-direction:column;background:var(--paper-50);border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35);}
    .ldr-box.is-detail{max-width:1040px;}
    .ldr-hd{display:flex;align-items:center;gap:10px;padding:12px 16px;background:var(--navy-900);color:#fff;flex:none;}
    .ldr-hd .t{flex:1;text-align:center;min-width:0;}
    .ldr-hd .t b{display:block;font:600 19px/1.35 'Kanit',sans-serif;}
    .ldr-hd .t small{display:block;font-size:12.5px;color:#c4d2e0;}
    .ldr-nav{min-width:44px;height:44px;flex:none;border-radius:12px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;font-size:20px;font-family:'Sarabun',sans-serif;cursor:pointer;}
    .ldr-nav.wide{font-size:13px;font-weight:600;padding:0 12px;}
    .ldr-nav:disabled{opacity:.3;cursor:default;}
    .ldr-bd{flex:1 1 auto;min-height:0;overflow-y:auto;padding:16px 20px;}
    .ldr-ft{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 16px;background:#fff;border-top:1px solid var(--line);flex:none;}
    .ldr-ft .sp{flex:1;}
    .ldr-ft .btn{min-height:42px;}
    .ldr-ft .btn[disabled]{opacity:.4;cursor:not-allowed;}
    .ldr-lock{font-size:12.5px;color:var(--ink-400);}
    ${M} .ldr-off{display:none !important;}

    .ldr-det{display:flex;flex-direction:column;gap:12px;}
    .ldr-top{display:grid;grid-template-columns:minmax(0,2fr) repeat(3,minmax(0,1fr));background:#fff;border:1px solid var(--line);border-radius:14px;}
    .ldr-fig{padding:12px 16px;min-width:0;}
    .ldr-fig + .ldr-fig{border-left:1px solid var(--paper-100);}
    .ldr-fig small{display:block;font-size:12px;color:var(--ink-400);}
    .ldr-fig b{display:block;font:600 18px/1.4 'Kanit',sans-serif;color:var(--navy-900);overflow-wrap:anywhere;}
    .ldr-fig em{display:block;font-style:normal;font-size:11.5px;color:var(--ink-400);}
    .ldr-sheet{background:#fff;border:1px solid var(--line);border-radius:14px;}
    .ldr-row{display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;padding:12px 16px;}
    .ldr-row + .ldr-row{border-top:1px solid var(--paper-100);}
    .ldr-k{font-weight:700;font-size:13.5px;color:var(--navy-900);padding-top:3px;}
    .ldr-v{font-size:14.5px;min-width:0;}
    .ldr-v .fd-mut{display:inline-block;margin-left:8px;}
    .ldr-v input,.ldr-v .fd-whobox{min-height:42px;width:100%;max-width:340px;border:1px solid var(--line);border-radius:10px;padding:8px 13px;font:13.5px 'Sarabun',sans-serif;background:#fff;}
    .ldr-v .fd-whobox.ro{border:0;padding:0;min-height:0;}
    .ldr-v .ldr-full{margin-top:4px;font-size:13px;color:var(--ink-600);}
    .ldr-status{display:flex;flex-wrap:wrap;gap:6px 18px;padding:0 4px;font-size:12.5px;color:var(--ink-600);}

    /* รายการของวัน : ตารางเดิมของหน้า จัดเป็นแถบตัวเลข + แผ่นข้อมูล ไม่มีแถบสัปดาห์ */
    ${M} .grid-wrap{display:flex;flex-direction:column;gap:12px;overflow:visible !important;max-height:none !important;padding:0 !important;margin:0;border:0;background:transparent;}
    ${M} .dwk-bar,${M} .fd-prog,${M} .fd-alert-ok{display:none !important;}
    ${M} .fd-dayhead{padding:0 !important;margin:0;display:block;}
    ${M} .fd-dayhead > :not(.fd-stats){display:none !important;}
    ${M} .fd-stats{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:0;background:#fff;border:1px solid var(--line);border-radius:14px;}
    ${M} .fd-stats > div{background:transparent;border:0;border-radius:0;padding:10px 16px;text-align:left;font-size:12px;color:var(--ink-400);}
    ${M} .fd-stats > div + div{border-left:1px solid var(--paper-100);}
    ${M} .fd-stats b{display:block;font:600 18px 'Kanit',sans-serif;color:var(--navy-900);}
    ${M} .fd-top{display:block !important;margin:0;padding:0 !important;}
    ${M} .fd-left{display:flex;flex-direction:column;gap:12px;}
    ${M} .fd-left > *{margin:0 !important;border-radius:12px;}
    ${M} .md-add,${M} .fd-tablewrap{margin:0 !important;border-radius:14px;}
    ${M} .fd-tablewrap{overflow-x:auto;background:#fff;}
    ${M} .fd-table tbody tr[data-mlabel],${M} .fd-table tbody tr[data-flabel]{cursor:pointer;}
    ${M} .draft-chip{margin:12px 0 0 !important;position:sticky;bottom:0;z-index:4;}

    @media (max-width:900px){
      ${M}{padding:8px;}
      .ldr-box{height:calc(100vh - 16px);max-height:calc(100vh - 16px);}
      .ldr-reg th,.ldr-reg td{padding-left:8px !important;padding-right:8px !important;}
      .ldr-wd{width:68px;margin-right:8px;}
      /* แท็บเล็ตแนวตั้ง : ย่อตารางให้พอดีหน้าต่าง ไม่ต้องเลื่อนซ้ายขวา */
      html body ${M} .fd-tablewrap table.fd-table{width:100% !important;min-width:0 !important;table-layout:fixed;font-size:12px;}
      html body ${M} .fd-table th,html body ${M} .fd-table td{padding:5px 2px !important;min-width:0 !important;overflow-wrap:anywhere;white-space:normal;}
      html body ${M} .fd-table th{font-size:11px;}
      html body ${M} .fd-table .fd-in{width:100% !important;min-width:0 !important;padding-left:3px !important;padding-right:3px !important;font-size:12px !important;}
      html body ${M} .fd-table .fd-vsub{flex-wrap:wrap;justify-content:center;}
      html body ${M} .fd-table .fd-fl{white-space:normal !important;overflow:visible !important;text-overflow:clip !important;padding:2px 4px;font-size:11px;line-height:1.35;}
      html body ${M} .fd-table .fd-flagrow{flex-direction:column;gap:4px;}
    }
    @media (max-width:760px){
      .ldr-top{grid-template-columns:repeat(2,minmax(0,1fr));}
      .ldr-fig:nth-child(3){border-left:0;}
      .ldr-fig:nth-child(n+3){border-top:1px solid var(--paper-100);}
      .ldr-row{grid-template-columns:1fr;gap:6px;}
    }
  </style>`));

  /* ---------- ทะเบียนรายวันทั้งเดือน ---------- */
  const filter = {mat:'all', fuel:'all'};
  function drawRegister(k){
    const T = TABS[k], panel = $(T.panel), mk = T.mk();
    if(!panel || !mk) return;
    const [y,m] = mk.split('-').map(Number), todayIso = toLocalISODate(TODAY), rows = [];
    const drafts = new Set(draftDatesFor(k));
    for(let d=1; d<=new Date(y,m,0).getDate(); d++){
      const iso = isoOf(mk, d), s = T.status(iso);
      let st = s.st;
      if(st==='none' && (isOff(iso) || iso>todayIso)) st = 'free';
      rows.push({iso, d, wd:new Date(y,m-1,d).getDay(), st, s});
    }
    const count = {all:rows.length, bad:0, wait:0, none:0, ok:0};
    rows.forEach(r=>{ if(r.st in count) count[r.st]++; });
    if(filter[k]!=='all' && !count[filter[k]]) filter[k] = 'all';
    panel.querySelector('.dwr-filter').innerHTML = [['all','ทุกวัน'],['bad',LABEL.bad],['wait',LABEL.wait],['none',LABEL.none],['ok',LABEL.ok]]
      .filter(([f])=>f==='all' || count[f]>0)
      .map(([f,t])=>`<button type="button" class="dwr-chip${filter[k]===f?' active':''}" data-f="${f}">${t}<span class="n">${count[f]}</span></button>`).join('');
    const shown = rows.filter(r=>filter[k]==='all' || r.st===filter[k]);
    const body = shown.map(r=>{
      const pill = r.st==='free' ? '—' : `<span class="pill ${PILL[r.st]}">${LABEL[r.st]}</span>`;
      const cells = r.s.total ? T.cells(r.iso, r.s) : T.cols.map(()=>'—');
      const note = [drafts.has(r.iso) ? '<span class="ldr-draft">แก้ไขแล้ว ยังไม่บันทึก</span>' : '', esc(THAI_HOLIDAYS[r.iso]||''), r.s.warn ? '⚠ '+r.s.warn+' รายการ' : ''].filter(Boolean).join(' · ');
      return `<tr data-iso="${r.iso}" class="${isOff(r.iso)?'off':''}${r.iso===todayIso?' today':''}"><td class="l ldr-date"><span class="ldr-wd">${FUEL_WEEKDAY_FULL[r.wd]}</span><b>${r.d} ${FUEL_SHORT_MONTH[m-1]}</b></td><td>${pill}</td>${cells.map(c=>`<td>${esc(c)}</td>`).join('')}<td class="l ldr-note">${note}</td></tr>`;
    }).join('') || `<tr><td colspan="${T.cols.length+3}">ไม่มีรายการ</td></tr>`;
    panel.querySelector('.ldr-reg').innerHTML = `<table><thead><tr><th class="l ldr-date"><span class="ldr-wd">วัน</span>วันที่</th><th>สถานะ</th>${T.cols.map(c=>`<th>${c}</th>`).join('')}<th class="l">ข้อสังเกต</th></tr></thead><tbody>${body}</tbody></table>`;
    panel.querySelector('.ldr-foot').textContent = `${monthNamesTh[m-1]} ${y+543} · แสดง ${shown.length} วัน`;
  }

  /* ---------- หน้าต่างเดียว ---------- */
  let cur = null, date = null, item = null, editing = false;
  const box = modal.querySelector('.ldr-box');
  const isOpen = () => !modal.classList.contains('hidden');
  const wrapOf = () => $(TABS[cur].wrap);
  const rowsInTable = () => [...wrapOf().querySelectorAll(`tr[data-${TABS[cur].rowAttr}]`)];
  const keyOf = tr => tr.dataset[TABS[cur].rowAttr];
  const findRow = () => rowsInTable().find(tr=>keyOf(tr)===item);
  const selectedIso = k => TABS[k].day()==null ? '' : isoOf(TABS[k].mk(), TABS[k].day());

  function openDay(k, iso){
    if(draftDatesFor(k).some(d=>d!==iso)){ alertUnsavedDraft(k); return; }
    TABS[k].go(iso);
    if(selectedIso(k)!==iso) return;
    cur = k; date = iso; item = null; editing = false;
    Object.keys(TABS).forEach(t=>$('ldr-list-'+t).classList.toggle('ldr-off', t!==k));
    modal.classList.remove('hidden');
    refresh();
    $('ldr-bd').scrollTop = 0;
  }
  function closeDay(){
    modal.classList.add('hidden');
    item = null; editing = false;
    if(cur) drawRegister(cur);
  }
  function refresh(){
    if(!cur) return;
    rowsInTable().forEach(tr=>{ const cb = tr.querySelector('.fd-cb'); if(cb && cb.title) cb.title = cb.title.replace('ติ๊กเมื่อตรวจแล้ว','ยืนยันตรวจรายการนี้'); });
    const tr = item!=null ? findRow() : null;
    if(!tr){ item = null; editing = false; }
    const on = !!tr;
    box.classList.toggle('is-detail', on);
    $('ldr-lists').classList.toggle('ldr-off', on);
    $('ldr-det').classList.toggle('ldr-off', !on);
    modal.querySelectorAll('.ldr-m-det').forEach(n=>n.classList.toggle('ldr-off', !on));
    modal.querySelectorAll('.ldr-m-day').forEach(n=>n.classList.toggle('ldr-off', on));
    if(on) drawDetail(tr); else drawDayFoot();
  }
  function drawDayFoot(){
    const T = TABS[cur], s = T.status(date), rec = T.rec(date), canCk = canCheckFuel();
    const st = s.st==='none' && isOff(date) ? 'วันหยุด' : LABEL[s.st];
    $('ldr-title').textContent = dayText(date);
    $('ldr-sub').textContent = [T.short, THAI_HOLIDAYS[date]||'', st].filter(Boolean).join(' · ');
    const b = $('ldr-confirm');
    b.classList.toggle('ldr-off', !canCk || (!rec.confirmed && !s.total));
    b.className = b.className.replace(/btn-(primary|ghost)/, rec.confirmed ? 'btn-ghost' : 'btn-primary');
    b.textContent = rec.confirmed ? 'ปลดล็อกวัน' : '✔ ยืนยันตรวจครบทั้งวัน';
    b.disabled = !rec.confirmed && s.ck!==s.total;
    b.onclick = () => rec.confirmed ? T.unlock(date) : T.confirm(date);
    $('ldr-note').textContent = rec.confirmed ? `🔒 ยืนยันตรวจครบแล้ว — ${rec.confirmedBy||''} · ${fuelStamp(rec.confirmedAt)}`
      : !s.total ? 'ไม่มีรายการเบิก — ไม่ต้องยืนยัน'
      : `ตรวจแล้ว ${s.ck} / ${s.total} รายการ` + (canCk ? '' : ' · เฉพาะผู้มีสิทธิ์ตรวจจึงยืนยันได้');
  }

  /* ---------- รายละเอียด / แก้ไข ของรายการเดียว ---------- */
  const cellView = td => {
    const c = td.cloneNode(true);
    c.querySelectorAll('button').forEach(n=>n.remove());
    const lives = td.querySelectorAll('input');
    c.querySelectorAll('input').forEach((n,i)=>n.replaceWith(document.createTextNode(lives[i] && lives[i].value!=='' ? lives[i].value : '—')));
    c.querySelectorAll('[data-whoedit]').forEach(n=>{ n.removeAttribute('data-whoedit'); n.removeAttribute('tabindex'); n.removeAttribute('title'); n.classList.add('ro'); if(n.classList.contains('empty')) n.textContent = 'ไม่ระบุ'; });
    return c.innerHTML.trim() || '—';
  };
  const plain = td => {
    const t = el('<div></div>'); t.innerHTML = cellView(td);
    const b = t.querySelector('b');
    return {main:(b||t).textContent.trim()||'—', sub: b ? [...t.querySelectorAll('.fd-mut')].map(n=>n.textContent.trim()).join(' · ') : ''};
  };
  /* ช่องในหน้าแก้ไข ผูกกับช่องจริงในตาราง (ซ่อนอยู่) จึงใช้การคำนวณ/ฉบับร่าง/การบันทึกเลขไมล์เดิมทั้งหมด */
  function mirror(td, fk){
    const find = () => { const tr = findRow(); return tr && tr.cells[fk].querySelector('input'); };
    const live = td.querySelector('input');
    const m = el(`<input type="${live.type}" data-fk="${fk}">`);
    ['min','step','placeholder'].forEach(a=>{ if(live.hasAttribute(a)) m.setAttribute(a, live.getAttribute(a)); });
    m.value = live.value;
    m.addEventListener('input', ()=>{ const l = find(); if(l){ l.value = m.value; l.dispatchEvent(new Event('input', {bubbles:true})); } });
    m.addEventListener('change', ()=>{
      const l = find(); if(!l) return;
      if(l.dataset.miVehicle){ l.dispatchEvent(new FocusEvent('blur')); return; }   /* เลขไมล์ : บันทึกทันทีแบบเดิม */
      l.dispatchEvent(new Event('change', {bubbles:true}));
      if(cur==='fuel') TABS.fuel.rerender();
    });
    return m;
  }
  function drawDetail(tr){
    const T = TABS[cur], cells = [...tr.cells], list = rowsInTable(), i = list.indexOf(tr), id = item;
    const rec = T.rec(date), locked = !!rec.confirmed, checked = (rec.checked||[]).includes(id);
    const cb = tr.querySelector('.fd-cb'), canToggle = !!cb && cb.classList.contains('can');
    const mayEdit = isAdmin() && !locked && !checked;
    if(!mayEdit) editing = false;
    $('ldr-title').textContent = cells[2].querySelector('b')?.textContent || cells[2].textContent.trim();
    $('ldr-sub').textContent = `${T.short} · ${dayText(date)} · รายการที่ ${i+1} จาก ${list.length} · ${editing?'แก้ไข':checked?'ตรวจแล้ว':'ยังไม่ตรวจ'}`;
    $('ldr-iprev').disabled = i<=0; $('ldr-inext').disabled = i>=list.length-1;

    const det = $('ldr-det');
    /* กำลังพิมพ์ชื่อผู้เบิกอยู่ → ไม่วาดทับ */
    if(editing && det.contains(document.activeElement) && document.activeElement.classList.contains('fd-who-in')) return;
    const focused = det.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    const figs = T.figs.map(([n,k])=>{ const p = plain(cells[n]); return `<div class="ldr-fig"><small>${k}</small><b>${esc(p.main)}</b>${p.sub?`<em>${esc(p.sub)}</em>`:''}</div>`; }).join('');
    det.innerHTML = `<div class="ldr-det"><div class="ldr-top">${figs}</div><div class="ldr-sheet"></div></div>`;
    const sheet = det.querySelector('.ldr-sheet');
    T.list.forEach(([n,k])=>{
      const td = cells[n], who = td.querySelector('[data-whoedit]');
      let node;
      if(editing && td.querySelector('input')) node = mirror(td, n);
      else if(editing && who){ node = who.cloneNode(true); node.classList.remove('cell-dirty'); }   /* แตะแล้วกลายเป็นช่องเลือกชื่อ (startWhoEdit เดิม) */
      else {
        node = el('<div></div>'); node.innerHTML = cellView(td);
        const full = node.querySelector('.fd-fl[title]');
        if(full) node.appendChild(el(`<div class="ldr-full">${esc(full.title)}</div>`));
      }
      const row = el(`<div class="ldr-row"><div class="ldr-k">${k}</div><div class="ldr-v"></div></div>`);
      row.lastElementChild.appendChild(node);
      sheet.appendChild(row);
    });
    det.firstElementChild.appendChild(el(`<div class="ldr-status"><span>${locked?'วันนี้ยืนยันตรวจครบแล้ว':'วันนี้ยังไม่ยืนยันตรวจ'}</span><span>${checked?'รายการนี้ตรวจแล้ว':'รายการนี้ยังไม่ตรวจ'}</span></div>`));
    if(focused) det.querySelector(`[data-fk="${focused}"]`)?.focus();

    const del = tr.querySelector(T.delSel);
    $('ldr-del').classList.toggle('ldr-off', !isAdmin());
    $('ldr-del').disabled = !del || !mayEdit;
    $('ldr-del').onclick = () => del && del.dispatchEvent(new MouseEvent('mousedown', {bubbles:true, cancelable:true}));
    const chk = $('ldr-check');
    chk.classList.toggle('ldr-off', editing || !canCheckFuel());
    chk.textContent = checked ? 'ยกเลิกการตรวจ' : '✔ ยืนยันตรวจรายการนี้';
    chk.disabled = !canToggle;
    chk.onclick = () => T.toggle(date, id);
    const edit = $('ldr-edit');
    edit.classList.toggle('ldr-off', !isAdmin());
    edit.textContent = editing ? 'เสร็จ' : 'แก้ไข';
    edit.disabled = !editing && !mayEdit;
    edit.onclick = () => {
      if(editing){ editing = false; item = null; }   /* เสร็จ → กลับรายการของวัน ซึ่งมีแถบบันทึกฉบับร่าง */
      else editing = true;
      refresh();
    };
    $('ldr-note').textContent = locked ? 'ปลดล็อกวันก่อนจึงแก้ได้' : checked ? 'รายการนี้ตรวจแล้ว — ยกเลิกการตรวจก่อนจึงแก้หรือลบได้' : draftCountFor(cur)>0 ? 'มีการแก้ไขที่ยังไม่ได้บันทึก' : '';
  }
  function back(){ item = null; editing = false; refresh(); $('ldr-bd').scrollTop = 0; }
  function stepItem(n){
    const list = rowsInTable(), next = list[list.findIndex(tr=>keyOf(tr)===item)+n];
    if(next){ item = keyOf(next); editing = false; refresh(); }
  }
  function stepDay(n){
    const d = new Date(date+'T00:00:00');
    for(let i=0;i<40;i++){
      d.setDate(d.getDate()+n);
      const iso = fuelIsoLocal(d);
      if(!isOff(iso) || TABS[cur].status(iso).total){ openDay(cur, iso); return; }
    }
  }

  /* ---------- ผูกเหตุการณ์ ---------- */
  Object.keys(TABS).forEach(k=>{
    const T = TABS[k], panel = $(T.panel);
    panel.querySelector('.dwr-filter').addEventListener('click', ev=>{ const b = ev.target.closest('[data-f]'); if(b){ filter[k] = b.dataset.f; drawRegister(k); } });
    panel.querySelector('.ldr-reg').addEventListener('click', ev=>{ const tr = ev.target.closest('[data-iso]'); if(tr) openDay(k, tr.dataset.iso); });
  });
  /* แตะแถว (นอกช่องกรอก/ปุ่ม) → รายละเอียดในหน้าต่างเดิม */
  $('ldr-lists').addEventListener('click', ev=>{
    if(ev.target.closest('input,select,button,a,textarea,label,.fd-cb,.fd-whobox')) return;
    const tr = ev.target.closest('tr[data-mlabel],tr[data-flabel]'); if(!tr) return;
    item = keyOf(tr); editing = false; refresh(); $('ldr-bd').scrollTop = 0;
  });
  $('ldr-prev').onclick = () => stepDay(-1);
  $('ldr-next').onclick = () => stepDay(1);
  $('ldr-back').onclick = back;
  $('ldr-iprev').onclick = () => stepItem(-1);
  $('ldr-inext').onclick = () => stepItem(1);
  $('ldr-x').onclick = $('ldr-close').onclick = closeDay;
  /* ตามมาตรฐานของระบบ: ปิดด้วยปุ่ม ✕ / ปิด / Esc เท่านั้น (ไม่ปิดเมื่อคลิกนอกกรอบ)
     Esc ย้อนทีละชั้น: หน้าต่างยืนยันที่ซ้อนอยู่ → รายละเอียด → หน้าต่างรายวัน
     (ต้องจำก่อนว่ามีหน้าต่างอื่นเปิดอยู่ไหม เพราะตัวจัดการ Esc ของหน้าจะปิดมันก่อนถึงคิวเรา) */
  let otherOpen = false;
  window.addEventListener('keydown', ev=>{
    if(ev.key==='Escape') otherOpen = !!document.querySelector('.modal-overlay:not(.hidden):not(#ldr-overlay)');
  }, true);
  document.addEventListener('keydown', ev=>{
    if(ev.key!=='Escape' || ev.defaultPrevented || otherOpen || !isOpen()) return;
    if(item!=null) back(); else closeDay();
  });

  /* หลังตารางของวันถูกวาดใหม่ (โหลดข้อมูล / เปลี่ยนเดือน / บันทึก / ตรวจ) → อัปเดตหน้าต่างและทะเบียน */
  const timers = {};
  function afterRender(k){
    clearTimeout(timers[k]);
    timers[k] = setTimeout(()=>{ if(isOpen() && cur===k) refresh(); drawRegister(k); }, 0);
  }
  const baseMat = window.renderReportMaterial, baseFuel = window.renderReportFuel;
  window.renderReportMaterial = function(mk){ baseMat(mk); afterRender('mat'); };
  window.renderReportFuel = function(mk){ baseFuel(mk); afterRender('fuel'); };
})();
