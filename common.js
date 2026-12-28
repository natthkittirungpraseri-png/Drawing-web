/* ใช้ร่วมกันทั้ง index.html และ board.html : ที่เก็บงาน, อ่าน/เขียนไฟล์, ดาวน์โหลด, กล่องข้อความ */
const $ = s => document.querySelector(s);
const MAX_SIDE = 4096;
const inIndex = parent !== window; // board.html เปิดอยู่ใน iframe ของ index.html

// ใช้ธีมเดียวกับหน้า index
if (inIndex) try { document.documentElement.dataset.theme = parent.document.documentElement.dataset.theme || ''; } catch {}

/* ---------- ที่เก็บงานในเบราว์เซอร์ (IndexedDB) ----------
   1 งาน = {id, name, w, h, thumb, openedAt, mode, fps, layers:[{name, visible, locked, alphaLock, blend, opacity, frame, blob}]} */
const makeStore = name => ({
  run(mode, fn) {
    return new Promise((ok, no) => {
      const open = indexedDB.open(name, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' });
      open.onerror = () => no(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
        tx.oncomplete = () => { db.close(); ok(req.result); };
        tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
      };
    });
  },
  get(id) { return this.run('readonly', s => s.get(id)); },
  put(file) { return this.run('readwrite', s => s.put(file)); },
  remove(id) { return this.run('readwrite', s => s.delete(id)); },
  all() { return this.run('readonly', s => s.getAll()); },
  async recent() { return (await this.all()).sort((a, b) => b.openedAt - a.openedAt); },
});
const store = makeStore('drawing-board'), seaStore = makeStore('sea-museum'); // งานวาด และภาพในพิพิธภัณฑ์ทะเล
const newId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- ไฟล์ ---------- */
const toBlob = cv => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/png'));
const toDataURL = blob => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// สร้าง GIF จากทุกเฟรม (frames = รายการเลเยอร์ของแต่ละเฟรม)
async function makeGif(w, h, frames, fps, maxSide, onStep = () => {}) {
  const g = gifenc.GIFEncoder(), k = Math.min(1, maxSide / Math.max(w, h));
  for (const [i, layers] of frames.entries()) {
    onStep(i + 1); await new Promise(r => setTimeout(r)); // ให้หน้าจอได้ขยับ
    const cv = flatten(w, h, layers, k), { data } = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), palette = gifenc.quantize(data, 256);
    g.writeFrame(gifenc.applyPalette(data, palette), cv.width, cv.height, { palette, delay: Math.round(1000 / fps) });
  }
  g.finish(); return new Blob([g.bytes()], { type: 'image/gif' });
}

async function projectBlob(file) {
  const layers = await Promise.all(file.layers.map(async ({ blob, ...l }) => ({ ...l, data: await toDataURL(blob) })));
  return new Blob([JSON.stringify({ app: 'drawing-board', v: 3, name: file.name, w: file.w, h: file.h, mode: file.mode, fps: file.fps, layers })], { type: 'application/json' });
}

