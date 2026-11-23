'use strict';
// ---------------- Weapons (original names) ----------------
// rpm, dmg (body), head multiplier, mag, reload(s), speed(m/s), hip/ads spread (deg),
// zoom (ADS fov multiplier), adsTime, move (speed mult), recoil: rv (vertical deg/shot), rh (horizontal amp), rFreq, rFirst
const WEAPONS = {
  vanguard: { id: 'vanguard', ammo: 'light', name: 'Vanguard', cls: 'Assault Rifle', auto: true, rpm: 660, dmg: 14, head: 1.75, mag: 28, reload: 2.3, speed: 560, hip: 2.6, ads: 0.12, pellets: 1, zoom: 1.35, adsTime: 0.22, move: 1.0, rv: 0.5, rh: 0.22, rFreq: 0.55, rFirst: 1.5, color: 0x3c4a5a, len: 0.62, snd: 'ar' },
  hornet: { id: 'hornet', ammo: 'light', name: 'Hornet', cls: 'SMG', auto: true, rpm: 900, dmg: 11, head: 1.5, mag: 25, reload: 1.8, speed: 450, hip: 2.0, ads: 0.3, pellets: 1, zoom: 1.2, adsTime: 0.17, move: 1.06, rv: 0.36, rh: 0.3, rFreq: 0.9, rFirst: 1.3, color: 0x5a3c5a, len: 0.45, snd: 'smg' },
  breaker: { id: 'breaker', ammo: 'shells', name: 'Breaker', cls: 'Shotgun', auto: false, rpm: 70, dmg: 11, head: 1.25, mag: 5, reload: 2.8, speed: 360, hip: 4.5, ads: 3.0, pellets: 9, zoom: 1.15, adsTime: 0.2, move: 1.0, rv: 4.0, rh: 0.6, rFreq: 1, rFirst: 1, color: 0x6a4a2a, len: 0.7, snd: 'sg' },
  ranger: { id: 'ranger', ammo: 'heavy', name: 'Ranger', cls: 'Marksman', auto: false, rpm: 220, dmg: 36, head: 1.85, mag: 12, reload: 2.6, speed: 650, hip: 3.5, ads: 0.05, pellets: 1, zoom: 1.45, adsTime: 0.28, move: 0.95, rv: 1.2, rh: 0.25, rFreq: 1.3, rFirst: 1, color: 0x2f4f3a, len: 0.8, snd: 'dmr' },
  kestrel: { id: 'kestrel', ammo: 'sniper', name: 'Kestrel', cls: 'Sniper', auto: false, rpm: 50, dmg: 85, head: 2.1, mag: 5, reload: 3.4, speed: 720, hip: 7, ads: 0, pellets: 1, zoom: 1.5, adsTime: 0.35, move: 0.9, rv: 3.5, rh: 0.4, rFreq: 1, rFirst: 1, color: 0x353535, len: 0.95, snd: 'sniper' },
  titan: { id: 'titan', ammo: 'heavy', name: 'Titan', cls: 'LMG', auto: true, rpm: 600, dmg: 16, head: 1.6, mag: 45, reload: 3.2, speed: 520, hip: 3.5, ads: 0.25, pellets: 1, zoom: 1.4, adsTime: 0.3, move: 0.9, rv: 0.62, rh: 0.34, rFreq: 0.4, rFirst: 1.3, color: 0x4a4a30, len: 0.78, snd: 'lmg' },
  pike: { id: 'pike', ammo: 'light', name: 'Pike', cls: 'Pistol', auto: false, rpm: 420, dmg: 18, head: 1.6, mag: 14, reload: 1.4, speed: 420, hip: 1.6, ads: 0.2, pellets: 1, zoom: 1.15, adsTime: 0.14, move: 1.08, rv: 0.9, rh: 0.3, rFreq: 1.7, rFirst: 1, color: 0x505860, len: 0.3, snd: 'pistol' },
};

// deterministic, learnable recoil pattern: returns [vertical deg, horizontal deg]
function recoilKick(d, i) {
  const v = d.rv * (i < 3 ? d.rFirst : 1) * (i > 14 ? 0.85 : 1);
  const h = d.rh * Math.sin(i * d.rFreq + 1.0) + d.rh * 0.35 * Math.sin(i * 2.3);
  return [v, h];
}

