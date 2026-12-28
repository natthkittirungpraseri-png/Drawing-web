/* พิพิธภัณฑ์ทะเล: วาดรูป -> กดตกลง -> รูปลอยอยู่ในทะเล แตะรูปเพื่อดูหรือลบ
   ภาพเก็บในเบราว์เซอร์นี้ (seaStore ใน common.js) เปิดใหม่ก็ยังอยู่ */
{
  const MAX = 80; // shortcut: ใส่ได้ 80 ภาพ, ถ้าต้องการมากกว่านี้ค่อยแบ่งเป็นหลายอ่าว
  const water = $('#water'), w = water.getContext('2d'), calm = matchMedia('(prefers-reduced-motion:reduce)');
  let fish = [], bubbles = [], now = 0;

  /* ---------- ภาพที่ลอยอยู่ ---------- */
  // x, y = จุดกลางภาพเป็นสัดส่วน 0-1 ของจอ จอเปลี่ยนขนาดภาพก็ยังอยู่ในทะเล
  async function addFish(pic, fresh) {
    const img = await createImageBitmap(pic.blob), el = document.createElement('button');
    const f = { pic, img, el, x: fresh ? .5 : .12 + Math.random() * .76, y: fresh ? -.1 : .2 + Math.random() * .5, vx: (Math.random() < .5 ? -1 : 1) * (.008 + Math.random() * .012), home: .22 + Math.random() * .46, seed: Math.random() * 99, big: .8 + Math.random() * .35 };
    el.type = 'button'; el.setAttribute('aria-label', 'ดูภาพ ' + (pic.name || 'ไม่มีชื่อ'));
    // ชี้หรือโฟกัสอยู่ = หยุดรอให้กดง่าย
    el.onpointerenter = el.onfocus = () => f.hold = true; el.onpointerleave = el.onblur = () => f.hold = false;
    el.onclick = () => look(f);
    fish.push(f); $('#swim').append(el); count();
  }
  const count = () => $('#empty').hidden = fish.length > 0;

  function frame(t) {
    const dt = Math.min(.05, (t - now) / 1000), W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio); now = t;
    if (water.width !== Math.round(W * dpr) || water.height !== Math.round(H * dpr)) { water.width = Math.round(W * dpr); water.height = Math.round(H * dpr); }
    w.setTransform(dpr, 0, 0, dpr, 0, 0); w.clearRect(0, 0, W, H);
    const base = Math.min(W * .3, H * .34) / Math.sqrt(1 + fish.length / 14), s = calm.matches ? 0 : t / 1000; // ภาพยิ่งเยอะยิ่งเล็กลง
    for (const f of fish) {
      const k = base * f.big / Math.max(f.img.width, f.img.height), fw = f.img.width * k, fh = f.img.height * k;
      if (calm.matches) f.y = f.home;
      else if (!f.hold) {
        f.x += f.vx * dt; f.y += (f.home - f.y) * Math.min(1, dt * .7);
        const edge = fw / 2 / W; if (f.x < edge) { f.x = edge; f.vx = Math.abs(f.vx); } if (f.x > 1 - edge) { f.x = 1 - edge; f.vx = -Math.abs(f.vx); }
        f.time = (f.time || f.seed) + dt;
        if (Math.random() < dt * .25) bubble(f.x * W, f.y * H - fh / 2);
      }
      const T = f.time || f.seed, x = f.x * W - fw / 2, y = f.y * H - fh / 2 + (s && Math.sin(T * .8) * 14), n = Math.max(8, Math.ceil(fw / 5)), amp = s && Math.min(9, fh * .06);
      w.save(); w.translate(x + fw / 2, y + fh / 2); w.rotate(s && Math.sin(T * .6) * .06); w.translate(-fw / 2, -fh / 2);
      // หั่นเป็นแถบแนวตั้ง เลื่อนขึ้นลงเป็นคลื่น ภาพจึงพลิ้วเหมือนอยู่ในน้ำ
      for (let i = 0; i < n; i++) w.drawImage(f.img, f.img.width * i / n, 0, f.img.width / n, f.img.height, fw * i / n, Math.sin(T * 2.4 - i / n * 5) * amp, fw / n + .6, fh);
      w.restore();
      const bw = Math.max(44, fw), bh = Math.max(44, fh); f.el.style.cssText = `width:${bw}px;height:${bh}px;transform:translate(${x + (fw - bw) / 2}px,${y + (fh - bh) / 2}px)`;
    }
    if (s) {
      if (Math.random() < dt * 1.5) bubble(Math.random() * W, H * .9);
      w.lineWidth = 2; w.strokeStyle = '#ffffffb0'; w.fillStyle = '#ffffff30';
      bubbles = bubbles.filter(b => (b.y -= b.v * dt) > -20);
      for (const b of bubbles) { w.beginPath(); w.arc(b.x + Math.sin(b.y / 28) * 6, b.y, b.r, 0, 7); w.fill(); w.stroke(); }
    }
    requestAnimationFrame(frame);
  }
  const bubble = (x, y) => bubbles.length < 150 && bubbles.push({ x: x + (Math.random() - .5) * 30, y, r: 3 + Math.random() * 8, v: 35 + Math.random() * 60 });

  async function look(f) {
    const url = URL.createObjectURL(f.pic.blob); $('#viewPic').src = url; $('#viewPic').alt = $('#viewName').textContent = f.pic.name || 'ไม่มีชื่อ';
    const what = await openDialog($('#viewDlg')); URL.revokeObjectURL(url); f.hold = false;
    if (what !== 'del' || await openDialog($('#delDlg')) !== 'yes') return;
    try { await seaStore.remove(f.pic.id); } catch (e) { console.error(e); return toast('ลบไม่สำเร็จ ลองอีกครั้ง'); }
    fish = fish.filter(o => o !== f); f.el.remove(); count(); for (let i = 14; i--;) bubble(f.x * innerWidth, f.y * innerHeight); toast('ลบแล้ว');
  }

  /* ---------- กล่องวาดรูป ---------- */
  const pad = $('#pad'), c = pad.getContext('2d', { willReadFrequently: true }), PW = pad.width, PH = pad.height;
  const KINDS = [['pen', 'ปากกา'], ['brush', 'พู่กัน'], ['spray', 'สเปรย์'], ['fill', 'ถังสี'], ['eraser', 'ยางลบ']];
  const COLORS = ['#15151f', '#ffffff', '#ff5a3c', '#ff9a3c', '#ffd21f', '#1fa65a', '#5fd0e8', '#2340ff', '#8b5cf6', '#ff8fb8', '#8a5a3b'];
  let kind = 'pen', color = '#ff5a3c', undo = [], b = null, id = null;
  $('#padTools').innerHTML = KINDS.map(([k, n]) => `<button data-kind="${k}">${n}</button>`).join('') + '<button id="padUndo">เลิกทำ</button><button id="padClear" class="bad">ล้าง</button><label>ขนาด <input type="range" id="padSize" min="2" max="90" value="14"></label>';
  $('#padColors').innerHTML = COLORS.map(v => `<button data-c="${v}" style="--c:${v}" aria-label="สี ${v}"></button>`).join('') + `<input type="color" id="padAny" aria-label="เลือกสีเอง" value="${color}">`;
  function show() {
    for (const e of $('#padTools').querySelectorAll('[data-kind]')) e.setAttribute('aria-pressed', e.dataset.kind === kind);
    for (const e of $('#padColors').querySelectorAll('[data-c]')) e.setAttribute('aria-pressed', e.dataset.c === color);
    $('#padAny').value = color; $('#padOk').disabled = $('#padUndo').disabled = $('#padClear').disabled = !undo.length; $('#padNote').textContent = '';
  }
  const keep = () => { undo.push(c.getImageData(0, 0, PW, PH)); if (undo.length > 30) undo.shift(); };
  const reset = () => { undo = []; c.clearRect(0, 0, PW, PH); $('#picName').value = ''; show(); };
  function back() { if (b || !undo.length) return; c.putImageData(undo.pop(), 0, 0); show(); }

  // เทสีพื้นที่ที่สีต่อเนื่องกัน แล้วล้ำเข้าใต้ขอบเส้น 1 พิกเซล กันรอยขาว
  function fill(x, y) {
    const im = c.getImageData(0, 0, PW, PH), d = im.data, o = (y * PW + x) * 4, from = [d[o], d[o + 1], d[o + 2], d[o + 3]], to = [...hexRgb(color), 255];
    const seen = new Uint8Array(PW * PH), todo = [y * PW + x]; seen[todo[0]] = 1;
    const same = i => from.every((v, k) => Math.abs(d[i * 4 + k] - v) <= 60 || (!from[3] && k < 3));
    const edge = [];
    while (todo.length) {
      const i = todo.pop(), px = i % PW;
      for (const n of [px && i - 1, px < PW - 1 && i + 1, i >= PW && i - PW, i < PW * (PH - 1) && i + PW]) if (n !== false && !seen[n]) { seen[n] = 1; same(n) ? todo.push(n) : edge.push(n); }
      seen[i] = 2;
    }
    for (let i = 0; i < seen.length; i++) if (seen[i] === 2) for (let k = 0; k < 4; k++) d[i * 4 + k] = to[k];
    for (const i of edge) { const a = d[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) d[i * 4 + k] = d[i * 4 + k] * a + to[k] * (1 - a); d[i * 4 + 3] = 255; }
    c.putImageData(im, 0, 0);
  }
  const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * PW / r.width, (e.clientY - r.top) * PH / r.height, e.pointerType === 'pen' ? e.pressure : null]; };
  pad.onpointerdown = e => {
    if (b || e.button) return;
    e.preventDefault(); const p = at(e); keep();
    if (kind === 'fill') { fill(between(Math.floor(p[0]), 0, PW - 1), between(Math.floor(p[1]), 0, PH - 1)); return show(); }
    c.globalAlpha = 1; c.globalCompositeOperation = kind === 'eraser' ? 'destination-out' : 'source-over';
    b = new Brush({ kind, size: +$('#padSize').value, color, c }); b.start(...p); id = e.pointerId; pad.setPointerCapture(id); show();
  };
  pad.onpointermove = e => { if (b && e.pointerId === id) for (const v of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) b.to(...at(v)); };
  pad.onpointerup = pad.onpointercancel = e => { if (!b || e.pointerId !== id) return; b.end(); b = null; c.globalCompositeOperation = 'source-over'; };

  $('#padTools').onclick = e => { const k = e.target.closest('button')?.dataset.kind; if (k) { kind = k; show(); } };
  $('#padColors').onclick = e => { const v = e.target.closest('button')?.dataset.c; if (v) { color = v; if (kind === 'eraser') kind = 'pen'; show(); } };
  $('#padAny').oninput = e => { color = e.target.value; if (kind === 'eraser') kind = 'pen'; show(); };
  $('#padUndo').onclick = back; $('#padClear').onclick = () => { keep(); c.clearRect(0, 0, PW, PH); show(); };
  $('#padDlg').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && e.target.id !== 'picName') { e.preventDefault(); back(); } });
  $('#padClose').onclick = () => $('#padDlg').close(); // ภาพที่วาดค้างยังอยู่ กด "วาดรูป" อีกครั้งเพื่อวาดต่อ

  // ตัดขอบว่างรอบภาพทิ้ง คืน null ถ้าไม่มีอะไรเลย
  function trim() {
    const d = c.getImageData(0, 0, PW, PH).data; let x0 = PW, y0 = PH, x1 = -1, y1 = -1;
    for (let y = 0, i = 3; y < PH; y++) for (let x = 0; x < PW; x++, i += 4) if (d[i] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y; }
    if (x1 < 0) return null;
    const out = makeCanvas(x1 - x0 + 1, y1 - y0 + 1); out.getContext('2d').drawImage(pad, -x0, -y0); return out;
  }
  $('#padOk').onclick = async () => {
    const cut = trim(); if (!cut) return $('#padNote').textContent = 'ยังไม่มีอะไรในภาพ วาดก่อนแล้วค่อยกดตกลง';
    if (fish.length >= MAX) return $('#padNote').textContent = `ทะเลเต็มแล้ว (${MAX} ภาพ) ลบภาพเก่าก่อน`;
    $('#padOk').disabled = true;
    try {
      const pic = { id: newId(), name: $('#picName').value.trim(), at: Date.now(), blob: await toBlob(cut) };
      await seaStore.put(pic); reset(); $('#padDlg').close(); await addFish(pic, true); toast('ปล่อยลงทะเลแล้ว แตะที่ภาพเพื่อดูหรือลบ');
    } catch (e) { console.error(e); show(); $('#padNote').textContent = 'บันทึกไม่สำเร็จ พื้นที่ในเบราว์เซอร์อาจเต็ม'; }
  };

  $('#draw').onclick = () => { show(); openDialog($('#padDlg')); };
  $('#exit').onclick = async () => { if (!undo.length || await openDialog($('#leaveDlg')) === 'yes') { undo = []; goIndex(); } };
  addEventListener('beforeunload', e => { if (undo.length) e.preventDefault(); });

  show(); requestAnimationFrame(frame);
  (async () => {
    try { for (const pic of (await seaStore.all()).sort((a, b) => a.at - b.at)) await addFish(pic).catch(console.error); }
    catch (e) { console.error(e); toast('เปิดภาพที่เก็บไว้ไม่ได้'); }
    count();
  })();
}
