/* ============================================================
   time-input.js — ช่องลงเวลามาตรฐาน (ไฟล์เดียวกันใช้ร่วมทุกระบบที่มีช่องเวลา)
   ------------------------------------------------------------
   ใช้งาน: <input data-time24>            เวลา 00.00–23.59
           <input data-time24="end">      เวลาสิ้นสุด รับ 24.00 ได้
   พิมพ์ตัวเลขอย่างเดียว: 0030 → 00.30 · 930 → 09.30 · 8 → 08.00
   TIME24.set(el, ค่าที่เก็บ)     ใส่ค่าลงช่อง
   TIME24.store(ข้อความ, ':'|'.') แปลงเป็นค่าที่จะเก็บ
   TIME24.ok(el)                  false = พิมพ์เวลาผิด (ข้อความเดิมของข้อมูลเก่าที่ไม่ได้แก้ถือว่าผ่าน)
   ============================================================ */
(function(){
  if (window.TIME24) return;

  // คืน "HH:MM" หรือ '' ถ้าไม่ใช่เวลา
  function norm(text, allow24){
    var s = String(text == null ? '' : text).trim().replace(/\s*น\.?$/, '').trim();
    var m = /^(\d{1,2})\s*[.:]\s*(\d{2})(?::\d{2})?$/.exec(s), h, mi;
    if (m) { h = +m[1]; mi = +m[2]; }
    else if (/^\d{1,4}$/.test(s)) {
      h = +(s.length <= 2 ? s : s.slice(0, -2));
      mi = s.length <= 2 ? 0 : +s.slice(-2);
    } else return '';
    if (mi > 59 || h > 24 || (h === 24 && (mi > 0 || !allow24))) return '';
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }
  function store(text, sep){
    var n = norm(text, true);
    return n ? n.replace(':', sep || ':') : String(text == null ? '' : text).trim();
  }
  function show(text){ return store(text, '.'); }
  function ok(el){
    var v = el.value.trim();
    return !v || v === el.dataset.orig || !!norm(v, el.getAttribute('data-time24') === 'end');
  }
  function mark(el){ el.classList.toggle('time24-bad', !ok(el)); }
  function set(el, text){
    el.value = show(text);
    el.dataset.orig = el.value;
    el.classList.remove('time24-bad');
  }

  function isTime(t){ return t && t.matches && t.matches('input[data-time24]'); }
  function prepare(el){
    if (el.dataset.time24Ready) return;
    el.dataset.time24Ready = '1';
    el.setAttribute('inputmode', 'numeric');
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('placeholder', '00.00');
  }
  function prepareAll(){ Array.prototype.forEach.call(document.querySelectorAll('input[data-time24]'), prepare); }

  document.addEventListener('focusin', function(e){ if (isTime(e.target)) prepare(e.target); }, true);
  // ครบ 4 หลักใส่จุดให้ทันที
  document.addEventListener('input', function(e){
    var el = e.target;
    if (!isTime(el)) return;
    el.classList.remove('time24-bad');
    if (/^\d{4}$/.test(el.value)) el.value = el.value.slice(0, 2) + '.' + el.value.slice(2);
  }, true);
  // ออกจากช่อง: จัดรูปให้เป็น 00.00
  document.addEventListener('blur', function(e){
    var el = e.target;
    if (!isTime(el)) return;
    var n = norm(el.value, el.getAttribute('data-time24') === 'end');
    if (n) el.value = n.replace(':', '.');
    mark(el);
  }, true);

  function start(){
    var st = document.createElement('style');
    st.textContent = 'input[data-time24]{padding-right:34px !important;' +
      'background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><text x="1" y="15" font-family="sans-serif" font-size="14" fill="#7a8794">น.</text></svg>') + '") !important;' +
      'background-repeat:no-repeat !important;background-position:right 10px center !important}' +
      'input[data-time24].time24-bad{border-color:#c62828 !important;color:#c62828}';
    document.head.appendChild(st);
    prepareAll();
    new MutationObserver(prepareAll).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.TIME24 = { norm: norm, store: store, show: show, set: set, ok: ok };
})();