// ---------------- Legends (original characters) ----------------
const LEGENDS = [
  {
    id: 'vex', name: 'VEX', role: 'Skirmisher', color: '#ff8a3d', icon: '⤴',
    lore: 'นักวิ่งไต่ผู้เคลื่อนที่เร็วที่สุดในสนาม',
    passive: { name: 'Wall Runner', desc: 'ปีนกำแพงได้นานขึ้น 2 เท่า' },
    tac: { name: 'Grapple Hook', desc: 'ยิงตะขอดึงตัวไปยังจุดที่เล็ง (ระยะ 45m) กด Space เพื่อปล่อย', cd: 12 },
    ult: { name: 'Launch Pad', desc: 'วางแท่นดีดตัวขึ้นฟ้าอยู่ 60 วินาที', charge: 90 },
  },
  {
    id: 'pulse', name: 'PULSE', role: 'Recon', color: '#3dd6ff', icon: '◎',
    lore: 'ผู้เชี่ยวชาญการสอดแนม มองเห็นทุกอย่าง',
    passive: { name: 'Threat Sense', desc: 'เห็นหลอดเลือด/ชิลด์ของศัตรูที่อยู่ในสายตาตลอด' },
    tac: { name: 'Sonar Scan', desc: 'สแกนรูปกรวยด้านหน้า 70m เห็นศัตรูทะลุกำแพง 5 วินาที', cd: 20 },
    ult: { name: 'Overwatch', desc: 'เปิดเผยศัตรูทั้งหมดในรัศมี 120m เป็นเวลา 12 วินาที', charge: 120 },
  },
  {
    id: 'blitz', name: 'BLITZ', role: 'Assault', color: '#ff4e3a', icon: '⚡',
    lore: 'ทหารบุกที่ชอบความเร็วและระเบิด',
    passive: { name: 'Quick Hands', desc: 'รีโหลดเร็วขึ้น 25%' },
    tac: { name: 'Adrenal Stim', desc: 'เสีย 10 HP วิ่งเร็วขึ้น 35% เป็นเวลา 6 วินาที', cd: 9 },
    ult: { name: 'Barrage', desc: 'เรียกปืนใหญ่ถล่มจุดที่เล็ง 12 ลูก', charge: 110 },
  },
  {
    id: 'bastion', name: 'BASTION', role: 'Defense', color: '#7d8cff', icon: '⛨',
    lore: 'กำแพงเคลื่อนที่ ทนทานที่สุด',
    passive: { name: 'Plated', desc: 'รับดาเมจลดลง 10%' },
    tac: { name: 'Aegis Dome', desc: 'โดมบล็อกกระสุนทั้งเข้าและออก 12 วินาที', cd: 28 },
    ult: { name: 'Bulwark', desc: 'สร้างกำแพงกำบังด้านหน้า 25 วินาที', charge: 100 },
  },
  {
    id: 'phase', name: 'PHASE', role: 'Skirmisher', color: '#b36bff', icon: '◇',
    lore: 'ผู้เดินทางข้ามมิติ หลบหนีเก่ง',
    passive: { name: 'Instinct', desc: 'ขึ้นแจ้งเตือนเมื่อมีศัตรูกำลังเล็งคุณ' },
    tac: { name: 'Phase Shift', desc: 'เข้ามิติอื่น 2.2 วิ: อมตะ วิ่งเร็วขึ้น 50% (ยิงไม่ได้)', cd: 16 },
    ult: { name: 'Blink', desc: 'วาร์ปไปข้างหน้าทันที 18m', charge: 80 },
  },
  {
    id: 'mend', name: 'MEND', role: 'Support', color: '#4dff9a', icon: '✚',
    lore: 'หมอสนามที่พร้อมรักษาตัวเองตลอดเวลา',
    passive: { name: 'Field Medic', desc: 'ใช้ยาและชิลด์เร็วขึ้น 30%' },
    tac: { name: 'Heal Drone', desc: 'โดรนฟื้น HP 6/วิ เป็นเวลา 10 วินาที', cd: 35 },
    ult: { name: 'Supply Drop', desc: 'เรียกกล่องเสบียงยา/ชิลด์จากฟ้า', charge: 150 },
  },
];

