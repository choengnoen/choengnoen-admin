/* ===== ใบกรอก RMMS2 — 21 ธ.ค. 2569
   สรุปใบสั่งการรายวันของเดือนที่เลือก เป็นใบละ 1 รายงานของ RMMS2 (รหัสงาน + สายทาง) ให้เจ้าหน้าที่ดูหรือพิมพ์ไปกรอกเองทีละงาน
   ไม่แก้ใบสั่งการและบัญชีคลัง ; สิ่งที่บันทึกมีเฉพาะ app_state/s2.rmms = {
     mat:{รหัสวัสดุของหมวด: รหัสวัสดุ RMMS2}, tick:{เดือน:{งาน:{หัวข้อ: ลายเซ็นข้อมูลตอนติ๊ก}}}, over:{เดือน:{งาน:{qty, hours:{ป้ายเครื่อง:ชม.}}}} }
   ค่าเช่าใน RMMS2 คิดเป็นชั่วโมง: อัตรา/ชม. = ค่าเช่าต่อเดือน ÷ 100 (ต่างจากค่าเช่าในใบสั่งการที่หารวันทำการ) */
(function () {
  'use strict';

  const MONTHLY = '21660';
  const STEPS = [1, 2, 3, 4, 5];
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
  const money = v => fmtNum(v, 2);
  const num = v => (v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const monthName = mk => { const [y, m] = mk.split('-').map(Number); return TH_MONTHS_LONG[m - 1] + ' ' + (y + 543); };
  const dayOf = date => +String(date).slice(8, 10);
  const lastDay = mk => { const [y, m] = mk.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const isoDay = (mk, d) => mk + '-' + String(d).padStart(2, '0');
  const fromDept = d => /\[กรม:/.test(d.note || '');
  const byNum = (a, b) => a - b;

  let state = {};        /* app_state/s2.rmms */
  let ledger = null;     /* {mk, fuel, mat} หรือ {mk, error} */
  let isOpen = false, cur = '', data = null, loading = false;

  /* ---------- ข้อมูลอ้างอิง ---------- */
  function routeInfo(value, loc) {
    const list = controlledRoutes.filter(r => String(r.routeNo) === String(value));
    const r = list[0];
    const pad = s => /^\d+$/.test(s) ? s.padStart(4, '0') : s;
    if (r && r.controlNo) return { key: value, code: pad(String(r.routeNo)) + '-' + pad(String(r.controlNo)), name: r.section || '', route: r, warn: list.length > 1 ? 'ทล.' + value + ' มีหลายตอน ตรวจตอนก่อนเลือก' : '' };
    if (r) return { key: value, code: 'ทล.' + r.routeNo, name: r.section || '', route: r, warn: 'สายทางนี้ไม่มีเลขตอนควบคุม' };
    const office = officeRouteOption(value);
    const name = office ? office.label : String(loc || '').replace(/กม\..*$/, '').trim();
    return { key: (value || '') + '|' + name, code: '', name: name || 'ไม่ระบุสายทาง', route: null, warn: 'ไม่ใช่สายทางในทะเบียน ต้องเลือกสายทางใน RMMS2 เอง' };
  }
  const vehOf = label => getVehiclesX().find(x => x.label === label) || null;
  const rentRate = (v, date) => {
    const m = v ? FBL.rentOnDate(v.rentHistory, v.monthlyRent, date) : null;
    return m == null || !isFinite(m) ? null : r2(m / 100);
  };
  /* รหัสที่น่าจะตรง — เติมในช่องให้ผู้ใช้ยืนยันเท่านั้น ไม่ใช้เองโดยไม่ถาม */
  const GUESS = [[/CRS-?\s*2/i, '31144'], [/หิน.*3\s*\/\s*8/, '33629'], [/ดูดซับ/, '30759'], [/ใบมีด.*หญ้า/, '46544'], [/เอ็น.*หญ้า/, '39440'], [/หัวเทียน/, '46588'], [/2T|ออโต.?ลูป/i, '27665']];
  const guessCode = name => { const g = GUESS.find(([re]) => re.test(name)); return g ? g[1] : ''; };

  const over = (mk, key) => (((state.over || {})[mk] || {})[key]) || {};

  /* ---------- รวมใบของเดือนเป็นรายงาน ---------- */
  function build(mk) {
    const orders = dailyWorkOrders.filter(d => String(d.date).slice(0, 7) === mk).slice().sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
    const roster = LaborCalc.normalizeStaff(getStaffX()), empOf = {};
    roster.forEach(s => { empOf[dwPersonKey(s.name)] = s; });
    const groups = {};
    orders.forEach(d => {
      const rt = routeInfo(d.route, d.loc), key = d.code + '|' + rt.key;
      (groups[key] = groups[key] || { key, code: String(d.code), rt, list: [] }).list.push(d);
    });
    const jobs = Object.values(groups).map(g => fromOrders(mk, g, empOf));
    const v = virtualMonthly(mk, orders, empOf);
    if (v) jobs.push(v);
    jobs.sort((a, b) => a.code.localeCompare(b.code) || a.rt.code.localeCompare(b.rt.code) || a.key.localeCompare(b.key));
    jobs.forEach((j, i) => { j.no = i + 1; j.sig = signatures(j); });
    return { mk, jobs, orders, total: r2(jobs.reduce((s, j) => s + j.total, 0)), notes: monthNotes(mk, orders, jobs) };
  }

  /* คนที่ทำงานชุดวันเดียวกันและอัตราเดียวกัน = กลุ่มเดียวใน RMMS2 ; ปรับอัตรากลางเดือนจะแยกกลุ่มให้เอง */
  function laborGroups(people, empOf, warn) {
    const g = {};
    Object.keys(people).forEach(k => {
      const e = empOf[k], byRate = {};
      Array.from(people[k].dates).sort().forEach(date => {
        const rate = e ? LaborCalc.rateOn(e, date) : 0;
        (byRate[rate] = byRate[rate] || []).push(dayOf(date));
      });
      const name = e ? e.name : people[k].name;
      if (byRate[0]) warn.push('ไม่มีอัตราค่าจ้าง: ' + name);
      Object.keys(byRate).forEach(rate => {
        const id = rate + '|' + byRate[rate].join(',');
        (g[id] = g[id] || { rate: +rate, days: byRate[rate], who: [] }).who.push(name);
      });
    });
    return Object.values(g).map(x => Object.assign(x, { sum: r2(x.who.length * x.days.length * x.rate) }))
      .sort((a, b) => b.days.length - a.days.length || b.who.length - a.who.length || a.days[0] - b.days[0]);
  }
  function kmRange(texts, rt, warn) {
    const kms = extractAllKm(texts.join(' '));
    if (!kms.length) { if (rt.route) warn.push('ไม่มี กม.'); return { a: '', b: '' }; }
    const a = Math.min(...kms), b = Math.max(...kms);
    if (rt.route && [a, b].some(k => !kmInRoute(rt.route, k))) warn.push('กม. อยู่นอกช่วงควบคุม');
    return { a: kmFmt(a), b: kmFmt(b) };
  }
  function finish(j) {
    j.cLabor = r2(j.groups.reduce((s, g) => s + g.sum, 0));
    j.cRent = r2(j.vehs.reduce((s, v) => s + v.hours * (v.rate || 0), 0));
    j.total = r2(j.cLabor + j.cMat + j.cRent + j.cFuel);
    j.warn = Array.from(new Set(j.warn));
    return j;
  }

  function fromOrders(mk, g, empOf) {
    const warn = [], ov = over(mk, g.key), job = findJob(g.code), monthly = g.list.some(dwIsMonthly);
    if (g.rt.warn) warn.push(g.rt.warn);
    const days = new Set(), people = {}, mats = {}, vehs = {};
    g.list.forEach(d => {
      const covered = dwCoveredDates(d);
      covered.forEach(x => days.add(dayOf(x)));
      dwStaffNames(d).forEach(n => {
        const k = dwPersonKey(n), p = people[k] = people[k] || { name: n, dates: new Set() };
        dwOrderDates(d, n).forEach(x => p.dates.add(x));
      });
      (d.parts || []).forEach(p => {
        if (!p.code || !(+p.qty > 0)) return;
        const m = mats[p.code] = mats[p.code] || { code: p.code, qty: 0 };
        m.qty = r2(m.qty + (+p.qty));
      });
      const workDays = dwIsMonthly(d) ? covered.filter(x => !dwIsOffDay(x)).length : 1;
      dwVehRows(d).forEach(v => {
        if (!dwIsMonthly(d) && dwIsOffDay(d.date)) warn.push('ลงเครื่องจักรในวันหยุด: วันที่ ' + dayOf(d.date));
        addVeh(vehs, v, d.date, r2(dwVehHoursOf(vehHours(v)) * workDays), +v.liters || 0, warn);
      });
      if (!d.qtyPending && !(d.qty > 0)) warn.push('ปริมาณงานเป็น 0: วันที่ ' + dayOf(d.date));
      if (!dwStaffNames(d).length) warn.push('ไม่มีผู้ปฏิบัติงาน: วันที่ ' + dayOf(d.date));
    });
    const pend = g.list.filter(d => d.qtyPending).map(d => dayOf(d.date));
    if (pend.length) warn.push('ยังไม่มีปริมาณงาน: วันที่ ' + pend.join(', '));
    const units = Array.from(new Set(g.list.map(d => d.unit).filter(Boolean)));
    if (units.length > 1) warn.push('หน่วยไม่เหมือนกัน: ' + units.join(', '));
    const km = kmRange(g.list.reduce((s, d) => s.concat(d.kmStart, d.kmEnd), []), g.rt, warn);
    const dept = g.list.every(fromDept);
    if (!dept) ledgerDiff(g.list, warn);
    const j = {
      key: g.key, code: g.code, name: job ? job.name : '', rt: g.rt, dept, monthly, edit: monthly, days: Array.from(days).sort(byNum), km,
      qty: ov.qty != null ? ov.qty : r2(g.list.reduce((s, d) => s + (d.qtyPending ? 0 : +d.qty || 0), 0)), unit: units[0] || (job && job.unit) || '',
      groups: laborGroups(people, empOf, warn), mats: Object.values(mats).map(matInfo), vehs: vehList(vehs, monthly ? ov : {}),
      cMat: r2(g.list.reduce((s, d) => s + (+d.material || 0), 0)), cFuel: r2(g.list.reduce((s, d) => s + (+d.fuel || 0), 0)), warn
    };
    if (j.mats.length && !j.cMat) warn.push('ค่าวัสดุในใบสั่งการเป็น 0');
    if (j.vehs.some(v => v.liters > 0) && !j.cFuel) warn.push('ค่าน้ำมันในใบสั่งการเป็น 0');
    return finish(j);
  }
  /* ป้ายในใบอาจไม่มีประเภทเครื่อง — ใช้ทะเบียนช่วยเลือกค่าเริ่มต้นชั่วโมง */
  const vehHours = v => v.hours != null ? v : (vehOf(v.label) || v);
  function addVeh(map, v, date, hours, liters, warn) {
    const m = vehOf(v.label), p = dwVehParts(v, date), rate = rentRate(m, date);
    if (!m) warn.push('ไม่พบเครื่องในทะเบียน: ' + v.label);
    else if (rate == null) warn.push('ไม่มีค่าเช่าต่อเดือน: ' + (p.reg || p.name));
    const key = v.label + '|' + rate;
    const e = map[key] = map[key] || { label: v.label, name: p.name, reg: p.reg, rate, fuel: v.fuelType || (m && m.fuelType) || '', hours: 0, liters: 0 };
    e.hours = r2(e.hours + hours); e.liters = r2(e.liters + liters);
  }
  const vehList = (map, ov) => Object.values(map).map(v => {
    const h = (ov.hours || {})[v.label];
    return h != null ? Object.assign(v, { hours: h }) : v;
  }).sort((a, b) => (b.rate || 0) - (a.rate || 0) || a.reg.localeCompare(b.reg));
  function matInfo(m) {
    const x = getMaterialsX().find(y => y.code === m.code);
    return { code: m.code, name: (x && x.name) || m.code, unit: (x && x.unit) || '', qty: m.qty, rmms: (state.mat || {})[m.code] || '' };
  }

  /* 21660 ของเดือนที่จบแล้วแต่ยังไม่มีใบ: วันที่ได้ค่าจ้างแต่ไม่อยู่ในใบอื่น (ลา/วันหยุดนักขัตฤกษ์/งานประจำ) → ค่าแรงรวมเท่ากับบัญชีแรงงาน
     สายทาง กม. และเครื่องจักร เอาจากใบ 21660 เดือนก่อนหน้า ; ปริมาณงานให้กรอกเอง */
  function virtualMonthly(mk, orders, empOf) {
    if (!orders.length || orders.some(d => String(d.code) === MONTHLY) || mk >= isoLocal(new Date()).slice(0, 7)) return null;
    const roster = LaborCalc.rosterFrom(getStaffX(), mk);
    const ph = (window.FBL && FBL.rows) ? FBL.rows('public_holidays') : [];
    const att = LaborCalc.attendanceOf(mk, roster, getLeaveHistoryX(), ph);
    const used = {}, people = {}, days = new Set();
    orders.forEach(d => dwStaffNames(d).forEach(n => dwOrderDates(d, n).forEach(x => { used[dwPersonKey(n) + '|' + x] = 1; })));
    roster.forEach(e => (att[e.name] || []).forEach((code, i) => {
      const date = isoDay(mk, i + 1), k = dwPersonKey(e.name);
      if (!LaborCalc.WORKDAY_CODES.has(code) || used[k + '|' + date]) return;
      (people[k] = people[k] || { name: e.name, dates: new Set() }).dates.add(date);
      days.add(i + 1);
    }));
    if (!days.size) return null;
    const prev = dailyWorkOrders.filter(d => String(d.code) === MONTHLY && d.date < mk).sort((a, b) => b.date.localeCompare(a.date))[0];
    const warn = ['ยังไม่มีใบ ' + MONTHLY + ' — รายชื่อและวันมาจากบัญชีแรงงาน' + (prev ? ' · สายทาง กม. เครื่องจักร มาจาก' + monthName(prev.date.slice(0, 7)) : '')];
    const rt = prev ? routeInfo(prev.route, prev.loc) : routeInfo('', '');
    if (rt.warn) warn.push(rt.warn);
    const key = MONTHLY + '|auto', ov = over(mk, key), job = findJob(MONTHLY), vehs = {};
    const work = Array.from({ length: lastDay(mk) }, (_, i) => isoDay(mk, i + 1)).filter(x => !dwIsOffDay(x)).length;
    if (prev) dwVehRows(prev).forEach(v => {
      const base = { label: v.label, fuelType: v.fuelType };
      const loose = ledgerOk(mk) ? ledger.fuel.filter(t => !t.relatedDailyWorkOrderId && t.vehicleId === v.label).reduce((s, t) => s + (+t.qty || 0), 0) : 0;
      addVeh(vehs, base, isoDay(mk, 1), r2(dwVehHoursOf(vehHours(base)) * work), r2(loose), warn);
    });
    if (ov.qty == null) warn.push('ยังไม่มีปริมาณงาน');
    const list = vehList(vehs, ov);
    return finish({
      key, code: MONTHLY, name: job ? job.name : '', rt, dept: false, monthly: true, edit: true, auto: true, days: Array.from(days).sort(byNum),
      km: kmRange(prev ? [prev.kmStart, prev.kmEnd] : [], rt, warn), qty: ov.qty != null ? ov.qty : null, unit: (prev && prev.unit) || (job && job.unit) || '',
      groups: laborGroups(people, empOf, warn), mats: [], vehs: list, cMat: 0,
      cFuel: r2(list.reduce((s, v) => s + v.liters * (latestFuelPriceX(v.fuel) || 0), 0)), warn
    });
  }

  /* ---------- เทียบบัญชี พ.1-02 / พ.1-03 ---------- */
  const ledgerOk = mk => !!(ledger && ledger.mk === mk && !ledger.error);
  async function loadLedger(mk) {
    const from = isoDay(mk, 1), to = isoDay(mk, lastDay(mk));
    try {
      const [fuel, mat] = await Promise.all([FBL.apiQueryRange('fuel_transactions', 'date', from, to), FBL.apiQueryRange('material_transactions', 'date', from, to)]);
      ledger = { mk, fuel: fuel.filter(t => t.kind === 'issue'), mat: mat.filter(t => t.type === 'issue') };
    } catch (e) { console.error('โหลดบัญชีคลังไม่สำเร็จ', e); ledger = { mk, error: true }; }
  }
  function ledgerDiff(list, warn) {
    if (!list.length || !ledgerOk(String(list[0].date).slice(0, 7))) return;
    const sum = (rows, k) => rows.reduce((m, [key, q]) => { if (key && q) m[key] = r2((m[key] || 0) + q); return m; }, k || {});
    const cmp = (d, a, b, form, nameOf, unitOf) => Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).forEach(k => {
      if (Math.abs((a[k] || 0) - (b[k] || 0)) > 0.005) warn.push('วันที่ ' + dayOf(d.date) + ' ' + nameOf(k) + ': ในใบ ' + num(a[k]) + ' / ' + form + ' ' + num(b[k]) + ' ' + unitOf(k));
    });
    list.forEach(d => {
      const mine = t => String(t.relatedDailyWorkOrderId || '') === String(d.__backendId);
      cmp(d, sum(dwVehRows(d).map(v => [v.label, +v.liters || 0])), sum(ledger.fuel.filter(mine).map(t => [t.vehicleId, +t.qty || 0])), 'พ.1-03', k => { const p = dwVehParts({ label: k }, d.date); return p.reg || p.name; }, () => 'ลิตร');
      cmp(d, sum((d.parts || []).map(p => [p.code, +p.qty || 0])), sum(ledger.mat.filter(mine).map(t => [t.materialId, +t.qty || 0])), 'พ.1-02', k => matInfo({ code: k }).name, k => matInfo({ code: k }).unit);
    });
  }

  /* เรื่องของทั้งเดือน */
  function monthNotes(mk, orders, jobs) {
    const out = [], today = isoLocal(new Date());
    if (mk >= today.slice(0, 7)) out.push({ t: 'ยังไม่ครบเดือน' });
    const open = Array.from(new Set(orders.filter(d => !dwIsMonthly(d)).map(d => d.date))).filter(d => !dwDayLocked(d));
    if (open.length) out.push({ t: 'ยังไม่ยืนยันตรวจ ' + open.length + ' วัน' });
    const r = window.LaborCheck ? LaborCheck.compute(mk) : null;
    if (r && !r.empty) {
      const auto = jobs.some(j => j.auto), n = l => l.reduce((s, x) => s + x.days.length, 0);
      const bad = (auto ? 0 : n(r.miss)) + n(r.extra) + n(r.dup) + n(r.leave) + n(r.outside);
      if (bad) out.push({ t: 'ไม่ตรงบัญชีแรงงาน ' + bad + ' คน-วัน', act: 'labor' });
    }
    if (ledger && ledger.mk === mk && ledger.error) out.push({ t: 'โหลดบัญชี พ.1-02/พ.1-03 ไม่สำเร็จ ยังไม่ได้เทียบ' });
    if (ledgerOk(mk)) {
      const loose = l => l.filter(t => !t.relatedDailyWorkOrderId).length;
      if (loose(ledger.fuel)) out.push({ t: 'พ.1-03 เบิกโดยไม่ผูกใบ ' + loose(ledger.fuel) + ' รายการ' });
      if (loose(ledger.mat)) out.push({ t: 'พ.1-02 เบิกโดยไม่ผูกใบ ' + loose(ledger.mat) + ' รายการ' });
    }
    return out;
  }

  /* ---------- ติ๊ก "กรอกแล้ว" ---------- */
  function hash(v) {
    const s = JSON.stringify(v); let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  /* ข้อมูลหัวข้อไหนเปลี่ยนหลังติ๊ก หัวข้อนั้นขึ้นเตือนให้กรอกใหม่ */
  const signatures = j => ({
    1: hash([j.code, j.qty, j.rt.code, j.km, j.days]), 2: hash(j.groups.map(g => [g.rate, g.days, g.who])),
    3: hash(j.mats.map(m => [m.code, m.qty])), 4: hash(j.vehs.map(v => [v.label, v.rate, v.hours, v.liters])), 5: hash([j.cLabor, j.cMat, j.cRent, j.cFuel])
  });
  const tickOf = (j, s) => ((((state.tick || {})[data.mk] || {})[j.key]) || {})[s];
  const isDone = j => STEPS.every(s => tickOf(j, s) === j.sig[s]);
  const isStale = (j, s) => { const t = tickOf(j, s); return !!t && t !== j.sig[s]; };
  const put = (root, path, val) => { let o = root; path.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; }); const k = path[path.length - 1]; if (val == null) delete o[k]; else o[k] = val; };

  const pick = (root, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), root);
  /* เขียนเฉพาะค่าที่แก้ ทีละรายการตามลำดับ ; บันทึกไม่สำเร็จ = คืนค่าเดิมและแจ้ง */
  let chain = Promise.resolve(), pending = 0;
  function queue(path, val) {
    if (!isAdmin()) { alert('บัญชีของคุณไม่มีสิทธิ์บันทึก'); repaint(); return; }
    const before = pick(state, path);
    put(state, path, val); repaint();
    pending++;
    chain = chain.then(() => FBL.statePatch('s2', o => put(o, ['rmms'].concat(path), val))).then(all => {
      pending--;
      if (!pending) { state = (all && all.rmms) || {}; repaint(); }
    }, e => {
      pending--;
      put(state, path, before); repaint();
      alert('บันทึกไม่สำเร็จ: ' + (e && e.message ? e.message : e));
    });
  }
  /* ---------- หน้าจอ ---------- */
  const CSS = `
  #rms-view{position:fixed;inset:0;z-index:45;background:var(--paper-50);overflow-y:auto;font-family:'Sarabun',sans-serif;color:var(--ink-900)}
  #rms-view.hidden{display:none}
  .rms-top{position:sticky;top:0;z-index:2;background:var(--navy-900);color:#fff;padding:10px 20px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .rms-top h2{margin:0;font:600 19px Kanit,sans-serif;color:#fff}.rms-top .sp{flex:1}
  .rms-wrap{max-width:1300px;margin:0 auto;padding:14px 20px 40px;display:grid;grid-template-columns:320px minmax(0,1fr);gap:16px;align-items:start}
  .rms-side{background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;position:sticky;top:74px;max-height:calc(100vh - 90px);overflow-y:auto}
  .rms-side .h{padding:12px 14px;display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-weight:700}
  .rms-notes{border-top:1px solid #ecd39a;background:#fffaf0;color:#7a4e0b;padding:6px 14px;font-size:13.5px}
  .rms-notes div{display:flex;align-items:center;gap:8px;min-height:30px}.rms-notes button{margin-left:auto;min-height:32px;padding:2px 12px;border:1px solid #e3c07a;border-radius:8px;background:#fff;color:inherit;font:600 13px Sarabun,sans-serif;cursor:pointer}
  .rms-it{display:flex;gap:10px;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:#fff;padding:11px 14px;cursor:pointer;color:inherit;font:15px/1.45 Sarabun,sans-serif}
  .rms-it.on{background:#fff4ea;box-shadow:inset 4px 0 var(--orange-600)}
  .rms-it .no{width:26px;height:26px;border-radius:50%;background:var(--paper-100);display:grid;place-items:center;font-weight:700;font-size:13px;flex:none}
  .rms-it.done .no{background:#1d7a46;color:#fff}.rms-it .x{min-width:0}.rms-it b,.rms-it small{display:block}.rms-it small{color:var(--ink-600);font-size:13px}.rms-it small.w{color:#92510b;font-weight:600}
  .rms-it .m{margin-left:auto;font-weight:600;white-space:nowrap}
  .rms-empty{background:#fff;border:1px solid var(--line);border-radius:12px;padding:40px;text-align:center;color:var(--ink-600)}
  .rms-sheet{box-sizing:border-box;background:#fff;color:#182430;font:15px/1.5 Sarabun,sans-serif}
  .rms-sheet *{box-sizing:border-box}
  #rms-view .rms-sheet{border:1px solid var(--line);border-radius:12px;padding:20px 24px}
  .rms-sh{display:flex;gap:14px;align-items:center;border-bottom:3px solid #0a2540;padding-bottom:10px}
  .rms-sh .no{font:700 23px Kanit,sans-serif;background:#0a2540;color:#fff;border-radius:10px;padding:4px 14px;white-space:nowrap}
  .rms-sh h3{margin:0;font:600 19px/1.35 Kanit,sans-serif}.rms-sh p{margin:0;color:#4d5a66}
  .rms-sh .big{margin-left:auto;text-align:right;white-space:nowrap}.rms-sh .big b{font:700 21px/1.2 Kanit,sans-serif;display:block}
  .rms-lab{color:#6d7884;font-size:13px}
  .rms-warn{margin-top:10px;border:1px solid #e3c07a;background:#fffaf0;color:#7a4e0b;border-radius:8px;padding:7px 12px;font-size:14px}.rms-warn div::before{content:"⚠ "}
  .rms-dept{margin-top:10px;border:1px solid #b9d3c3;background:#f0f8f3;color:#1d5a38;border-radius:8px;padding:7px 12px;font-size:14px;font-weight:600}
  .rms-sec{margin-top:15px;break-inside:avoid}.rms-sec.long{break-inside:auto}
  .rms-sec>h4{margin:0 0 7px;font:600 15.5px Kanit,sans-serif;color:#0a2540;display:flex;align-items:center;gap:9px;break-after:avoid}
  .rms-sec>h4 i{font-style:normal;background:#e0620f;color:#fff;border-radius:50%;width:25px;height:25px;display:grid;place-items:center;font-size:14px;flex:none}
  .rms-sec>h4 label{margin-left:auto;min-height:32px;font:400 14px Sarabun,sans-serif;display:flex;gap:7px;align-items:center;cursor:pointer}
  .rms-sec>h4 label.st{color:#92510b;font-weight:700}
  .rms-sheet input[type=checkbox]{width:20px;height:20px;margin:0;accent-color:#1d7a46}
  .rms-head{display:grid;grid-template-columns:minmax(0,1fr) 245px;gap:14px}
  .rms-f{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-content:start}
  .rms-f>div{border:1px solid #dfe2dd;border-radius:8px;padding:5px 11px;min-width:0}.rms-f .w{grid-column:1/-1}.rms-f span{display:block;font-size:12.5px;color:#6d7884}.rms-f b{font-size:16.5px}
  .rms-cal{border:1px solid #dfe2dd;border-radius:8px;padding:8px;font-size:13px}
  .rms-cal .g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}.rms-cal .g span{padding:2px 0;color:#7b8692}.rms-cal .g b{background:#0a2540;color:#fff;border-radius:6px;padding:2px 0}
  .rms-t{width:100%;border-collapse:collapse;font-size:14.5px}
  .rms-t th{background:#eceee9;text-align:left;font-weight:600;font-size:13px;color:#4d5a66}
  .rms-t th,.rms-t td{border:1px solid #dfe2dd !important;padding:6px 9px;vertical-align:top}
  .rms-t .n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.rms-t .v{font-weight:700;font-size:16px}.rms-t .tot{font-weight:700;background:#fff4ea;font-size:17px}
  .rms-grp{border:1px solid #dfe2dd;border-radius:8px;margin-bottom:8px;break-inside:avoid;overflow:hidden}
  .rms-grp .a{display:flex;gap:10px;background:#f5f6f4;padding:6px 12px;border-bottom:1px solid #dfe2dd}.rms-grp .a .m{margin-left:auto;font-weight:700}
  .rms-grp ul{margin:0;padding:7px 12px 3px;list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px 14px}
  .rms-grp .d{padding:3px 12px 8px;display:flex;gap:5px;flex-wrap:wrap;align-items:center}.rms-chip{background:#e7eef6;color:#0a2540;border-radius:6px;padding:1px 8px;font-weight:700}
  .rms-edit{min-height:36px;padding:3px 10px;border:1px dashed #e0620f;border-radius:8px;background:#fff7ee;color:#a6470a;font:700 15px Sarabun,sans-serif;cursor:pointer;white-space:nowrap}
  .rms-box{display:none}
  .rms-scroll{overflow-x:auto}
  @media(max-width:1000px){.rms-wrap{grid-template-columns:minmax(0,1fr)}.rms-side{position:static;max-height:none}}
  @media print{
    #rms-print .rms-sheet{font-size:13.5px;padding:10mm 13mm;break-after:page;-webkit-box-decoration-break:clone;box-decoration-break:clone;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    #rms-print .rms-sheet:last-child{break-after:auto}
    #rms-print .rms-sec{margin-top:11px}#rms-print .rms-t th,#rms-print .rms-t td{padding:4px 8px}#rms-print .rms-f{gap:6px}#rms-print .rms-f>div{padding:2px 10px}
    #rms-print .rms-sec>h4 label{min-height:0}
    #rms-print .rms-box{display:inline-block;width:15px;height:15px;border:1.5px solid #4d5a66;border-radius:3px;vertical-align:-2px}
    #rms-print .rms-scroll{overflow:visible}
  }`;

  function ensureDom() {
    let v = document.getElementById('rms-view');
    if (v) return v;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    v = document.createElement('div');
    v.id = 'rms-view'; v.className = 'hidden no-print';
    v.innerHTML = `<div class="rms-top"><h2>ใบกรอก RMMS2</h2><span id="rms-month"></span><span class="sp"></span>
      <button type="button" class="btn btn-ghost" data-act="print-one">พิมพ์งานนี้</button><button type="button" class="btn btn-primary" data-act="print-all">พิมพ์ทั้งเดือน</button><button type="button" class="btn btn-ghost" data-act="close">ปิด</button></div><div class="rms-wrap" id="rms-body"></div>`;
    document.body.appendChild(v);
    const p = document.createElement('div');
    p.id = 'rms-print'; p.className = 'print-only';
    document.body.appendChild(p);
    v.addEventListener('click', onClick);
    v.addEventListener('change', e => {
      const s = e.target.dataset && e.target.dataset.step, j = curJob();
      if (s && j) queue(['tick', data.mk, j.key, s], e.target.checked ? j.sig[s] : null);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen && !document.querySelector('.modal-overlay:not(.hidden)')) close(); }, true);   /* ทำก่อนตัวปิดหน้าต่างของหน้าหลัก — มีหน้าต่างซ้อนอยู่ให้ปิดหน้าต่างนั้นก่อน */
    window.addEventListener('afterprint', () => setTimeout(clearPrint, 500));
    return v;
  }
  const curJob = () => data && (data.jobs.find(j => j.key === cur) || data.jobs[0]) || null;

  function calHtml(mk, days) {
    const [y, m] = mk.split('-').map(Number), on = new Set(days);
    let h = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(x => `<span>${x}</span>`).join('') + '<span></span>'.repeat(new Date(y, m - 1, 1).getDay());
    for (let d = 1; d <= lastDay(mk); d++) h += on.has(d) ? `<b>${d}</b>` : `<span>${d}</span>`;
    return `<div class="g">${h}</div>`;
  }

  /* paper = ฉบับพิมพ์: ช่องติ๊กว่างให้เขียนด้วยปากกา ไม่มีปุ่ม */
  function sheetHtml(j, paper) {
    const mk = data.mk, [y, m] = mk.split('-').map(Number), canEdit = !paper && isAdmin();
    const blank = '<span>..............</span>';
    const tick = s => paper ? '<label><i class="rms-box" style="background:#fff;border-radius:3px"></i> กรอกแล้ว</label>'
      : `<label class="${isStale(j, s) ? 'st' : ''}"><input type="checkbox" data-step="${s}"${tickOf(j, s) === j.sig[s] ? ' checked' : ''}${isAdmin() ? '' : ' disabled'}> ${isStale(j, s) ? 'ข้อมูลเปลี่ยนหลังกรอก' : 'กรอกแล้ว'}</label>`;
    const editable = (act, id, text) => `<button type="button" class="rms-edit" data-act="${act}" data-id="${esc(id)}">${text}</button>`;
    const qty = (j.qty != null ? num(j.qty) : (paper ? '..............' : '')) + ' ' + esc(j.unit);
    const qtyHtml = canEdit && j.edit ? editable('qty', '', (j.qty != null ? num(j.qty) + ' ' + esc(j.unit) : 'ใส่ปริมาณงาน')) : `<b>${qty}</b>`;
    const rt = [j.rt.code, j.rt.name].filter(Boolean).join(' ');
    const f = (k, v, w) => `<div${w ? ' class="w"' : ''}><span>${k}</span><b>${v || '–'}</b></div>`;
    return `<section class="rms-sheet">
      <div class="rms-sh"><span class="no">${j.no}/${data.jobs.length}</span><div><h3>${esc(j.code)} ${esc(j.name)}</h3><p>${esc(rt)} · ${monthName(mk)}</p></div><div class="big"><span class="rms-lab">รวมทั้งหมด</span><b>${money(j.total)}</b></div></div>
      ${j.dept ? '<div class="rms-dept">นำเข้าจาก RMMS — มีใน RMMS2 แล้ว</div>' : ''}
      ${j.warn.length ? `<div class="rms-warn">${j.warn.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
      <div class="rms-sec"><h4><i>1</i>สร้างรายงาน${tick(1)}</h4><div class="rms-head"><div class="rms-f">
        ${f('ปีงบประมาณ', fyOfDate(mk + '-01'))}${f('เดือน', TH_MONTHS_LONG[m - 1])}${f('รหัสงาน', esc(j.code))}<div><span>ปริมาณงาน</span>${qtyHtml}</div>
        ${f('สายทาง', esc(rt), true)}${f('กม.เริ่มต้น', j.km.a)}${f('กม.สิ้นสุด', j.km.b)}</div>
        <div class="rms-cal"><div class="rms-lab">วันที่ปฏิบัติงาน · ${j.days.length} วัน</div>${calHtml(mk, j.days)}</div></div></div>
      <div class="rms-sec long"><h4><i>2</i>ค่าแรงงาน · ${j.groups.length} กลุ่ม${tick(2)}</h4>${j.groups.map((g, k) => `<div class="rms-grp"><div class="a"><b>กลุ่ม ${k + 1}</b><span>${g.who.length} คน · รายวัน · อัตรา ${money(g.rate)}</span><span class="m">${money(g.sum)}</span></div>
        <ul>${g.who.map(w => `<li>${esc(w)}</li>`).join('')}</ul><div class="d"><span class="rms-lab">วันที่ทำงาน · ${g.days.length} วัน</span>${g.days.map(d => `<span class="rms-chip">${d}</span>`).join('')}</div></div>`).join('') || '<div class="rms-lab">ไม่มี</div>'}</div>
      <div class="rms-sec"><h4><i>3</i>ค่าวัสดุ · ${j.mats.length} รายการ${tick(3)}</h4>${j.mats.length ? `<div class="rms-scroll"><table class="rms-t"><tr><th style="width:110px">รหัส RMMS2</th><th>รายการวัสดุ</th><th class="n" style="width:90px">จำนวน</th><th style="width:80px">หน่วย</th><th style="width:100px">การจัดสรร</th></tr>
        ${j.mats.map(x => `<tr><td class="v">${canEdit ? editable('mat', x.code, x.rmms ? esc(x.rmms) : 'ใส่รหัส') : (x.rmms ? esc(x.rmms) : blank)}</td><td>${esc(x.name)}</td><td class="n v">${num(x.qty)}</td><td>${esc(x.unit)}</td><td>อัตโนมัติ</td></tr>`).join('')}</table></div>` : '<div class="rms-lab">ไม่มี</div>'}</div>
      <div class="rms-sec"><h4><i>4</i>ค่าเช่าเครื่องจักรและน้ำมัน · ${j.vehs.length} รายการ${tick(4)}</h4>${j.vehs.length ? `<div class="rms-scroll"><table class="rms-t"><tr><th>เครื่องจักร</th><th class="n">เครื่อง</th><th class="n">ชั่วโมง</th><th class="n">อัตราค่าเช่า</th><th>น้ำมัน</th><th class="n">ลิตร</th><th>การจัดสรร</th></tr>
        ${j.vehs.map(v => `<tr><td><b>${esc(v.reg || v.name)}</b>${v.reg ? '<br>' + esc(v.name) : ''}</td><td class="n v">1</td><td class="n v">${canEdit && j.edit ? editable('hours', v.label, num(v.hours)) : num(v.hours)}</td><td class="n v">${v.rate == null ? '–' : money(v.rate)}</td><td>${v.liters ? esc(v.fuel || '–') : '–'}</td><td class="n v">${num(v.liters)}</td><td>${v.liters ? 'อัตโนมัติ' : '–'}</td></tr>`).join('')}</table></div>` : '<div class="rms-lab">ไม่มี</div>'}</div>
      <div class="rms-sec"><h4><i>5</i>ตรวจยอดกับ RMMS2${paper ? ` <span class="rms-lab">งาน ${j.no}/${data.jobs.length} · ${esc(j.code)}</span>` : ''}${tick(5)}</h4><div class="rms-scroll"><table class="rms-t"><tr>${['ค่าจ้างชั่วคราว', 'ค่าวัสดุ', 'ค่าเช่าเครื่องจักร', 'ค่าน้ำมันเชื้อเพลิง', 'รวมทั้งหมด'].map(x => `<th class="n">${x}</th>`).join('')}</tr>
        <tr>${[j.cLabor, j.cMat, j.cRent, j.cFuel, j.total].map((x, k) => `<td class="n${k === 4 ? ' tot' : ''}">${money(x)} <i class="rms-box"></i></td>`).join('')}</tr></table></div></div></section>`;
  }

  function repaint() {
    if (!isOpen) return;
    const mk = String(dwSel).slice(0, 7), body = document.getElementById('rms-body');
    document.getElementById('rms-month').textContent = monthName(mk);
    data = null;
    const ready = !loading && dwDataReady && __dwFyLoaded[fyOfDate(mk + '-01')];
    if (ready) data = build(mk);
    const has = !!(data && data.jobs.length);
    document.querySelectorAll('#rms-view [data-act^="print"]').forEach(b => { b.disabled = !has; });
    if (!has) { body.innerHTML = `<div class="rms-empty" style="grid-column:1/-1">${loading ? 'กำลังโหลด…' : ready ? 'เดือนนี้ไม่มีใบสั่งการ' : 'โหลดใบสั่งการของเดือนนี้ไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่'}</div>`; return; }
    const j = curJob(); cur = j.key;
    const side = body.querySelector('.rms-side'), top = side ? side.scrollTop : 0;
    body.innerHTML = `<div class="rms-side"><div class="h"><span>งานในเดือน</span><span>กรอกแล้ว ${data.jobs.filter(isDone).length}/${data.jobs.length}</span></div>
      ${data.notes.length ? `<div class="rms-notes">${data.notes.map(n => `<div><span>⚠ ${esc(n.t)}</span>${n.act ? `<button type="button" data-act="${n.act}">ดูรายการ</button>` : ''}</div>`).join('')}</div>` : ''}
      ${data.jobs.map(x => `<button type="button" class="rms-it${x === j ? ' on' : ''}${isDone(x) ? ' done' : ''}" data-job="${esc(x.key)}"><span class="no">${isDone(x) ? '✓' : x.no}</span><span class="x"><b>${esc(x.code)} ${esc(x.name.split(' (')[0])}</b><small>${esc(x.rt.code || x.rt.name)} · ${x.days.length} วัน</small>${STEPS.some(s => isStale(x, s)) ? '<small class="w">ข้อมูลเปลี่ยนหลังกรอก</small>' : ''}${x.warn.length ? `<small class="w">⚠ ต้องตรวจ ${x.warn.length} เรื่อง</small>` : ''}</span><span class="m">${money(x.total)}</span></button>`).join('')}
      <div class="h" style="border-top:1px solid var(--line)"><span>รวมทั้งเดือน</span><span>${money(data.total)}</span></div></div><div>${sheetHtml(j)}</div>`;
    body.querySelector('.rms-side').scrollTop = top;
  }

  function askNumber(title, now) {
    const raw = prompt(title, now == null ? '' : String(now));
    if (raw == null) return undefined;
    const t = raw.replace(/,/g, '').trim();
    if (t === '') return null;   /* ล้างค่า = กลับไปใช้ค่าที่ระบบคิด */
    const v = Number(t);
    if (!isFinite(v) || v < 0) { alert('กรอกเป็นตัวเลขตั้งแต่ 0'); return undefined; }
    return r2(v);
  }
  function onClick(e) {
    const it = e.target.closest('[data-job]');
    if (it) { cur = it.dataset.job; repaint(); document.getElementById('rms-view').scrollTop = 0; return; }
    const b = e.target.closest('[data-act]'), j = curJob();
    if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'close') return close();
    if (act === 'labor') { LaborCheck.render(); return LaborCheck.open(); }
    if (!j) return;
    if (act === 'print-one') return print([j]);
    if (act === 'print-all') return print(data.jobs);
    if (act === 'qty') { const v = askNumber('ปริมาณงาน (' + j.unit + ')', j.qty); if (v !== undefined) queue(['over', data.mk, j.key, 'qty'], v); return; }
    if (act === 'hours') { const v = askNumber('ชั่วโมงรวมทั้งเดือน', (j.vehs.find(x => x.label === id) || {}).hours); if (v !== undefined) queue(['over', data.mk, j.key, 'hours', id], v); return; }
    if (act === 'mat') {
      const m = j.mats.find(x => x.code === id), raw = prompt('รหัสวัสดุใน RMMS2\n' + m.name, m.rmms || guessCode(m.name));
      if (raw == null) return;
      const t = raw.trim();
      if (t && !/^\d{3,8}$/.test(t)) { alert('รหัสวัสดุ RMMS2 เป็นตัวเลขเท่านั้น'); return; }
      queue(['mat', id], t || null);
    }
  }

  /* ---------- พิมพ์ ---------- */
  function print(jobs) {
    const p = document.getElementById('rms-print');
    p.innerHTML = jobs.map(j => sheetHtml(j, true)).join('');
    p.classList.add('show-print');
    window.print();
  }
  function clearPrint() { const p = document.getElementById('rms-print'); if (p) { p.classList.remove('show-print'); p.innerHTML = ''; } }

  /* ---------- เปิด / ปิด ---------- */
  async function open() {
    if (dwWaitAll()) return;
    ensureDom();
    const mk = String(dwSel).slice(0, 7);
    isOpen = true; loading = true;
    document.getElementById('rms-view').classList.remove('hidden');
    document.documentElement.style.overflow = 'hidden';
    repaint();
    try {
      await dwEnsureLoaded(dwSel);
      const [st] = await Promise.all([FBL.stateGet('s2'), loadLedger(mk)]);
      state = (st && st.rmms) || {};
    } catch (e) { console.error('เปิดใบกรอก RMMS2 ไม่สำเร็จ', e); }
    loading = false;
    repaint();
  }
  function close() {
    isOpen = false; clearPrint();
    document.getElementById('rms-view').classList.add('hidden');
    document.documentElement.style.overflow = '';
  }

  window.RmmsSheet = { open, close, refresh: repaint, build };
})();
