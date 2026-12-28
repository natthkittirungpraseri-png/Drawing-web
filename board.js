/* กระดานวาด: เลเยอร์ = <canvas> ซ้อนกันใน #paper, layers[0] อยู่ล่างสุด
   โหมดแอนิเมชัน: แต่ละเฟรมมีชุดเลเยอร์ของตัวเอง (frames), โหมดปกติ = มีเฟรมเดียว */
{
  const paper = $('#paper'), icon = d => `<svg class="i"><path d="${d}"/></svg>`;
  let W, H, frames, fi, layers, active, fileId, fileName, anim = false, fps = 8, onionOn = true, playing = null;
  let dirty = false, tool = 'pen', prevTool = 'pen', shape = 'rect', color = '#15151f', style = 'pen';
  let color2 = '#ffd21f', lastEnd = null; // สีรอง (ไล่สี/สลับ), จุดจบเส้นล่าสุด (Shift+คลิก = ลากเส้นตรงต่อ)
  const sizes = { pen: 8, eraser: 40, smudge: 60, shape: 8, text: 90 }; // แต่ละเครื่องมือจำขนาดของตัวเอง
  const PICKERS = ['select', 'lasso', 'wand'];
  let over, octx;           // canvas บนสุด: เส้นประรอบส่วนที่เลือก
  let buf, core, tmp, onion; // buf = เส้นที่กำลังวาด, core = เนื้อในสีน้ำ, tmp = พักก่อนลงเลเยอร์
  let history, step, maxSteps;
  let sel = null; // ส่วนที่เลือก: {mask, edge, w, h, cx, cy, m: การย้าย/ย่อ/หมุน, base, float}
  let drag = null, busy = false;
  const cur = () => layers[active], ctxOf = cv => cv.getContext('2d');
  const wipe = c => { c.save(); c.resetTransform(); c.clearRect(0, 0, W, H); c.restore(); };

  /* ---------- เลเยอร์ ---------- */
  const EYE = 'M2 11s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM11 9a2 2 0 100 4 2 2 0 000-4', NOEYE = EYE + 'M3 3l16 16';
  const LOCK = 'M5 10h12v9H5zM8 10V7a3 3 0 016 0v3', UNLOCK = 'M5 10h12v9H5zM8 10V6a3 3 0 016-1';
  const PROPS = ['name', 'visible', 'locked', 'alphaLock', 'blend', 'opacity'];
  const props = L => Object.fromEntries(PROPS.map(k => [k, L[k]]));

  function makeLayer(name, image, more) {
    const cv = makeCanvas(W, H), L = { visible: true, locked: false, alphaLock: false, blend: 'source-over', opacity: 1, ...more, name, cv, ctx: ctxOf(cv) };
    if (image) L.ctx.drawImage(image, 0, 0);
    L.snap = copyOf(cv);
    const row = L.row = document.createElement('div');
    row.innerHTML = '<button class="eye"></button><button class="pick"><canvas width="80" height="60"></canvas><span></span></button><button class="lock"></button>';
    row.querySelector('.eye').onclick = () => { L.visible = !L.visible; commit(); };
    row.querySelector('.lock').onclick = () => { L.locked = !L.locked; commit(); };
    row.querySelector('.pick').onclick = () => { settle(); active = layers.indexOf(L); render(); };
    return L;
  }
  function copyOf(cv) { const c = makeCanvas(W, H); ctxOf(c).drawImage(cv, 0, 0); return c; }
  const freeName = () => { let n = 1; while (layers.some(l => l.name === 'เลเยอร์ ' + n)) n++; return 'เลเยอร์ ' + n; };

  function render(allFrames) {
    // เรียงใหม่เฉพาะตอนลำดับเปลี่ยน ไม่งั้นเอฟเฟกต์ pop บนปุ่มจะถูกตัด
    const sync = (box, els) => { if (els.length !== box.children.length || els.some((e, i) => e !== box.children[i])) box.replaceChildren(...els); };
    sync(paper, [...(anim ? [onion] : []), ...layers.map(l => l.cv), over]);
    sync($('#list'), layers.map(l => l.row).reverse());
    layers.forEach((l, i) => {
      const btn = (c, on, d, label) => { const b = l.row.querySelector(c); b.innerHTML = icon(d); b.setAttribute('aria-pressed', on); b.title = label; b.setAttribute('aria-label', `${label} ${l.name}`); };
      l.cv.style.cssText = `display:${l.visible ? 'block' : 'none'};opacity:${l.opacity};mix-blend-mode:${l.blend === 'source-over' ? 'normal' : l.blend}`;
      l.row.className = 'lay' + (i === active ? ' on' : '') + (l.visible ? '' : ' off');
      btn('.eye', l.visible, l.visible ? EYE : NOEYE, l.visible ? 'ซ่อน' : 'แสดง');
      btn('.lock', l.locked, l.locked ? LOCK : UNLOCK, l.locked ? 'ปลดล็อก' : 'ล็อก');
      l.row.querySelector('.pick').setAttribute('aria-current', i === active);
      l.row.querySelector('span').textContent = l.name;
      const c = ctxOf(l.row.querySelector('canvas')), k = Math.min(80 / W, 60 / H);
      c.clearRect(0, 0, 80, 60); c.drawImage(l.cv, (80 - W * k) / 2, (60 - H * k) / 2, W * k, H * k);
    });
    $('#blend').value = cur().blend; $('#layerAlpha').value = cur().opacity * 100; $('#alphaLock').checked = cur().alphaLock;
    $('#undo').disabled = step === 0; $('#redo').disabled = step === history.length - 1;
    $('#up').disabled = active === layers.length - 1; $('#down').disabled = active === 0;
    $('#del').disabled = layers.length === 1 || cur().locked;
    $('#name').textContent = fileName + (dirty ? ' •' : '');
    if (anim) renderFrames(sync, allFrames);
  }
  function editable(erasing) {
    if (cur().locked) toast('เลเยอร์นี้ล็อกอยู่ กดรูปกุญแจเพื่อปลดล็อก');
    else if (!cur().visible) toast('เลเยอร์นี้ซ่อนอยู่ กดรูปตาเพื่อแสดง');
    else if (erasing && cur().alphaLock) toast('เลเยอร์นี้ล็อกสีอยู่ จึงลบไม่ได้ ปิด “ล็อกสี” ก่อน');
    else return true;
  }

  /* ---------- undo / redo ----------
     แต่ละขั้นเก็บรายการเลเยอร์ของทุกเฟรม โดยเลเยอร์ที่ภาพไม่เปลี่ยนจะใช้ snap ตัวเดิมร่วมกัน */
  function state() {
    frames[fi].active = active;
    return { fi, frames: frames.map(F => ({ F, active: F.active, layers: F.layers.map(L => ({ L, snap: L.snap, ...props(L) })) })) };
  }
  function commit(painted) {
    if (painted) painted.snap = copyOf(painted.cv);
    history.length = step + 1; history.push(state());
    if (history.length > maxSteps) history.shift();
    step = history.length - 1; dirty = true; render();
  }
  function travel(d) {
    if (drag || busy || playing || !history[step + d]) return;
    const s = history[step += d];
    if (sel?.base) deselect();
    frames = s.frames.map(({ F, active, layers }) => {
      F.active = active;
      F.layers = layers.map(({ L, ...v }) => {
        if (L.snap !== v.snap) { L.ctx.globalCompositeOperation = 'source-over'; wipe(L.ctx); L.ctx.drawImage(v.snap, 0, 0); }
        return Object.assign(L, v);
      });
      return F;
    });
    fi = s.fi; ({ layers, active } = frames[fi]);
    dirty = true; render(true);
  }

  /* ---------- ส่วนที่เลือก (select / lasso / เลือกตามสี) ----------
     mask = ภาพทึบเฉพาะบริเวณที่เลือก ใช้ได้สองอย่าง: ย้าย/ย่อ/หมุนภาพข้างใน และกันไม่ให้วาดออกนอกพื้นที่ */
  const maskFrom = draw => { const m = makeCanvas(W, H); draw(ctxOf(m)); return m; };
  const maskOf = (hit, v = 1) => maskFrom(c => { const im = c.createImageData(W, H), d = new Uint32Array(im.data.buffer); for (let i = 0; i < d.length; i++) if (hit[i] === v) d[i] = 0xff000000; c.putImageData(im, 0, 0); });
  function outline(c, pts) { c.beginPath(); pts.forEach(p => c.lineTo(...p)); c.closePath(); }

  function newSel(mask, add) {
    if (add && sel) ctxOf(mask).drawImage(maskNow(), 0, 0);
    const d = ctxOf(mask).getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0, i = 3; y < H; y++) for (let x = 0; x < W; x++, i += 4) if (d[i] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (x1 < 0) return deselect();
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, t = Math.max(1, Math.round(unit() * 1.2));
    // เส้นประ = เงาของ mask ที่ขยายออกรอบด้าน แล้วเจาะตรงกลางทิ้ง
    const edge = maskFrom(c => {
      for (const [x, y] of [[t, 0], [-t, 0], [0, t], [0, -t]]) c.drawImage(mask, x, y);
      c.globalCompositeOperation = 'destination-out'; c.drawImage(mask, 0, 0);
      c.globalCompositeOperation = 'source-in'; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'source-atop'; c.strokeStyle = '#000'; c.lineWidth = t * 4; c.beginPath();
      for (let k = -H; k < W; k += t * 11) { c.moveTo(k, 0); c.lineTo(k + H, H); } c.stroke();
    });
    sel = { mask, edge, w: x1 - x0 + 1, h: y1 - y0 + 1, cx, cy, m: { x: cx, y: cy, r: 0, sx: 1, sy: 1 } };
    drawSel(); showOpts();
  }
  const matrix = (m = sel.m) => new DOMMatrix().translateSelf(m.x, m.y).rotateSelf(m.r).scaleSelf(m.sx, m.sy).translateSelf(-sel.cx, -sel.cy);
  const world = (x, y, M = matrix()) => { const p = M.transformPoint({ x, y }); return [p.x, p.y]; };
  const grip = () => 9 * unit(); // ขนาดจุดจับ (คงที่บนจอไม่ว่ากระดาษใหญ่แค่ไหน)
  const corners = () => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => world(sel.cx + a * sel.w / 2, sel.cy + b * sel.h / 2));
  function spinner() { // จุดหมุน อยู่เหนือกรอบ ถ้าล้นกระดาษให้ย้ายเข้ามาข้างใน
    const { m, h } = sel, d = grip() * 3.2, a = m.r * Math.PI / 180, at = r => [m.x + Math.sin(a) * r, m.y - Math.cos(a) * r], half = Math.abs(h * m.sy) / 2, p = at(half + d);
    return p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H ? at(half - d) : p;
  }
  const maskNow = () => { const { m } = sel; return m.x === sel.cx && m.y === sel.cy && !m.r && m.sx === 1 && m.sy === 1 ? sel.mask : maskFrom(c => { c.setTransform(matrix()); c.drawImage(sel.mask, 0, 0); }); };

  function drawSel() {
    wipe(octx); if (!sel) return;
    octx.save(); octx.setTransform(matrix()); octx.drawImage(sel.edge, 0, 0); octx.restore();
    if (!PICKERS.includes(tool)) return;
    const g = grip(), cs = corners(), sp = spinner();
    octx.lineWidth = g / 6; octx.strokeStyle = '#2340ff'; octx.fillStyle = '#fff';
    outline(octx, cs); octx.stroke();
    for (const [x, y] of cs) { octx.beginPath(); octx.rect(x - g / 2, y - g / 2, g, g); octx.fill(); octx.stroke(); }
    octx.beginPath(); octx.arc(...sp, g * .65, 0, 7); octx.fillStyle = '#ffd21f'; octx.fill(); octx.stroke();
  }
  function rubber(pts) { // เส้นประระหว่างลากเลือก
    wipe(octx); outline(octx, pts); const g = grip() / 5;
    octx.lineWidth = g; octx.strokeStyle = '#fff'; octx.stroke(); octx.setLineDash([g * 4, g * 4]); octx.strokeStyle = '#000'; octx.stroke(); octx.setLineDash([]);
  }
  function deselect() { sel = null; wipe(octx); showOpts(); }
  function settle() { if (!sel?.base) return; const { placed } = sel; newSel(maskNow()); if (sel) sel.placed = placed; } // วางส่วนที่ย้ายลงถาวร แต่ยังเลือกพื้นที่ไว้
  function lift() { // แยกเลเยอร์เป็นส่วนที่เลือก (float) กับที่เหลือ (base)
    if (sel.base) return;
    const part = op => maskFrom(c => { c.drawImage(cur().cv, 0, 0); c.globalCompositeOperation = op; c.drawImage(sel.mask, 0, 0); });
    sel.float = part('destination-in'); sel.base = part('destination-out');
  }
  function paintSel(withFloat = true) {
    const c = cur().ctx; wipe(c); c.drawImage(sel.base, 0, 0);
    if (withFloat) { c.save(); c.imageSmoothingQuality = 'high'; c.setTransform(matrix()); c.drawImage(sel.float, 0, 0); c.restore(); }
  }
  function cutSel() { if (sel && !drag && editable(true)) { lift(); paintSel(false); commit(cur()); deselect(); } }
  function copySel() {
    if (!sel || drag) return;
    const M = maskNow(), pic = maskFrom(c => { c.drawImage(cur().cv, 0, 0); c.globalCompositeOperation = 'destination-in'; c.drawImage(M, 0, 0); });
    const L = makeLayer(freeName(), pic); layers.splice(++active, 0, L); commit(); setTool('select'); newSel(copyOf(M));
    toast('คัดลอกเป็นเลเยอร์ใหม่แล้ว');
  }
  function hitSel(p) { // กดโดนอะไรของกรอบ
    if (!sel) return;
    const near = q => Math.hypot(p[0] - q[0], p[1] - q[1]) < grip() * 1.3, k = corners().findIndex(near);
    if (near(spinner())) return 'spin';
    if (k >= 0) return k;
    const q = matrix().inverse().transformPoint({ x: p[0], y: p[1] });
    if (Math.abs(q.x - sel.cx) <= sel.w / 2 && Math.abs(q.y - sel.cy) <= sel.h / 2) return 'move';
  }
  function transform(p, shift) {
    const { mode, start, m0 } = drag, m = sel.m;
    if (mode === 'move') { m.x = m0.x + p[0] - start[0]; m.y = m0.y + p[1] - start[1]; }
    else if (mode === 'spin') { const a = Math.atan2(p[1] - m.y, p[0] - m.x) * 180 / Math.PI + 90; m.r = shift ? Math.round(a / 15) * 15 : a; }
    else { // มุม: มุมตรงข้ามอยู่กับที่, Shift = ยืดอิสระ
      const a = m0.r * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), hx = [-1, 1, 1, -1][mode] * sel.w, hy = [-1, -1, 1, 1][mode] * sel.h;
      const o = [m0.x - (co * hx * m0.sx - si * hy * m0.sy) / 2, m0.y - (si * hx * m0.sx + co * hy * m0.sy) / 2];
      const vx = co * (p[0] - o[0]) + si * (p[1] - o[1]), vy = -si * (p[0] - o[0]) + co * (p[1] - o[1]), dx = hx * m0.sx, dy = hy * m0.sy;
      const k = Math.max(.02, (vx * dx + vy * dy) / (dx * dx + dy * dy)), safe = v => Math.abs(v) < .02 ? .02 : v;
      m.sx = shift ? safe(vx / hx) : m0.sx * k; m.sy = shift ? safe(vy / hy) : m0.sy * k;
      m.x = o[0] + (co * hx * m.sx - si * hy * m.sy) / 2; m.y = o[1] + (si * hx * m.sx + co * hy * m.sy) / 2;
    }
    paintSel(); drawSel();
  }

  /* ---------- ลงสี ---------- */
  // ตำแหน่งเมาส์ -> พิกเซลบนภาพ (ย้อนการเลื่อน หมุน ซูม และกลับด้านของมุมมอง)
  const pos = e => {
    const [dx, dy] = fromCenter(e), a = -view.r * Math.PI / 180, x = dx - view.x, y = dy - view.y, k = W / parseFloat(getComputedStyle(paper).width) / view.k;
    return [(x * Math.cos(a) - y * Math.sin(a)) * k * view.flip + W / 2, (x * Math.sin(a) + y * Math.cos(a)) * k + H / 2];
  };
  const alphaOf = () => $('#alpha').value / 100;
  // ขอบเขตที่สีต่อเนื่องกัน: 1 = ข้างใน, 2 = ขอบ
  function region(same, x, y, everywhere) {
    const seen = new Uint8Array(W * H);
    if (everywhere) { for (let i = 0; i < seen.length; i++) if (same(i)) seen[i] = 1; return seen; }
    const stack = new Int32Array(W * H); let n = 1; stack[0] = y * W + x; seen[stack[0]] = 1;
    const visit = i => { if (!seen[i]) { if (same(i)) { seen[i] = 1; stack[n++] = i; } else seen[i] = 2; } };
    while (n) { const i = stack[--n], x = i % W; if (x) visit(i - 1); if (x < W - 1) visit(i + 1); if (i >= W) visit(i - W); if (i < W * (H - 1)) visit(i + W); }
    return seen;
  }
  const seenBy = () => ctxOf(flatten(W, H, layers)).getImageData(0, 0, W, H).data; // ภาพรวมที่ตาเห็น
  function sameColor(x, y, tol) {
    const d = seenBy(), o = (y * W + x) * 4, [r, g, b] = [d[o], d[o + 1], d[o + 2]];
    return i => Math.abs(d[i * 4] - r) <= tol && Math.abs(d[i * 4 + 1] - g) <= tol && Math.abs(d[i * 4 + 2] - b) <= tol;
  }

  // ลง buf ใส่เลเยอร์: ผ่านเนื้อกระดาษ, พื้นที่ที่เลือก, ความทึบ และล็อกสี
  function lay({ alpha = 1, grain, wet, glow, replace, op, over: keep, rect }) {
    const L = cur(), t = ctxOf(tmp), [x, y, r, b] = rect ? [Math.max(0, Math.floor(rect[0])), Math.max(0, Math.floor(rect[1])), Math.ceil(rect[2]), Math.ceil(rect[3])] : [0, 0, W, H];
    const clip = c => { c.save(); c.beginPath(); c.rect(x, y, r - x, b - y); c.clip(); };
    const put = (img, how) => { t.globalCompositeOperation = how; t.drawImage(img, 0, 0); };
    clip(t); t.clearRect(0, 0, W, H); put(buf, 'source-over');
    if (wet) { t.globalAlpha = .5; put(core, 'destination-out'); t.globalAlpha = 1; }
    if (glow) put(core, 'source-over');
    if (grain) { t.globalCompositeOperation = 'destination-in'; t.fillStyle = t.createPattern(paperGrain, 'repeat'); t.fillRect(0, 0, W, H); }
    if (sel) put(drag?.mask || maskNow(), 'destination-in');
    t.restore();
    const c = L.ctx; clip(c);
    if (replace && !L.alphaLock) { // เกลี่ยสี: แทนที่ภาพเดิม ไม่ใช่ทับ
      c.clearRect(0, 0, W, H);
      if (sel) { c.drawImage(L.snap, 0, 0); c.globalCompositeOperation = 'destination-out'; c.drawImage(drag?.mask || maskNow(), 0, 0); c.globalCompositeOperation = 'lighter'; }
      c.drawImage(tmp, 0, 0); return c.restore();
    }
    if (!keep) { c.clearRect(0, 0, W, H); c.drawImage(L.snap, 0, 0); }
    c.globalAlpha = replace ? 1 : alpha * alphaOf(); c.globalCompositeOperation = op || (L.alphaLock ? 'source-atop' : 'source-over'); c.drawImage(tmp, 0, 0); c.restore();
  }

  function drawShape([x0, y0], [x1, y1], square) {
    const c = ctxOf(buf); wipe(c); let w = x1 - x0, h = y1 - y0;
    if (square && shape === 'line') { const a = Math.round(Math.atan2(h, w) / (Math.PI / 12)) * Math.PI / 12, d = Math.hypot(w, h); x1 = x0 + Math.cos(a) * d; y1 = y0 + Math.sin(a) * d; }
    if (square && shape !== 'line') { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * (Math.sign(w) || 1); h = m * (Math.sign(h) || 1); }
    c.lineCap = c.lineJoin = 'round'; c.lineWidth = sizes.shape; c.strokeStyle = c.fillStyle = color;
    for (const M of mirrors()) {
    c.save(); c.setTransform(M); c.beginPath();
    if (shape === 'line') { c.moveTo(x0, y0); c.lineTo(x1, y1); }
    if (shape === 'rect') c.rect(x0, y0, w, h);
    if (shape === 'oval') c.ellipse(x0 + w / 2, y0 + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 7);
    if (shape === 'tri') { c.moveTo(x0 + w / 2, y0); c.lineTo(x0 + w, y0 + h); c.lineTo(x0, y0 + h); c.closePath(); }
    const at = (u, v) => [x0 + w * u, y0 + h * v], poly = pts => { pts.forEach(p => c.lineTo(...at(...p))); c.closePath(); };
    if (shape === 'star') poly(Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? .2 : .5; return [.5 + Math.cos(a) * r, .5 + Math.sin(a) * r]; }));
    if (shape === 'hex') poly([[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]]);
    if (shape === 'arrow') poly([[0, .3], [.6, .3], [.6, 0], [1, .5], [.6, 1], [.6, .7], [0, .7]]);
    if (shape === 'heart') { c.moveTo(...at(.5, 1)); c.bezierCurveTo(...at(-.35, .45), ...at(.15, -.3), ...at(.5, .22)); c.bezierCurveTo(...at(.85, -.3), ...at(1.35, .45), ...at(.5, 1)); c.closePath(); }
    $('#filled').checked && shape !== 'line' ? c.fill() : c.stroke();
    c.restore();
    }
    lay({});
  }

  // ไล่สี: ลากจากสีหลักไปสีรอง (หรือโปร่งใส)
  function drawGradient([x0, y0], [x1, y1]) {
    const c = ctxOf(buf), kind = $('#gradKind').value, fade = $('#gradEnd').value === 'fade';
    const g = kind === 'round' ? c.createRadialGradient(x0, y0, 0, x0, y0, Math.max(1, Math.hypot(x1 - x0, y1 - y0))) : c.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i <= 16; i++) g.addColorStop(i / 16, fade ? `rgba(${toRgb(color)},${1 - i / 16})` : mixLab(color, color2, i / 16));
    wipe(c); c.fillStyle = g; c.fillRect(0, 0, W, H); lay({});
  }

  // ถังสี: พื้นที่เททับของเดิม ส่วนขอบรองไว้ใต้เส้นเพื่อไม่ให้เหลือรอยขาว
  function bucket(x, y) {
    const hit = region(sameColor(x, y, +$('#tol').value), x, y, $('#everywhere').checked), c = ctxOf(buf);
    for (const [v, op] of [[1, null], [2, 'destination-over']]) {
      if (v === 2 && cur().alphaLock) break;
      wipe(c); c.globalCompositeOperation = 'source-over'; c.drawImage(maskOf(hit, v), 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
      lay({ op, over: v === 2 });
    }
    remember(color); commit(cur());
  }
  function eyedrop(x, y) {
    const d = ctxOf(flatten(W, H, layers)).getImageData(x, y, 1, 1).data;
    setColor('#' + [...d].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join(''));
  }
  function wand(x, y, add) { settle(); newSel(maskOf(region(sameColor(x, y, +$('#tol').value), x, y, $('#everywhere').checked)), add); }
  // แตะรูป = เลือกทั้งชิ้นนั้น จากเลเยอร์บนสุดที่มีสีตรงจุดที่แตะ
  function pickObject(x, y) {
    settle();
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i]; if (!L.visible || L.locked || ctxOf(L.snap).getImageData(x, y, 1, 1).data[3] < 12) continue;
      const d = ctxOf(L.snap).getImageData(0, 0, W, H).data; active = i; render();
      return newSel(maskOf(region(k => d[k * 4 + 3] > 4, x, y)));
    }
    deselect();
  }

  let raf = 0;
  function flush() { raf = 0; for (const { b } of drag?.B || []) { const r = b.rect; b.rect = null; if (r) lay({ ...drag.look, rect: r }); } }
  const stroke = (how, p, force) => { for (const { b, M } of drag.B) b[how](...world(...p, M), force); };
  const press = e => e.pointerType === 'pen' ? e.pressure : null;

  paper.addEventListener('pointerdown', e => {
    if (drag || busy || e.button) return;
    e.preventDefault(); closeMenu(); if (playing) return stop();
    const p = pos(e), [x, y] = p.map(Math.floor);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    if (tool === 'dropper') { eyedrop(x, y); return setTool(prevTool); }
    if (e.altKey && !PICKERS.includes(tool)) return eyedrop(x, y); // กด Alt ค้าง = ดูดสีชั่วคราว
    if (tool === 'text') return addText(p);
    const add = e.shiftKey || $('#addSel').checked, on = PICKERS.includes(tool) && !add && hitSel(p);
    if (on || on === 0) { if (!editable()) return; lift(); drag = { mode: on, m0: { ...sel.m } }; }
    else if (tool === 'wand') return wand(x, y, add);
    else if (PICKERS.includes(tool)) { settle(); if (!add) deselect(); drag = { pts: [p], add }; }
    else {
      if (!editable(tool === 'eraser')) return;
      if (tool === 'bucket') return bucket(x, y);
      drag = { mask: sel && maskNow() };
      if (sizes[tool] && tool !== 'shape') {
        const kind = tool === 'pen' ? style : tool;
        wipe(ctxOf(buf)); wipe(ctxOf(core)); drag.look = { ...BRUSHES[kind], op: tool === 'eraser' && 'destination-out' };
        const wet = kind === 'smudge' && wetCopy(cur().snap), under = kind === 'oil' && ctxOf(cur().snap).getImageData(0, 0, W, H);
        if (wet) ctxOf(buf).drawImage(cur().snap, 0, 0);
        drag.B = mirrors().map(M => ({ M, b: new Brush({ kind, size: sizes[tool], color, c: ctxOf(buf), core: ctxOf(core), under, wet, flow: alphaOf() }) }));
        drag.soft = p;
        if (e.shiftKey && lastEnd) { stroke('start', lastEnd, press(e)); stroke('to', p, press(e)); } else stroke('start', p, press(e));
        flush();
      }
      if (tool !== 'eraser' && tool !== 'smudge') remember(color);
    }
    Object.assign(drag, { id: e.pointerId, start: p, last: p }); paper.setPointerCapture(e.pointerId);
  });
  paper.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) {
      const p = pos(ev);
      if (p[0] === drag.last[0] && p[1] === drag.last[1]) continue;
      drag.last = p;
      if (drag.B) { const k = 1 - $('#steady').value * .095; drag.soft = drag.soft.map((v, i) => lerp(v, p[i], k)); stroke('to', drag.soft, press(ev)); }
      if (drag.pts && tool === 'lasso') drag.pts.push(p);
    }
    const p = drag.last, [a, b] = drag.start;
    if (drag.B) raf ||= requestAnimationFrame(flush);
    else if (drag.pts) { if (tool === 'select') drag.pts = [[a, b], [p[0], b], p, [a, p[1]]]; rubber(drag.pts); }
    else if (drag.m0) transform(p, e.shiftKey);
    else if (tool === 'gradient') drawGradient(drag.start, p);
    else drawShape(drag.start, p, e.shiftKey);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag, moved = g.last !== g.start && Math.hypot(g.last[0] - g.start[0], g.last[1] - g.start[1]) > (g.pts ? grip() / 2 : 0);
    if (g.B) { if (g.soft[0] !== g.last[0] || g.soft[1] !== g.last[1]) stroke('to', g.last, null); for (const { b } of g.B) b.end(); flush(); lastEnd = g.last; }
    drag = null;
    if (g.B || (!g.pts && moved)) return commit(cur());
    if (!g.pts) return;
    if (tool === 'select' && !moved) return pickObject(...g.start.map(Math.floor));
    if (g.pts.length > 3) return newSel(maskFrom(c => { outline(c, g.pts); c.fill(); }), g.add);
    drawSel();
  }
  paper.addEventListener('pointerup', endDrag);
  paper.addEventListener('pointercancel', endDrag);

  /* ---------- แอนิเมชัน ---------- */
  const MAX_FRAMES = 60; // shortcut: ทุกเฟรมอยู่ในแรมพร้อมกัน, ถ้าต้องการยาวกว่านี้ต้องเก็บเฟรมเป็นไฟล์แทน
  function renderFrames(sync, all) {
    frames.forEach((F, i) => {
      if (!F.btn) { F.btn = document.createElement('button'); F.btn.innerHTML = '<canvas width="96" height="60"></canvas><span></span>'; F.btn.onclick = () => goFrame(frames.indexOf(F)); }
      F.btn.setAttribute('aria-pressed', i === fi); F.btn.setAttribute('aria-label', 'เฟรม ' + (i + 1)); F.btn.lastChild.textContent = i + 1;
      if (all || i === fi || !F.drawn) { F.drawn = true; const k = Math.min(96 / W, 60 / H), c = ctxOf(F.btn.firstChild); c.fillStyle = '#fff'; c.fillRect(0, 0, 96, 60); c.drawImage(flatten(W, H, F.layers, k), (96 - W * k) / 2, (60 - H * k) / 2); }
    });
    sync($('#frames'), frames.map(F => F.btn));
    // กระดาษลอกลาย: เห็นเฟรมก่อนหน้าจาง ๆ
    const c = ctxOf(onion); wipe(c);
    if (onionOn && fi) { c.globalAlpha = .22; c.drawImage(flatten(W, H, frames[fi - 1].layers), 0, 0); c.globalAlpha = 1; }
    $('#frameDel').disabled = frames.length === 1; $('#fps').value = fps; $('#onion').checked = onionOn;
  }
  function goFrame(i) {
    if (drag || !frames[i]) return;
    stop(); settle(); if (sel) deselect();
    frames[fi].active = active; fi = history[step].fi = i; /* undo จะได้กลับมาเฟรมที่กำลังดูอยู่ */ ({ layers, active } = frames[fi]); render(); frames[fi].btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function addFrame(copy) {
    if (frames.length >= MAX_FRAMES) return toast(`ใส่ได้สูงสุด ${MAX_FRAMES} เฟรม`);
    stop(); if (sel) deselect(); frames[fi].active = active;
    const F = copy ? { layers: layers.map(L => makeLayer(L.name, L.cv, props(L))), active } : { layers: [makeLayer('เลเยอร์ 1')], active: 0 };
    frames.splice(++fi, 0, F); ({ layers, active } = F); commit(); F.btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function play() {
    if (playing) return stop();
    settle(); if (sel) deselect();
    const shots = frames.map(F => flatten(W, H, F.layers)), cv = makeCanvas(W, H), c = ctxOf(cv), t0 = performance.now(); let shown = -1;
    paper.append(cv); $('#play').textContent = 'หยุด';
    playing = { cv };
    (function tick(now) {
      if (!playing) return;
      const i = Math.floor(Math.max(0, now - t0) / 1000 * fps) % shots.length;
      if (i !== shown) { c.drawImage(shots[shown = i], 0, 0); frames.forEach((F, k) => F.btn.classList.toggle('now', k === i)); }
      playing.raf = requestAnimationFrame(tick);
    })(t0);
  }
  function stop() {
    if (!playing) return;
    cancelAnimationFrame(playing.raf); playing.cv.remove(); playing = null; $('#play').textContent = 'เล่น'; frames.forEach(F => F.btn.classList.remove('now'));
  }
  $('#play').onclick = play; $('#frameAdd').onclick = () => addFrame(); $('#frameCopy').onclick = () => addFrame(true);
  $('#frameDel').onclick = () => { stop(); if (sel) deselect(); frames.splice(fi, 1); fi = Math.max(0, fi - 1); ({ layers, active } = frames[fi]); commit(); };
  $('#fps').oninput = e => { fps = between(Math.round(+e.target.value) || 1, 1, 30); dirty = true; };
  $('#fps').onchange = () => render(); $('#onion').onchange = e => { onionOn = e.target.checked; render(); };
  const gifBlob = () => makeGif(W, H, frames.map(F => F.layers), fps, 720, i => toast(`กำลังสร้าง GIF ${i}/${frames.length}`));

  /* ---------- มุมมอง: ซูม เลื่อน หมุน กลับด้าน (ไม่เปลี่ยนตัวภาพ) ---------- */
  let tabbing = false; addEventListener('pointerdown', () => tabbing = false, true);
  const view = { x: 0, y: 0, k: 1, r: 0, flip: 1 }, stage = $('#stage'); let panKey = false;
  const unit = () => W / (paper.clientWidth * view.k); // 1 พิกเซลจอ = กี่พิกเซลภาพ
  const fromCenter = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  function turn(v) {
    if (drag) return;
    Object.assign(view, v); view.r %= 360;
    paper.style.transform = `translate(${view.x}px,${view.y}px) rotate(${view.r}deg) scale(${view.k * view.flip},${view.k})`;
    paper.style.setProperty('--k', view.k); paper.classList.toggle('sharp', unit() < .3); // ซูมมาก ๆ ให้เห็นพิกเซลคมชัด
    $('#fit').textContent = Math.round(view.k * 100) + '%'; $('#flipView').setAttribute('aria-pressed', view.flip < 0);
    drawSel();
  }
  const fit = () => turn({ x: 0, y: 0, k: 1, r: 0, flip: 1 });
  function zoom(by, [x, y] = [0, 0]) { const k = Math.max(.2, Math.min(24, view.k * by)), t = k / view.k; turn({ k, x: x - (x - view.x) * t, y: y - (y - view.y) * t }); }
  stage.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), fromCenter(e)); }, { passive: false });
  // เลื่อนกระดาษ: กด Space ค้างแล้วลาก หรือลากด้วยปุ่มกลางของเมาส์
  let pan = null;
  stage.addEventListener('pointerdown', e => {
    if (drag || !(panKey || e.button === 1)) return;
    e.preventDefault(); e.stopPropagation(); pan = [e.clientX - view.x, e.clientY - view.y]; stage.setPointerCapture(e.pointerId);
  }, true);
  stage.addEventListener('pointermove', e => { if (pan) turn({ x: e.clientX - pan[0], y: e.clientY - pan[1] }); });
  for (const n of ['pointerup', 'pointercancel']) stage.addEventListener(n, () => pan = null);
  const stopPan = () => { panKey = false; paper.style.cursor = ''; };
  addEventListener('keyup', e => { if (e.code === 'Space') stopPan(); }); addEventListener('blur', stopPan);
  $('#fit').onclick = fit; $('#zoomIn').onclick = () => zoom(1.25); $('#zoomOut').onclick = () => zoom(.8);
  $('#turnView').onclick = () => turn({ r: view.r + 15 }); $('#flipView').onclick = () => turn({ flip: -view.flip });
  $('#grid').onclick = e => { const on = paper.classList.toggle('grid'); e.currentTarget.setAttribute('aria-pressed', on); };

  /* ---------- สมมาตร: คืนรายการการสะท้อน/หมุนที่เส้นเดียวจะถูกวาดซ้ำ ---------- */
  function mirrors() {
    const kind = $('#mirror').value, at = (r, sx = 1, sy = 1) => new DOMMatrix().translateSelf(W / 2, H / 2).rotateSelf(r).scaleSelf(sx, sy).translateSelf(-W / 2, -H / 2);
    if (kind === 'x') return [at(0), at(0, -1)];
    if (kind === 'y') return [at(0), at(0, 1, -1)];
    if (kind === '4') return [at(0), at(0, -1), at(0, 1, -1), at(180)];
    if (kind === 'spin') return [0, 60, 120, 180, 240, 300].map(r => at(r));
    if (kind === 'star') return [0, 60, 120, 180, 240, 300].flatMap(r => [at(r), at(r, -1)]);
    return [at(0)];
  }
  $('#mirror').onchange = e => paper.dataset.mirror = e.target.value;

  /* ---------- ข้อความ: วางเป็นเลเยอร์ใหม่ แล้วย้าย ย่อ หมุนได้ ---------- */
  async function addText([x, y]) {
    $('#textIn').value = '';
    if (await openDialog($('#textDlg')) !== 'yes' || !$('#textIn').value.trim()) return;
    const lines = $('#textIn').value.trim().split('\n'), size = sizes.text, font = `600 ${size}px ${$('#textFont').value}`;
    try { await document.fonts.load(font, lines.join('')); } catch {}
    settle(); layers.splice(++active, 0, makeLayer(lines[0].slice(0, 20), maskFrom(c => {
      c.font = font; c.fillStyle = color; c.textBaseline = 'middle'; lines.forEach((l, i) => c.fillText(l, x, y + i * size * 1.45));
    }))); commit(); remember(color);
    const pic = cur().cv; setTool('select'); newSel(copyOf(pic)); if (sel) sel.placed = true;
  }

  // วงกลมบอกขนาดหัวแปรงตามเมาส์
  const ring = $('#ring');
  paper.addEventListener('pointermove', e => {
    const d = sizes[tool] * (tool === 'pen' && style === 'spray' ? 3 : 1) / unit();
    ring.hidden = !['pen', 'eraser', 'smudge'].includes(tool) || e.pointerType === 'touch';
    ring.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;width:${d}px;height:${d}px`;
  });
  paper.addEventListener('pointerleave', () => ring.hidden = true);

  /* ---------- แถบเครื่องมือ ---------- */
  const TOOLS = [
    ['pen', 'ปากกา', 'B', 'M3 19l1-5L15 3l4 4L8 18zM13 5l4 4'],
    ['eraser', 'ยางลบ', 'E', 'M8 18l-5-5 9-9 7 7-7 7zM7 9l7 7M8 18h11'],
    ['smudge', 'เกลี่ยสี', 'S', 'M8 19c-3-2-5-6-4-8l3 2V5a1.500 1.500 0 013 0v5l6 1c2 1 2 5 0 8zM14 5c2-2 4 1 6-1'],
    ['select', 'เลือก', 'V', 'M3 3h3M9 3h4M16 3h3v3M19 9v3M3 9v4M3 16v3h3M9 19h2M12 12l8 3-4 1-1 4z'],
    ['lasso', 'Lasso', 'L', 'M6 14C1 11 3 4 11 4s10 6 5 9-8 2-10 1zm0 0c-2 1-1 3 0 3s2 2 0 3'],
    ['wand', 'เลือกสี', 'W', 'M3 19L14 8M12 6l4 4M17 2v4M15 4h4M19 10v3M18 11h3M9 3v2M8 4h2'],
    ['bucket', 'ถังสี', 'G', 'M9 3l8 8-7 7-7-7 7-7M3 11h14M19 14s-2 2.500-2 3.500a2 2 0 004 0c0-1-2-3.500-2-3.500'],
    ['dropper', 'ดูดสี', 'I', 'M12 6l4 4M10 8l-7 7v4h4l7-7M13 7l3-3a2 2 0 013 3l-3 3'],
    ['gradient', 'ไล่สี', 'D', 'M3 4h16v14H3zM8 4v14M12 4v14M15 4v14M17 4v14'],
    ['shape', 'รูปร่าง', 'U', 'M3 3h10v10H3zM13 9a5 5 0 11-4 4'],
    ['text', 'ข้อความ', 'T', 'M4 7V4h14v3M11 4v14M8 18h6'],
  ];
  const SHAPES = [['line', 'เส้นตรง', 'M4 18L18 4'], ['rect', 'สี่เหลี่ยม', 'M3 5h16v12H3z'], ['oval', 'วงรี', 'M11 4a8 7 0 100 14 8 7 0 000-14'], ['tri', 'สามเหลี่ยม', 'M11 4l8 14H3z'],
    ['star', 'ดาว', 'M11 3l2.500 5.500 6 .5-4.500 4 1.500 6-5.500-3-5.500 3 1.500-6-4.500-4 6-.5z'], ['heart', 'หัวใจ', 'M11 19C2 12 3 4 8 4c2 0 3 2 3 3 0-1 1-3 3-3 5 0 6 8-3 15z'], ['arrow', 'ลูกศร', 'M3 8h9V4l7 7-7 7v-4H3z'], ['hex', 'หกเหลี่ยม', 'M7 4h8l4 7-4 7H7l-4-7z']];
  const STYLES = [['pen', 'ปากกา', 'M2 15C7 3 13 21 20 7'], ['pencil', 'ดินสอ', 'M2 15l3-5 2 6 3-8 2 7 3-8 2 6 3-6'], ['brush', 'พู่กัน', 'M2 15C7 3 13 21 20 7C15 17 8 8 2 15'],
    ['oil', 'สีน้ำมัน', 'M2 7c5-4 7 5 11 1s5-2 7-1M2 12c5-4 7 5 11 1s5-2 7-1M2 17c5-4 7 5 11 1s5-2 7-1'], ['water', 'สีน้ำ', 'M11 3s-6 7-6 11a6 6 0 0012 0c0-4-6-11-6-11z'],
    ['marker', 'เมจิก', 'M3 8h16M3 11h16M3 14h16'], ['nib', 'หัวตัด', 'M3 17l4-4 8-10 4-1-2 5-9 8z'], ['spray', 'สเปรย์', 'M11 11h.01M6 8h.01M15 7h.01M8 15h.01M16 14h.01M11 4h.01M4 12h.01M19 11h.01M12 18h.01'],
    ['air', 'แอร์บรัช', 'M11 7a4 4 0 100 8 4 4 0 000-8M11 2v1M11 19v1M2 11h1M19 11h1M5 5l.5.5M17 17l-.5-.5M17 5l-.5.5M5 17l.5-.5'], ['charcoal', 'แท่งถ่าน', 'M3 15l11-11 5 5L8 20H3zM7 12l4 4M11 8l3 3'], ['neon', 'นีออน', 'M12 2L5 12h5l-1 8 8-11h-6z'], ['pixel', 'พิกเซล', 'M4 14h4v4H4zM8 10h4v4H8zM12 6h4v4h-4zM16 2h4v4h-4z']];
  const SWATCHES = ['#15151f', '#ffffff', '#ff5a3c', '#ffd21f', '#1fa65a', '#2340ff', '#ff8fb8', '#8a5a3b'];
  $('#toolbar').innerHTML = TOOLS.map(([id, n, k, d]) => `<button data-tool="${id}" title="${n} (${k})">${icon(d)}${n}</button>`).join('');
  $('#shapes').innerHTML = SHAPES.map(([id, n, d]) => `<button data-shape="${id}" title="${n}" aria-label="${n}">${icon(d)}</button>`).join('');
  $('#swatches').innerHTML = SWATCHES.map(c => `<button data-color="${c}" style="--c:${c}" aria-label="สี ${c}"></button>`).join('') + `<button id="color" aria-expanded="false" aria-controls="mixer" title="เลือกสีขั้นสูงและผสมสี">สี</button><button id="swap" title="สลับกับสีรอง (X)" aria-label="สลับกับสีรอง"></button>`;
  $('#styles').innerHTML = STYLES.map(([id, n, d]) => `<button data-style="${id}" title="${n}">${icon(d)}${n}</button>`).join('');

  function showOpts() {
    const show = (id, on) => $(id).hidden = !on;
    show('#sizeBox', !!sizes[tool]); show('#steadyBox', ['pen', 'eraser'].includes(tool)); show('#mirrorBox', ['pen', 'eraser', 'smudge', 'shape'].includes(tool)); show('#gradBox', tool === 'gradient'); show('#shapes', tool === 'shape'); show('#fillBox', tool === 'shape');
    show('#styles', tool === 'pen');
    $('#size').value = $('#sizeNum').value = sizes[tool] || 1;
    const picking = PICKERS.includes(tool); show('#pickHelp2', picking && !sel); show('#wandBox', tool === 'wand' || tool === 'bucket'); show('#addBox', picking); show('#cut', !!sel && picking); show('#copy', !!sel && picking); show('#unsel', !!sel); show('#alphaBox', ['pen', 'eraser', 'shape', 'bucket', 'gradient', 'smudge'].includes(tool)); $('#alphaName').textContent = tool === 'smudge' ? 'แรงเกลี่ย' : 'ความทึบสี';
    $('#pickHelp2').textContent = { select: 'แตะรูปเพื่อเลือกทั้งชิ้น หรือลากกรอบคลุม', lasso: 'ลากวนรอบส่วนที่ต้องการ', wand: 'แตะสีที่ต้องการเลือก' }[tool] || '';
    show('#pickHelp', tool === 'dropper');
    document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    document.querySelectorAll('[data-style]').forEach(b => b.setAttribute('aria-pressed', b.dataset.style === style));
    document.querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === shape));
  }
  function setTool(t) {
    if (drag || t === tool) return;
    if (t === 'dropper' && tool !== 'dropper') prevTool = tool;
    tool = t; if (!PICKERS.includes(t)) sel?.placed ? (settle(), deselect()) : settle(); drawSel(); // รูปหรือข้อความที่เพิ่งวาง: เปลี่ยนเครื่องมือ = เลิกเลือก ไม่งั้นวาดนอกกรอบไม่ติด
    showOpts();
  }

  /* ---------- สีขั้นสูง ----------
     hsv = [เฉด 0-360, ความสด 0-1, ความสว่าง 0-1] เก็บแยกไว้ เพื่อให้เฉดไม่หายตอนเลือกดำหรือขาว */
  let hsv = [0, 0, 0], wells = ['#ffd21f', '#2340ff'], used = [];
  try { used = JSON.parse(localStorage.usedColors || '[]').filter(c => /^#[0-9a-f]{6}$/.test(c)); } catch {}
  const toRgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const toHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const hsvToHex = ([h, s, v]) => toHex([5, 3, 1].map(n => { const k = (n + h / 60) % 6; return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))); }));
  function hexToHsv(c) {
    const [r, g, b] = toRgb(c).map(v => v / 255), v = Math.max(r, g, b), d = v - Math.min(r, g, b);
    const h = !d ? hsv[0] : 60 * (v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return [h, v ? d / v : 0, v];
  }
  // ผสมแบบสีน้ำ (ไม่ใช่แบบแสง) เช่น เหลือง + น้ำเงิน = เขียว
  function blend(a, b, t) {
    const A = toRgb(a), B = toRgb(b), [, sa, va] = hexToHsv(a), [, sb, vb] = hexToHsv(b), mid = (x, y) => (x + (y - x) * t) * 0.75;
    const [h, s, v] = hexToHsv(toHex(A.map((v, i) => Math.max(v, 8) ** (1 - t) * Math.max(B[i], 8) ** t)));
    return hsvToHex([h, Math.max(s, Math.min(s * 2, mid(sa, sb))), Math.max(v, mid(va, vb))]); // ดันความสดขึ้น ไม่ให้สีผสมหม่น
  }

  // ผสมในระบบสี OKLab ซึ่งใกล้กับที่ตาเห็น ไล่สีแล้วช่วงกลางไม่หม่น
  const toLab = c => {
    const [r, g, b] = toRgb(c).map(v => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
  };
  const fromLab = ([L, a, b]) => {
    const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
    return toHex([4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(v => 255 * between(v > .0031308 ? 1.055 * v ** (1 / 2.4) - .055 : 12.92 * v, 0, 1)));
  };
  const mixLab = (a, b, t) => { const A = toLab(a), B = toLab(b); return t <= 0 ? a : t >= 1 ? b : fromLab(A.map((v, i) => lerp(v, B[i], t))); };

  // สีที่เข้ากัน: หมุนบนวงล้อสีของจิตรกร (แดงตรงข้ามเขียว) ไม่ใช่วงล้อแสงของจอ
  const WHEEL = [[0, 0], [60, 35], [120, 60], [180, 120], [240, 215], [300, 275], [360, 360]];
  const along = (v, i, o) => { const n = WHEEL.findIndex((p, j) => j && v <= p[i]), a = WHEEL[n - 1], b = WHEEL[n]; return a[o] + (v - a[i]) / (b[i] - a[i]) * (b[o] - a[o]); };
  const rotate = d => hsvToHex([along((along(hsv[0] % 360, 1, 0) + d + 360) % 360, 0, 1), hsv[1], hsv[2]]);
  const MATCH = { ตรงข้าม: [0, 180], ข้างเคียง: [-60, -30, 0, 30, 60], สามเส้า: [0, 120, 240], ตรงข้ามแยก: [0, 150, 210], สี่สี: [0, 90, 180, 270] };
  function drawMatches() {
    $('#matches').innerHTML = MATCH[$('#match').value].map(d => { const c = d ? rotate(d) : color; return chip(c, `data-color="${c}"`, 'สีที่เข้ากัน'); }).join('');
    $('#shades').innerHTML = [.75, .5, .25].map(t => mixLab(color, '#0d1030', t)).concat(color, [.25, .5, .75].map(t => mixLab(color, '#fffbe8', t))).map(c => chip(c, `data-color="${c}"`, 'เงาและแสง')).join('');
  }
  function swapColors() { const c = color; color = color2; color2 = c; setColor(color); }

  function setColor(c, keep) {
    color = c; hsv = keep || hexToHsv(c);
    const [h, s, v] = hsv, sv = $('#sv');
    $('#color').style.setProperty('--c', c); $('#color').dataset.value = c;
    sv.style.setProperty('--h', h); sv.firstElementChild.style.cssText = `left:${s * 100}%;top:${(1 - v) * 100}%;background:${c}`;
    $('#hue').value = h; $('#sat').value = s * 100; $('#val').value = v * 100;
    $('#sat').style.background = `linear-gradient(90deg,${hsvToHex([h, 0, v])},${hsvToHex([h, 1, v])})`; $('#val').style.background = `linear-gradient(90deg,#000,${hsvToHex([h, s, 1])})`;
    $('#swap').style.setProperty('--c', color2); drawMatches();
    if (document.activeElement !== $('#hex')) $('#hex').value = c;
  }
  const chip = (c, attr, label) => `<button ${attr} style="--c:${c}" aria-label="${label} ${c}" title="${label} ${c}"></button>`;
  function drawMixer() {
    const steps = [1, 2, 3, 4, 5, 6, 7].map(i => blend(...wells, i / 8));
    $('#mix').innerHTML = chip(wells[0], 'data-well="0"', 'ช่องซ้าย') + steps.map(c => chip(c, `data-color="${c}"`, 'สีผสม')).join('') + chip(wells[1], 'data-well="1"', 'ช่องขวา');
    $('#used').innerHTML = used.map(c => chip(c, `data-color="${c}"`, 'สี')).join('') || '<small>ยังไม่มี</small>';
  }
  function remember(c) {
    if (used[0] === c) return;
    used = [c, ...used.filter(u => u !== c)].slice(0, 16);
    try { localStorage.usedColors = JSON.stringify(used); } catch {}
    drawMixer();
  }
  const setHsv = v => setColor(hsvToHex(v), v);
  $('#hue').oninput = $('#sat').oninput = $('#val').oninput = () => setHsv([+$('#hue').value, $('#sat').value / 100, $('#val').value / 100]);
  $('#hex').oninput = e => { const c = '#' + e.target.value.trim().replace('#', '').toLowerCase(); if (/^#[0-9a-f]{6}$/.test(c)) setColor(c); };
  $('#hex').onblur = e => e.target.value = color;
  const svMove = e => { const r = $('#sv').getBoundingClientRect(), k = v => Math.max(0, Math.min(1, v)); setHsv([hsv[0], k((e.clientX - r.left) / r.width), 1 - k((e.clientY - r.top) / r.height)]); };
  $('#sv').onpointerdown = e => { $('#sv').setPointerCapture(e.pointerId); svMove(e); };
  $('#sv').onpointermove = e => { if (e.buttons) svMove(e); };
  function toggleMixer(on) { $('#mixer').hidden = !on; $('#color').setAttribute('aria-expanded', on); if (on) { drawMixer(); popOpen($('#mixer')); } }
  $('#color').onclick = () => toggleMixer($('#mixer').hidden);
  $('#mixer').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.well) { wells[b.dataset.well] = color; drawMixer(); }
    if (b.dataset.color) setColor(b.dataset.color);
  });
  // เริ่มวาดเมื่อไหร่ กล่องสีจะปิดเอง
  paper.addEventListener('pointerdown', () => { if (!$('#pin').checked) toggleMixer(false); });
  $('#swap').onclick = swapColors;
  $('#match').innerHTML = Object.keys(MATCH).map(n => `<option>${n}</option>`).join(''); $('#match').onchange = drawMatches;
  $('#pages').onclick = e => {
    const page = e.target.closest('button')?.dataset.page; if (!page) return;
    for (const b of $('#pages').children) { b.setAttribute('aria-pressed', b.dataset.page === page); $('#' + b.dataset.page).hidden = b.dataset.page !== page; }
  };

  /* ---------- จานสี: ชุดสำเร็จรูป สีของฉัน และสีที่ดึงจากภาพ ---------- */
  const PALETTES = { ผิว: ['#fbe3d3', '#f3c6a5', '#e0a27c', '#c68059', '#9c5a3c', '#6f3b28', '#45231a', '#e88f86'], พาสเทล: ['#ffd6e0', '#ffe5b4', '#fdf6b2', '#c8f2d0', '#bfe6ff', '#d5ccff', '#f4c8f0', '#fffaf3'],
    พระอาทิตย์ตก: ['#2b1b4d', '#5c2a75', '#a8346e', '#e2504f', '#ff8a47', '#ffc05c', '#ffe9a8', '#3d5a9c'], ป่า: ['#12281c', '#1f4a2e', '#3b7340', '#6b9c4b', '#a9c46c', '#e0dc9a', '#7a5a36', '#46331f'],
    ทะเล: ['#071a35', '#0c3c66', '#12699a', '#1c9bc0', '#5fcbd6', '#b5ecea', '#f3e4bf', '#d8b27e'], นีออน: ['#0b0b17', '#ff2d95', '#ff7a1a', '#f7ff1f', '#35ff6b', '#16e8ff', '#4b5bff', '#b53cff'],
    วินเทจ: ['#33302b', '#6b4f3f', '#a4553d', '#d08c48', '#e4c17a', '#8a9a6f', '#4f7274', '#efe5cc'], ขาวดำ: ['#000000', '#242424', '#494949', '#6e6e6e', '#939393', '#b8b8b8', '#dddddd', '#ffffff'] };
  let own = []; try { own = JSON.parse(localStorage.myColors || '[]').filter(c => /^#[0-9a-f]{6}$/.test(c)); } catch {}
  const chips = (list, label) => list.map(c => chip(c, `data-color="${c}"`, label)).join('');
  function drawPalette() { $('#ready').innerHTML = chips(PALETTES[$('#palette').value], 'สี'); }
  function setOwn(list) { own = list.slice(0, 48); try { localStorage.myColors = JSON.stringify(own); } catch {} $('#own').innerHTML = chips(own, 'สีของฉัน') || '<small>ยังไม่มี กด “เก็บสีนี้” เพื่อเริ่ม</small>'; }
  $('#palette').innerHTML = Object.keys(PALETTES).map(n => `<option>${n}</option>`).join(''); $('#palette').onchange = drawPalette; drawPalette(); setOwn(own);
  $('#ownAdd').onclick = () => setOwn([color, ...own.filter(c => c !== color)]);
  $('#ownDel').onclick = () => setOwn(own.filter(c => c !== color));
  $('#fromPic').onclick = () => {
    const cv = flatten(W, H, layers, Math.min(1, 200 / Math.max(W, H)));
    $('#picked').innerHTML = chips([...new Set(gifenc.quantize(ctxOf(cv).getImageData(0, 0, cv.width, cv.height).data, 16).map(c => toHex(c.slice(0, 3))))], 'สีจากภาพ');
  };


  /* ---------- ผสมสีสมจริง: หยดสีจากหลอดลงจาน ---------- */
  const TUBES = [['ขาว', '#f7f7f2'], ['เหลืองเลมอน', '#fce300'], ['เหลืองอมส้ม', '#ffb000'], ['เหลืองดิน', '#c98a2b'], ['แดงสด', '#e32a1c'], ['แดงเลือดนก', '#8e1230'], ['ม่วงแดง', '#c2187a'],
    ['น้ำเงินเข้ม', '#1a2fa0'], ['ฟ้า', '#0083c4'], ['เขียวมรกต', '#00755e'], ['น้ำตาลไหม้', '#5b3a24'], ['ดำ', '#1b1b1d']];
  let drops = []; // [{c: สี, n: จำนวนหยด}]
  $('#tubes').innerHTML = TUBES.map(([n, c]) => `<button data-tube="${c}" style="--c:${c}" title="${n}" aria-label="หยด${n}"></button>`).join('') + '<button data-tube="" id="tubeNow" title="สีที่ใช้อยู่" aria-label="หยดสีที่ใช้อยู่">+</button>';
  function drawDrops() {
    $('#drops').innerHTML = drops.map((d, i) => `<button data-drop="${i}" style="--c:${d.c}" title="กดเพื่อเอาออก 1 หยด" aria-label="${d.c} ${d.n} หยด กดเพื่อเอาออก 1 หยด">${d.n}</button>`).join('') || '<small>กดหลอดสีด้านบนเพื่อหยดลงจาน กดซ้ำ = เพิ่มหยด</small>';
    $('#dropsClear').disabled = !drops.length;
    if (drops.length) setColor(spectral.mix(...drops.map(d => [new spectral.Color(d.c), d.n])).toString().slice(0, 7).toLowerCase());
  }
  $('#mixer').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tube != null) { const c = b.dataset.tube || color, d = drops.find(d => d.c === c); d ? d.n++ : drops.push({ c, n: 1 }); drawDrops(); }
    if (b.dataset.drop) { const d = drops[b.dataset.drop]; if (!--d.n) drops.splice(b.dataset.drop, 1); drawDrops(); }
    if (b.id === 'dropsClear') { drops = []; drawDrops(); }
    if (b.dataset.mixmode) for (const m of ['easy', 'real']) { $('#' + m).hidden = m !== b.dataset.mixmode; $(`[data-mixmode=${m}]`).setAttribute('aria-pressed', m === b.dataset.mixmode); }
  });
  drawDrops();

  $('#tools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    if (b.dataset.style) { style = b.dataset.style; showOpts(); }
    if (b.dataset.shape) { shape = b.dataset.shape; showOpts(); }
    if (b.dataset.color) setColor(b.dataset.color);
  });
  const setSize = v => { if (sizes[tool]) sizes[tool] = Math.max(1, Math.min(200, Math.round(v) || 1)); };
  $('#size').oninput = e => { setSize(e.target.value); $('#sizeNum').value = sizes[tool]; };
  $('#sizeNum').oninput = e => { setSize(e.target.value); $('#size').value = sizes[tool]; };
  $('#sizeNum').onchange = showOpts;
  $('#alpha').oninput = e => $('#alphaOut').value = e.target.value + '%';
  $('#cut').onclick = cutSel; $('#copy').onclick = copySel; $('#unsel').onclick = deselect;

  /* ---------- จัดการเลเยอร์ ---------- */
  $('#dup').onclick = () => { settle(); const L = cur(); layers.splice(++active, 0, makeLayer(L.name + ' สำเนา', L.cv, { ...props(L), locked: false })); commit(); };
  $('#merge').onclick = () => {
    const top = cur(), low = layers[active - 1]; if (!low) return toast('ไม่มีเลเยอร์ด้านล่างให้รวม');
    if (top.locked || low.locked) return toast('ปลดล็อกทั้งสองเลเยอร์ก่อนรวม');
    if (!top.visible || !low.visible) return toast('แสดงทั้งสองเลเยอร์ก่อนรวม');
    if (sel) deselect();
    low.ctx.save(); low.ctx.globalAlpha = top.opacity; low.ctx.globalCompositeOperation = top.blend; low.ctx.drawImage(top.cv, 0, 0); low.ctx.restore();
    layers.splice(active--, 1); commit(low);
  };
  // พลิกเฉพาะส่วนที่เลือก หรือทั้งเลเยอร์ถ้าไม่ได้เลือก
  function mirrorLayer(x, y) {
    if (drag || !editable()) return;
    if (sel) { lift(); sel.m.sx *= x; sel.m.sy *= y; sel.m.r *= -1; paintSel(); drawSel(); }
    else { const L = cur(), c = L.ctx; wipe(c); c.save(); c.translate(x < 0 ? W : 0, y < 0 ? H : 0); c.scale(x, y); c.drawImage(L.snap, 0, 0); c.restore(); }
    commit(cur());
  }
  $('#flipX').onclick = () => mirrorLayer(-1, 1); $('#flipY').onclick = () => mirrorLayer(1, -1);

  // ปรับสี: ดูผลสดบนเลเยอร์ (หรือเฉพาะส่วนที่เลือก) ก่อนกดใช้
  const TUNE = ['tHue', 'tSat', 'tLight', 'tContrast', 'tWarm'];
  function tuned(src, [hue, sat, light, con, warm]) {
    const out = new ImageData(new Uint8ClampedArray(src.data), W, H), d = out.data, a = hue * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), s = 1 + sat / 100, k = con < 0 ? 1 + con / 100 : 1 + con / 40, add = 128 - 128 * k + light * 1.6;
    const l = [.213, .715, .072], turn = [[-.213, -.715, .928], [.143, .140, -.283], [-.787, .715, .072]]; // หมุนเฉดโดยคงความสว่าง (สูตรเดียวกับ hue-rotate)
    const hueM = l.map((_, i) => l.map((lj, j) => lj + co * ((i === j) - lj) + si * turn[i][j]));
    const M = l.map((_, i) => l.map((lj, j) => k * (lj + s * (hueM[i][j] - lj)))), w = [warm * .5, warm * .1, -warm * .5];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const r = d[i], g = d[i + 1], b = d[i + 2]; for (let c = 0; c < 3; c++) d[i + c] = M[c][0] * r + M[c][1] * g + M[c][2] * b + add + w[c]; }
    return out;
  }
  $('#tune').onclick = async () => {
    if (drag || !editable()) return;
    settle(); const L = cur(), src = ctxOf(L.snap).getImageData(0, 0, W, H), read = () => TUNE.map(id => +$('#' + id).value);
    let wait = 0;
    const show = () => { wait = 0; const c = ctxOf(tmp); c.putImageData(tuned(src, read()), 0, 0); wipe(L.ctx); L.ctx.save();
      if (sel) { c.globalCompositeOperation = 'destination-in'; c.drawImage(sel.mask, 0, 0); c.globalCompositeOperation = 'source-over'; L.ctx.drawImage(L.snap, 0, 0); L.ctx.globalCompositeOperation = 'source-atop'; }
      L.ctx.drawImage(tmp, 0, 0); L.ctx.restore(); };
    for (const id of TUNE) { $('#' + id).value = 0; $('#' + id).oninput = () => wait ||= requestAnimationFrame(show); }
    const ok = await openDialog($('#tuneDlg')); cancelAnimationFrame(wait);
    if (ok === 'yes' && read().some(Boolean)) { show(); return commit(L); }
    wipe(L.ctx); L.ctx.drawImage(L.snap, 0, 0);
  };

  $('#undo').onclick = () => travel(-1); $('#redo').onclick = () => travel(1);

  $('#add').onclick = () => { settle(); layers.splice(++active, 0, makeLayer(freeName())); commit(); };
  $('#del').onclick = () => { if (sel) deselect(); layers.splice(active, 1); active = Math.max(0, active - 1); commit(); };
  const shift = d => { settle(); const [l] = layers.splice(active, 1); layers.splice(active += d, 0, l); commit(); };
  $('#up').onclick = () => shift(1); $('#down').onclick = () => shift(-1);
  $('#blend').onchange = e => { cur().blend = e.target.value; commit(); };
  $('#layerAlpha').oninput = e => cur().cv.style.opacity = e.target.value / 100;
  $('#layerAlpha').onchange = e => { cur().opacity = e.target.value / 100; commit(); };
  $('#alphaLock').onchange = e => { cur().alphaLock = e.target.checked; commit(); };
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
    const all = frames.flatMap((F, frame) => F.layers.map(L => ({ L, frame })));
    const file = { id: fileId || newId(), name: fileName, w: W, h: H, openedAt: Date.now(), ...(anim && { mode: 'anim', fps }) };
    [file.thumb, file.layers] = await Promise.all([makeThumb(W, H, frames[0].layers), Promise.all(all.map(async ({ L, frame }) => ({ ...props(L), frame, blob: await toBlob(L.cv) })))]);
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
  // นำเข้ารูปเป็นเลเยอร์ใหม่ ย่อให้พอดีกระดาษ แล้วเลือกไว้ให้ย้าย ย่อ หมุน ได้ทันที
  function addImage(img) {
    const k = Math.min(1, W / img.width, H / img.height), box = [(W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k].map(Math.round);
    settle(); layers.splice(++active, 0, makeLayer('รูปภาพ', maskFrom(c => { c.imageSmoothingQuality = 'high'; c.drawImage(img, ...box); }))); commit();
    setTool('select'); newSel(maskFrom(c => c.fillRect(...box))); sel.placed = true;
    toast('ลากรูปเพื่อย้าย ลากมุมเพื่อย่อขยาย ลากจุดเหลืองเพื่อหมุน');
  }
  $('#importPng').onclick = () => pickFile(addImage, 'image/png,image/jpeg,image/webp', createImageBitmap);
  async function saveAs() {
    $('#asName').value = fileName; $('#asGif').hidden = !anim;
    const kind = await openDialog($('#asDlg')); if (!kind) return;
    const name = $('#asName').value.trim() || fileName, safe = name.replace(/[\\/:*?"<>|]/g, '_');
    if (kind === 'copy') {
      const old = [fileId, fileName]; fileId = null; fileName = name;
      if (!await save()) { [fileId, fileName] = old; render(); }
    }
    if (kind === 'json') download(safe + '.json', await projectBlob({ ...await pack(), name }));
    if (kind === 'png') download(safe + '.png', await toBlob(flatten(W, H, layers)));
    if (kind === 'gif') { busy = true; try { download(safe + '.gif', await gifBlob()); } finally { busy = false; } }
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
    goIndex();
  };
  addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

  addEventListener('keydown', e => {
    if ($('dialog[open]')) return;
    const k = e.code.replace('Key', '');  // ใช้ตำแหน่งปุ่ม เพื่อให้ใช้ได้แม้คีย์บอร์ดเป็นภาษาไทย
    if (e.ctrlKey || e.metaKey) {
      const f = { Z: () => travel(e.shiftKey ? 1 : -1), Y: () => travel(1), S: () => e.shiftKey ? saveAs() : save(), O: openOther, J: copySel, D: deselect }[k];
      if (f) { e.preventDefault(); f(); }
      return;
    }
    if (e.target.matches('input[type=text],input[type=number]')) return; // กำลังพิมพ์อยู่ ไม่ใช่คีย์ลัด
    if (e.code.startsWith('Bracket') && sizes[tool]) { setSize(sizes[tool] + (k === 'BracketRight' ? 1 : -1) * Math.max(1, sizes[tool] >> 3)); showOpts(); }
    // คนที่ใช้ Tab เลือกปุ่ม ยังกด Space ที่ปุ่มได้
    if (e.code === 'Tab') tabbing = true;
    if (e.code === 'Space' && !(tabbing && document.activeElement !== document.body)) { e.preventDefault(); document.activeElement.blur(); panKey = true; paper.style.cursor = 'grab'; }
    const v = { X: swapColors, H: () => turn({ flip: -view.flip }), R: () => turn({ r: view.r + (e.shiftKey ? -15 : 15) }), Digit0: fit, Equal: () => zoom(1.25), Minus: () => zoom(.8) }[k]; if (v && !e.altKey) v();
    if (e.code === 'Escape') { closeMenu(); toggleMixer(false); if (!drag) deselect(); }
    if (e.code === 'Delete' || e.code === 'Backspace') cutSel();
    if (anim) { if (e.code === 'Comma') goFrame(fi - 1); if (e.code === 'Period') goFrame(fi + 1); if (k === 'P') play(); }
    const t = TOOLS.find(t => t[2] === k); if (t && !e.altKey) setTool(t[0]);
  });

  /* ---------- เปิดงาน ---------- */
  async function load(id) {
    let file = null, bitmaps;
    stop?.();
    if (id && id !== 'new' && id !== 'anim') try {
      file = await store.get(id);
      bitmaps = await Promise.all(file.layers.map(l => createImageBitmap(l.blob)));
    } catch (e) { console.error(e); file = null; toast('เปิดงานนี้ไม่ได้ จึงเริ่มกระดาษใหม่ให้'); }
    anim = file ? file.mode === 'anim' : id === 'anim'; fps = file?.fps || 8;
    [W, H] = file ? [file.w, file.h] : anim ? [960, 600] : innerHeight > innerWidth ? [1000, 1300] : [1600, 1000];
    fileId = file?.id; fileName = file?.name || (anim ? 'แอนิเมชันใหม่' : 'งานใหม่');
    paper.style.setProperty('--r', W / H); $('#timeline').hidden = !anim;
    [over, buf, core, tmp, onion] = Array.from({ length: 5 }, () => makeCanvas(W, H)); octx = ctxOf(over);
    frames = [];
    if (file) file.layers.forEach((l, i) => { const { blob, frame = 0, name, ...more } = l; (frames[frame] ||= { layers: [] }).layers.push(makeLayer(name, bitmaps[i], more)); });
    else frames = [{ layers: [makeLayer('เลเยอร์ 1')] }];
    frames = frames.filter(Boolean); frames.forEach(F => F.active = F.layers.length - 1);
    fi = 0; ({ layers, active } = frames[0]); sel = null; dirty = false;
    // shortcut: undo ใช้แรมไม่เกินราว 250MB (5-40 ขั้น), เก็บเฉพาะส่วนที่เปลี่ยนถ้าต้องการมากกว่านี้
    maxSteps = Math.max(5, Math.min(40, Math.floor(250e6 / (W * H * 4))));
    lastEnd = null; fit(); history = [state()]; step = 0; showOpts(); render(true);
    if (file) store.put({ ...file, openedAt: Date.now() }).catch(console.error); // ให้ขึ้นเป็นงานล่าสุด
  }
  setColor(color); load(location.hash.slice(1));
}
