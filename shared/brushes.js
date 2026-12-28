/* ============================================================
   brushes.js : เครื่องยนต์หัวแปรง ใช้ในกระดานวาด (board.js)

   const b = new Brush({ kind: 'pencil', size: 8, color: '#15151f', c: ctx });
   b.start(x, y, แรงกด)  ->  b.to(x, y, แรงกด) หลาย ๆ ครั้ง  ->  b.end()
   แรงกด = 0-1 จากปากกาจอ หรือ null ถ้าเป็นเมาส์ (จะคิดจากความเร็วแทน: ยิ่งเร็วยิ่งบาง)

   อยากเพิ่มหัวแปรงใหม่: เพิ่มใน BRUSHES (ค่าตอนลงกระดาษ) และเพิ่มฟังก์ชันชื่อเดียวกันใน Brush
   ============================================================ */

// alpha = ความทึบของทั้งเส้น, grain = เห็นเนื้อกระดาษ, wet = ขอบสีเข้มแบบสีน้ำ, gap = ระยะห่างแต่ละจุด (เทียบกับขนาด)
const BRUSHES = {
  pen: { alpha: 1, gap: .1 }, pencil: { alpha: .95, grain: true, gap: .12 }, brush: { alpha: 1, gap: .1 }, oil: { alpha: 1, gap: .1 },
  water: { alpha: .62, wet: true, gap: .15 }, marker: { alpha: .45, gap: .2 }, nib: { alpha: 1, gap: .1 }, spray: { alpha: 1, gap: .25 }, eraser: { alpha: 1, gap: .2 },
  air: { alpha: 1, gap: .06 }, charcoal: { alpha: .95, grain: true, gap: .09 }, neon: { alpha: 1, glow: true, gap: .12 }, pixel: { alpha: 1, gap: .3 }, smudge: { alpha: 1, replace: true, gap: .1 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const between = (v, a, b) => Math.max(a, Math.min(b, v));
const hexRgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

// เนื้อกระดาษ: จุดรบกวนหลายขนาดซ้อนกัน ต่อขอบกันสนิท
const paperGrain = (() => {
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const im = new ImageData(N, N), sum = new Float32Array(N * N);
  for (const [cell, amt] of [[2, .45], [4, .35], [16, .2]]) {
    const g = N / cell, r = Array.from({ length: g * g }, Math.random), at = (x, y) => r[(y % g) * g + x % g];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / cell, v = y / cell, i = u | 0, j = v | 0;
      sum[y * N + x] += amt * lerp(lerp(at(i, j), at(i + 1, j), u - i), lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
    }
  }
  sum.forEach((s, i) => im.data[i * 4 + 3] = 255 * between((s - .36) * 4.5, .06, 1));
  cv.getContext('2d').putImageData(im, 0, 0);
  return cv;
})();

// ผสมสีน้ำมันแบบเร็ว: Kubelka-Munk ทีละช่องสี (สูตรเดียวกับเม็ดสีจริงแบบย่อ)
function mixPaint(a, b, t) {
  const ks = v => { const r = between(v / 255, .02, .99); return (1 - r) ** 2 / (2 * r); };
  return a.map((v, i) => { const k = lerp(ks(v), ks(b[i]), t); return 255 * (1 + k - Math.sqrt(k * k + 2 * k)); });
}

// สำเนาภาพแบบทศนิยม (คูณความทึบไว้แล้ว) ให้หัวเกลี่ยสีใช้
function wetCopy(cv) {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, px = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a) { px[i] = d[i] * a / 255; px[i + 1] = d[i + 1] * a / 255; px[i + 2] = d[i + 2] * a / 255; px[i + 3] = a; } }
  return { px, w: cv.width, h: cv.height };
}

