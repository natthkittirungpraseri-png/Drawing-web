/* ใช้ร่วมกันทั้ง index.html และ board.html : ที่เก็บงาน, อ่าน/เขียนไฟล์, ดาวน์โหลด, กล่องข้อความ */
const $ = s => document.querySelector(s);
const MAX_SIDE = 4096;
const inIndex = parent !== window; // board.html เปิดอยู่ใน iframe ของ index.html

// ใช้ธีมเดียวกับหน้า index
if (inIndex) try { document.documentElement.dataset.theme = parent.document.documentElement.dataset.theme || ''; } catch {}

/* ---------- ที่เก็บงานในเบราว์เซอร์ (IndexedDB) ----------
   1 งาน = {id, name, w, h, thumb, openedAt, layers:[{name, visible, locked, blob}]} */
const store = {
  run(mode, fn) {
    return new Promise((ok, no) => {
      const open = indexedDB.open('drawing-board', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' });
      open.onerror = () => no(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
        tx.oncomplete = () => { db.close(); ok(req.result); };
        tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
      };
    });
  },
  get: id => store.run('readonly', s => s.get(id)),
  put: file => store.run('readwrite', s => s.put(file)),
  remove: id => store.run('readwrite', s => s.delete(id)),
  recent: async () => (await store.run('readonly', s => s.getAll())).sort((a, b) => b.openedAt - a.openedAt),
};
const newId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- ไฟล์ ---------- */
const toBlob = cv => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/png'));
const toDataURL = blob => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

async function projectBlob(file) {
  const layers = await Promise.all(file.layers.map(async ({ blob, ...l }) => ({ ...l, data: await toDataURL(blob) })));
  return new Blob([JSON.stringify({ app: 'drawing-board', v: 1, name: file.name, w: file.w, h: file.h, layers })], { type: 'application/json' });
}

// รับไฟล์จากเครื่อง (.json ที่เซฟจากแอปนี้ หรือรูปภาพ) แล้วเก็บเป็นงานใหม่ คืน id
async function importFile(f) {
  let name = f.name.replace(/\.[^.]+$/, '') || 'ไม่มีชื่อ', w, h, layers;
  if (/\.json$/i.test(f.name)) {
    const d = JSON.parse(await f.text()), okSide = n => Number.isInteger(n) && n > 0 && n <= MAX_SIDE;
    if (d.app !== 'drawing-board' || !okSide(d.w) || !okSide(d.h) || !Array.isArray(d.layers) || !d.layers.length || d.layers.length > 100) throw new Error('not a project');
    ({ w, h } = d); name = String(d.name || name).slice(0, 80);
    layers = await Promise.all(d.layers.map(async l => {
      if (!String(l.data).startsWith('data:image/png;base64,')) throw new Error('bad layer');
      const blob = new Blob([Uint8Array.from(atob(l.data.slice(22)), c => c.charCodeAt(0))], { type: 'image/png' });
      (await createImageBitmap(blob)).close(); // ตรวจว่าเป็นรูปจริงก่อนเก็บ
      return { name: String(l.name).slice(0, 40), visible: !!l.visible, locked: !!l.locked, blob };
    }));
  } else {
    // shortcut: รูปที่ด้านยาวเกิน 2400px จะถูกย่อ, เพิ่มค่านี้ถ้าต้องการรูปใหญ่กว่า (undo จะใช้แรมมากขึ้น)
    const img = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(img.width, img.height));
    w = Math.max(1, Math.round(img.width * k)); h = Math.max(1, Math.round(img.height * k));
    const cv = makeCanvas(w, h); cv.getContext('2d').drawImage(img, 0, 0, w, h);
    layers = [{ name: 'รูปภาพ', visible: true, locked: false, blob: await toBlob(cv) }];
  }
  const file = { id: newId(), name, w, h, layers, openedAt: Date.now() };
  file.thumb = await makeThumb(file);
  await store.put(file);
  return file.id;
}

async function flatten(w, h, layers, scale = 1) { // รวมเลเยอร์ที่มองเห็นลงบนพื้นขาว
  const cv = makeCanvas(Math.max(1, w * scale), Math.max(1, h * scale)), c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
  for (const l of layers) if (l.visible) c.drawImage(l.cv || await createImageBitmap(l.blob), 0, 0, cv.width, cv.height);
  return cv;
}
const makeThumb = async f => toBlob(await flatten(f.w, f.h, f.layers, Math.min(1, 480 / Math.max(f.w, f.h))));

// ให้ผู้ใช้เลือกไฟล์จากเครื่อง
function pickFile(then) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = '.json,image/png,image/jpeg,image/webp';
  i.onchange = async () => {
    if (!i.files[0]) return;
    let id;
    try { id = await importFile(i.files[0]); }
    catch (e) { console.error(e); return toast('เปิดไฟล์นี้ไม่ได้ ใช้ได้เฉพาะไฟล์งาน .json จากแอปนี้ หรือรูป PNG, JPG, WebP'); }
    then(id);
  };
  i.click();
}

// บน claude.ai ต้องดาวน์โหลดผ่าน claude.use('downloads') ส่วนเว็บทั่วไปใช้ <a download>
const claudeDownloads = window.claude?.use?.('downloads');
async function download(filename, data) {
  if (inIndex) return parent.postMessage({ type: 'download', filename, data }, '*');
  if (claudeDownloads) {
    const d = await claudeDownloads;
    if (!d) return toast('หน้านี้ไม่อนุญาตให้ดาวน์โหลด');
    try { await d.save({ filename, data }); toast('ดาวน์โหลดแล้ว'); }
    catch (e) { toast(e.code === 'declined' ? 'ยกเลิกการดาวน์โหลด' : 'ดาวน์โหลดไม่สำเร็จ ลองอีกครั้ง'); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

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