// ---------------- Difficulty ----------------
const DIFFS = {
  dummy: { name: 'Dummy', desc: 'บอทไม่ยิง วิ่งหลบอย่างเดียว (ฝึกเล็ง)', fire: false, acc: 0, dmg: 0, react: 9, strafe: [0.5, 1.4], strafeAmt: 1, jumpy: 0.2, crouch: false, shields: [50, 75, 100] },
  easy: { name: 'Easy', desc: 'บอทแม่นน้อย ตอบสนองช้า', fire: true, acc: 0.13, dmg: 0.55, react: 0.7, strafe: [0.8, 1.8], strafeAmt: 0.7, jumpy: 0.05, crouch: false, shields: [50, 75] },
  normal: { name: 'Normal', desc: 'สมดุล เหมาะฝึกทั่วไป', fire: true, acc: 0.23, dmg: 0.8, react: 0.42, strafe: [0.5, 1.3], strafeAmt: 1, jumpy: 0.15, crouch: false, shields: [50, 75, 100] },
  hard: { name: 'Hard', desc: 'แม่น สลับซ้ายขวาเร็ว มีย่อหลบ', fire: true, acc: 0.33, dmg: 1.0, react: 0.25, strafe: [0.3, 0.9], strafeAmt: 1, jumpy: 0.3, crouch: true, shields: [75, 100, 125] },
  insane: { name: 'Insane', desc: 'โหดสุด สำหรับมือโปร', fire: true, acc: 0.45, dmg: 1.1, react: 0.15, strafe: [0.2, 0.7], strafeAmt: 1.1, jumpy: 0.45, crouch: true, shields: [100, 125] },
};

const BOT_GUNS = {
  ar: { drop: 'vanguard', dmg: 13, rpm: 600, range: 24, acc: 1.0, burst: [4, 8], pause: [0.35, 0.8], snd: 'ar' },
  smg: { drop: 'hornet', dmg: 10, rpm: 850, range: 12, acc: 1.05, burst: [6, 10], pause: [0.3, 0.6], snd: 'smg' },
  dmr: { drop: 'ranger', dmg: 30, rpm: 150, range: 45, acc: 1.2, burst: [1, 3], pause: [0.6, 1.2], snd: 'dmr' },
};

const ITEMS = {
  syringe: { name: 'Syringe', key: 'Digit3', label: '3', dur: 5, hp: 25, max: 8, color: '#ff6b6b' },
  medkit: { name: 'Med Kit', key: 'Digit4', label: '4', dur: 8, hp: 100, max: 4, color: '#ff3b3b' },
  cell: { name: 'Shield Cell', key: 'Digit5', label: '5', dur: 3, sh: 25, max: 8, color: '#5cb8ff' },
  battery: { name: 'Shield Battery', key: 'Digit6', label: '6', dur: 5, sh: 100, max: 4, color: '#3d7dff' },
};

const AMMO = {
  light: { name: 'Light Ammo', color: '#e0a040', pickup: 60, cap: 240 },
  heavy: { name: 'Heavy Ammo', color: '#40c0a0', pickup: 40, cap: 160 },
  shells: { name: 'Shotgun Shells', color: '#ff5a3a', pickup: 16, cap: 48 },
  sniper: { name: 'Sniper Ammo', color: '#6a7cff', pickup: 12, cap: 36 },
};
const ARMOR_NAMES = { 50: 'White Armor', 75: 'Blue Armor', 100: 'Purple Armor' };

const SHIELD_COLORS = { 50: '#e8e8e8', 75: '#3aa0ff', 100: '#b05cff', 125: '#ff4040' };

// gun optics (attachments): looted from the floor, dragged onto guns in the bag. 8x fits snipers only.
const OPTICS = {
  reddot: { name: 'Red Dot', short: 'RD', zoom: 1.25, color: '#ff4a4a' },               // 1x (open sight)
  '2x': { name: '2x Holo Sight', short: '2x', zoom: 2.5, color: '#4ad0ff' },          // 2x the red dot
  '4x': { name: '4x Scope', short: '4x', zoom: 5.0, color: '#b06bff' },               // 4x
  '8x': { name: '8x Sniper Scope', short: '8x', zoom: 10.0, color: '#ffd24a', only: ['kestrel'] },   // 8x
};
module.exports = { OPTICS, AMMO, ARMOR_NAMES, WEAPONS, LEGENDS, DIFFS, BOT_GUNS, ITEMS, SHIELD_COLORS, recoilKick };
