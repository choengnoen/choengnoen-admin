/* ============================================================
   day-register.js — หน้ารายวันแบบเดียวกับใบสั่งการรายวัน (5 ธ.ค. 2569)
   ทะเบียนรายวันทั้งเดือน → หน้าต่างเดียว (รายการของวัน ↔ รายละเอียด ↔ แก้ไข)
   ใช้กับ พ.1-02 / พ.1-03 (choengnoen3-supplies.html) และ EC1-W / ลงเลขไมล์ (choengnoen5-machinery.html)
   หน้าไหนมีกล่อง #ldr-list-<ชื่อแท็บ> ก็ทำงานเฉพาะแท็บนั้น
   ข้อมูล การคำนวณ ฉบับร่าง และการตรวจ/ล็อกวัน ใช้ของหน้าเดิมทั้งหมด (ตารางของวันยังวาดด้วยฟังก์ชันเดิม)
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
      figs:[[2,'พัสดุ'],[5,'เบิกวันนี้'],[3,'หน่วย'],[6,'คงเหลือหลังเบิก']],
      list:[[1,'ผู้เบิก'],[4,'ประเภทบัญชี'],[5,'จำนวนเบิก'],[7,'ผลตรวจ']],
      render:['renderReportMaterial']
    },
    fuel: {
      panel:'panel-reportfuel', short:'พ.1-03', wrap:'rep-fuel-grid-wrap', chip:'draft-fuel-chip', rowAttr:'flabel', delSel:'[data-fdel]',
      cols:['รถที่เบิก','ตรวจแล้ว','ดีเซล (ล.)','เบนซิน (ล.)'],
      mk:()=>currentFuelMk(), day:()=>fuelCheckDay, go:iso=>fuelGoDate(iso), rec:iso=>fuelDayRec(iso), status:iso=>fuelCalDayStatus(iso),
      cells:(iso, s)=>{
        const rows = fuelDayRows(iso, ['ดีเซล','เบนซิน'], '', false).filter(r=>r.lit>0);
        const lit = ft => { const v = rows.filter(r=>r.ft===ft).reduce((a,r)=>a+r.lit,0); return v ? v.toLocaleString('en-US',{maximumFractionDigits:3}) : '—'; };   /* ไม่มีเศษ ไม่แสดงทศนิยม */
        return [s.total+' คัน', s.ck+'/'+s.total, lit('ดีเซล'), lit('เบนซิน')];
      },
      toggle:(iso, id)=>toggleFuelRowCheck(iso, id), confirm:iso=>confirmFuelDay(iso), unlock:iso=>unlockFuelDay(iso),
      rerender:()=>renderReportFuel(currentFuelMk()),
      figs:[[2,'รถ / เครื่องจักร'],[4,'เบิกครั้งนี้ (ลิตร)'],[7,'ระยะทาง'],[3,'เบิกครั้งล่าสุด']],
      list:[[1,'ผู้เบิก'],[4,'จำนวน (ลิตร)'],[5,'เลขไมล์ครั้งก่อน'],[6,'เลขไมล์ครั้งนี้'],[8,'ผลตรวจ']],
      render:['renderReportFuel']
    },

    /* ---- ใช้รถรายวัน ---- */
    vd: {
      panel:'panel-vehday', short:'EC1-W', wrap:'vd-wrap', rowAttr:'vdrow', delSel:null,
      canDel:(iso, id)=>!!ec1wFindLog(id, iso), del:(iso, id)=>vdRemove(iso, id),
      cols:['บันทึกแล้ว','ตรวจแล้ว','ระยะทาง (กม.)','น้ำมัน (ล.)'],
      labels:{ok:'ยืนยันแล้ว', bad:'ผิดปกติ', wait:'ยังไม่เสร็จ', none:'ยังไม่บันทึก'},
      mk:()=>ledgerMonthKey('vd-fy','vd-month'),
      selected:()=>vdCurDate(),
      go:iso=>{ vdGoDate(iso); if(vdCurDate()===iso) renderVehDay(); },
      rec:iso=>vdDayRec(iso), status:iso=>vdCalStatus(iso),
      has:s=>s.done>0, note:s=>s.warn ? '⚠ '+s.warn+' คัน' : '',
      cells:(iso, s)=>{
        const fuel = vdRowsFor(iso).reduce((a,v)=>a+vdFuel(v.label, iso), 0);
        return [s.done+'/'+s.total+' คัน', s.ck+'/'+s.total, fmtNum(s.km,0), fuel ? fmtNum(fuel,1) : '—'];
      },
      toggle:(iso, id)=>vdToggleCheck(iso, id), confirm:iso=>vdConfirmDay(iso), unlock:iso=>vdUnlockDay(iso),
      drafts:()=>vdDraftDate && Object.keys(vdDraft).length ? [vdDraftDate] : [],
      draftCount:()=>Object.keys(vdDraft).length,
      draftAlert:()=>showAlertModal('มีการแก้ไขของวันที่ '+fmtDate(vdDraftDate)+' ที่ยังไม่ได้บันทึก — เปิดวันนั้นแล้วกด "บันทึก" หรือ "ล้างการแก้ไข" ก่อน'),
      foot:(iso, s, rec, canCk)=>({
        note: rec.confirmed ? '🔒 ยืนยันตรวจครบแล้ว'
          : !s.total ? 'ไม่มีรถในรายการ — ไม่ต้องยืนยัน'
          : `บันทึกแล้ว ${s.done} / ${s.total} คัน · ตรวจแล้ว ${s.ck} / ${s.total}` + (canCk ? '' : ' · เฉพาะผู้มีสิทธิ์ตรวจจึงยืนยันได้'),
        canConfirm: !!s.total && s.done===s.total && s.ck===s.total,
        hasRows: !!s.total
      }),
      monthLocked:iso=>isMonthLocked(iso),
      onEdit:id=>{ if(vdOpenRow!==id){ vdOpenRow = id; renderVehDay(); } },
      name:cells=>[cells[2].querySelector('b'), cells[2].querySelector('.fd-vsub')].map(n=>n ? n.textContent.trim() : '').filter(Boolean).join(' · '),
      figs:[[2,'รถ / เครื่องจักร'],[8,'ระยะทาง'],[5,'ชั่วโมง'],[9,'น้ำมัน พ.1-03']],
      list:[[1,'ผู้ขับ / ควบคุม'],[3,'สถานะงาน'],[4,'สายทาง · กม.'],[5,'ชั่วโมง'],[6,'มิเตอร์ครั้งก่อน'],[7,'มิเตอร์เลิกงาน'],[10,'ผลตรวจ']],
      render:['renderVehDay']
    },

    /* ---- ลงเลขไมล์ : บันทึกอัตโนมัติ ไม่มีหน้ารายละเอียด/การยืนยัน ---- */
    ml: {
      panel:'panel-mileage', short:'ลงเลขไมล์', wrap:'ml-wrap', noDetail:true,
      cols:['ลงแล้ว','ระยะทาง (กม.)'],
      labels:{ok:'ลงครบ', bad:'ผิดปกติ', wait:'ลงไม่ครบ', none:'ยังไม่ลง'},
      mk:()=>ledgerMonthKey('ml-fy','ml-month'),
      ready:()=>mlReady,
      selected:()=>mlCurDate(),
      go:iso=>mlGo(iso),
      rec:iso=>vdDayRec(iso), status:iso=>mlCalStatus(iso, isOff(iso)),
      has:s=>s.done>0, free:s=>!s.total, note:s=>s.warn ? '⚠ '+s.warn+' คัน · '+s.why.join(', ') : '',
      cells:(iso, s)=>{ const km = mlDayKm(iso); return [s.done+'/'+s.total+' คัน', km ? fmtNum(km,0) : '—']; },
      drafts:()=>[],
      render:['renderMileageTab','mlRefreshRow']
    }
  };
  const KEYS = Object.keys(TABS).filter(k=>$('ldr-list-'+k) && $(TABS[k].panel));
  function mlDayKm(iso){
    return mlRowsFor(iso).reduce((a,v)=>{ const c = mlCalc(v, iso), d = c.dist!=null ? c.dist : c.diff; return a + (d>0 ? d : 0); }, 0);
  }
  /* ค่าที่ พ.1-02/พ.1-03 ใช้เหมือนกัน */
  ['mat','fuel'].forEach(k=>Object.assign(TABS[k], {
    monthBadge:true,
    selected:()=>selectedLedger(k),
    drafts:()=>draftDatesFor(k), draftCount:()=>draftCountFor(k), draftAlert:()=>alertUnsavedDraft(k),
    has:s=>s.total>0, note:s=>s.warn ? '⚠ '+s.warn+' รายการ' : '',
    /* 19 ธ.ค. 2569: วันที่ไม่มีการเบิกก็ล็อกได้ (ไม่รวมวันล่วงหน้า และต้องโหลดรายการเบิกมาแล้ว) */
    foot:(iso, s, rec, canCk)=>({
      note: rec.confirmed ? (s.total ? '🔒 ยืนยันตรวจครบแล้ว' : '🔒 ล็อกวันแล้ว · ไม่มีรายการเบิก')
        : !s.total ? 'ไม่มีรายการเบิก'
        : `ตรวจแล้ว ${s.ck} / ${s.total} รายการ` + (canCk ? '' : ' · เฉพาะผู้มีสิทธิ์ตรวจจึงยืนยันได้'),
      canConfirm: s.ck===s.total,
      label: s.total ? '' : '🔒 ล็อกวัน',
      hasRows: !!s.total || (iso<=toLocalISODate(TODAY) && (k==='fuel' ? fuelTransactions : materialTransactions).length>0)
    })
  }));
  const selectedLedger = k => TABS[k].day()==null ? '' : isoOf(TABS[k].mk(), TABS[k].day());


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
    /* 19 ธ.ค. 2569: แถบเขียวท้ายแถบตัวเลือก เมื่อยืนยันครบทุกวันทำการของเดือน */
    .ldr-done{margin:0 -20px 0 auto;padding:0 20px;min-height:40px;display:inline-flex;align-items:center;gap:7px;background:var(--success);color:#fff;font-size:13.5px;font-weight:600;white-space:nowrap;}
    .ldr-done svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;}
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
    /* แถบสรุปของวัน พ.1-02 / พ.1-03 (15 ธ.ค. 2569) : ช่องเท่ากัน ป้ายบน ค่าล่าง ; รายการพื้นที่ปฏิบัติงานซ่อน/แสดงได้ */
    ${M} .dsb{background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:13px;}
    ${M} .dsb-bar{display:grid;grid-template-columns:auto auto auto minmax(0,1fr) auto;min-height:56px;}
    ${M} .dsb-c{padding:6px 18px;border-right:1px solid var(--line);display:flex;flex-direction:column;justify-content:center;min-width:0;}
    ${M} .dsb-c > small{font-size:12px;line-height:1.5;color:var(--ink-600);white-space:nowrap;}
    ${M} .dsb-c > b{font:600 16px/1.45 'Kanit',sans-serif;color:var(--navy-900);white-space:nowrap;}
    ${M} .dsb-c.w{background:#fff8e6;}
    ${M} .dsb-c.w > small{color:#8a5a10;font-weight:700;}
    ${M} .dsb-c.ok{background:var(--success-bg);}
    ${M} .dsb-c.ok > small,${M} .dsb-c.ok > b{color:var(--success);}
    ${M} .dsb .fd-li{cursor:pointer;line-height:1.6;}
    ${M} .dsb .fd-li:hover{text-decoration:underline;}
    ${M} .dsb.shut .dsb-c .fd-li{display:flex;gap:0 6px;}
    ${M} .dsb.shut .dsb-c .fd-li > *{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    ${M} .dsb.shut .dsb-c .fd-li > b{flex:0 100 auto;min-width:5em;}
    ${M} .dsb.shut .dsb-c .fd-li > strong{flex:none;}
    ${M} .dsb.shut .dsb-who,${M} .dsb:not(.shut) .dsb-more,${M} .dsb.shut .dsb-als,${M} .dsb.shut .fd-wa{display:none;}
    ${M} .dsb-tg{align-self:center;margin:6px 12px;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:#fff;font:600 13px 'Sarabun',sans-serif;color:var(--navy-900);white-space:nowrap;cursor:pointer;}
    ${M} .dsb-tg:hover{background:var(--paper-100);}
    ${M} .dsb-als{background:#fff8e6;border-top:1px solid #f0cf6b;padding:5px 18px;}
    ${M} .dsb .fd-wa{border:0;border-top:1px solid var(--line);border-radius:0;padding:3px 18px;}
    ${M} .dsb .fd-wa-h{display:none;}
    ${M} .dsb .fd-wa-none{padding:6px 0;}
    ${M} .dsb .fd-wa-r{display:grid;grid-template-columns:56px minmax(0,1.5fr) minmax(0,1.25fr) 250px 140px;gap:0 12px;align-items:center;min-height:30px;padding:0;border-top:0;}
    ${M} .dsb .fd-wa-r + .fd-wa-r{border-top:1px solid var(--paper-100);}
    ${M} .dsb .fd-wa-code{text-align:center;padding:1px 4px;}
    ${M} .dsb .fd-wa-loc{display:contents;}
    ${M} .dsb .fd-wa-loc > div,${M} .dsb .fd-wa-q{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    ${M} .dsb .fd-wa-sub{font-size:12.5px;color:var(--ink-600);}
    ${M} .dsb .fd-wa-q{grid-column:5;grid-row:1;}
    @media (max-width:1000px){
      ${M} .dsb-bar{grid-template-columns:auto auto auto minmax(0,1fr);}
      ${M} .dsb-c:nth-child(3){border-right:0;}
      ${M} .dsb-c.st{grid-column:1 / -1;grid-row:2;border-right:0;border-top:1px solid var(--line);}
      ${M} .dsb-c.w{border-top-color:#f0cf6b;}
      ${M} .dsb-tg{grid-column:4;grid-row:1;justify-self:end;}
      ${M} .dsb .fd-wa-r{grid-template-columns:56px minmax(0,1fr) auto;gap:0 10px;padding:5px 0;}
      ${M} .dsb .fd-wa-loc > div{grid-column:2 / -1;}
      ${M} .dsb .fd-wa-loc > div:first-child{grid-column:2;}
      ${M} .dsb .fd-wa-q{grid-column:3;}
    }
    @media (max-width:560px){
      ${M} .dsb-c{padding:6px 10px;}
      ${M} .dsb-tg{margin:6px 8px;padding:0 10px;}
    }
    ${M} .md-add,${M} .fd-tablewrap{margin:0 !important;border-radius:14px;}
    ${M} .fd-tablewrap{overflow-x:auto;background:#fff;}
    ${M} .fd-table tbody tr[data-mlabel],${M} .fd-table tbody tr[data-flabel]{cursor:pointer;}
    ${M} .fd-table tbody tr.ldr-noedit{cursor:default;}
    .ldr-v select{min-height:42px;width:100%;max-width:340px;border:1px solid var(--line);border-radius:10px;padding:8px 13px;font:13.5px 'Sarabun',sans-serif;background:#fff;}
    .ldr-v input[type=checkbox]{display:block;width:24px;height:24px;min-height:0;padding:0;margin:8px 0;}
    .ldr-subs{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;}
    .ldr-subs label{display:block;font-size:12px;color:var(--ink-600);}
    .ldr-subs .ldr-locdel{align-self:end;justify-self:start;min-height:42px;}
    /* ลงเลขไมล์ : แผ่นเดียว หัวข้อซ้าย = รถ */
    ${M} #ml-wrap{display:block;}
    ${M} #ml-wrap .ml-cols{display:none;}
    ${M} #ml-wrap .ml-list{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:visible;}
    ${M} #ml-wrap .ml-row{border:0;border-radius:0;margin:0;}
    ${M} #ml-wrap .ml-row + .ml-row{border-top:1px solid var(--paper-100);}
    ${M} .ml-block{border:0;padding:12px 0 0;}
    ${M} .ml-step i{display:none;}
    #ldr-mlfigs b{font-size:18px;}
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
      html body ${M} .fd-table .fd-in,html body ${M} .fd-table select,html body ${M} .fd-table .vd-in-t{width:100% !important;min-width:0 !important;padding-left:3px !important;padding-right:3px !important;font-size:12px !important;}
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
  const filter = {mat:'all', fuel:'all', vd:'all', ml:'all'};
  /* ครบเดือน = วันทำการยืนยันแล้วทุกวัน และวันหยุดที่มีรายการเบิกก็ยืนยันแล้ว */
  const monthDone = rows => rows.every(r=>r.st==='ok' || (r.st==='free' && isOff(r.iso)));
  function drawRegister(k){
    const T = TABS[k], panel = $(T.panel), mk = T.mk(), L = T.labels || LABEL;
    if(!panel || !mk) return;
    if(T.ready && !T.ready()){ panel.querySelector('.ldr-foot').textContent = 'กำลังโหลดข้อมูล…'; return; }
    const [y,m] = mk.split('-').map(Number), todayIso = toLocalISODate(TODAY), rows = [];
    const drafts = new Set(T.drafts());
    for(let d=1; d<=new Date(y,m,0).getDate(); d++){
      const iso = isoOf(mk, d), s = T.status(iso);
      let st = s.st;
      if(st==='none' && (isOff(iso) || iso>todayIso || (T.free && T.free(s)))) st = 'free';
      rows.push({iso, d, wd:new Date(y,m-1,d).getDay(), st, s});
    }
    const count = {all:rows.length, bad:0, wait:0, none:0, ok:0};
    rows.forEach(r=>{ if(r.st in count) count[r.st]++; });
    if(filter[k]!=='all' && !count[filter[k]]) filter[k] = 'all';
    panel.querySelector('.dwr-filter').innerHTML = [['all','ทุกวัน'],['bad',L.bad],['wait',L.wait],['none',L.none],['ok',L.ok]]
      .filter(([f])=>f==='all' || count[f]>0)
      .map(([f,t])=>`<button type="button" class="dwr-chip${filter[k]===f?' active':''}" data-f="${f}">${t}<span class="n">${count[f]}</span></button>`).join('');
    if(T.monthBadge){
      const strip = panel.querySelector('.mn-strip'), old = strip.querySelector('.ldr-done'), done = monthDone(rows);
      if(old && !done) old.remove();
      if(!old && done) strip.appendChild(el('<span class="ldr-done"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>ยืนยันครบ</span>'));
    }
    const shown = rows.filter(r=>filter[k]==='all' || r.st===filter[k]);
    const body = shown.map(r=>{
      const pill = r.st==='free' ? '—' : `<span class="pill ${PILL[r.st]}">${L[r.st]}</span>`;
      const cells = T.has(r.s) ? T.cells(r.iso, r.s) : T.cols.map(()=>'—');
      const note = [drafts.has(r.iso) ? '<span class="ldr-draft">แก้ไขแล้ว ยังไม่บันทึก</span>' : '', esc(THAI_HOLIDAYS[r.iso]||''), T.note(r.s)].filter(Boolean).join(' · ');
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
  /* แถวย่อยของใช้รถรายวัน (ปุ่ม ⋯) เปิดเฉพาะตอนแก้ไข */
  const stopEdit = () => { if(editing && cur && TABS[cur].onEdit){ editing = false; TABS[cur].onEdit(null); } editing = false; };
  /* ช่องที่กำลังพิมพ์ค้าง : ออกจากช่องก่อน เพื่อให้ค่าถูกบันทึกก่อนซ่อนหน้าต่าง */
  const commitFocus = () => { const a = document.activeElement; if(a && modal.contains(a) && a.blur) a.blur(); };
  /* 19 ธ.ค. 2569: ตัดหน้ารายละเอียดแบบดูอย่างเดียว (ข้อมูลซ้ำกับรายการของวัน)
     แตะแถวที่แก้ได้ → เข้าหน้าแก้ไขทันที ; แถวที่แก้ไม่ได้ (วันล็อก/ตรวจแล้ว/ปิดบัญชี/ไม่มีสิทธิ์) แตะแล้วไม่เปิดอะไร */
  const rowEditable = key => {
    const T = TABS[cur], rec = T.rec(date);
    return isAdmin() && !rec.confirmed && !(rec.checked||[]).includes(key) && !(T.monthLocked && T.monthLocked(date));
  };
  const openEdit = key => { item = key; editing = true; if(TABS[cur].onEdit) TABS[cur].onEdit(key); refresh(); $('ldr-bd').scrollTop = 0; };

  function openDay(k, iso){
    if(TABS[k].drafts().some(d=>d!==iso)){ TABS[k].draftAlert(); return; }
    TABS[k].go(iso);
    if(TABS[k].selected()!==iso) return;
    cur = k; date = iso; item = null; editing = false;
    KEYS.forEach(t=>$('ldr-list-'+t).classList.toggle('ldr-off', t!==k));
    modal.classList.remove('hidden');
    refresh();
    $('ldr-bd').scrollTop = 0;
  }
  function closeDay(){
    commitFocus();
    stopEdit();
    modal.classList.add('hidden');
    item = null;
    if(cur) drawRegister(cur);
  }
  function refresh(){
    if(!cur) return;
    if(TABS[cur].noDetail){ drawSimple(); return; }
    rowsInTable().forEach(tr=>{ const cb = tr.querySelector('.fd-cb'); if(cb && cb.title) cb.title = cb.title.replace('ติ๊กเมื่อตรวจแล้ว','ยืนยันตรวจรายการนี้'); });
    let tr = item!=null ? findRow() : null;
    if(tr && (!editing || !rowEditable(item))){ stopEdit(); tr = null; }   /* ไม่มีหน้าดูอย่างเดียวแล้ว → กลับรายการของวัน */
    if(!tr){ item = null; editing = false; }
    if(!tr) rowsInTable().forEach(r=>r.classList.toggle('ldr-noedit', !rowEditable(keyOf(r))));
    const on = !!tr;
    box.classList.toggle('is-detail', on);
    $('ldr-lists').classList.toggle('ldr-off', on);
    $('ldr-det').classList.toggle('ldr-off', !on);
    modal.querySelectorAll('.ldr-m-det').forEach(n=>n.classList.toggle('ldr-off', !on));
    modal.querySelectorAll('.ldr-m-day').forEach(n=>n.classList.toggle('ldr-off', on));
    if(on) drawDetail(tr); else drawDayFoot();
  }
  function drawHead(){
    const T = TABS[cur], s = T.status(date), L = T.labels || LABEL;
    const st = s.st==='none' && isOff(date) ? 'วันหยุด' : L[s.st];
    $('ldr-title').textContent = dayText(date);
    $('ldr-sub').textContent = [T.short, THAI_HOLIDAYS[date]||'', st].filter(Boolean).join(' · ');
    return s;
  }
  function drawDayFoot(){
    const T = TABS[cur], s = drawHead(), rec = T.rec(date), canCk = canCheckFuel(), f = T.foot(date, s, rec, canCk);
    const b = $('ldr-confirm');
    b.classList.toggle('ldr-off', !canCk || (!rec.confirmed && !f.hasRows));
    b.className = b.className.replace(/btn-(primary|ghost)/, rec.confirmed ? 'btn-ghost' : 'btn-primary');
    b.textContent = rec.confirmed ? 'ปลดล็อกวัน' : f.label || '✔ ยืนยันตรวจครบทั้งวัน';
    b.disabled = !rec.confirmed && !f.canConfirm;
    b.onclick = () => rec.confirmed ? T.unlock(date) : T.confirm(date);
    $('ldr-note').textContent = f.note;
  }
  /* แถบสรุปของวัน พ.1-02 / พ.1-03 : ย้ายตัวเลข กล่องเตือน และพื้นที่ปฏิบัติงานที่หน้าวาดไว้ มารวมเป็นแถบเดียว
     (ใช้ชิ้นเดิม แตะรายการเตือนแล้วยังเลื่อนไปที่แถวได้ และกล่องพื้นที่ยังเติมข้อมูลเองเมื่อโหลดเสร็จ)
     ซ่อน/แสดงจำไว้ในเครื่องนั้น ใช้ร่วมกันทุกวันและทั้งสองแท็บ */
  const TOP_KEY = 'ldr-top-open';
  let topOpen = false;
  try{ topOpen = localStorage.getItem(TOP_KEY)==='1'; }catch(e){}
  function buildSummary(k){
    if(k!=='mat' && k!=='fuel') return;
    const wrap = $(TABS[k].wrap), left = wrap && wrap.querySelector('.fd-left');
    if(!left || left.querySelector('.dsb')) return;
    const stats = wrap.querySelector('.fd-dayhead .fd-stats'), alertBox = left.querySelector('.fd-alert'), wa = left.querySelector('.fd-wa');
    if(!stats || !alertBox || !wa) return;
    const box = el('<div class="dsb"><div class="dsb-bar"><div class="dsb-c"><small>พื้นที่ปฏิบัติงาน</small><b></b></div></div></div>'), bar = box.firstElementChild;
    const count = bar.querySelector('b');
    [...stats.children].forEach(s=>{
      const v = s.querySelector('b'), c = el('<div class="dsb-c"><small></small><b></b></div>');
      c.lastElementChild.textContent = v ? v.textContent : '';
      c.firstElementChild.textContent = [...s.childNodes].filter(n=>n!==v).map(n=>n.textContent).join('').trim();
      bar.appendChild(c);
    });
    const lis = [...alertBox.querySelectorAll('.fd-li')], head = alertBox.querySelector('b');
    let st;
    if(lis.length){
      st = el('<div class="dsb-c st w"><small></small></div>');
      st.firstElementChild.textContent = head.textContent;
      lis.forEach(li=>{
        /* "ชื่อ (ผู้เบิก) — สาเหตุ" : แยกผู้เบิกกับสาเหตุ เพื่อย่อเฉพาะชื่อตอนซ่อน */
        const name = li.querySelector('b'), rest = [...li.childNodes].filter(n=>n!==name).map(n=>n.textContent).join('');
        const m = rest.match(/^\s*(?:\((.*?)\)\s*)?—\s*([\s\S]*)$/);
        li.title = li.textContent.trim();
        [...li.childNodes].forEach(n=>{ if(n!==name) n.remove(); });
        if(m && m[1]){ const w = el('<span class="dsb-who"></span>'); w.textContent = ' ('+m[1]+')'; li.appendChild(w); }
        const why = el('<span></span>'); why.textContent = m ? ' — '+m[2] : rest; li.appendChild(why);
      });
      st.appendChild(lis[0]);
      if(lis.length>1) lis[0].appendChild(el(`<strong class="dsb-more">และอีก ${lis.length-1}</strong>`));
    } else {
      const none = !wrap.querySelector('.fd-cb[data-mck],.fd-cb[data-fck]');
      st = el(`<div class="dsb-c st${none?'':' ok'}"><small>ผลตรวจ</small><b></b></div>`);
      st.lastElementChild.textContent = head ? head.textContent : '';
    }
    bar.appendChild(st);
    const tg = el('<button type="button" class="dsb-tg"></button>');
    bar.appendChild(tg);
    if(lis.length>1){ const more = el('<div class="dsb-als"></div>'); lis.slice(1).forEach(li=>more.appendChild(li)); box.appendChild(more); }
    box.appendChild(wa);
    const apply = () => {
      box.classList.toggle('shut', !topOpen);
      tg.textContent = topOpen ? 'ซ่อน ▴' : 'แสดง ▾';
      tg.setAttribute('aria-expanded', String(topOpen));
    };
    tg.onclick = () => { topOpen = !topOpen; try{ localStorage.setItem(TOP_KEY, topOpen ? '1' : '0'); }catch(e){} apply(); };
    const fill = () => {
      const n = wa.querySelectorAll('.fd-wa-r').length, msg = (wa.querySelector('.fd-wa-none')||{}).textContent || '';
      const t = /กำลังโหลด/.test(msg) ? 'กำลังโหลด…' : /ไม่สำเร็จ/.test(msg) ? 'โหลดไม่สำเร็จ' : n+' ใบสั่งการ';
      count.textContent = t;
      wa.querySelectorAll('.fd-wa-loc > div,.fd-wa-q').forEach(d=>{ d.title = d.textContent.trim(); });
    };
    new MutationObserver(fill).observe(wa, {childList:true});
    fill(); apply();
    alertBox.remove();
    stats.closest('.fd-dayhead').style.setProperty('display', 'none', 'important');
    left.prepend(box);
  }

  /* ลงเลขไมล์ : หัววัน + แถบตัวเลข + รายการกรอกของหน้าเดิม (บันทึกอัตโนมัติ) */
  function drawSimple(){
    box.classList.add('is-detail');
    $('ldr-lists').classList.remove('ldr-off');
    $('ldr-det').classList.add('ldr-off');
    modal.querySelectorAll('.ldr-m-det').forEach(n=>n.classList.add('ldr-off'));
    modal.querySelectorAll('.ldr-m-day').forEach(n=>n.classList.remove('ldr-off'));
    $('ldr-confirm').classList.add('ldr-off');
    const s = drawHead(), ready = TABS.ml.ready(), km = ready ? mlDayKm(date) : 0;
    const fig = (k,v)=>`<div class="ldr-fig"><small>${k}</small><b>${v}</b></div>`;
    $('ldr-mlfigs').innerHTML = fig('รถ / เครื่องจักรของวันนี้', ready ? s.total+' คัน' : '—') + fig('ลงเลขไมล์แล้ว', ready ? s.done+'/'+s.total : '—')
      + fig('ผิดปกติ', ready ? s.warn+' คัน' : '—') + fig('ระยะทางรวม (กม.)', km ? fmtNum(km,0) : '—');
    $('ldr-note').textContent = mlCanEdit(date) ? 'บันทึกอัตโนมัติเมื่อกรอก' : 'ดูอย่างเดียว';
  }

  /* ---------- รายละเอียด / แก้ไข ของรายการเดียว ---------- */
  const cellView = td => {
    const c = td.cloneNode(true);
    c.querySelectorAll('button').forEach(n=>n.remove());
    const sels = td.querySelectorAll('select');
    c.querySelectorAll('select').forEach((n,i)=>n.replaceWith(document.createTextNode(sels[i] && sels[i].value ? sels[i].selectedOptions[0].textContent : '—')));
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
  /* ใช้รถรายวัน : ช่องแก้ไขผูกกับช่องจริงด้วย data-vdf (ค่าเข้า vdDraft และบันทึกด้วยปุ่ม "บันทึก" เดิม) */
  function vdMirror(live){
    const m = live.cloneNode(true), f = live.dataset.vdf;
    m.removeAttribute('data-vdf'); m.removeAttribute('data-vdl'); m.removeAttribute('id'); m.className = '';
    m.dataset.fk = f; m.value = live.value;
    const isBox = live.type==='checkbox'; if(isBox) m.checked = live.checked;
    const send = type => {
      const tr = findRow(); if(!tr) return;
      const sub = tr.nextElementSibling;
      const l = tr.querySelector(`[data-vdf="${f}"]`) || (sub && sub.classList.contains('vd-sub') ? sub.querySelector(`[data-vdf="${f}"]`) : null);
      if(l){ if(isBox) l.checked = m.checked; else l.value = m.value; l.dispatchEvent(new Event(type, {bubbles:true})); }
    };
    if(live.tagName!=='SELECT') m.addEventListener('input', ()=>send('input'));
    m.addEventListener('change', ()=>send('change'));
    return m;
  }
  /* ส่วนที่เดิมซ่อนอยู่ใต้ปุ่ม ⋯ (แยกชั่วโมง / สายทาง-กม. / หมายเหตุ) อยู่ในแผ่นเดียวกันตอนแก้ไข */
  function vdSubRows(tr, sheet){
    const sub = tr.nextElementSibling;
    if(!sub || !sub.classList.contains('vd-sub')) return;
    [['แยกชั่วโมง','.vd-subgrid'],['สายทาง · กม.','.vd-subrow2'],['หมายเหตุ','.vd-subrow3']].forEach(([k,sel])=>{
      const grid = el('<div class="ldr-subs"></div>');
      sub.querySelectorAll(sel+' > div').forEach(d=>{
        const live = d.querySelector('input,select'), lab = d.querySelector('label'), del = d.querySelector('[data-vdlocdel]');
        if(live){
          const w = el(`<div><label>${esc(lab ? lab.textContent : '')}</label></div>`);
          w.appendChild(vdMirror(live)); grid.appendChild(w);
        } else if(del){
          const b = el('<button type="button" class="btn btn-ghost ldr-locdel">เอาสายทางนี้ออก</button>');
          b.onclick = () => del.click();
          grid.appendChild(b);
        } else if(sel==='.vd-subrow2') grid.appendChild(el('<div></div>'));
      });
      if(sel==='.vd-subrow2'){
        const row = [...sheet.children].find(c=>c.firstElementChild.textContent===k);
        if(row){ row.lastElementChild.innerHTML = ''; row.lastElementChild.appendChild(grid); return; }
      }
      const row = el(`<div class="ldr-row"><div class="ldr-k">${k}</div><div class="ldr-v"></div></div>`);
      row.lastElementChild.appendChild(grid); sheet.appendChild(row);
    });
  }
  function drawDetail(tr){
    const T = TABS[cur], cells = [...tr.cells], list = rowsInTable(), i = list.indexOf(tr), id = item;
    const rec = T.rec(date), locked = !!rec.confirmed, checked = (rec.checked||[]).includes(id);
    const cb = tr.querySelector('.fd-cb'), canToggle = !!cb && cb.classList.contains('can');
    const monthLocked = !!(T.monthLocked && T.monthLocked(date));
    const mayEdit = isAdmin() && !locked && !checked && !monthLocked;
    if(editing && !mayEdit) stopEdit();
    if(!tr.isConnected) return;   /* ตารางถูกวาดใหม่แล้ว รอรอบถัดไป */
    $('ldr-title').textContent = T.name ? T.name(cells) : cells[2].querySelector('b')?.textContent || cells[2].textContent.trim();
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
      if(editing && cur==='vd' && td.querySelector('input,select')) node = vdMirror(td.querySelector('input,select'));
      else if(editing && td.querySelector('input')) node = mirror(td, n);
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
    if(editing && cur==='vd') vdSubRows(tr, sheet);
    det.firstElementChild.appendChild(el(`<div class="ldr-status"><span>${locked?'วันนี้ยืนยันตรวจครบแล้ว':'วันนี้ยังไม่ยืนยันตรวจ'}</span><span>${checked?'รายการนี้ตรวจแล้ว':'รายการนี้ยังไม่ตรวจ'}</span></div>`));
    if(focused) det.querySelector(`[data-fk="${focused}"]`)?.focus();

    const del = T.delSel ? tr.querySelector(T.delSel) : null;
    /* พ.1-02/03 ลบด้วยปุ่มในตาราง (delSel) ; EC1-W ลบด้วยฟังก์ชันของหน้า (del) */
    $('ldr-del').classList.toggle('ldr-off', !isAdmin() || (!T.delSel && !T.del));
    $('ldr-del').disabled = !(T.del ? T.canDel(date, id) : del) || !mayEdit;
    $('ldr-del').onclick = () => {
      if(T.del){ commitFocus(); T.del(date, id); }
      else if(del) del.dispatchEvent(new MouseEvent('mousedown', {bubbles:true, cancelable:true}));
    };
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
      if(editing){ commitFocus(); stopEdit(); item = null; }   /* เสร็จ → กลับรายการของวัน ซึ่งมีแถบบันทึกฉบับร่าง */
      else { editing = true; if(T.onEdit) T.onEdit(item); }
      refresh();
    };
    $('ldr-note').textContent = monthLocked ? 'เดือนนี้ปิดบัญชีแล้ว' : locked ? 'ปลดล็อกวันก่อนจึงแก้ได้'
      : checked ? (T.delSel || T.del ? 'รายการนี้ตรวจแล้ว — ยกเลิกการตรวจก่อนจึงแก้หรือลบได้' : 'รายการนี้ตรวจแล้ว — ยกเลิกการตรวจก่อนจึงแก้ได้')
      : T.draftCount()>0 ? 'มีการแก้ไขที่ยังไม่ได้บันทึก' : '';
  }
  function back(){ commitFocus(); stopEdit(); item = null; refresh(); $('ldr-bd').scrollTop = 0; }
  function stepItem(n){
    commitFocus();
    /* ข้ามรายการที่แก้ไม่ได้ */
    const list = rowsInTable();
    for(let i = list.findIndex(tr=>keyOf(tr)===item)+n; i>=0 && i<list.length; i+=n){
      const key = keyOf(list[i]);
      if(rowEditable(key)){ stopEdit(); openEdit(key); return; }
    }
  }
  function stepDay(n){
    const d = new Date(date+'T00:00:00');
    for(let i=0;i<40;i++){
      d.setDate(d.getDate()+n);
      const iso = fuelIsoLocal(d);
      if(!isOff(iso) || TABS[cur].has(TABS[cur].status(iso))){ commitFocus(); openDay(cur, iso); return; }
    }
  }

  /* ---------- ผูกเหตุการณ์ ---------- */
  KEYS.forEach(k=>{
    const T = TABS[k], panel = $(T.panel);
    panel.querySelector('.dwr-filter').addEventListener('click', ev=>{ const b = ev.target.closest('[data-f]'); if(b){ filter[k] = b.dataset.f; drawRegister(k); } });
    panel.querySelector('.ldr-reg').addEventListener('click', ev=>{ const tr = ev.target.closest('[data-iso]'); if(tr) openDay(k, tr.dataset.iso); });
  });
  /* แตะแถว (นอกช่องกรอก/ปุ่ม) → รายละเอียดในหน้าต่างเดิม */
  $('ldr-lists').addEventListener('click', ev=>{
    if(ev.target.closest('input,select,button,a,textarea,label,.fd-cb,.fd-whobox')) return;
    /* 7 ธ.ค. 2569: แถวแท็บ EC1-W (data-vdrow) ไม่ต้องคลิกเปิดรายละเอียดแล้ว — ใช้ปุ่ม ⋯ ในแถวแทน */
    const tr = ev.target.closest('tr[data-mlabel],tr[data-flabel]'); if(!tr) return;
    const key = keyOf(tr);
    if(rowEditable(key)) openEdit(key);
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

  /* ลงเลขไมล์ไม่มีช่องเลือกเดือนเดิม : ปีงบ/เดือนบนหัวแท็บตามวันที่ที่เลือกอยู่ */
  function mlSyncPickers(){
    const fySel = $('ml-fy'), mSel = $('ml-month'), fm = fyMonthOf(mlCurDate().slice(0,7));
    const years = Array.from(new Set([2569, 2570, TODAY.getFullYear()+543, fm.fy].filter(y=>y>=2569))).sort((a,b)=>b-a);
    if(Array.from(fySel.options).map(o=>+o.value).join(',')!==years.join(',')) fySel.innerHTML = years.map(y=>`<option value="${y}">ปีงบประมาณ ${y}</option>`).join('');
    if(+fySel.value!==fm.fy) fySel.value = String(fm.fy);
    if(+mSel.value!==fm.month) mSel.value = String(fm.month);
  }
  if(KEYS.includes('ml')){
    const pick = () => {
      const mk = ledgerMonthKey('ml-fy','ml-month'), todayIso = toLocalISODate(TODAY);
      if(mlCurDate().slice(0,7)!==mk){
        if(todayIso.slice(0,7)===mk) mlGo(todayIso);
        else { const d = daysInMonthArr(mk).find(x=>!isWeekendDay(mk, x.day) && !x.hol) || daysInMonthArr(mk)[0]; mlGo(dateStrFor(mk, d.day)); }
      }
      drawRegister('ml');
    };
    $('ml-fy').addEventListener('change', pick);
    $('ml-month').addEventListener('change', pick);
  }

  KEYS.forEach(k=>TABS[k].render.forEach(name=>{
    const base = window[name];
    window[name] = function(){
      const out = base.apply(this, arguments);
      if(name==='renderMileageTab') mlSyncPickers();
      buildSummary(k);
      afterRender(k);
      return out;
    };
  }));
  if(KEYS.includes('ml')) mlSyncPickers();
  /* กรณีหน้าวาดตารางของวันไปก่อนไฟล์นี้ทำงาน (ข้อมูลมาเร็ว) → วาดทะเบียนให้เลย */
  KEYS.forEach(k=>{ const w = $(TABS[k].wrap); if(w && w.childElementCount){ buildSummary(k); afterRender(k); } });
})();