// รับไฟล์จากเครื่อง (.json ที่เซฟจากแอปนี้ หรือรูปภาพ) แล้วเก็บเป็นงานใหม่ คืน id
const BLENDS = ['source-over', 'multiply', 'overlay', 'screen', 'soft-light', 'color-dodge', 'darken', 'lighten', 'color'];
async function importFile(f) {
  let name = f.name.replace(/\.[^.]+$/, '') || 'ไม่มีชื่อ', w, h, layers, more = {}, pics;
  if (/\.json$/i.test(f.name)) {
    const d = JSON.parse(await f.text()), okSide = n => Number.isInteger(n) && n > 0 && n <= MAX_SIDE;
    if (d.app !== 'drawing-board' || !okSide(d.w) || !okSide(d.h) || !Array.isArray(d.layers) || !d.layers.length || d.layers.length > 600) throw new Error('not a project');
    ({ w, h } = d); name = String(d.name || name).slice(0, 80);
    if (d.mode === 'anim') more = { mode: 'anim', fps: Math.max(1, Math.min(30, Math.round(+d.fps) || 8)) };
    pics = [];
    layers = await Promise.all(d.layers.map(async (l, i) => {
      if (!String(l.data).startsWith('data:image/png;base64,')) throw new Error('bad layer');
      const blob = new Blob([Uint8Array.from(atob(l.data.slice(22)), c => c.charCodeAt(0))], { type: 'image/png' });
      const cv = await createImageBitmap(blob), frame = more.mode && Number.isInteger(l.frame) && l.frame >= 0 && l.frame < 60 ? l.frame : 0; // decode ไม่ผ่าน = ไม่ใช่รูป
      const look = { visible: !!l.visible, opacity: typeof l.opacity === 'number' ? Math.max(0, Math.min(1, l.opacity)) : 1, blend: BLENDS.includes(l.blend) ? l.blend : 'source-over' };
      if (!frame) pics[i] = { ...look, cv };
      return { name: String(l.name).slice(0, 40), locked: !!l.locked, alphaLock: !!l.alphaLock, ...look, frame, blob };
    }));
  } else {
    // shortcut: รูปที่ด้านยาวเกิน 2400px จะถูกย่อ, เพิ่มค่านี้ถ้าต้องการรูปใหญ่กว่า (undo จะใช้แรมมากขึ้น)
    const img = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(img.width, img.height));
    w = Math.max(1, Math.round(img.width * k)); h = Math.max(1, Math.round(img.height * k));
    const cv = makeCanvas(w, h); cv.getContext('2d').drawImage(img, 0, 0, w, h);
    layers = [{ name: 'รูปภาพ', visible: true, locked: false, blob: await toBlob(cv) }]; pics = [{ visible: true, cv }];
  }
  const file = { id: newId(), name, w, h, layers, openedAt: Date.now(), ...more };
  file.thumb = await makeThumb(w, h, pics.filter(Boolean));
  await store.put(file);
  return file.id;
}

function flatten(w, h, layers, scale = 1) { // รวมเลเยอร์ที่มองเห็น (l.cv) ลงบนพื้นขาว ตามโหมดผสมและความทึบ
  const cv = makeCanvas(Math.max(1, w * scale), Math.max(1, h * scale)), c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
  for (const l of layers) if (l.visible) { c.globalAlpha = l.opacity ?? 1; c.globalCompositeOperation = l.blend || 'source-over'; c.drawImage(l.cv, 0, 0, cv.width, cv.height); }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  return cv;
}
const makeThumb = (w, h, layers) => toBlob(flatten(w, h, layers, Math.min(1, 480 / Math.max(w, h))));

// ให้ผู้ใช้เลือกไฟล์จากเครื่อง: read แปลงไฟล์เป็นอะไร (ปกติ = เก็บเป็นงานใหม่) แล้วส่งผลให้ then
function pickFile(then, accept = '.json,image/png,image/jpeg,image/webp', read = importFile) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = accept;
  i.onchange = async () => {
    if (!i.files[0]) return;
    let result;
    try { result = await read(i.files[0]); }
    catch (e) { console.error(e); return toast('เปิดไฟล์นี้ไม่ได้ ใช้ได้เฉพาะไฟล์งาน .json จากแอปนี้ หรือรูป PNG, JPG, WebP'); }
    then(result);
  };
  i.click();
}

// ถ้าเว็บที่วางไฟล์มีวิธีดาวน์โหลดของตัวเอง ให้ตั้ง window.hostSave(ชื่อ, ไฟล์) ไว้ก่อน ไม่งั้นใช้ <a download>
async function download(filename, data) {
  if (inIndex) return parent.postMessage({ type: 'download', filename, data }, '*');
  if (window.hostSave) return toast(await hostSave(filename, data));
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const goIndex = () => inIndex ? parent.postMessage({ type: 'exit' }, '*') : location.href = '../index/index.html';

/* ---------- UI ---------- */
let toastTimer;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.hidden = false; popOpen(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3200);
}
// เปิด <dialog> แล้วรอว่ากดปุ่มไหน (value ของปุ่ม) กด Esc = ''
function openDialog(d) {
  d.returnValue = ''; d.showModal(); popOpen(d);
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue), { once: true }));
}
