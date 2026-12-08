/* ===== ใบสั่งการรายเดือน (รหัส 21660) — 8 ธ.ค. 2569
   ใบเดียวต่อเดือน ต่อแผน ลงวันที่วันทำการ ; staffDays = { ชื่อ: [วันที่ 1-31] } บอกว่าใครทำวันไหน
   การเตือน/ตรวจที่ดูรายวันต้องอ่านผ่าน dwStaffOn / dwOrderDates ไม่อ่าน d.date ตรง ๆ
   มีปุ่มรวมใบ 21660 รายวันที่นำเข้าไว้เดิม ให้เป็นใบรายเดือน (ใบเดิมที่ถูกรวมย้ายไปถังขยะ กู้คืนได้) */
(function () {
  'use strict';

  const CODE = '21660';
  const START = '2026-10';   /* เริ่มใช้ใบรายเดือน — เดือนก่อนหน้านี้ไม่เตือน */
  const TOKEN = /\[กรม:[^\]]*\]/;

  const isMonthly = d => !!(d && d.staffDays && !Array.isArray(d.staffDays) && Object.keys(d.staffDays).length);
  const isoOf = (d, day) => String(d.date).slice(0, 7) + '-' + String(day).padStart(2, '0');

  /* รายชื่อของใบในวันที่ date */
  function staffOn(d, date) {
    if (!isMonthly(d)) return d.date === date ? dwStaffNames(d) : [];
    if (String(d.date).slice(0, 7) !== String(date).slice(0, 7)) return [];
    const day = +String(date).slice(8, 10);
    return Object.keys(d.staffDays).filter(n => d.staffDays[n].indexOf(day) >= 0);
  }
  /* วันที่ที่คนนี้ทำงานในใบ */
  function orderDates(d, name) {
    if (!isMonthly(d)) return [d.date];
    const key = dwPersonKey(name);
    const hit = Object.keys(d.staffDays).find(n => dwPersonKey(n) === key);
    return hit ? d.staffDays[hit].map(day => isoOf(d, day)) : [];
  }
  function coveredDates(d) {
    if (!isMonthly(d)) return [d.date];
    const set = new Set();
    Object.values(d.staffDays).forEach(list => list.forEach(day => set.add(isoOf(d, day))));
    return Array.from(set).sort();
  }
  const personDays = d => Object.values(d.staffDays).reduce((s, l) => s + l.length, 0);

  window.dwIsMonthly = isMonthly;
  window.dwStaffOn = staffOn;
  window.dwOrderDates = orderDates;
  window.dwCoveredDates = coveredDates;

  /* ---------- แถบเหนือทะเบียน ---------- */
  const monthName = mk => { const [y, m] = mk.split('-').map(Number); return TH_MONTHS_LONG[m - 1] + ' ' + (y + 543); };
  const money = v => fmtNum(v, 2);
  const r2 = v => Math.round(v * 100) / 100;

  /* ใบรายวัน 21660 ที่นำเข้าจากกรมของเดือน จัดกลุ่มตามแผน (token เดียวกัน) */
  function dailyGroups(mk) {
    const groups = {};
    dailyWorkOrders.forEach(d => {
      if (String(d.code) !== CODE || String(d.date).slice(0, 7) !== mk) return;
      const m = String(d.note || '').match(TOKEN);
      if (m) (groups[m[0]] = groups[m[0]] || []).push(d);
    });
    Object.keys(groups).forEach(k => { if (groups[k].length < 2 && !groups[k].some(isMonthly)) delete groups[k]; });
    return groups;
  }

  function ensureDom() {
    let bar = document.getElementById('dw-monthly-bar');
    if (bar) return bar;
    const body = document.getElementById('dw-reg-body');
    if (!body) return null;
    const style = document.createElement('style');
    style.textContent = `
      .dwm-line{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;padding:11px 16px;margin-bottom:10px;border:1px solid var(--line);border-radius:10px;background:#fff}
      .dwm-line .t{font-family:'Kanit',sans-serif;font-weight:600;color:var(--navy-900)}
      .dwm-line .btn{margin-left:auto}
      .dwm-line.warn{background:#fffaf0;border-color:#ecd3a4}
      .dwm-t{width:100%;border-collapse:collapse;font-size:14px;margin-bottom:12px}
      .dwm-t td{padding:6px 8px;border-bottom:1px solid var(--line)}
      .dwm-t td.n{text-align:right;font-weight:700}
      .dwm-t th{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;font-size:12.5px;color:var(--ink-400)}
      .dwm-t th.n{text-align:right}
      .dwm-day{margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:#fff}
      .dwm-day .dwm-line{border:0;padding:0 0 8px;margin:0}
      .dwm-day .dwm-t{margin:0}
      .dwm-day td.ok{color:#1c8a53}
      .dwm-day td.bad{color:#92510b;font-weight:600}
      .dwm-day tfoot td{border-bottom:0;font-weight:700}
      .dwm-scroll{overflow-x:auto}
      .dwm-day td:first-child{white-space:nowrap}`;
    document.head.appendChild(style);
    bar = document.createElement('div');
    bar.id = 'dw-monthly-bar';
    bar.className = 'no-print';
    body.parentNode.insertBefore(bar, body);
    const ov = document.createElement('div');
    ov.className = 'modal-overlay hidden no-print';
    ov.id = 'dwm-overlay';
    ov.innerHTML = `<div class="modal-box modal-m">
      <div class="modal-head"><h3 id="dwm-title"></h3><button type="button" class="modal-close" onclick="DwMonthly.close()" aria-label="ปิด">✕</button></div>
      <div class="modal-body" id="dwm-body"></div>
      <div class="modal-foot"><button type="button" class="btn btn-ghost" onclick="DwMonthly.close()">ยกเลิก</button><button type="button" class="btn btn-primary" id="dwm-ok" onclick="DwMonthly.merge()">รวมเป็นใบรายเดือน</button></div>
    </div>`;
    document.body.appendChild(ov);
    return bar;
  }

  function render() {
    const bar = ensureDom();
    if (!bar) return;
    const mk = String(dwSel).slice(0, 7);
    if (!dwDataReady || !__dwFyLoaded[fyOfDate(mk + '-01')]) { bar.innerHTML = ''; return; }
    const monthly = dailyWorkOrders.filter(d => isMonthly(d) && String(d.date).slice(0, 7) === mk);
    let h = monthly.map(d => `<div class="dwm-line"><span class="t">ใบรายเดือน ${esc(d.code)}</span><span>👥 ${dwStaffNames(d).length} คน · ${personDays(d)} คน-วัน</span><span><b>${money(dwTotal(d))}</b> บาท</span><button type="button" class="btn btn-ghost btn-sm" onclick="openDwView(${d.no})">เปิดใบ</button></div>`).join('');
    /* ยังไม่มีใบ 21660 เลย: เดือนที่จบแล้วเตือน เดือนปัจจุบันรอครบเดือน */
    const now = isoLocal(new Date()).slice(0, 7);
    if (mk >= START && mk <= now && !dailyWorkOrders.some(d => String(d.code) === CODE && String(d.date).slice(0, 7) === mk)) {
      h += mk < now
        ? `<div class="dwm-line warn"><span class="t">ใบรายเดือน ${CODE}</span><span class="pill pill-warn">⚠ ยังไม่ได้นำเข้า</span>${isAdmin() ? '<button type="button" class="btn btn-ghost btn-sm" onclick="DohImp.openImport()">นำเข้าจาก RMMS</button>' : ''}</div>`
        : `<div class="dwm-line"><span class="t">ใบรายเดือน ${CODE}</span><span class="pill pill-neutral">รอครบเดือน</span></div>`;
    }
    const groups = dailyGroups(mk);
    if (isAdmin()) Object.keys(groups).forEach(token => {
      const daily = groups[token].filter(d => !isMonthly(d));
      if (!daily.length || daily.length !== groups[token].length) return;
      h += `<div class="dwm-line"><span class="t">${CODE} รายวัน ${daily.length} ใบ</span><button type="button" class="btn btn-ghost btn-sm" onclick="DwMonthly.open('${token}')">รวมเป็นใบรายเดือน</button></div>`;
    });
    bar.innerHTML = h;
  }

  /* ---------- ส่วนใบรายเดือนในหน้าต่างรายวัน (ดูอย่างเดียว) ---------- */
  const LEAVE_NAME = { 'ป': 'ลาป่วย', 'ก': 'ลากิจ', 'พ': 'ลาพักผ่อน', 'ค': 'ลาคลอด', 'ร': 'ไปราชการ' };
  const UNPAID_NAME = { '-': 'วันหยุด/นอกช่วงจ้าง', 'ข': 'ขาดงาน', 'ปx': 'ลาป่วยเกินสิทธิ์' };

  const dayCount = date => new Set(dailyWorkOrders.filter(isMonthly).reduce((s, d) => s.concat(staffOn(d, date).map(dwPersonKey)), [])).size;

  function dayHtml(date) {
    const records = dailyWorkOrders.filter(d => isMonthly(d) && staffOn(d, date).length);
    if (!records.length) return '';
    ensureDom();
    const mk = date.slice(0, 7), day = +date.slice(8, 10);
    const roster = LaborCalc.rosterFrom(getStaffX(), mk);
    const ph = (window.FBL && FBL.rows) ? FBL.rows('public_holidays') : [];
    const att = LaborCalc.attendanceOf(mk, roster, getLeaveHistoryX(), ph);
    return records.map(d => {
      let total = 0, bad = 0;
      const rows = staffOn(d, date).map(name => {
        const key = dwPersonKey(name), e = roster.find(x => dwPersonKey(x.name) === key), warns = [];
        let state = '–', pay = '–';
        if (!e) warns.push('ไม่อยู่ในบัญชีแรงงาน');
        else {
          const code = (att[e.name] || [])[day - 1];
          if (LaborCalc.WORKDAY_CODES.has(code)) {
            const rate = LaborCalc.rateOn(e, date);
            total += rate; pay = money(rate); state = LEAVE_NAME[code] || 'ได้ค่าจ้าง';
          } else { state = UNPAID_NAME[code] || 'ไม่ได้ค่าจ้าง'; warns.push('อยู่ในใบแต่ไม่ได้ค่าจ้าง'); }
        }
        const other = dailyWorkOrders.filter(x => x !== d && staffOn(x, date).some(n => dwPersonKey(n) === key)).map(x => x.code);
        if (other.length) warns.push('ซ้ำกับใบ ' + other.join(', '));
        if (warns.length) bad++;
        return `<tr><td>${esc(name)}</td><td>${state}</td><td class="n">${pay}</td><td class="${warns.length ? 'bad' : 'ok'}">${warns.length ? '⚠ ' + esc(warns.join(' · ')) : '✓ ตรง'}</td></tr>`;
      });
      return `<div class="dwm-day">
        <div class="dwm-line"><span class="t">ใบรายเดือน ${esc(d.code)}</span><span>👥 ${rows.length} คน</span>${bad ? `<span class="pill pill-warn">ต้องตรวจ ${bad} คน</span>` : ''}<button type="button" class="btn btn-ghost btn-sm" onclick="openDwView(${d.no})">เปิดใบรายเดือน</button></div>
        <div class="dwm-scroll"><table class="dwm-t"><thead><tr><th>ชื่อ</th><th>บัญชีแรงงานวันนี้</th><th class="n">ค่าแรงตามอัตรา</th><th>ผลตรวจ</th></tr></thead>
        <tbody>${rows.join('')}</tbody><tfoot><tr><td colspan="2">รวม</td><td class="n">${money(total)}</td><td></td></tr></tfoot></table></div>
      </div>`;
    }).join('');
  }

  /* ---------- รวมใบรายวันเดิม ---------- */  let pending = null;

  function build(token) {
    const mk = String(dwSel).slice(0, 7);
    const list = (dailyGroups(mk)[token] || []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
    if (list.length < 2 || list.some(isMonthly)) return null;
    const keep = list.find(d => !dwIsOffDay(d.date)) || list[0];
    const staffDays = {}, vehicles = {}, parts = {};
    list.forEach(d => {
      const day = +d.date.slice(8, 10);
      dwStaffNames(d).forEach(n => {
        const name = Object.keys(staffDays).find(x => dwPersonKey(x) === dwPersonKey(n)) || n;
        const days = staffDays[name] = staffDays[name] || [];
        if (days.indexOf(day) < 0) days.push(day);
      });
      dwVehRows(d).forEach(v => {
        const t = vehicles[v.label] = vehicles[v.label] || { label: v.label, liters: 0, fuelType: v.fuelType || '' };
        t.liters = r2(t.liters + (+v.liters || 0));
      });
      (d.parts || []).forEach(p => { parts[p.code] = r2((parts[p.code] || 0) + (+p.qty || 0)); });
    });
    const sum = k => r2(list.reduce((s, d) => s + (+d[k] || 0), 0));
    const names = Object.keys(staffDays);
    const plan = token.replace(/^\[กรม:[^:]*:/, '').replace(/\]$/, '');
    const flags = [];
    list.forEach(d => {
      const at = String(d.note || '').indexOf('⚠ต้องตรวจ: ');
      if (at < 0) return;
      d.note.slice(at + '⚠ต้องตรวจ: '.length).split(' ; ').forEach(s => { s = s.trim(); if (s && s.indexOf('บันทึกลา') < 0 && flags.indexOf(s) < 0) flags.push(s); });
    });
    const rec = Object.assign({}, keep, {
      staff: names, staffDays,
      staffLabel: names.map(n => { const c = crewLabelOf(n); return c ? n + ' (' + c + ')' : n; }).join(', '),
      vehicles: Object.values(vehicles), vehicle: Object.keys(vehicles).join(', '),
      parts: Object.keys(parts).map(code => ({ code, qty: parts[code] })),
      qty: sum('qty'), material: sum('material'), labor: sum('labor'), rent: sum('rent'), fuel: sum('fuel'),
      qtyPending: list.some(d => d.qtyPending),
      note: ('นำเข้าจากกรม ' + monthName(mk) + ' แผน ' + plan + ' (ใบรายเดือน) ' + token + (flags.length ? ' ⚠ต้องตรวจ: ' + flags.join(' ; ') : '')).slice(0, 700)
    });
    return { mk, token, list, keep, rec };
  }

  /* เหตุที่ยังรวมไม่ได้ — คืนข้อความ หรือ '' */
  function blocker(p) {
    if (ledgerLocks[p.mk]) return 'เดือนนี้ล็อกบัญชี พ.1-02/พ.1-03 แล้ว ต้องปลดล็อกก่อน';
    const locked = p.list.filter(d => dwDayLocked(d.date) || dwIsChecked(d)).map(d => +d.date.slice(8, 10));
    if (locked.length) return 'ปลดล็อกวันและยกเลิกการตรวจก่อน: วันที่ ' + Array.from(new Set(locked)).join(', ');
    return '';
  }

  function open(token) {
    if (!requireAdmin() || dwWaitAll()) return;
    const p = build(token);
    if (!p) return;
    const why = blocker(p);
    if (why) { alert(why); return; }
    pending = p;
    const row = (k, v) => `<tr><td>${k}</td><td class="n">${v}</td></tr>`;
    document.getElementById('dwm-title').textContent = 'รวม ' + CODE + ' ' + monthName(p.mk);
    document.getElementById('dwm-body').innerHTML = `<table class="dwm-t"><tbody>
        ${row('ใบรายวันที่จะรวม', p.list.length + ' ใบ → 1 ใบ')}
        ${row('ผู้ปฏิบัติงาน', p.rec.staff.length + ' คน · ' + personDays(p.rec) + ' คน-วัน')}
        ${row('ปริมาณงาน', fmtNum(p.rec.qty, 2))}
        ${row('ค่าแรง', money(p.rec.labor))}
        ${row('ค่าวัสดุ', money(p.rec.material))}
        ${row('ค่าน้ำมัน', money(p.rec.fuel))}
      </tbody></table>
      <label style="display:block;font-weight:600;font-size:13px;margin-bottom:4px">ค่าเช่าเครื่องจักร</label>
      <input type="number" step="0.01" min="0" id="dwm-rent" class="edit-input" value="${p.rec.rent}">`;
    document.getElementById('dwm-ok').disabled = false;
    document.getElementById('dwm-overlay').classList.remove('hidden');
  }

  function close() { const o = document.getElementById('dwm-overlay'); if (o) o.classList.add('hidden'); pending = null; }

  async function merge() {
    const p = pending, btn = document.getElementById('dwm-ok');
    if (!p || btn.disabled) return;
    const raw = document.getElementById('dwm-rent').value, rent = Number(raw);
    if (raw === '' || !isFinite(rent) || rent < 0) { alert('กรอกค่าเช่าเครื่องจักรเป็นตัวเลขตั้งแต่ 0'); return; }
    const why = blocker(p);
    if (why) { alert(why); return; }
    btn.disabled = true;
    p.rec.rent = r2(rent);
    const others = p.list.filter(d => d.__backendId !== p.keep.__backendId);
    try {
      const ops = [{ action: 'update', table: 'daily_work_orders', data: dwoToApi(p.rec) }];
      /* รายการตัดคลังของใบที่ถูกรวม ย้ายมาผูกกับใบรายเดือน (วันที่/จำนวนในบัญชีไม่เปลี่ยน) */
      for (const d of others) {
        const found = await FBL.findDailyOrderTx(d.__backendId);
        found.fuel.forEach(t => ops.push({ action: 'update', table: 'fuel_transactions', data: { id: t.id, relatedDailyWorkOrderId: p.keep.__backendId } }));
        found.material.forEach(t => ops.push({ action: 'update', table: 'material_transactions', data: { id: t.id, relatedDailyWorkOrderId: p.keep.__backendId } }));
        ops.push({ action: 'delete', table: 'daily_work_orders', id: d.__backendId });
      }
      await apiBatch(ops);
    } catch (err) {
      btn.disabled = false;
      alert('รวมใบไม่สำเร็จ — ใบรายวันยังอยู่ครบ\nสาเหตุ: ' + (err && err.message ? err.message : err));
      return;
    }
    const gone = new Set(others.map(d => d.__backendId));
    for (let i = dailyWorkOrders.length - 1; i >= 0; i--) {
      if (gone.has(dailyWorkOrders[i].__backendId)) dailyWorkOrders.splice(i, 1);
      else if (dailyWorkOrders[i].__backendId === p.keep.__backendId) dailyWorkOrders[i] = p.rec;
    }
    close();
    renderAll();
    showSuccessModal('รวมเป็นใบรายเดือนเรียบร้อยแล้ว');
  }

  window.DwMonthly = { render, open, close, merge, build, dayHtml, dayCount };
})();