class Brush {
  // under = ImageData ของเลเยอร์ก่อนวาด (ให้สีน้ำมันลากสีเดิมมาผสม), core = canvas เสริมของสีน้ำ
  // wet, flow = ใช้กับ smudge: ภาพที่กำลังเกลี่ย (ดู wetCopy) และความแรง 0-1
  constructor({ kind, size, color, c, core, under, wet, flow }) {
    Object.assign(this, { kind, size, color, c, core, under, wet, flow, rgb: hexRgb(color), dist: 0, force: .55, dir: null });
    for (const x of [c, core]) if (x) { x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = color; }
    if (kind === 'neon') core.strokeStyle = `rgb(${this.rgb.map(v => Math.round(lerp(v, 255, .82)))})`;
    if (['pencil', 'air', 'neon', 'charcoal'].includes(kind)) { // หัวดินสอ: วงกลมขอบนุ่ม
      const s = this.tip = document.createElement('canvas'); s.width = s.height = 64;
      const g = s.getContext('2d'), f = g.createRadialGradient(32, 32, 0, 32, 32, 32), [r, gg, b] = this.rgb;
      f.addColorStop(0, `rgba(${r},${gg},${b},1)`); kind === 'air' || kind === 'neon' ? f.addColorStop(.5, `rgba(${r},${gg},${b},.28)`) : f.addColorStop(.65, `rgba(${r},${gg},${b},.75)`); f.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      g.fillStyle = f; g.fillRect(0, 0, 64, 64);
      if (kind === 'charcoal') { // เจาะให้พรุนเหมือนแท่งถ่าน
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
        for (let i = 420; i--;) g.fillRect(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 3, 1 + Math.random() * 3);
      }
    }
    if (kind === 'brush' || kind === 'oil') { // ขนแปรงแต่ละเส้น: ตำแหน่ง ความหนา ปริมาณสี ไม่เท่ากัน
      const n = Math.round(between(size * 1.3, 7, 64));
      this.hairs = Array.from({ length: n }, (_, i) => {
        const shade = kind === 'oil' ? (Math.random() - .5) * 46 : (Math.random() - .5) * 14;
        return { o: (i + Math.random()) / n * 2 - 1, lag: (Math.random() - .5) * .5, w: size / n * (1.3 + Math.random() * 1.6), ink: .5 + Math.random(), a: .45 + Math.random() * .55, rgb: this.rgb.map(v => between(v + shade, 0, 255)) };
      });
    }
  }
  start(x, y, p) { this.last = this.mid = [x, y]; if (p != null) this.force = p; this.run([x, y], [x, y], [x, y], p); }
  // ลากโค้งผ่านจุดกึ่งกลางของแต่ละช่วง เส้นจึงเนียนแม้เมาส์กระตุก
  to(x, y, p) { const q = this.last, m = [(x + q[0]) / 2, (y + q[1]) / 2]; this.run(this.mid, q, m, p); this.mid = m; this.last = [x, y]; }
  end() { this.run(this.mid, this.last, this.last, null); }

