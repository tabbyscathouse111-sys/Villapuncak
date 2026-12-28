'use strict';
// Bagian bersama aplikasi Broker/Website dan Admin
const FB = {
  db: 'https://villa-c7f85-default-rtdb.asia-southeast1.firebasedatabase.app/vpuncak',
  key: 'AIzaSyDLSdTcJ6-J3N-R9XLGTs5A3joevRJhbVI',
  adminUid: 'MawHi0PNsvbyB8C4VqPGuVUXhD93',
};
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = (s) => new Date(s + 'T12:00:00');
const plus = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const nightsOf = (a, b) => (a && b ? Math.round((toDate(b) - toDate(a)) / 864e5) : 0);
const stayDates = (a, b) => Array.from({ length: Math.max(0, Math.min(90, nightsOf(a, b))) }, (_, i) => plus(a, i));
const tgl = (s) => (s ? toDate(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const num = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const waNum = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('0') ? '62' + d.slice(1) : d; };
const sendWa = (phone, text) => window.open(`https://wa.me/${waNum(phone)}?text=${encodeURIComponent(text)}`, '_blank');
const safeUrl = (u) => (/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(u || '') ? u : '');
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch (_) { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { toast('Penyimpanan perangkat penuh.'); } },
};

const SEED = {
  settings: {
    brandName: 'PuncakStay', brandBadge: 'OFFICIAL', brandTagline: 'Private Villa & Resort Cisarua',
    heroTitle: 'Liburan Mewah & Privat di', heroHighlight: 'Villa Terbaik Puncak', heroRating: '⭐ 4.9/5 Rating Tamu Keluarga & Gathering',
    heroSubtitle: 'Cek ketersediaan tanggal, jadwalkan survey lokasi gratis, atau booking langsung dengan E-Voucher resmi.',
    catalogTitle: 'Katalog Villa Eksklusif', featuresTitle: 'Standar Kenyamanan Menginap Terbaik', footerText: 'PuncakStay Official • Cisarua, Puncak Bogor',
    adminWa: '6289601196227', dpPercent: 30, bank: 'BCA', bankNumber: '7380192837', bankHolder: 'PT PuncakStay Indonesia', qrisUrl: '', seasons: '', promos: '',
  },
  addons: [
    { id: 'ext1', name: 'Extra Bed / Kasur Tambahan', price: 150000, unit: 'per unit' },
    { id: 'bbq1', name: 'Paket Alat & Arang BBQ', price: 100000, unit: 'per paket' },
    { id: 'kbg1', name: 'Paket Kambing Guling + Lontong', price: 1850000, unit: 'per ekor' },
  ],
  villas: [
    { id: 'v1', name: 'Villa Emerald Forest', area: 'Cisarua, Puncak', priceWd: 2500000, priceWe: 3500000, priceTransit: 1500000, bedrooms: 4, bathrooms: 3, capacity: 20, active: true, facilities: ['Private Heated Pool', 'Karaoke', 'WiFi', 'BBQ'], description: 'Villa modern dengan private heated pool, karaoke keluarga, view pegunungan & area BBQ luas.', photos: [{ url: 'https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=900&q=80' }, { url: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=900&q=80' }, { url: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=900&q=80' }] },
    { id: 'v2', name: 'Villa Sky Glass Pine', area: 'Tugu Utara, Puncak', priceWd: 3200000, priceWe: 4500000, priceTransit: 1900000, bedrooms: 5, bathrooms: 4, capacity: 25, active: true, facilities: ['Infinity Pool', 'Rooftop', 'Smart TV', 'Billiard'], description: 'Desain kaca estetik di tengah hutan pinus sejuk.', photos: [{ url: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=80' }, { url: 'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=900&q=80' }] },
    { id: 'v3', name: 'Villa Royal Mountain', area: 'Megamendung, Puncak', priceWd: 1800000, priceWe: 2600000, priceTransit: 1100000, bedrooms: 3, bathrooms: 2, capacity: 15, active: true, facilities: ['Private Pool', 'Taman Luas', 'Gazebo', 'WiFi'], description: 'Favorit keluarga kecil dengan halaman rumput hijau dan gazebo santai.', photos: [{ url: 'https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=900&q=80' }, { url: 'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=900&q=80' }] },
  ],
};
// Firebase membuang array kosong, jadi rapikan setiap membaca
const fixVilla = (v) => ({ ...v, facilities: Object.values(v.facilities || {}), photos: Object.values(v.photos || {}), active: v.active !== false });
const cover = (v) => esc(safeUrl(v.photos?.[0]?.url));

// seasons: satu baris per periode "2026-12-24:2027-01-03:25" (naik 25%)
const seasonPct = (date, text) => String(text || '').split(/[\n,;]+/).reduce((max, line) => { const [a, b, p] = line.trim().split(':'); return a && b && date >= a && date <= b ? Math.max(max, Number(p) || 0) : max; }, 0);
const promoPct = (code, text) => { const want = String(code || '').trim().toUpperCase(); const hit = String(text || '').split(/[\n,;]+/).map((x) => x.trim().split(':')).find(([c]) => want && c.toUpperCase() === want); return hit ? Math.min(90, Number(hit[1]) || 0) : 0; };
const parseAddons = (text) => Object.fromEntries(String(text || '').split(',').filter(Boolean).map((x) => { const [id, q] = x.split(':'); return [id, Math.min(99, Number(q) || 0)]; }));
function computeStay(villa, a, b, o = {}) {
  const s = o.settings || SEED.settings;
  const dates = o.transit ? [a] : stayDates(a, b);
  if (!a || !dates.length) return null;
  let room = 0, weekend = 0, season = 0;
  for (const d of dates) {
    const day = toDate(d).getDay(), we = day === 5 || day === 6;
    const base = Number(o.transit ? villa.priceTransit || villa.priceWd : we ? villa.priceWe : villa.priceWd) || 0;
    if (we) weekend++;
    const extra = Math.round(base * seasonPct(d, s.seasons) / 100);
    season += extra; room += base + extra;
  }
  const picked = (o.addons || []).filter((x) => o.qty?.[x.id] > 0);
  const extras = picked.reduce((sum, x) => sum + x.price * o.qty[x.id], 0);
  const discount = Math.round(room * promoPct(o.promo, s.promos) / 100);
  const total = room + extras - discount;
  const dp = Math.round(total * (Number(s.dpPercent) || 30) / 100);
  return { nights: dates.length, weekend, room, season, extras, discount, total, dp, rest: total - dp, addonText: picked.map((x) => `${x.name} (${o.qty[x.id]}x)`).join(', ') };
}
const newCode = () => 'INV-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('');
const validCode = (c) => /^INV-[A-Z0-9]{10}$/.test(c);
// Gambar e-voucher / invoice
function voucherImage(o, s) {
  const c = document.createElement('canvas'); c.width = 900; c.height = 1180;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 1180);
  const grad = g.createLinearGradient(0, 0, 900, 220); grad.addColorStop(0, '#064e3b'); grad.addColorStop(1, '#0e7490');
  g.fillStyle = grad; g.fillRect(0, 0, 900, 220);
  g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.fillText(`E-VOUCHER · ${s.brandName}`, 60, 70, 780); g.font = 'bold 50px sans-serif'; g.fillText(o.code, 60, 140, 780); g.font = '26px sans-serif'; g.fillText('STATUS: ' + o.status.toUpperCase(), 60, 190);
  let y = 290;
  [['Villa', o.villaName], ['Nama tamu', o.guestName], ['Check-in', tgl(o.checkIn)], ['Durasi', o.transit ? 'Transit' : nightsOf(o.checkIn, o.checkOut) + ' malam'], ['Jumlah tamu', o.qty + ' orang'], ['Tambahan', o.addonText || '-'], ['Total', rp(o.total + (o.markup || 0))], ['Minimal DP', rp(o.dp)]].forEach(([k, v]) => {
    g.fillStyle = '#64748b'; g.font = '26px sans-serif'; g.textAlign = 'left'; g.fillText(k, 60, y);
    g.fillStyle = '#0f172a'; g.font = 'bold 28px sans-serif'; g.textAlign = 'right'; g.fillText(String(v), 840, y, 540);
    g.fillStyle = '#e2e8f0'; g.fillRect(60, y + 24, 780, 2); y += 80;
  });
  g.textAlign = 'left'; g.fillStyle = '#0f172a'; g.font = '24px sans-serif'; g.fillText(`Pembayaran: ${s.bank} ${s.bankNumber} a.n. ${s.bankHolder}`, 60, y + 30, 780); g.fillText('Tunjukkan voucher ini saat check-in.', 60, y + 80);
  c.toBlob((b) => shareBlob(b, `${o.code.replace(/[^\w-]/g, '')}.png`, `E-Voucher ${o.code}`), 'image/png');
}

async function fbFetch(path, options = {}, token = '') {
  const res = await fetch(`${FB.db}/${path}.json${token ? '?auth=' + token : ''}`, options);
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'denied' : 'net');
  return res.json();
}

// Foto unggahan disimpan terpisah, diunduh sekali lalu disimpan di perangkat (hemat kuota)
let photoDb;
function idb(mode, run) {
  photoDb ||= new Promise((ok, no) => { const r = indexedDB.open('vp_photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  return photoDb.then((d) => new Promise((ok, no) => { const r = run(d.transaction('p', mode).objectStore('p')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
}
const stripPhotos = (v) => ({ ...v, photos: v.photos.map((p) => (p.ref ? { ref: p.ref } : { url: p.url })) });
async function loadPhotos(villas) {
  let changed = false;
  for (const v of villas) for (const p of v.photos) {
    if (!p.ref || p.url) continue;
    try {
      let url = await idb('readonly', (s) => s.get(p.ref)).catch(() => null);
      if (!url) { url = await fbFetch(`photos/${v.id}/${p.ref}`); if (url) await idb('readwrite', (s) => s.put(url, p.ref)).catch(() => {}); }
      if (url) { p.url = url; changed = true; }
    } catch (_) { /* dicoba lagi saat sinkron berikutnya */ }
  }
  return changed;
}

let toastTimer;
function toast(text) {
  $('toast').innerHTML = `<span>${esc(text)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').innerHTML = ''), 3200);
}
const openSheet = (html) => { $('sheet').innerHTML = html; $('sheet').scrollTop = 0; $('modal').classList.add('open'); };
const closeSheet = () => $('modal').classList.remove('open');
const field = (id, label, value = '', attr = '') => `<label for="${id}">${label}</label><input id="${id}" value="${esc(value)}" ${attr}>`;
const money = (id, label, value) => field(id, label, value ? Number(value).toLocaleString('id-ID') : '', 'inputmode="numeric" data-money');
const btn = (act, text, id = '', cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" data-id="${esc(id)}">${text}</button>`;
const empty = (t) => `<div class="panel muted">${t}</div>`;

const nativePlugins = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null);
async function shareBlob(blob, name, text) {
  const p = nativePlugins();
  if (p?.Filesystem && p?.Share) {
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
    const { uri } = await p.Filesystem.writeFile({ path: name, data, directory: 'CACHE' });
    try { await p.Share.share({ files: [uri], text }); } catch (e) { if (!/cancel/i.test(e?.message || '')) toast('Gagal membagikan.'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// Kalender satu bulan; cell(tanggal) mengembalikan kelas CSS
function monthGrid(offset, cell, act) {
  const first = new Date(); first.setDate(1); first.setMonth(first.getMonth() + offset);
  const y = first.getFullYear(), m = first.getMonth();
  let html = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => `<small>${d}</small>`).join('') + '<span></span>'.repeat(first.getDay());
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const date = `${y}-${pad(m + 1)}-${pad(d)}`;
    html += `<button type="button" class="day ${cell(date)} ${date < iso() ? 'past' : ''}" ${act ? `data-act="${act}" data-id="${date}"` : ''}>${d}</button>`;
  }
  return `<b class="month">${first.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</b><div class="cal">${html}</div>`;
}
// Penghubung tombol + format angka
function wire(actions) {
  let busy = false;
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || busy) return;
    busy = true;
    try { await actions[el.dataset.act](el.dataset.id || '', el); }
    catch (err) { console.error(err); toast(err.message === 'denied' ? 'Ditolak Firebase. Cek rules.' : 'Gagal. Cek internet.'); }
    finally { busy = false; }
  });
  document.addEventListener('input', (e) => { const t = e.target; if (t.hasAttribute('data-money')) t.value = num(t.value) ? num(t.value).toLocaleString('id-ID') : ''; });
  nativePlugins()?.App?.addListener('backButton', () => ($('modal').classList.contains('open') ? closeSheet() : nativePlugins().App.exitApp()));
}
