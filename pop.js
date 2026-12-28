/* ============================================================
   pop.js : เอฟเฟกต์ "เด้ง" (pop up) เวลากด UI  ใช้ได้กับทุกเว็บ ไม่ต้องมีไลบรารี

   วิธีเอาไปใช้
   1) ก๊อปไฟล์นี้ไปวางข้างไฟล์ html
   2) ใส่ <script src="pop.js"></script> ก่อน </body>
   แค่นี้ปุ่มทุกปุ่มจะเด้งเองตอนกด

   อยากให้กล่อง/เมนู เด้งตอนเปิด ให้เรียก  popOpen(element)
   ============================================================ */

// อยากให้อะไรเด้งบ้าง เพิ่ม selector ตรงนี้ เช่น ', .card'
const POP_TARGETS = 'button, select, label.btn, input[type=color]';

// ความเร็ว (มิลลิวินาที) เลขมาก = ช้าลง
const POP_PRESS_MS = 280;
const POP_OPEN_MS = 220;

// ถ้าผู้ใช้ตั้งเครื่องให้ลดการเคลื่อนไหว เราจะไม่เล่นเอฟเฟกต์
const popAllowed = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

// เอฟเฟกต์ตอนกด: ยุบ -> เด้งเกินขนาดจริง -> กลับเท่าเดิม
function popPress(el) {
  if (!popAllowed()) return;
  el.animate(
    { scale: [1, 0.85, 1.12, 1] },                 // แก้ 1.12 ให้มากขึ้น = เด้งแรงขึ้น
    { duration: POP_PRESS_MS, easing: 'ease-out' }
  );
}

// เอฟเฟกต์ตอนเปิดเมนู/กล่อง: โผล่จากเล็กไปใหญ่ พร้อมค่อย ๆ ชัดขึ้น
function popOpen(el) {
  if (!popAllowed()) return;
  el.animate(
    { scale: [0.7, 1.05, 1], opacity: [0, 1, 1] },
    { duration: POP_OPEN_MS, easing: 'ease-out' }
  );
}

// ดักการคลิกทั้งหน้าไว้ที่เดียว ปุ่มที่สร้างทีหลังก็เด้งด้วย (คีย์บอร์ด Enter/Space ก็นับเป็น click)
document.addEventListener('click', e => {
  const el = e.target.closest(POP_TARGETS);
  if (el) popPress(el);
}, true);
