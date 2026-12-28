'use strict';
const blank = () => ({ settings: { ...SEED.settings }, villas: [], addons: [], orders: {}, surveys: {}, expenses: {}, blocks: {}, deals: {}, brokerPct: 0 });
let db = { ...blank(), ...store.get('vp_admin', {}) };
let auth = store.get('vp_auth', null);
let page = 'home', filter = 'Semua', query = '', calVilla = '', month = 0, photos = [];
const STATUS = ['Baru', 'DP Lunas', 'Lunas', 'Selesai', 'Batal'];
const LOCKING = ['DP Lunas', 'Lunas', 'Selesai'];
const tone = { Baru: 'warn', 'DP Lunas': 'ok', Lunas: 'ok', Selesai: '', Batal: 'bad' };

const cache = () => store.set('vp_admin', { ...db, villas: db.villas.map(stripPhotos) });
// Unggah foto baru ke node terpisah, lalu simpan data villa yang ringan
async function saveVillaCloud(v) {
  for (const p of v.photos) if (!p.ref && p.url?.startsWith('data:')) {
    const ref = uid('p');
    await write(`photos/${v.id}/${ref}`, p.url);
    await idb('readwrite', (s) => s.put(p.url, ref)).catch(() => {});
    p.ref = ref;
  }
  await write('public/villas/' + v.id, stripPhotos(v));
}
const villa = (id) => db.villas.find((v) => v.id === id);
const orders = () => Object.values(db.orders).sort((a, b) => b.createdAt - a.createdAt);

// ---------- Login & cloud ----------
async function token() {
  if (!auth) throw new Error('denied');
  if (Date.now() < auth.expires) return auth.idToken;
  const res = await fetch('https://securetoken.googleapis.com/v1/token?key=' + FB.key, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: auth.refresh }) });
  if (!res.ok) { if (res.status === 400) { auth = null; store.set('vp_auth', null); $('login').classList.add('open'); } throw new Error('denied'); }
  const r = await res.json();
  auth = { idToken: r.id_token, refresh: r.refresh_token, expires: Date.now() + (r.expires_in - 60) * 1000 };
  store.set('vp_auth', auth);
  return auth.idToken;
}
const write = async (path, value) => fbFetch(path, value === null ? { method: 'DELETE' } : { method: 'PUT', body: JSON.stringify(value) }, await token());

// Tanggal terisi yang boleh dilihat publik (tanpa data tamu)
function bookedMap(villaId) {
  const map = {};
  for (const d of Object.keys(db.blocks[villaId] || {})) if (d >= iso()) map[d] = 'full';
  for (const o of orders()) if (o.villaId === villaId && LOCKING.includes(o.status)) for (const d of stayDates(o.checkIn, o.checkOut)) if (d >= iso()) map[d] = 'booked';
  return map;
}
const publishBooked = (id) => write('public/booked/' + id, bookedMap(id));

function fromInbox(key, x) {
  const v = villa(x.villaId), transit = Boolean(x.transit);
  const stay = v && computeStay(v, x.checkIn, x.checkOut, { settings: db.settings, addons: db.addons, qty: parseAddons(x.addons), promo: x.promo, transit });
  let code = validCode(x.code) ? x.code : newCode();
  if (orders().some((o) => o.code === code && o.id !== key)) code = newCode();
  return { id: key, code, villaId: String(x.villaId), villaName: v?.name || String(x.villaName), guestName: String(x.guestName), guestWa: String(x.guestWa), qty: Number(x.qty) || 1, note: String(x.note || ''), checkIn: String(x.checkIn), checkOut: String(x.checkOut), transit,
    total: stay ? stay.total : Number(x.total) || 0, dp: stay?.dp || 0, addonText: stay?.addonText || '', promo: stay?.discount ? String(x.promo) : '', markup: Number(x.markup) || 0, brokerName: String(x.brokerName || ''), brokerWa: String(x.brokerWa || ''), status: 'Baru', claim: '', createdAt: Number(x.createdAt) || Date.now() };
}
// Simpan pesanan + voucher publik (tanpa nomor HP)
async function putOrder(o) {
  await write('private/orders/' + o.id, o);
  if (validCode(o.code)) await write('voucher/' + o.code, { code: o.code, villaName: o.villaName, guestName: o.guestName, qty: o.qty, checkIn: o.checkIn, checkOut: o.checkOut, transit: o.transit || false, total: o.total, markup: o.markup, dp: o.dp, addonText: o.addonText || '', status: o.status });
  db.orders[o.id] = o;
}
let syncing = false;
async function sync(manual) {
  if (!auth || syncing) return;
  syncing = true;
  try {
    const t = await token();
    const [pub, priv, inbox] = await Promise.all([fbFetch('public', {}, t), fbFetch('private', {}, t), fbFetch('inbox', {}, t)]);
    if (!pub?.villas) {
      db.settings = { ...SEED.settings }; db.villas = SEED.villas.map(fixVilla); db.addons = SEED.addons;
      await write('public/settings', db.settings);
      await write('public/addons', db.addons);
      for (const v of db.villas) await saveVillaCloud(v);
    } else {
      db.settings = { ...SEED.settings, ...pub.settings };
      db.villas = Object.values(pub.villas).map(fixVilla);
      db.addons = Object.values(pub.addons || {});
    }
    for (const k of ['orders', 'surveys', 'expenses', 'blocks', 'deals']) db[k] = priv?.[k] || {};
    db.brokerPct = priv?.brokerPct || 0;
    for (const [key, x] of Object.entries(inbox || {})) {
      if (x.type === 'survey') {
        const s = { id: key, villaName: String(x.villaName), guestName: String(x.guestName), guestWa: String(x.guestWa), date: String(x.checkIn), time: String(x.time || ''), note: String(x.note || ''), done: false, createdAt: Number(x.createdAt) };
        await write('private/surveys/' + key, s); db.surveys[key] = s;
      } else if (x.type === 'paid') {
        const o = orders().find((y) => y.code === x.code);
        if (o) await putOrder({ ...o, claim: x.claim === 'LUNAS' ? 'LUNAS' : 'DP' });
      } else await putOrder(fromInbox(key, x));
      await write('inbox/' + key, null);
      if (!manual) toast(`Masuk: ${x.type === 'survey' ? 'jadwal survey' : x.type === 'paid' ? 'konfirmasi bayar' : 'pesanan baru'}`);
    }
    await loadPhotos(db.villas);
    cache();
    $('sub').textContent = 'Tersambung · ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    if (manual) toast('Data terbaru.');
  } catch (e) {
    $('sub').textContent = e.message === 'denied' ? 'Ditolak: pasang rules Firebase' : 'Offline';
    if (manual) toast($('sub').textContent);
  } finally { syncing = false; }
  // Jangan timpa isian pengaturan yang belum disimpan
  if ((manual || page !== 'more') && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) render();
}