  grow(x, y) { // จำกรอบที่เปลี่ยน จะได้วาดใหม่เฉพาะส่วนนั้น
    const d = this.size * 1.7 + 6, r = this.rect ||= [x, y, x, y];
    this.rect = [Math.min(r[0], x - d), Math.min(r[1], y - d), Math.max(r[2], x + d), Math.max(r[3], y + d)];
  }
  run(a, q, b, p) {
    for (const v of [a, q, b]) this.grow(...v);
    const len = Math.hypot(q[0] - a[0], q[1] - a[1]) + Math.hypot(b[0] - q[0], b[1] - q[1]);
    const n = Math.max(1, Math.ceil(len / Math.max(1, this.size * BRUSHES[this.kind].gap))), want = p ?? between(1.05 - len / 70, .3, .95);
    let [x0, y0] = a;
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * q[0] + t * t * b[0], y = (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * q[1] + t * t * b[1];
      this.dist += len / n; this.force += (want - this.force) * .08;
      if (len > .5) { // หันขนแปรงตามทิศที่ลาก แบบค่อย ๆ หัน
        const ang = Math.atan2(y - y0, x - x0); this.dir ??= ang;
        this.dir += Math.atan2(Math.sin(ang - this.dir), Math.cos(ang - this.dir)) * .25;
      }
      this[this.kind](x0, y0, x, y); [x0, y0] = [x, y];
    }
    if (this.wet) this.showWet(a, q, b);
  }
  line(c, x0, y0, x, y, w) { c.lineWidth = Math.max(.4, w); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x, y); c.stroke(); }

  // ปากกาหมึก: ปลายเส้นเริ่มเรียว หนาบางตามแรงมือ
  pen(...p) { this.line(this.c, ...p, this.size * (.6 + .5 * this.force) * Math.min(1, .55 + this.dist / (this.size * 3))); }
  eraser(...p) { this.line(this.c, ...p, this.size); }
  marker(...p) { this.line(this.c, ...p, this.size); }
  // ดินสอ: แต้มไส้ดินสอเบา ๆ ซ้อนกัน แล้วเนื้อกระดาษจะกัดให้เห็นเกรนตอนลงเลเยอร์
  pencil(x0, y0, x, y) {
    const c = this.c, d = this.size * (.75 + .4 * this.force) * (.92 + Math.random() * .16), j = this.size * .05;
    c.globalAlpha = .1 + .38 * this.force * this.force + Math.random() * .06;
    c.drawImage(this.tip, x - d / 2 + (Math.random() - .5) * j, y - d / 2 + (Math.random() - .5) * j, d, d); c.globalAlpha = 1;
  }
  // แอร์บรัช: ฟุ้งนุ่ม ค่อย ๆ เข้มเมื่อย้ำ
  air(x0, y0, x, y) { const c = this.c, d = this.size * 1.6; c.globalAlpha = .05 + .16 * this.force; c.drawImage(this.tip, x - d / 2, y - d / 2, d, d); c.globalAlpha = 1; }
  // แท่งถ่าน: หัวพรุนหมุนสุ่มทุกแต้ม
  charcoal(x0, y0, x, y) {
    const c = this.c, d = this.size * (.85 + .35 * this.force);
    c.save(); c.globalAlpha = .12 + .3 * this.force; c.translate(x, y); c.rotate(Math.random() * 7); c.drawImage(this.tip, -d / 2, -d / 2, d, d); c.restore();
  }
  // นีออน: แสงฟุ้งใน c และไส้สว่างใน core
  neon(x0, y0, x, y) { const c = this.c, d = this.size * 3; c.globalAlpha = .13; c.drawImage(this.tip, x - d / 2, y - d / 2, d, d); c.globalAlpha = 1; this.line(this.core, x0, y0, x, y, this.size * .4); }
  // พิกเซล: ช่องสี่เหลี่ยมคมชัด ตรงตาราง
  pixel(x0, y0, x, y) { const s = Math.max(1, Math.round(this.size)); this.c.fillRect(Math.floor(x / s) * s, Math.floor(y / s) * s, s, s); }
  // เกลี่ยสี: นิ้วพาสีติดไป (hold) แล้วแลกกับสีบนภาพทีละน้อย คำนวณเป็นทศนิยมเพื่อไม่ให้สีเพี้ยนสะสม
  smudge(x0, y0, x, y) {
    const { px, w, h } = this.wet, r = Math.max(1, Math.round(this.size / 2)), n = r * 2 + 1, ox = Math.round(x) - r, oy = Math.round(y) - r, first = !this.hold;
    const hold = this.hold ||= new Float32Array(n * n * 4), keep = .5 + .48 * this.flow;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const X = ox + i, Y = oy + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const near = 1 - ((i - r) ** 2 + (j - r) ** 2) / (r * r); if (near <= 0) continue;
      const p = (Y * w + X) * 4, k = (j * n + i) * 4, m = Math.min(1, near * 1.6) * this.flow;
      for (let v = 0; v < 4; v++) { if (first) hold[k + v] = px[p + v]; const old = px[p + v]; px[p + v] = lerp(old, hold[k + v], m); hold[k + v] = lerp(old, hold[k + v], keep); }
    }
  }
  showWet(...pts) {
    const { px, w, h } = this.wet, d = this.size / 2 + 2, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - d)), y0 = Math.max(0, Math.floor(Math.min(...ys) - d)), x1 = Math.min(w, Math.ceil(Math.max(...xs) + d)), y1 = Math.min(h, Math.ceil(Math.max(...ys) + d));
    if (x1 <= x0 || y1 <= y0) return;
    const im = new ImageData(x1 - x0, y1 - y0);
    for (let y = y0, o = 0; y < y1; y++) for (let x = x0; x < x1; x++, o += 4) { const p = (y * w + x) * 4, a = px[p + 3]; if (a > .5) { im.data[o] = px[p] / a * 255; im.data[o + 1] = px[p + 1] / a * 255; im.data[o + 2] = px[p + 2] / a * 255; im.data[o + 3] = a; } }
    this.c.putImageData(im, x0, y0);
  }
  bristles(x0, y0, x, y, oil) {
    const c = this.c, r = this.size / 2 * (oil ? .95 : .35 + .75 * this.force) * Math.min(1, .5 + this.dist / this.size), a = this.dir ?? 0, sx = -Math.sin(a), sy = Math.cos(a), U = this.under;
    for (const h of this.hairs) {
      const dry = this.dist / (this.size * (oil ? 45 : 28)); // ลากยาว ๆ สีจะค่อย ๆ แห้งเป็นริ้ว
      const px = x + sx * h.o * r + Math.cos(a) * h.lag * r, py = y + sy * h.o * r + Math.sin(a) * h.lag * r;
      if (oil && U) { // ขนแปรงแตะสีเดิมบนผ้าใบแล้วพาไปผสม
        const i = ((py | 0) * U.width + (px | 0)) * 4;
        if (px >= 0 && py >= 0 && px < U.width && py < U.height && U.data[i + 3] > 60) h.rgb = mixPaint(h.rgb, [U.data[i], U.data[i + 1], U.data[i + 2]], .1);
      }
      if (dry < h.ink || Math.random() > .75) {
        c.strokeStyle = `rgb(${h.rgb.map(Math.round)})`; c.globalAlpha = oil ? .6 + h.a * .4 : h.a;
        this.line(c, h.x ?? px, h.y ?? py, px, py, h.w * (oil ? 1.25 : .6 + this.force * .7));
      }
      h.x = px; h.y = py;
    }
    c.globalAlpha = 1;
  }
  brush(...p) { this.bristles(...p); }
  oil(...p) { this.bristles(...p, true); }
  // สีน้ำ: ขอบเส้นขยุกขยิก, core คือเนื้อในที่จะถูกทำให้จาง เหลือขอบเข้มเหมือนน้ำแห้ง
  water(...p) {
    this.wob = lerp(this.wob ?? 0, Math.random() - .5, .25);
    const w = this.size * (.8 + .25 * this.force + this.wob * .5);
    this.line(this.c, ...p, w); this.line(this.core, ...p, w - Math.max(2, this.size * .12));
  }
  // หัวตัด: เอียง 45 องศา หนาบางตามทิศที่ลาก
  nib(x, y, u, v) {
    const c = this.c, d = this.size * .35; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(x - d, y + d); c.lineTo(x + d, y - d); c.lineTo(u + d, v - d); c.lineTo(u - d, v + d); c.closePath(); c.fill(); c.stroke();
  }
  // สเปรย์: ละอองหนาตรงกลาง บางตรงขอบ
  spray(x0, y0, x, y) {
    const c = this.c;
    for (let i = 8 + this.size * .5; i-- > 0;) {
      const a = Math.random() * 7, d = this.size * 1.5 * Math.random() * Math.sqrt(Math.random()), s = .6 + Math.random() * 1.5;
      c.globalAlpha = .25 + Math.random() * .5; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, s, s);
    }
    c.globalAlpha = 1;
  }
}
