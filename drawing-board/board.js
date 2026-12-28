/* กระดานวาด: เลเยอร์ = <canvas> ซ้อนกันใน #paper, layers[0] อยู่ล่างสุด */
{
  const paper = $('#paper'), icon = d => `<svg class="i"><path d="${d}"/></svg>`;
  let W, H, layers, active, fileId, fileName, dirty = false, tool = 'pen', prevTool = 'pen', shape = 'rect', color = '#15151f';
  let over, octx; // canvas บนสุด ใช้แสดงตัวอย่างรูปร่างและเส้น lasso
  let history, step, maxSteps;
  let sel = null; // {pts, x, y, base, float} ส่วนที่ lasso เลือกไว้
  const cur = () => layers[active];

  /* ---------- เลเยอร์ ---------- */
  const EYE = 'M2 11s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM11 9a2 2 0 100 4 2 2 0 000-4', NOEYE = EYE + 'M3 3l16 16';
  const LOCK = 'M5 10h12v9H5zM8 10V7a3 3 0 016 0v3', UNLOCK = 'M5 10h12v9H5zM8 10V6a3 3 0 016-1';

  function makeLayer(name) {
    const cv = makeCanvas(W, H), L = { name, visible: true, locked: false, cv, ctx: cv.getContext('2d', { willReadFrequently: true }) };
    L.snap = makeCanvas(W, H);
    const row = L.row = document.createElement('div');
    row.innerHTML = '<button class="eye"></button><button class="pick"><canvas width="80" height="60"></canvas><span></span></button><button class="lock"></button>';
    row.querySelector('.eye').onclick = () => { L.visible = !L.visible; commit(); };
    row.querySelector('.lock').onclick = () => { L.locked = !L.locked; commit(); };
    row.querySelector('.pick').onclick = () => { active = layers.indexOf(L); deselect(); render(); };
    return L;
  }
  function render() {
    // เรียงใหม่เฉพาะตอนลำดับเปลี่ยน ไม่งั้นเอฟเฟกต์ pop บนปุ่มจะถูกตัด
    const sync = (box, els) => { if (els.length !== box.children.length || els.some((e, i) => e !== box.children[i])) box.replaceChildren(...els); };
    sync(paper, [...layers.map(l => l.cv), over]);
    sync($('#list'), layers.map(l => l.row).reverse());
    layers.forEach((l, i) => {
      const btn = (c, on, d, label) => { const b = l.row.querySelector(c); b.innerHTML = icon(d); b.setAttribute('aria-pressed', on); b.title = label; b.setAttribute('aria-label', `${label} ${l.name}`); };
      l.cv.style.display = l.visible ? '' : 'none';
      l.row.className = 'lay' + (i === active ? ' on' : '') + (l.visible ? '' : ' off');
      btn('.eye', l.visible, l.visible ? EYE : NOEYE, l.visible ? 'ซ่อน' : 'แสดง');
      btn('.lock', l.locked, l.locked ? LOCK : UNLOCK, l.locked ? 'ปลดล็อก' : 'ล็อก');
      l.row.querySelector('.pick').setAttribute('aria-current', i === active);
      l.row.querySelector('span').textContent = l.name;
      const c = l.row.querySelector('canvas').getContext('2d'), k = Math.min(80 / W, 60 / H);
      c.clearRect(0, 0, 80, 60); c.drawImage(l.cv, (80 - W * k) / 2, (60 - H * k) / 2, W * k, H * k);
    });
    $('#undo').disabled = step === 0; $('#redo').disabled = step === history.length - 1;
    $('#up').disabled = active === layers.length - 1; $('#down').disabled = active === 0;
    $('#del').disabled = layers.length === 1 || cur().locked;
    $('#name').textContent = fileName + (dirty ? ' •' : '');
  }
  function editable() {
    if (cur().locked) toast('เลเยอร์นี้ล็อกอยู่ กดรูปกุญแจเพื่อปลดล็อก');
    else if (!cur().visible) toast('เลเยอร์นี้ซ่อนอยู่ กดรูปตาเพื่อแสดง');
    else return true;
  }

  /* ---------- undo / redo ----------
     แต่ละขั้นเก็บรายการเลเยอร์ทั้งหมด โดยเลเยอร์ที่ภาพไม่เปลี่ยนจะใช้ snap ตัวเดิมร่วมกัน */
  const state = () => ({ active, layers: layers.map(L => ({ L, name: L.name, visible: L.visible, locked: L.locked, snap: L.snap })) });
  function commit(painted) {
    if (painted) { painted.snap = makeCanvas(W, H); painted.snap.getContext('2d').drawImage(painted.cv, 0, 0); }
    history.length = step + 1; history.push(state());
    if (history.length > maxSteps) history.shift();
    step = history.length - 1; dirty = true; render();
  }
  function travel(d) {
    if (drag || !history[step + d]) return;
    const s = history[step += d];
    deselect(); active = s.active;
    layers = s.layers.map(({ L, ...v }) => {
      if (L.snap !== v.snap) { L.ctx.globalCompositeOperation = 'source-over'; L.ctx.clearRect(0, 0, W, H); L.ctx.drawImage(v.snap, 0, 0); }
      return Object.assign(L, v);
    });
    dirty = true; render();
  }

  /* ---------- เครื่องมือ ---------- */
  const pos = e => { const r = paper.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  function brush(c, erase) {
    c.lineCap = c.lineJoin = 'round'; c.lineWidth = +$('#size').value;
    c.strokeStyle = c.fillStyle = color; c.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  }
  function outline(c, pts) { c.beginPath(); pts.forEach(p => c.lineTo(...p)); c.closePath(); }

  function shapePath(c, [x0, y0], [x1, y1], square) {
    let w = x1 - x0, h = y1 - y0;
    if (square && shape !== 'line') { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * (Math.sign(w) || 1); h = m * (Math.sign(h) || 1); }
    c.beginPath();
    if (shape === 'line') { c.moveTo(x0, y0); c.lineTo(x1, y1); }
    if (shape === 'rect') c.rect(x0, y0, w, h);
    if (shape === 'oval') c.ellipse(x0 + w / 2, y0 + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 7);
    if (shape === 'tri') { c.moveTo(x0 + w / 2, y0); c.lineTo(x0 + w, y0 + h); c.lineTo(x0, y0 + h); c.closePath(); }
  }
  function drawShape(c, a, b, square) {
    brush(c); shapePath(c, a, b, square);
    $('#filled').checked && shape !== 'line' ? c.fill() : c.stroke();
  }

  // ถังสี: ดูขอบเขตจากภาพรวมที่ตาเห็น แล้วเทลงเลเยอร์ที่เลือก
  async function bucket([px, py]) {
    const x0 = Math.floor(px), y0 = Math.floor(py), L = cur();
    const flat = await flatten(W, H, layers), d = flat.getContext('2d').getImageData(0, 0, W, H).data;
    const o = (y0 * W + x0) * 4, r = d[o], g = d[o + 1], b = d[o + 2], TOL = 48; // TOL มาก = เทข้ามสีใกล้เคียงมากขึ้น
    const same = i => Math.abs(d[i * 4] - r) <= TOL && Math.abs(d[i * 4 + 1] - g) <= TOL && Math.abs(d[i * 4 + 2] - b) <= TOL;
    const seen = new Uint8Array(W * H), stack = new Int32Array(W * H); let n = 1; // 1 = เท, 2 = ขอบ
    stack[0] = y0 * W + x0; seen[stack[0]] = 1;
    const visit = i => { if (!seen[i]) { if (same(i)) { seen[i] = 1; stack[n++] = i; } else seen[i] = 2; } };
    while (n) {
      const i = stack[--n], x = i % W;
      if (x) visit(i - 1); if (x < W - 1) visit(i + 1); if (i >= W) visit(i - W); if (i < W * (H - 1)) visit(i + W);
    }
    // แยกสองชั้น: พื้นที่เททับของเดิม ส่วนขอบรองไว้ใต้เส้นเพื่อไม่ให้เหลือรอยขาวรอบเส้น
    const rgb = [1, 3, 5].map(k => parseInt(color.slice(k, k + 2), 16));
    for (const [v, op] of [[1, 'source-over'], [2, 'destination-over']]) {
      const c = flat.getContext('2d'), im = c.createImageData(W, H);
      for (let i = 0; i < seen.length; i++) if (seen[i] === v) im.data.set([...rgb, 255], i * 4);
      c.putImageData(im, 0, 0);
      L.ctx.globalCompositeOperation = op; L.ctx.drawImage(flat, 0, 0);
    }
    commit(L);
  }

  async function eyedrop([x, y]) {
    const d = (await flatten(W, H, layers)).getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    setColor('#' + [...d].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join(''));
    setTool(prevTool);
  }

  // Lasso: ครั้งแรกที่ขยับ จะแยกเลเยอร์เป็น float (ส่วนที่เลือก) กับ base (ที่เหลือ)
  function lift() {
    if (sel.base) return;
    const L = cur(), part = op => {
      const cv = makeCanvas(W, H), c = cv.getContext('2d');
      c.drawImage(L.cv, 0, 0); c.globalCompositeOperation = op; outline(c, sel.pts); c.fill(); return cv;
    };
    sel.float = part('destination-in'); sel.base = part('destination-out');
  }
  function paintSel(withFloat = true) {
    const c = cur().ctx; c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, W, H); c.drawImage(sel.base, 0, 0);
    if (withFloat) c.drawImage(sel.float, sel.x, sel.y);
  }
  function drawSel(pts = sel.pts, x = sel.x, y = sel.y) {
    octx.clearRect(0, 0, W, H); octx.save(); octx.translate(x, y); outline(octx, pts);
    octx.lineWidth = Math.max(2, W / 600); octx.strokeStyle = '#fff'; octx.stroke();
    octx.setLineDash([12, 10]); octx.strokeStyle = '#000'; octx.stroke(); octx.restore();
  }
  function deselect() { sel = null; octx.clearRect(0, 0, W, H); showOpts(); }
  function cutSel() { if (sel && !drag && editable()) { lift(); paintSel(false); commit(cur()); deselect(); } }
  const inSel = ([x, y]) => { if (!sel) return false; octx.save(); octx.resetTransform(); outline(octx, sel.pts); octx.restore(); return octx.isPointInPath(x - sel.x, y - sel.y); };

  let drag = null, busy = false; // busy กันกดซ้อนระหว่างถังสีทำงาน
  paper.addEventListener('pointerdown', async e => {
    if (drag || busy || e.button) return;
    e.preventDefault(); closeMenu();
    const p = pos(e);
    if (p[0] < 0 || p[1] < 0 || p[0] >= W || p[1] >= H) return;
    if (tool !== 'dropper' && !editable()) return;
    if (tool === 'dropper' || tool === 'bucket') {
      busy = true; try { await (tool === 'bucket' ? bucket(p) : eyedrop(p)); } finally { busy = false; } return;
    }
    paper.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start: p, last: p, mid: p, L: cur() };
    if (tool === 'lasso') {
      if (inSel(p)) { drag.move = [sel.x, sel.y]; } else { deselect(); drag.pts = [p]; }
    }
    if (tool === 'pen' || tool === 'eraser') {
      const c = drag.L.ctx; brush(c, tool === 'eraser'); c.beginPath(); c.moveTo(...p); c.lineTo(...p); c.stroke();
    }
  });
  paper.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) {
      const p = pos(ev);
      if (tool === 'pen' || tool === 'eraser') { // เส้นโค้งผ่านจุดกึ่งกลาง ทำให้เส้นเนียน
        const c = drag.L.ctx, m = [(p[0] + drag.last[0]) / 2, (p[1] + drag.last[1]) / 2];
        c.beginPath(); c.moveTo(...drag.mid); c.quadraticCurveTo(...drag.last, ...m); c.stroke(); drag.mid = m;
      }
      if (drag.pts) drag.pts.push(p);
      drag.last = p;
    }
    if (tool === 'shape') { octx.clearRect(0, 0, W, H); drawShape(octx, drag.start, drag.last, e.shiftKey); }
    if (drag.pts) drawSel(drag.pts, 0, 0);
    if (drag.move) { lift(); sel.x = drag.move[0] + drag.last[0] - drag.start[0]; sel.y = drag.move[1] + drag.last[1] - drag.start[1]; paintSel(); drawSel(); }
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag; drag = null;
    if (tool === 'pen' || tool === 'eraser') { const c = g.L.ctx; c.beginPath(); c.moveTo(...g.mid); c.lineTo(...g.last); c.stroke(); commit(g.L); }
    if (tool === 'shape') { octx.clearRect(0, 0, W, H); if (g.last !== g.start) { drawShape(g.L.ctx, g.start, g.last, e.shiftKey); commit(g.L); } }
    if (g.pts) { if (g.pts.length > 5) { sel = { pts: g.pts, x: 0, y: 0 }; drawSel(); showOpts(); } else deselect(); }
    if (g.move && g.last !== g.start) commit(g.L);
  }
  paper.addEventListener('pointerup', endDrag);
  paper.addEventListener('pointercancel', endDrag);

  /* ---------- แถบเครื่องมือ ---------- */
  const TOOLS = [
    ['pen', 'ปากกา', 'B', 'M3 19l1-5L15 3l4 4L8 18zM13 5l4 4'],
    ['eraser', 'ยางลบ', 'E', 'M8 18l-5-5 9-9 7 7-7 7zM7 9l7 7M8 18h11'],
    ['lasso', 'Lasso', 'L', 'M6 14C1 11 3 4 11 4s10 6 5 9-8 2-10 1zm0 0c-2 1-1 3 0 3s2 2 0 3'],
    ['bucket', 'ถังสี', 'G', 'M9 3l8 8-7 7-7-7 7-7M3 11h14M19 14s-2 2.500-2 3.500a2 2 0 004 0c0-1-2-3.500-2-3.500'],
    ['dropper', 'ดูดสี', 'I', 'M12 6l4 4M10 8l-7 7v4h4l7-7M13 7l3-3a2 2 0 013 3l-3 3'],
    ['shape', 'รูปร่าง', 'U', 'M3 3h10v10H3zM13 9a5 5 0 11-4 4'],
  ];
  const SHAPES = [['line', 'เส้นตรง', 'M4 18L18 4'], ['rect', 'สี่เหลี่ยม', 'M3 5h16v12H3z'], ['oval', 'วงรี', 'M11 4a8 7 0 100 14 8 7 0 000-14'], ['tri', 'สามเหลี่ยม', 'M11 4l8 14H3z']];
  const SWATCHES = ['#15151f', '#ffffff', '#ff5a3c', '#ffd21f', '#1fa65a', '#2340ff', '#ff8fb8', '#8a5a3b'];
  $('#toolbar').innerHTML = TOOLS.map(([id, n, k, d]) => `<button data-tool="${id}" title="${n} (${k})">${icon(d)}${n}</button>`).join('');
  $('#shapes').innerHTML = SHAPES.map(([id, n, d]) => `<button data-shape="${id}" title="${n}" aria-label="${n}">${icon(d)}</button>`).join('');
  $('#swatches').innerHTML = SWATCHES.map(c => `<button data-color="${c}" style="--c:${c}" aria-label="สี ${c}"></button>`).join('') + `<input type="color" id="color" aria-label="เลือกสีเอง" title="เลือกสีเอง">`;

  function showOpts() {
    const show = (id, on) => $(id).hidden = !on;
    show('#sizeBox', ['pen', 'eraser', 'shape'].includes(tool)); show('#shapes', tool === 'shape'); show('#fillBox', tool === 'shape');
    show('#lassoHelp', tool === 'lasso' && !sel); show('#cut', !!sel); show('#unsel', !!sel);
    show('#pickHelp', tool === 'dropper'); show('#swatches', !['eraser', 'lasso'].includes(tool));
    document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    document.querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === shape));
  }
  function setTool(t) {
    if (drag) return;
    if (t === 'dropper' && tool !== 'dropper') prevTool = tool;
    tool = t; deselect();
  }
  function setColor(c) { color = c; $('#color').value = c; }
  $('#tools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    if (b.dataset.shape) { shape = b.dataset.shape; showOpts(); }
    if (b.dataset.color) setColor(b.dataset.color);
  });
  $('#color').oninput = e => setColor(e.target.value);
  $('#size').oninput = e => $('#sizeOut').value = e.target.value;
  $('#cut').onclick = cutSel; $('#unsel').onclick = deselect;
  $('#undo').onclick = () => travel(-1); $('#redo').onclick = () => travel(1);

  $('#add').onclick = () => {
    let n = 1; while (layers.some(l => l.name === 'เลเยอร์ ' + n)) n++;
    layers.splice(++active, 0, makeLayer('เลเยอร์ ' + n)); deselect(); commit();
  };
  $('#del').onclick = () => { layers.splice(active, 1); active = Math.max(0, active - 1); deselect(); commit(); };
  const shift = d => { const [l] = layers.splice(active, 1); layers.splice(active += d, 0, l); commit(); };
  $('#up').onclick = () => shift(1); $('#down').onclick = () => shift(-1);
  function togglePanel(on) { $('#layers').hidden = !on; $('#panel').setAttribute('aria-pressed', on); if (on) popOpen($('#layers')); }
  $('#panel').onclick = () => togglePanel($('#layers').hidden);
  if (innerWidth <= 600) togglePanel(false);

  /* ---------- เมนูไฟล์ ---------- */
  function closeMenu() { $('#menu').hidden = true; $('#menuBtn').setAttribute('aria-expanded', false); }
  $('#menuBtn').onclick = () => {
    if (!$('#menu').hidden) return closeMenu();
    $('#menu').hidden = false; $('#menuBtn').setAttribute('aria-expanded', true); popOpen($('#menu'));
  };
  document.addEventListener('click', e => { if (!e.target.closest('#menuBtn')) closeMenu(); });

  async function pack() {
    const file = { id: fileId || newId(), name: fileName, w: W, h: H, openedAt: Date.now() };
    [file.thumb, file.layers] = await Promise.all([makeThumb({ w: W, h: H, layers }),
      Promise.all(layers.map(async l => ({ name: l.name, visible: l.visible, locked: l.locked, blob: await toBlob(l.cv) })))]);
    return file;
  }
  async function save() {
    const at = history[step];
    try {
      const file = await pack(); await store.put(file);
      fileId = file.id; dirty = history[step] !== at; // วาดต่อระหว่างบันทึก = ยังไม่ถือว่าบันทึกครบ
      render(); toast('บันทึกแล้ว'); return true;
    } catch (e) { console.error(e); toast('บันทึกไม่สำเร็จ ลอง “บันทึกเป็น” ไฟล์ .json ลงเครื่องแทน'); }
  }
  async function saveAs() {
    $('#asName').value = fileName;
    const kind = await openDialog($('#asDlg')); if (!kind) return;
    const name = $('#asName').value.trim() || fileName, safe = name.replace(/[\\/:*?"<>|]/g, '_');
    if (kind === 'copy') {
      const old = [fileId, fileName]; fileId = null; fileName = name;
      if (!await save()) { [fileId, fileName] = old; render(); }
    }
    if (kind === 'json') download(safe + '.json', await projectBlob({ ...await pack(), name }));
    if (kind === 'png') download(safe + '.png', await toBlob(await flatten(W, H, layers)));
  }
  async function okToLeave() {
    if (!dirty) return true;
    const a = await openDialog($('#dirtyDlg'));
    return a === 'drop' || (a === 'save' && await save());
  }
  $('#save').onclick = save; $('#saveAs').onclick = saveAs;
  const openOther = async () => { if (await okToLeave()) pickFile(load); };
  $('#openFile').onclick = openOther;
  $('#exit').onclick = async () => {
    if (!await okToLeave()) return;
    dirty = false; // ไม่ให้ beforeunload ถามซ้ำ
    inIndex ? parent.postMessage({ type: 'exit' }, '*') : location.href = 'index.html';
  };
  addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });


  addEventListener('keydown', e => {
    if ($('dialog[open]')) return;
    const k = e.code.replace('Key', '');  // ใช้ตำแหน่งปุ่ม เพื่อให้ใช้ได้แม้คีย์บอร์ดเป็นภาษาไทย
    if (e.ctrlKey || e.metaKey) {
      const f = { Z: () => travel(e.shiftKey ? 1 : -1), Y: () => travel(1), S: () => e.shiftKey ? saveAs() : save(), O: openOther }[k];
      if (f) { e.preventDefault(); f(); }
      return;
    }
    if (e.code === 'Escape') { closeMenu(); if (!drag) deselect(); }
    if (e.code === 'Delete' || e.code === 'Backspace') cutSel();
    const t = TOOLS.find(t => t[2] === k); if (t && !e.altKey) setTool(t[0]);
  });

  /* ---------- เปิดงาน ---------- */
  async function load(id) {
    let file = null, bitmaps;
    if (id && id !== 'new') try {
      file = await store.get(id);
      bitmaps = await Promise.all(file.layers.map(l => createImageBitmap(l.blob)));
    } catch (e) { console.error(e); file = null; toast('เปิดงานนี้ไม่ได้ จึงเริ่มกระดาษใหม่ให้'); }
    const tall = innerHeight > innerWidth;
    [W, H] = file ? [file.w, file.h] : tall ? [1000, 1300] : [1600, 1000];
    fileId = file?.id; fileName = file?.name || 'งานใหม่';
    paper.style.setProperty('--r', W / H);
    over = makeCanvas(W, H); octx = over.getContext('2d');
    layers = file ? file.layers.map((l, i) => {
      const L = Object.assign(makeLayer(l.name), { visible: l.visible, locked: l.locked });
      L.ctx.drawImage(bitmaps[i], 0, 0); L.snap.getContext('2d').drawImage(bitmaps[i], 0, 0); return L;
    }) : [makeLayer('เลเยอร์ 1')];
    active = layers.length - 1; sel = null; dirty = false;
    // shortcut: undo ใช้แรมไม่เกินราว 250MB (5-40 ขั้น), เก็บเฉพาะส่วนที่เปลี่ยนถ้าต้องการมากกว่านี้
    maxSteps = Math.max(5, Math.min(40, Math.floor(250e6 / (W * H * 4))));
    history = [state()]; step = 0; showOpts(); render();
    if (file) store.put({ ...file, openedAt: Date.now() }).catch(console.error); // ให้ขึ้นเป็นงานล่าสุด
  }
  setColor(color); load(location.hash.slice(1));
}