// ---------- Hitungan ----------
function profit(o) {
  const deal = db.deals[o.villaId] || {};
  let nett = 0;
  if (o.transit) nett = Number(deal.nettTransit) || 0;
  else for (const d of stayDates(o.checkIn, o.checkOut)) { const day = toDate(d).getDay(); nett += Number(day === 5 || day === 6 ? deal.nettWe : deal.nettWd) || 0; }
  const fee = o.brokerName ? Math.round(o.total * db.brokerPct / 100) : 0;
  return { nett, fee, value: nett ? o.total - nett - fee : null };
}
const paidOrders = () => orders().filter((o) => LOCKING.includes(o.status));
const clash = (o) => stayDates(o.checkIn, o.checkOut).some((d) => db.blocks[o.villaId]?.[d] || paidOrders().some((x) => x.id !== o.id && x.villaId === o.villaId && d >= x.checkIn && d < x.checkOut));

// ---------- Tampilan ----------
const orderItem = (o) => `<button class="item" data-act="order" data-id="${esc(o.id)}"><span><b>${esc(o.guestName)}</b><small>${esc(o.villaName)} · ${tgl(o.checkIn)} (${o.transit ? 'transit' : nightsOf(o.checkIn, o.checkOut) + ' mlm'})${o.brokerName ? ' · via ' + esc(o.brokerName) : ''}${o.claim && o.status !== 'Lunas' && o.status !== 'Selesai' ? ' · 💰 klaim bayar ' + esc(o.claim) : ''}</small></span><span style="text-align:right"><b>${rp(o.total)}</b><span class="tag ${tone[o.status]}">${esc(o.status)}</span></span></button>`;
function filtered() {
  const q = query.toLowerCase();
  return orders().filter((o) => (filter === 'Semua' || o.status === filter) && `${o.guestName} ${o.code} ${o.villaName} ${o.brokerName}`.toLowerCase().includes(q)).map(orderItem).join('') || empty('Tidak ada pesanan.');
}
const views = {
  home() {
    const key = iso().slice(0, 7);
    const thisMonth = paidOrders().filter((o) => o.checkIn.startsWith(key));
    const profits = thisMonth.map((o) => profit(o).value);
    const [y, m] = key.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const active = db.villas.filter((v) => v.active);
    const filled = thisMonth.filter((o) => villa(o.villaId)?.active).reduce((s, o) => s + stayDates(o.checkIn, o.checkOut).filter((d) => d.startsWith(key)).length, 0);
    const chart = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
      const k = iso(d).slice(0, 7);
      chart.push({ label: d.toLocaleDateString('id-ID', { month: 'short' }), v: paidOrders().filter((o) => o.checkIn.startsWith(k)).reduce((s, o) => s + o.total, 0) });
    }
    const max = Math.max(1, ...chart.map((c) => c.v));
    const soon = paidOrders().filter((o) => o.checkIn >= iso() && o.checkIn <= plus(iso(), 7)).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    const fresh = orders().filter((o) => o.status === 'Baru');
    return `<div class="grid"><div class="panel"><small>Omzet bulan ini</small><b>${rp(thisMonth.reduce((s, o) => s + o.total, 0))}</b></div><div class="panel"><small>Profit bulan ini</small><b>${rp(profits.reduce((s, p) => s + (p || 0), 0))}</b></div><div class="panel"><small>Pesanan baru</small><b>${fresh.length}</b></div><div class="panel"><small>Okupansi</small><b>${active.length ? Math.round(filled / (active.length * days) * 100) : 0}%</b></div></div>
      ${profits.includes(null) ? '<p class="muted">Sebagian pesanan belum dihitung profitnya karena harga nett owner kosong.</p>' : ''}
      <div class="panel"><b>Omzet 6 bulan (juta)</b><div class="chart">${chart.map((c, i) => `<div>${c.v ? (c.v / 1e6).toFixed(1) : ''}<i style="height:${c.v / max * 75}%;animation-delay:${i * .08}s"></i>${c.label}</div>`).join('')}</div></div>
      <h3>Check-in 7 hari ke depan</h3>${soon.map(orderItem).join('') || empty('Belum ada.')}<h3>Perlu dikonfirmasi</h3>${fresh.map(orderItem).join('') || empty('Semua sudah diproses.')}`;
  },
  orders: () => `<input id="q" placeholder="Cari tamu, kode, villa, broker" value="${esc(query)}"><div class="chips">${['Semua', ...STATUS].map((s) => `<button class="chip ${s === filter ? 'on' : ''}" data-act="filter" data-id="${s}">${s}</button>`).join('')}</div>${btn('orderForm', '+ Pesanan Manual')}<div style="height:12px"></div><div id="list">${filtered()}</div>`,
  calendar() {
    if (!villa(calVilla)) calVilla = db.villas[0]?.id || '';
    if (!calVilla) return empty('Tambahkan villa dulu.');
    const map = bookedMap(calVilla);
    const pending = new Set(orders().filter((o) => o.villaId === calVilla && o.status === 'Baru').flatMap((o) => stayDates(o.checkIn, o.checkOut)));
    return `<select id="calVilla">${db.villas.map((v) => `<option value="${esc(v.id)}" ${v.id === calVilla ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      <div class="panel" style="margin-top:12px"><div class="row"><button class="ghost" data-act="month" data-id="-1">‹</button><small>Ketuk untuk tutup/buka tanggal</small><button class="ghost" data-act="month" data-id="1">›</button></div>${monthGrid(month, (d) => `${map[d] || ''} ${pending.has(d) ? 'pending' : ''}`, 'day')}
      <p class="muted" style="margin-top:10px">Merah: DP/lunas · Oranye: ditutup · Garis kuning: menunggu konfirmasi</p></div>${btn('shareFree', 'Bagikan tanggal kosong via WA', '', 'wa')}`;
  },
  villas: () => btn('villaForm', '+ Villa Baru') + '<div style="height:12px"></div>' + db.villas.map((v) => `<button class="item" data-act="villaForm" data-id="${esc(v.id)}"><span><b>${esc(v.name)}</b><small>${esc(v.area)} · WD ${rp(v.priceWd)} · WE ${rp(v.priceWe)}</small></span><span class="tag ${v.active ? 'ok' : 'bad'}">${v.active ? 'Tampil' : 'Sembunyi'}</span></button>`).join(''),
  more() {
    const brokers = {};
    for (const o of paidOrders().filter((x) => x.brokerName)) {
      const k = o.brokerWa || o.brokerName;
      brokers[k] ||= { name: o.brokerName, wa: o.brokerWa, n: 0, total: 0, fee: 0 };
      brokers[k].n++; brokers[k].total += o.total; brokers[k].fee += profit(o).fee;
    }
    const surveys = Object.values(db.surveys).sort((a, b) => a.date.localeCompare(b.date));
    const s = db.settings, month = iso().slice(0, 7);
    const costs = Object.values(db.expenses).filter((e) => e.date.startsWith(month));
    const web = [['brandName', 'Nama brand'], ['brandBadge', 'Badge header'], ['brandTagline', 'Tagline'], ['heroTitle', 'Judul utama'], ['heroHighlight', 'Teks sorotan'], ['heroRating', 'Badge rating'], ['heroSubtitle', 'Deskripsi hero'], ['catalogTitle', 'Judul katalog'], ['featuresTitle', 'Judul keunggulan'], ['footerText', 'Teks footer']];
    const pay = [['adminWa', 'WA admin'], ['dpPercent', 'DP minimal (%)'], ['bank', 'Bank'], ['bankNumber', 'No. rekening'], ['bankHolder', 'Atas nama'], ['qrisUrl', 'URL gambar QRIS (https)']];
    return `<h3>Jadwal survey</h3>${surveys.map((x) => `<button class="item" data-act="survey" data-id="${esc(x.id)}"><span><b>${esc(x.guestName)}</b><small>${esc(x.villaName)} · ${tgl(x.date)} ${esc(x.time)}</small></span><span class="tag ${x.done ? 'ok' : 'warn'}">${x.done ? 'Dikonfirmasi' : 'Menunggu'}</span></button>`).join('') || empty('Belum ada.')}
      <h3>Broker</h3>${Object.values(brokers).map((b) => `<button class="item" data-act="waBroker" data-id="${esc(b.wa)}"><span><b>${esc(b.name)}</b><small>${b.n} booking · ${rp(b.total)}</small></span><span><small>Komisi</small><br><b>${rp(b.fee)}</b></span></button>`).join('') || empty('Belum ada booking dari broker.')}
      <h3>Biaya bulan ini: ${rp(costs.reduce((a, e) => a + e.amount, 0))}</h3>${costs.map((e) => `<button class="item" data-act="delExpense" data-id="${esc(e.id)}"><span><b>${esc(e.note)}</b><small>${tgl(e.date)}</small></span><b>${rp(e.amount)}</b></button>`).join('')}${btn('expenseForm', '+ Catat Biaya', '', 'alt')}
      <h3>Laporan untuk pemilik villa</h3><div class="panel">${db.villas.map((v) => btn('ownerReport', esc(v.name), v.id, 'alt')).join('')}</div>
      <h3>Layanan tambahan</h3>${db.addons.map((a) => `<button class="item" data-act="addonForm" data-id="${esc(a.id)}"><span><b>${esc(a.name)}</b><small>${esc(a.unit)}</small></span><b>${rp(a.price)}</b></button>`).join('')}${btn('addonForm', '+ Layanan', '', 'alt')}
      <h3>Tulisan website</h3><div class="panel">${web.map(([k, l]) => field('w_' + k, l, s[k])).join('')}</div>
      <h3>Pembayaran & harga</h3><div class="panel">${pay.map(([k, l]) => field('w_' + k, l, s[k])).join('')}<label for="w_seasons">Harga musim liburan (mulai:akhir:naik%)</label><textarea id="w_seasons" rows="3" placeholder="2026-12-24:2027-01-03:25">${esc(s.seasons)}</textarea>${field('w_promos', 'Kode promo (KODE:diskon%, pisah koma)', s.promos, 'placeholder="HEMAT10:10"')}${field('sPct', 'Komisi broker dari admin (%)', db.brokerPct, 'type="number" min="0" max="100"')}${btn('saveSettings', 'Simpan & Kirim ke Website')}</div>
      <div class="panel">${btn('export', 'Ekspor Pesanan (Excel/CSV)', '', 'alt')}${btn('backup', 'Backup Data', '', 'alt')}${btn('restore', 'Pulihkan Backup (lama/baru)', '', 'alt')}<input type="file" id="restoreFile" accept=".json" hidden>${btn('logout', 'Keluar Akun', '', 'red')}</div>`;
  },
};
function render() {
  document.body.classList.toggle('light', store.get('vp_light', false));
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.id === page));
  $('view').innerHTML = views[page]();
}

function orderSheet(id) {
  const o = db.orders[id];
  if (!o) return closeSheet();
  const p = profit(o);
  const rows = [['Kode', o.code], ['Villa', o.villaName], ['Jadwal', o.transit ? `${tgl(o.checkIn)} (transit)` : `${tgl(o.checkIn)} – ${tgl(o.checkOut)}`], ['Tambahan', o.addonText || '-'], ['Tamu', `${o.qty} orang`], ['WA', o.guestWa], ['Harga villa', rp(o.total)], ['DP', rp(o.dp)], ['Nett owner', p.nett ? rp(p.nett) : 'belum diisi'], ['Profit', p.value === null ? '-' : rp(p.value)]];
  if (o.brokerName) rows.push(['Broker', `${o.brokerName} · ${o.brokerWa}`], ['Komisi admin', rp(p.fee)], ['Markup broker', rp(o.markup)]);
  if (o.note) rows.push(['Catatan', o.note]);
  if (o.promo) rows.push(['Promo', o.promo]);
  if (o.claim) rows.push(['Klaim tamu', `Sudah transfer ${o.claim}, cek mutasi rekening`]);
  openSheet(`<div class="row"><h3>${esc(o.guestName)}</h3><button class="ghost" data-act="close">✕</button></div>${o.status === 'Baru' && clash(o) ? '<p class="tag bad">Bentrok dengan jadwal yang sudah terkunci</p>' : ''}
    ${rows.map(([k, v]) => `<div class="line"><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('')}
    <label>Ubah status</label><div class="chips">${STATUS.map((s) => `<button class="chip ${s === o.status ? 'on' : ''}" data-act="status" data-id="${esc(id)}|${s}">${s}</button>`).join('')}</div>
    ${btn('waConfirm', 'Kirim konfirmasi & rekening', id, 'wa')}${btn('waRemind', 'Ingatkan pelunasan & check-in', id, 'wa')}${btn('invoice', 'Bagikan E-Voucher (gambar)', id)}${btn('delOrder', 'Hapus pesanan', id, 'red')}`);
}
function villaSheet(id) {
  const v = villa(id) || { id: uid('v-'), area: 'Cisarua', capacity: 10, bedrooms: 2, bathrooms: 2, facilities: [], photos: [], active: true };
  const d = db.deals[v.id] || {};
  photos = [...v.photos];
  openSheet(`<div class="row"><h3>${villa(id) ? 'Edit' : 'Tambah'} Villa</h3><button class="ghost" data-act="close">✕</button></div>${field('vName', 'Nama villa', v.name, 'maxlength="80"')}${field('vArea', 'Area', v.area)}
    <div class="two"><div>${money('vWd', 'Jual weekday', v.priceWd)}</div><div>${money('vNwd', 'Nett owner WD', d.nettWd)}</div><div>${money('vWe', 'Jual weekend', v.priceWe)}</div><div>${money('vNwe', 'Nett owner WE', d.nettWe)}</div></div>
    <div class="two"><div>${money('vTr', 'Jual transit', v.priceTransit)}</div><div>${money('vNtr', 'Nett owner transit', d.nettTransit)}</div></div><div class="two"><div>${field('vCap', 'Kapasitas', v.capacity, 'type="number" min="1"')}</div><div>${field('vBed', 'Kamar tidur', v.bedrooms, 'type="number" min="0"')}</div><div>${field('vBath', 'Kamar mandi', v.bathrooms, 'type="number" min="0"')}</div></div>
    ${field('vFac', 'Fasilitas (pisahkan dengan koma)', v.facilities.join(', '))}<label for="vDesc">Deskripsi</label><textarea id="vDesc" rows="3">${esc(v.description || '')}</textarea>
    ${field('vOwner', 'Nama pemilik (rahasia)', d.owner)}${field('vOwnerWa', 'WA pemilik (rahasia)', d.ownerWa, 'inputmode="tel"')}
    ${field('vUrl', 'Tambah foto lewat link https', '', 'placeholder="https://..."')}${btn('addUrl', 'Tambahkan link', '', 'alt')}<label for="vPhoto">Foto dari HP (maksimal 6)</label><input type="file" id="vPhoto" accept="image/*" multiple><div class="thumbs" id="thumbs"></div>
    <label><input type="checkbox" id="vActive" ${v.active ? 'checked' : ''}>Tampilkan di website & broker</label>${btn('saveVilla', 'Simpan', v.id)}${villa(id) ? btn('delVilla', 'Hapus villa', v.id, 'red') : ''}`);
  thumbs();
}
const thumbs = () => ($('thumbs').innerHTML = photos.map((p, i) => `<button type="button" data-act="delPhoto" data-id="${i}" aria-label="Hapus foto"><img src="${esc(safeUrl(p.url))}" alt=""><span>×</span></button>`).join(''));
function compress(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, 900 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .7)); };
    im.onerror = no; im.src = url;
  });
}
// Backup dari aplikasi admin lama
function fromOldBackup(d) {
  const key = (v) => String(v).replace(/[.#$/\[\]]/g, '-');
  const pay = d.payment || {}, bank = pay.banks?.[0] || {};
  const settings = { ...SEED.settings, ...(d.webContent || {}), adminWa: waNum(pay.waAdmin) || SEED.settings.adminWa, dpPercent: pay.dpPercent || 30, bank: bank.bank || '', bankNumber: bank.number || '', bankHolder: bank.holder || '', qrisUrl: pay.qrisUrl || '' };
  const villas = d.villas.map((v) => ({ id: key(v.id), name: v.name, area: v.location, priceWd: v.priceWeekday, priceWe: v.priceWeekend || v.priceWeekday, priceTransit: v.priceTransit || 0, bedrooms: v.bedrooms, bathrooms: v.bathrooms, capacity: v.maxGuests, facilities: v.facilities || [], description: v.desc || '', photos: (v.photos || []).map((url) => ({ url })), active: true }));
  const map = { DP: 'DP Lunas', SELESAI: 'Selesai', LUNAS: 'Lunas' };
  const out = {}, blocks = {};
  for (const o of d.orders || []) {
    const id = key(o.id), transit = o.duration === 'transit';
    out[id] = { id, code: o.id, villaId: key(o.villaId), villaName: o.villaName, guestName: o.customerName, guestWa: waNum(o.customerPhone), qty: o.guests || 1, note: '', checkIn: o.checkinDate, checkOut: plus(o.checkinDate, transit ? 1 : Number(o.duration) || 1), transit, total: o.totalPrice || 0, dp: o.dpAmount || 0, addonText: o.addonsSummary || '', promo: '', markup: 0, brokerName: '', brokerWa: '', status: map[o.stage] || 'Baru', claim: '', createdAt: Date.parse(o.createdAt) || Date.now() };
  }
  for (const [k, state] of Object.entries(d.availability || {})) {
    const at = k.lastIndexOf('_'), villaId = key(k.slice(0, at)), date = k.slice(at + 1);
    const covered = Object.values(out).some((o) => o.villaId === villaId && LOCKING.includes(o.status) && date >= o.checkIn && date < o.checkOut);
    if (state !== 'free' && !covered) (blocks[villaId] ||= {})[date] = true;
  }
  const surveys = Object.fromEntries((d.surveys || []).map((s) => [key(s.id), { id: key(s.id), villaName: s.villaName, guestName: s.customerName, guestWa: waNum(s.customerPhone), date: s.surveyDate, time: s.surveyTime, note: s.notes || '', done: s.status === 'TERKONFIRMASI', createdAt: Date.now() }]));
  return { settings, villas, addons: d.addons || [], orders: out, surveys, blocks };
}

// ---------- Aksi ----------
wire({
  go: (id) => { page = id; query = ''; render(); window.scrollTo(0, 0); },
  theme: () => { store.set('vp_light', !store.get('vp_light', false)); render(); },
  sync: () => sync(true),
  close: closeSheet,
  async login() {
    $('loginErr').textContent = 'Memeriksa...';
    let r;
    try {
      const res = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + FB.key, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('email').value.trim(), password: $('pass').value, returnSecureToken: true }) });
      r = await res.json();
      if (!res.ok) return ($('loginErr').textContent = 'Email atau kata sandi salah.');
    } catch (_) { return ($('loginErr').textContent = 'Tidak bisa tersambung. Cek internet.'); }
    if (r.localId !== FB.adminUid) return ($('loginErr').textContent = 'Akun ini bukan admin.');
    auth = { idToken: r.idToken, refresh: r.refreshToken, expires: Date.now() + (r.expiresIn - 60) * 1000 };
    store.set('vp_auth', auth); $('pass').value = ''; $('login').classList.remove('open');
    await sync(true);
  },
  logout() { if (!confirm('Keluar dari akun admin?')) return; auth = null; db = blank(); localStorage.removeItem('vp_auth'); localStorage.removeItem('vp_admin'); render(); $('login').classList.add('open'); },
  filter: (id) => { filter = id; render(); },
  order: orderSheet,
  async status(key) {
    const [id, status] = key.split('|'), o = db.orders[id];
    if (LOCKING.includes(status) && !LOCKING.includes(o.status) && clash(o) && !confirm('Jadwal bentrok. Tetap kunci pesanan ini?')) return;
    const next = { ...o, status };
    await putOrder(next); await publishBooked(o.villaId); cache(); render(); orderSheet(id);
  },
  async delOrder(id) {
    if (!confirm('Hapus pesanan ini?')) return;
    const { villaId, code } = db.orders[id];
    if (validCode(code)) await write('voucher/' + code, null);
    await write('private/orders/' + id, null); delete db.orders[id]; await publishBooked(villaId); cache(); closeSheet(); render();
  },
  orderForm() {
    openSheet(`<div class="row"><h3>Pesanan Manual</h3><button class="ghost" data-act="close">✕</button></div><label for="mVilla">Villa</label><select id="mVilla">${db.villas.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select>${field('mName', 'Nama tamu', '', 'maxlength="60"')}${field('mWa', 'No. WA', '', 'inputmode="tel"')}<div class="two"><div>${field('mIn', 'Check-in', iso(), 'type="date"')}</div><div>${field('mOut', 'Check-out', plus(iso(), 1), 'type="date"')}</div></div>${field('mQty', 'Jumlah tamu', 10, 'type="number" min="1"')}${field('mBroker', 'Nama broker (opsional)')}<label><input type="checkbox" id="mTransit">Transit (tanpa menginap)</label>${btn('saveOrder', 'Simpan')}`);
  },
  async saveOrder() {
    const transit = $('mTransit').checked, checkIn = $('mIn').value, checkOut = transit ? plus(checkIn, 1) : $('mOut').value;
    const v = villa($('mVilla').value);
    if (!v || !computeStay(v, checkIn, checkOut, { transit }) || !$('mName').value.trim()) return toast('Lengkapi nama dan tanggal.');
    const id = uid('m-');
    const o = fromInbox(id, { villaId: v.id, villaName: v.name, guestName: $('mName').value.trim(), guestWa: waNum($('mWa').value), qty: num($('mQty').value), checkIn, checkOut, transit, brokerName: $('mBroker').value.trim(), createdAt: Date.now() });
    await putOrder(o); cache(); render(); orderSheet(id);
  },
  waConfirm(id) { const o = db.orders[id]; sendWa(o.guestWa, `Halo ${o.guestName}, pesanan *${o.code}* di *${o.villaName}*\n${tgl(o.checkIn)} s/d ${tgl(o.checkOut)}\nTotal: ${rp(o.total + o.markup)}\nDP pengunci jadwal: ${rp(o.dp)}\nTransfer ke: ${db.settings.bank} ${db.settings.bankNumber} a.n. ${db.settings.bankHolder}\nJadwal terkunci setelah DP diterima. Terima kasih.\n${db.settings.brandName}`); },
  waRemind(id) { const o = db.orders[id]; sendWa(o.guestWa, `Halo ${o.guestName}, mengingatkan check-in di *${o.villaName}* tanggal ${tgl(o.checkIn)}.\nSisa pelunasan: ${rp(o.status === 'Lunas' || o.status === 'Selesai' ? 0 : o.total + o.markup - (o.status === 'DP Lunas' ? o.dp : 0))}.\nSampai jumpa!\n${db.settings.brandName}`); },
  invoice: (id) => voucherImage(db.orders[id], db.settings),
  survey(id) {
    const s = db.surveys[id];
    openSheet(`<div class="row"><h3>Survey ${esc(s.guestName)}</h3><button class="ghost" data-act="close">✕</button></div>${[['Villa', s.villaName], ['Waktu', `${tgl(s.date)} ${s.time}`], ['WA', s.guestWa], ['Catatan', s.note || '-']].map(([k, v]) => `<div class="line"><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('')}${btn('confirmSurvey', 'Konfirmasi & kirim WA', id, 'wa')}${btn('delSurvey', 'Hapus', id, 'red')}`);
  },
  async confirmSurvey(id) { const s = { ...db.surveys[id], done: true }; sendWa(s.guestWa, `Halo ${s.guestName}, jadwal survey ${s.villaName} pada ${tgl(s.date)} pukul ${s.time} kami konfirmasi. ${db.settings.brandName}`); await write('private/surveys/' + id, s); db.surveys[id] = s; cache(); closeSheet(); render(); },
  async delSurvey(id) { if (!confirm('Hapus jadwal survey?')) return; await write('private/surveys/' + id, null); delete db.surveys[id]; cache(); closeSheet(); render(); },
  expenseForm() { openSheet(`<div class="row"><h3>Catat Biaya</h3><button class="ghost" data-act="close">✕</button></div>${field('eNote', 'Keterangan')}${money('eAmount', 'Jumlah')}${btn('saveExpense', 'Simpan')}`); },
  async saveExpense() { const e = { id: uid('e-'), date: iso(), note: $('eNote').value.trim(), amount: num($('eAmount').value) }; if (!e.note || !e.amount) return toast('Isi keterangan dan jumlah.'); await write('private/expenses/' + e.id, e); db.expenses[e.id] = e; cache(); closeSheet(); render(); },
  async delExpense(id) { if (!confirm('Hapus biaya ini?')) return; await write('private/expenses/' + id, null); delete db.expenses[id]; cache(); render(); },
  ownerReport(id) {
    const month = iso().slice(0, 7), deal = db.deals[id] || {};
    const list = paidOrders().filter((o) => o.villaId === id && o.checkIn.startsWith(month)).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    const text = `Laporan *${villa(id).name}* bulan ${toDate(month + '-01').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}\n${list.map((o) => `• ${tgl(o.checkIn)} (${o.transit ? 'transit' : nightsOf(o.checkIn, o.checkOut) + ' malam'}): ${rp(profit(o).nett)}`).join('\n') || 'Belum ada booking.'}\nTotal hak pemilik: *${rp(list.reduce((a, o) => a + profit(o).nett, 0))}*`;
    if (deal.ownerWa) sendWa(deal.ownerWa, text); else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  },
  addonForm(id) {
    const a = db.addons.find((x) => x.id === id) || { id: uid('a-'), name: '', price: 0, unit: 'per paket' };
    openSheet(`<div class="row"><h3>Layanan tambahan</h3><button class="ghost" data-act="close">✕</button></div>${field('aName', 'Nama', a.name)}${money('aPrice', 'Harga', a.price)}${field('aUnit', 'Satuan', a.unit)}${btn('saveAddon', 'Simpan', a.id)}${db.addons.some((x) => x.id === a.id) ? btn('delAddon', 'Hapus', a.id, 'red') : ''}`);
  },
  async saveAddon(id) {
    const a = { id, name: $('aName').value.trim(), price: num($('aPrice').value), unit: $('aUnit').value.trim() || 'per paket' };
    if (!a.name) return toast('Isi nama layanan.');
    const next = db.addons.some((x) => x.id === id) ? db.addons.map((x) => (x.id === id ? a : x)) : [...db.addons, a];
    await write('public/addons', next); db.addons = next; cache(); closeSheet(); render();
  },
  async delAddon(id) { if (!confirm('Hapus layanan ini?')) return; const next = db.addons.filter((x) => x.id !== id); await write('public/addons', next); db.addons = next; cache(); closeSheet(); render(); },
  addUrl() { const url = $('vUrl').value.trim(); if (!/^https:\/\//i.test(url) || photos.length >= 6) return toast('Link harus https, maksimal 6 foto.'); photos.push({ url }); $('vUrl').value = ''; thumbs(); },
  month: (step) => { month = Math.max(-12, Math.min(12, month + Number(step))); render(); },
  async day(date) {
    const state = bookedMap(calVilla)[date];
    if (date < iso()) return;
    if (state === 'booked') return toast('Terisi pesanan. Ubah lewat menu Pesanan.');
    const next = { ...(db.blocks[calVilla] || {}) };
    if (next[date]) delete next[date]; else next[date] = true;
    await write('private/blocks/' + calVilla, next); db.blocks[calVilla] = next; await publishBooked(calVilla); cache(); render();
  },
  shareFree() {
    const map = bookedMap(calVilla);
    const free = Array.from({ length: 30 }, (_, i) => plus(iso(), i)).filter((d) => !map[d]).map((d) => toDate(d).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }));
    window.open('https://wa.me/?text=' + encodeURIComponent(`Tanggal kosong *${villa(calVilla).name}* (30 hari):\n${free.join('\n') || 'Penuh'}`), '_blank');
  },
  villaForm: villaSheet,
  delPhoto: (i) => { photos.splice(Number(i), 1); thumbs(); },
  async saveVilla(id) {
    const v = { id, name: $('vName').value.trim(), area: $('vArea').value.trim() || 'Puncak', priceWd: num($('vWd').value), priceWe: num($('vWe').value), priceTransit: num($('vTr').value), capacity: num($('vCap').value) || 1, bedrooms: num($('vBed').value), bathrooms: num($('vBath').value),
      facilities: $('vFac').value.split(',').map((s) => s.trim()).filter(Boolean), description: $('vDesc').value.trim(), photos, active: $('vActive').checked };
    if (!v.name || !v.priceWd || !v.priceWe) return toast('Nama dan harga jual wajib diisi.');
    const deal = { nettTransit: num($('vNtr').value), nettWd: num($('vNwd').value), nettWe: num($('vNwe').value), owner: $('vOwner').value.trim(), ownerWa: $('vOwnerWa').value.trim() };
    const removed = (villa(id)?.photos || []).filter((p) => p.ref && !v.photos.some((x) => x.ref === p.ref));
    await saveVillaCloud(v); await write('private/deals/' + id, deal);
    for (const p of removed) await write(`photos/${id}/${p.ref}`, null);
    const i = db.villas.findIndex((x) => x.id === id);
    if (i >= 0) db.villas[i] = v; else db.villas.push(v);
    db.deals[id] = deal; cache(); closeSheet(); render(); toast('Villa disimpan.');
  },
  async delVilla(id) {
    if (orders().some((o) => o.villaId === id)) return toast('Ada riwayat pesanan. Sembunyikan saja villanya.');
    if (db.villas.length === 1) return toast('Minimal satu villa. Edit saja villa ini.');
    if (!confirm('Hapus villa ini?')) return;
    for (const path of ['photos/', 'public/villas/', 'public/booked/', 'private/deals/', 'private/blocks/']) await write(path + id, null);
    db.villas = db.villas.filter((v) => v.id !== id); cache(); closeSheet(); render();
  },
  async saveSettings() {
    const s = { ...db.settings };
    for (const k of Object.keys(SEED.settings)) if ($('w_' + k)) s[k] = $('w_' + k).value.trim() || (['qrisUrl', 'seasons', 'promos'].includes(k) ? '' : SEED.settings[k]);
    s.adminWa = waNum(s.adminWa); s.dpPercent = Math.max(5, Math.min(100, Number(s.dpPercent) || 30));
    const pct = Math.max(0, Math.min(100, Number($('sPct').value) || 0));
    await write('public/settings', s); await write('private/brokerPct', pct); db.settings = s; db.brokerPct = pct; cache(); document.activeElement?.blur(); render(); toast('Tersimpan & terkirim ke website.');
  },
  waBroker: (wa) => sendWa(wa, `Halo, ini rekap dari ${db.settings.brandName}.`),
  export() {
    const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = [['Kode', 'Status', 'Tamu', 'WA', 'Villa', 'Check-in', 'Check-out', 'Total', 'DP', 'Profit', 'Broker'], ...orders().map((o) => [o.code, o.status, o.guestName, o.guestWa, o.villaName, o.checkIn, o.checkOut, o.total, o.dp, profit(o).value ?? '', o.brokerName])];
    shareBlob(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv' }), `pesanan-${iso()}.csv`, 'Laporan pesanan');
  },
  restore: () => $('restoreFile').click(),
  backup: () => shareBlob(new Blob([JSON.stringify(db)], { type: 'application/json' }), `backup-villa-${iso()}.json`, 'Backup data villa'),
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') { query = e.target.value; $('list').innerHTML = filtered(); } });
document.addEventListener('change', async (e) => {
  if (e.target.id === 'calVilla') { calVilla = e.target.value; render(); }
  if (e.target.id === 'restoreFile' && e.target.files[0]) {
    try {
      let b = JSON.parse(await e.target.files[0].text());
      if (b.data) b = fromOldBackup(b.data);
      if (!Array.isArray(b.villas) || typeof b.orders !== 'object') throw new Error('format');
      if (!confirm(`Tulis ${b.villas.length} villa dan ${Object.keys(b.orders).length} pesanan ke cloud?`)) return;
      await write('public/settings', b.settings);
      await write('public/addons', b.addons || []);
      for (const v of db.villas) if (!b.villas.some((x) => x.id === v.id)) await write('public/villas/' + v.id, null);
      for (const v of b.villas) await saveVillaCloud(fixVilla(v));
      for (const o of Object.values(b.orders)) await putOrder(o);
      for (const k of ['surveys', 'expenses', 'deals', 'blocks']) for (const [id, x] of Object.entries(b[k] || {})) await write(`private/${k}/${id}`, x);
      await sync();
      for (const v of db.villas) await publishBooked(v.id);
      toast('Backup dipulihkan.');
    } catch (err) { console.error(err); toast('Gagal memulihkan backup.'); }
    e.target.value = '';
  }
  if (e.target.id === 'vPhoto') {
    for (const f of [...e.target.files].slice(0, 6 - photos.length)) { try { photos.push({ url: await compress(f) }); } catch (_) { toast('Ada foto yang tidak bisa dibaca.'); } }
    e.target.value = ''; thumbs();
  }
});
render();
loadPhotos(db.villas).then((changed) => changed && render());
if (auth) sync(); else $('login').classList.add('open');
setInterval(() => { if (!document.hidden && !$('modal').classList.contains('open')) sync(); }, 20000);
