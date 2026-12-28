/* หน้า index: เลือกโหมด, งานล่าสุด, เปิดไฟล์ */
{
  let urls = [];
  const when = t => new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

  // งาน 1 ชิ้น + ปุ่มลบ
  function item(f) {
    const r = document.createElement('div'), d = document.createElement('button');
    d.type = 'button'; d.className = 'bad'; d.textContent = 'ลบ'; d.setAttribute('aria-label', 'ลบ ' + f.name);
    d.onclick = async () => {
      $('#delName').textContent = `“${f.name}” จะหายไปและกู้คืนไม่ได้`;
      if (await openDialog($('#delDlg')) !== 'yes') return;
      try { await store.remove(f.id); } catch { toast('ลบไม่สำเร็จ ลองอีกครั้ง'); }
      refresh();
    };
    r.append(card(f), d); return r;
  }

  // ปุ่ม 1 งาน: รูปย่อ + ชื่อ + เวลาเปิดล่าสุด
  function card(f) {
    const b = document.createElement('button'), img = new Image(), t = document.createElement('span'), n = document.createElement('b'), s = document.createElement('small');
    b.type = 'button'; b.className = 'open';
    img.src = URL.createObjectURL(f.thumb); urls.push(img.src); img.alt = '';
    n.textContent = f.name; s.textContent = (f.mode === 'anim' ? 'แอนิเมชัน · ' : '') + when(f.openedAt);
    t.append(n, s); b.append(img, t);
    b.onclick = () => { $('#openDlg').close(); openBoard(f.id); };
    return b;
  }

  async function refresh() {
    let files = [];
    try { files = await store.recent(); }
    catch { toast('เบราว์เซอร์นี้เก็บงานไม่ได้ ให้ใช้ “บันทึกเป็น” เพื่อเก็บไฟล์ลงเครื่อง'); }
    urls.forEach(URL.revokeObjectURL); urls = [];
    $('#recent').replaceChildren(...files.slice(0, 8).map(item));
    $('#empty').hidden = files.length > 0;
    $('#list').replaceChildren(...files.map(item));
    if (!files.length) $('#list').innerHTML = '<p>ยังไม่มีงานในเครื่องนี้ เลือกไฟล์ .json หรือรูปภาพจากเครื่องได้</p>';
  }

  // หน้าอื่นเปิดใน iframe เต็มจอ ทับหน้า index
  function openBoard(id, page = '../board/board.html') {
    const f = document.createElement('iframe');
    f.id = 'frame'; f.title = 'กระดานวาด'; f.src = page + '#' + id;
    f.onload = () => f.contentWindow.focus();
    document.body.append(f);
  }
  addEventListener('message', e => {
    const f = $('#frame');
    if (!f || e.source !== f.contentWindow) return;
    if (e.data.type === 'exit') { f.remove(); refresh(); }
    if (e.data.type === 'download') download(e.data.filename, e.data.data);
  });

  $('#new').onclick = () => openBoard('new'); $('#anim').onclick = () => openBoard('anim'); $('#sea').onclick = () => openBoard('', '../sea/sea.html');
  $('#open').onclick = async () => { if (await openDialog($('#openDlg')) === 'pick') pickFile(id => openBoard(id)); };
  $('#png').onclick = () => pickFile(id => openBoard(id), 'image/png');
  refresh();

  /* ---------- อนิเมชันดินสอวาดรูปบนหัวเว็บ ----------
     วาดทีละชิ้นใน #art: ลากเส้นขอบก่อน แล้วสีค่อยเติม ครบแล้วพัก 6 วิ เริ่มใหม่
     อยากเปลี่ยนรูป แก้ <path> ใน #art ได้เลย ลำดับในไฟล์ = ลำดับที่วาด */
  const art = [...document.querySelectorAll('#art path')], pencil = $('#pencil');
  const parts = art.map(p => ({ p, len: p.getTotalLength(), ms: 600 + p.getTotalLength() * 1.3 }));
  const total = parts.reduce((s, a) => s + a.ms, 0), HOLD = 6000, FADE = 700;
  let clock = 0, before = 0;
  function frame(now) {
    if (!$('#frame')) clock += Math.min(50, now - before); // หยุดพักตอนเปิดกระดานวาดอยู่
    before = now;
    if (clock > total + HOLD + FADE) clock = 0;
    let t = clock;
    for (const { p, len, ms } of parts) {
      const k = Math.max(0, Math.min(1, t / ms));
      p.style.strokeDasharray = len; p.style.strokeDashoffset = len * (1 - k);
      p.style.strokeOpacity = k ? 1 : 0; p.style.fillOpacity = Math.max(0, Math.min(1, (t - ms) / 500));
      if (k > 0 && k < 1) { const q = p.getPointAtLength(len * k); pencil.setAttribute('transform', `translate(${q.x} ${q.y}) rotate(${32 + Math.sin(now / 70) * 3})`); }
      t -= ms;
    }
    pencil.style.opacity = clock < total ? 1 : 0;
    $('#art').style.opacity = Math.min(1, (total + HOLD + FADE - clock) / FADE);
    requestAnimationFrame(frame);
  }
  if (popAllowed()) requestAnimationFrame(t => { before = t; frame(t); }); // ปิดการเคลื่อนไหวไว้ = เห็นภาพที่เสร็จแล้ว
}
