/* ===== ตรวจใบสั่งการ (ข้อมูลจาก RMMS) กับบัญชีแรงงาน — กล่องเหนือทะเบียนรายวันของระบบงานสถิติ (8 ธ.ค. 2569)
   อ่านข้อมูลอย่างเดียว ไม่บันทึกอะไร ; กฎวันได้ค่าจ้าง/อัตราค่าจ้างใช้ LaborCalc (labor-calc.js) ชุดเดียวกับบัญชีแรงงาน
   ใช้ตัวแปร/ฟังก์ชันของหน้า: dailyWorkOrders, dwSel, dwDataReady, __dwFyLoaded, fyOfDate, getStaffX, getLeaveHistoryX,
   dwPersonKey, dwStaffNames, dwOrderDates (dw-monthly.js), dwOpenDay, findJob, isoLocal, esc, fmtNum, TH_MONTHS_ABBR, TH_MONTHS_LONG */
(function () {
  'use strict';

  const LEAVE_NAME = { 'ป': 'ลาป่วย', 'ก': 'ลากิจ', 'พ': 'พักผ่อน', 'ค': 'ลาคลอด', 'ร': 'ไปราชการ' };
  const UNPAID_NAME = { '-': 'วันหยุด/นอกช่วงจ้าง', 'ข': 'ขาดงาน', 'ปx': 'ลาป่วยเกินสิทธิ์' };
  const money = v => fmtNum(v, 2);
  let last = null;   /* ผลตรวจล่าสุด ใช้ตอนเปิดหน้าต่าง/คัดลอก */
  let view = 'date';   /* มุมมองรายการ: 'date' ตามวันที่ · 'person' ตามคน */
  const DOW = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

  function compute(mk) {
    const orders = dailyWorkOrders.filter(d => String(d.date).slice(0, 7) === mk);
    /* เดือนที่ยังไม่มีใบ: แสดงยอดบัญชีแรงงานรอไว้ (ตั้งแต่ ต.ค. 69 ถึงเดือนปัจจุบัน) */
    if (!orders.length && (mk < '2026-10' || mk > isoLocal(new Date()).slice(0, 7))) return null;
    const staff = getStaffX();
    const roster = LaborCalc.rosterFrom(staff, mk);
    if (!roster.length) return null;
    const ph = (window.FBL && FBL.rows) ? FBL.rows('public_holidays') : [];
    const att = LaborCalc.attendanceOf(mk, roster, getLeaveHistoryX(), ph);
    const holidays = new Set(LaborCalc.holidaysOf(mk, ph).map(h => h.day));
    const today = isoLocal(new Date());
    const iso = day => mk + '-' + String(day).padStart(2, '0');
    const nDays = LaborCalc.daysInCycle(mk);
    const upto = iso(nDays) <= today ? iso(nDays) : today;   /* เดือนที่ยังไม่จบ ตรวจถึงวันนี้ */

    const byPerson = {};   /* คน → วันที่ → ใบ */
    const names = {};
    orders.forEach(d => dwStaffNames(d).forEach(n => {
      const k = dwPersonKey(n);
      names[k] = names[k] || n;
      const m = byPerson[k] = byPerson[k] || {};
      dwOrderDates(d, n).forEach(date => (m[date] = m[date] || []).push(d));   /* ใบรายเดือน = หลายวัน */
    }));

    const r = { mk, upto, empty: !orders.length, acct: 0, labor: 0, miss: [], holiday: [], extra: [], dup: [], leave: [], outside: [], money: [],
      manual: orders.filter(d => !/\[กรม:/.test(d.note || '')).length };
    const inRoster = new Set();
    roster.forEach(e => {
      const k = dwPersonKey(e.name), codes = att[e.name] || [], mine = byPerson[k] || {};
      inRoster.add(k);
      const row = () => ({ name: e.name, days: [], amt: 0 });
      const miss = row(), holiday = row(), extra = row(), dup = row(), leave = row();
      for (let day = 1; day <= nDays; day++) {
        const date = iso(day);
        if (date > upto) break;
        const code = codes[day - 1], paid = LaborCalc.WORKDAY_CODES.has(code), list = mine[date] || [], rate = LaborCalc.rateOn(e, date);
        if (paid) r.acct += rate;
        if (paid && !list.length) {
          const t = (holidays.has(day) && code === '1') ? holiday : miss;
          t.days.push({ date, tip: LEAVE_NAME[code] || '', amt: rate });
          t.amt += rate;
        }
        if (!paid && list.length) extra.days.push({ date, tip: UNPAID_NAME[code] || '' });
        if (list.length > 1) dup.days.push({ date, tip: list.map(d => d.code).join('+') });
        if (LEAVE_NAME[code] && list.some(d => String(d.code) !== '21660')) leave.days.push({ date, tip: LEAVE_NAME[code] });
      }
      [[r.miss, miss], [r.holiday, holiday], [r.extra, extra], [r.dup, dup], [r.leave, leave]].forEach(([to, x]) => { if (x.days.length) to.push(x); });
    });
    Object.keys(byPerson).forEach(k => {
      if (!inRoster.has(k)) r.outside.push({ name: names[k], days: Object.keys(byPerson[k]).sort().map(date => ({ date, tip: '' })), amt: 0 });
    });

    /* ค่าแรงของแต่ละใบ เทียบผลรวมอัตราของคนในใบ — กรมคิดเป็นรายชั่วโมง จึงยอมเศษสตางค์ */
    const empOf = {};
    LaborCalc.normalizeStaff(staff).forEach(s => { empOf[dwPersonKey(s.name)] = s; });
    orders.forEach(d => {
      r.labor += +d.labor || 0;
      const list = dwStaffNames(d);
      if (list.some(n => !empOf[dwPersonKey(n)])) return;
      let expect = 0, dupAmt = 0, manDays = 0;
      list.forEach(n => {
        const k = dwPersonKey(n);
        dwOrderDates(d, n).forEach(date => {
          const rate = LaborCalc.rateOn(empOf[k], date);
          expect += rate; manDays++;
          if ((byPerson[k][date] || []).length > 1) dupAmt += rate;
        });
      });
      const tol = Math.max(1, manDays * 0.1), got = +d.labor || 0;
      /* ใบที่คีย์ในระบบไม่นับค่าแรงคนซ้ำ — รายการซ้ำแจ้งแยกอยู่แล้ว */
      if (Math.abs(got - expect) > tol && Math.abs(got - (expect - dupAmt)) > tol) r.money.push({ date: d.date, code: d.code, n: list.length, got, expect });
    });
    r.money.sort((a, b) => a.date.localeCompare(b.date));
    return r;
  }

  const GROUPS = [
    ['miss', 'ได้ค่าจ้างแต่ไม่อยู่ในใบ'],
    ['extra', 'อยู่ในใบแต่ไม่ได้ค่าจ้าง'],
    ['dup', 'ซ้ำหลายใบในวันเดียว'],
    ['leave', 'ลาแต่ลงงานอื่น'],
    ['outside', 'ไม่อยู่ในบัญชีแรงงาน']
  ];
  const countDays = list => list.reduce((s, x) => s + x.days.length, 0);
  const monthName = mk => { const [y, m] = mk.split('-').map(Number); return TH_MONTHS_LONG[m - 1] + ' ' + (y + 543); };
  const dayShort = date => +date.slice(8, 10) + ' ' + TH_MONTHS_ABBR[+date.slice(5, 7) - 1];

  function ensureDom() {
    let box = document.getElementById('dw-labor-check');
    if (box) return box;
    const body = document.getElementById('dw-reg-body');
    if (!body) return null;
    const style = document.createElement('style');
    style.textContent = `
      #dw-labor-check{display:flex;flex-wrap:wrap;gap:8px 26px;align-items:center;padding:11px 16px;margin-bottom:10px;border:1px solid var(--line);border-radius:10px;background:#fff}
      #dw-labor-check.bad{background:#fffaf0;border-color:#ecd3a4}
      #dw-labor-check.hidden{display:none}
      #dw-labor-check .t{font-family:'Kanit',sans-serif;font-weight:600;color:var(--navy-900)}
      #dw-labor-check .k{display:block;font-size:12px;color:var(--ink-400)}
      #dw-labor-check .v{font-weight:700;font-size:16px;color:var(--navy-900)}
      #dw-labor-check .tags{display:flex;flex-wrap:wrap;gap:6px}
      #dw-labor-check .btn{margin-left:auto}
      .lck-h{font-family:'Kanit',sans-serif;font-weight:600;color:var(--navy-900);margin:14px 0 6px}
      .lck-h:first-child{margin-top:0}
      .lck-t{width:100%;border-collapse:collapse;font-size:13.5px}
      .lck-t td,.lck-t th{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
      .lck-t .n{text-align:right;white-space:nowrap}
      .lck-day{border:1px solid #e3b676;background:#fff8ee;color:#92510b;border-radius:6px;padding:2px 8px;margin:0 4px 4px 0;font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap}
      .lck-day.h{border-color:var(--line);background:var(--paper-50);color:var(--ink-400)}
      .lck-sw{display:inline-flex;gap:3px;padding:3px;margin-bottom:12px;border-radius:10px;background:var(--paper-100)}
      .lck-sw button{border:0;background:none;border-radius:8px;padding:6px 18px;font:inherit;font-size:13.5px;color:var(--ink-600);cursor:pointer}
      .lck-sw button.on{background:#fff;color:var(--navy-900);font-weight:700;box-shadow:0 1px 3px rgba(10,37,64,.16)}
      .lck-date{display:flex;gap:6px 14px;align-items:flex-start;padding:10px 8px;border-bottom:1px solid var(--line)}
      .lck-date:nth-of-type(even){background:var(--paper-50)}
      .lck-side{flex:0 0 118px}
      .lck-side .lck-day{margin:0;padding:4px 10px;font-size:14px;font-weight:700}
      .lck-side small{display:block;margin-top:3px;font-size:12px;color:var(--ink-600);line-height:1.5}
      .lck-names{flex:1;min-width:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:2px 16px;margin:0;padding:3px 0 0;list-style:none;font-size:14px}
      .lck-names em{font-style:normal;font-size:12px;color:#92510b}
      @media(max-width:600px){.lck-date{flex-direction:column}.lck-side{flex:none}.lck-side small{display:inline;margin-left:8px}.lck-names{flex:none;width:100%}}`;
    document.head.appendChild(style);
    box = document.createElement('div');
    box.id = 'dw-labor-check';
    box.className = 'no-print hidden';
    body.parentNode.insertBefore(box, body);
    const ov = document.createElement('div');
    ov.className = 'modal-overlay hidden no-print';
    ov.id = 'lck-overlay';
    ov.innerHTML = `<div class="modal-box modal-l">
      <div class="modal-head"><h3 id="lck-title"></h3><button type="button" class="modal-close" onclick="LaborCheck.close()" aria-label="ปิด">✕</button></div>
      <div class="modal-body" id="lck-body"></div>
      <div class="modal-foot"><button type="button" class="btn btn-ghost" onclick="LaborCheck.close()">ปิด</button><button type="button" class="btn btn-primary" id="lck-copy" onclick="LaborCheck.copy()">คัดลอกรายการ</button></div>
    </div>`;
    document.body.appendChild(ov);
    return box;
  }

  const problems = r => GROUPS.reduce((s, [k]) => s + countDays(r[k]), 0) + r.money.length;

  function render() {
    const box = ensureDom();
    if (!box) return;
    const mk = String(dwSel).slice(0, 7);
    last = (dwDataReady && __dwFyLoaded[fyOfDate(mk + '-01')] && window.LaborCalc) ? compute(mk) : null;
    box.classList.toggle('hidden', !last);
    if (!last) return;
    const r = last, diff = r.labor - r.acct, n = problems(r);
    const acctLabel = 'บัญชีแรงงาน' + (r.upto.slice(8) < String(LaborCalc.daysInCycle(r.mk)) ? ' ถึง ' + dayShort(r.upto) : '');
    if (r.empty) {   /* ยังไม่มีใบ ไม่ต้องแจกแจงว่าใครขาด */
      box.classList.remove('bad');
      box.innerHTML = `<span class="t">ตรวจกับบัญชีแรงงาน</span>
      <span><span class="k">${acctLabel}</span><span class="v">${money(r.acct)}</span></span>
      <span class="tags"><span class="pill pill-neutral">ยังไม่มีใบสั่งการ</span></span>`;
      return;
    }
    const tags = GROUPS.map(([k, t]) => countDays(r[k]) ? `<span class="pill pill-warn">${t} ${countDays(r[k])} คน-วัน</span>` : '')
      .concat(r.money.length ? `<span class="pill pill-warn">ค่าแรงไม่ตรงอัตรา ${r.money.length} ใบ</span>` : '')
      .concat(countDays(r.holiday) ? `<span class="pill pill-neutral">วันหยุดไม่มีใบ ${countDays(r.holiday)} คน-วัน</span>` : '')
      .filter(Boolean).join('');
    box.classList.toggle('bad', n > 0);
    box.innerHTML = `<span class="t">ตรวจกับบัญชีแรงงาน</span>
      <span><span class="k">${acctLabel}</span><span class="v">${money(r.acct)}</span></span>
      <span><span class="k">ค่าแรงในใบสั่งการ</span><span class="v">${money(r.labor)}</span></span>
      <span><span class="k">ต่างกัน</span><span class="v">${diff > 0.005 ? '+' : ''}${money(diff)}</span></span>
      <span class="tags">${n ? tags : '<span class="pill pill-ok">รายชื่อตรงกัน</span>' + tags}</span>
      ${n || countDays(r.holiday) ? '<button type="button" class="btn btn-ghost btn-sm" onclick="LaborCheck.open()">ดูรายการ</button>' : ''}`;
  }

  function peopleTable(list, mute) {
    return `<table class="lck-t"><tbody>${list.map(x => `<tr><td style="width:210px">${esc(x.name)}</td><td>${x.days.map(d =>
      `<button type="button" class="lck-day${mute ? ' h' : ''}" onclick="LaborCheck.day('${d.date}')">${dayShort(d.date)}${d.tip ? ' · ' + esc(d.tip) : ''}</button>`).join('')}</td>
      <td class="n">${x.amt ? money(x.amt) : x.days.length + ' วัน'}</td></tr>`).join('')}</tbody></table>`;
  }

  /* กลับรายการรายคนเป็นรายวัน เรียงตามวันที่ */
  function byDate(list) {
    const m = {};
    list.forEach(x => x.days.forEach(d => {
      const o = m[d.date] = m[d.date] || { date: d.date, people: [], amt: 0 };
      o.people.push({ name: x.name, tip: d.tip });
      o.amt += d.amt || 0;
    }));
    return Object.keys(m).sort().map(k => m[k]);
  }
  const dayLong = date => DOW[new Date(date + 'T00:00:00').getDay()] + ' ' + dayShort(date);

  function dateList(list, mute) {
    return `<div>${byDate(list).map(o => `<div class="lck-date">
      <div class="lck-side"><button type="button" class="lck-day${mute ? ' h' : ''}" onclick="LaborCheck.day('${o.date}')">${dayLong(o.date)}</button>
        <small>${o.people.length} คน${o.amt ? ' · ' + money(o.amt) : ''}</small></div>
      <ul class="lck-names">${o.people.map(p => `<li>${esc(p.name)}${p.tip ? ' <em>(' + esc(p.tip) + ')</em>' : ''}</li>`).join('')}</ul>
    </div>`).join('')}</div>`;
  }

  const listOf = (list, mute) => view === 'date' ? dateList(list, mute) : peopleTable(list, mute);

  function paint() {
    const r = last;
    let h = '';
    if (GROUPS.some(([k]) => r[k].length) || r.holiday.length) h += `<div class="lck-sw">${[['date', 'ตามวันที่'], ['person', 'ตามคน']].map(([v, t]) =>
      `<button type="button" class="${view === v ? 'on' : ''}" aria-pressed="${view === v}" onclick="LaborCheck.setView('${v}')">${t}</button>`).join('')}</div>`;
    h += GROUPS.filter(([k]) => r[k].length).map(([k, t]) => `<div class="lck-h">${t} · ${countDays(r[k])} คน-วัน</div>${listOf(r[k])}`).join('');
    if (r.money.length) h += `<div class="lck-h">ค่าแรงไม่ตรงอัตรา · ${r.money.length} ใบ</div><table class="lck-t"><thead><tr><th>วันที่</th><th>รหัสงาน</th><th class="n">คน</th><th class="n">ในใบ</th><th class="n">ตามอัตรา</th></tr></thead><tbody>${r.money.map(x =>
      `<tr><td><button type="button" class="lck-day" onclick="LaborCheck.day('${x.date}')">${dayShort(x.date)}</button></td><td>${esc(x.code)}</td><td class="n">${x.n}</td><td class="n">${money(x.got)}</td><td class="n">${money(x.expect)}</td></tr>`).join('')}</tbody></table>`;
    if (r.holiday.length) h += `<div class="lck-h">วันหยุดไม่มีใบ · ${countDays(r.holiday)} คน-วัน</div>${listOf(r.holiday, true)}`;
    if (r.manual) h += `<div class="lck-h">ใบที่คีย์เองในระบบ · ${r.manual} ใบ</div>`;
    document.getElementById('lck-body').innerHTML = h;
  }

  function setView(v) { view = v; if (last) paint(); }

  function open() {
    if (!last) return;
    const r = last;
    document.getElementById('lck-title').textContent = 'ตรวจกับบัญชีแรงงาน — ' + monthName(r.mk);
    paint();
    document.getElementById('lck-copy').classList.toggle('hidden', !problems(r));
    document.getElementById('lck-overlay').classList.remove('hidden');
  }

  function close() { document.getElementById('lck-overlay').classList.add('hidden'); }

  function day(date) { close(); dwOpenDay(date); }

  function text(r) {
    const lines = ['ตรวจ RMMS กับบัญชีแรงงาน ' + monthName(r.mk)];
    GROUPS.forEach(([k, t]) => {
      if (!r[k].length) return;
      lines.push('', t + ' ' + countDays(r[k]) + ' คน-วัน');
      const tip = t => t ? ' (' + t + ')' : '';
      if (view === 'date') byDate(r[k]).forEach(o => {
        lines.push(dayLong(o.date) + ' — ' + o.people.length + ' คน');
        o.people.forEach(p => lines.push('- ' + p.name + tip(p.tip)));
      });
      else r[k].forEach(x => lines.push('- ' + x.name + ' : ' + x.days.map(d => dayShort(d.date) + tip(d.tip)).join(', ')));
    });
    if (r.money.length) {
      lines.push('', 'ค่าแรงไม่ตรงอัตรา ' + r.money.length + ' ใบ');
      r.money.forEach(x => lines.push('- ' + dayShort(x.date) + ' รหัส ' + x.code + ' : ในใบ ' + money(x.got) + ' / ตามอัตรา ' + money(x.expect)));
    }
    return lines.join('\n');
  }

  async function copy() {
    if (!last) return;
    const t = text(last), btn = document.getElementById('lck-copy');
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; }
    catch (e) {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    if (!ok) { alert('คัดลอกไม่สำเร็จ'); return; }
    btn.textContent = 'คัดลอกแล้ว';
    setTimeout(() => { btn.textContent = 'คัดลอกรายการ'; }, 1500);
  }

  window.LaborCheck = { render, open, close, day, copy, compute, text, setView };
})();
