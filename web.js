'use strict';
let data = store.get('vp_public', { settings: SEED.settings, villas: SEED.villas, addons: SEED.addons, booked: {} });
let me = store.get('vp_broker', { active: false, name: '', wa: '', markup: 0 });
let favs = store.get('vp_favs', []);
let mine = store.get('vp_orders', []);
let page = 'home', keyword = '', guests = 0, detailId = '', month = 0, online = null;
let checkIn = plus(iso(), 1), dur = '1', addonQty = {}, promo = '';

const S = () => data.settings;
const isTransit = () => dur === 'transit';
const checkOut = () => plus(checkIn, isTransit() ? 1 : Number(dur));
const villa = (id) => data.villas.find((v) => v.id === id);
const taken = (id, date) => data.booked?.[id]?.[date];
const free = (id) => !stayDates(checkIn, checkOut()).some((d) => taken(id, d));
const stayOf = (v, extra) => computeStay(v, checkIn, checkOut(), { settings: S(), transit: isTransit(), ...extra });
const markup = (nights) => (me.active ? (me.markup || 0) * nights : 0);

async function sync() {
  try {
    const cloud = await fbFetch('public');
    online = true;
    if (cloud?.villas) {
      data = { settings: { ...SEED.settings, ...cloud.settings }, villas: Object.values(cloud.villas).map(fixVilla), addons: Object.values(cloud.addons || {}), booked: cloud.booked || {} };
      store.set('vp_public', { ...data, villas: data.villas.map(stripPhotos) });
    }
  } catch (_) { online = false; }
  const redraw = () => { if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) render(); };
  redraw();
  if (await loadPhotos(data.villas)) redraw();
}
const durationSelect = (id) => `<select id="${id}">${[['transit', 'Transit'], ...Array.from({ length: 14 }, (_, i) => [String(i + 1), `${i + 1} malam`])].map(([k, l]) => `<option value="${k}" ${k === dur ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

function card(v) {
  const stay = stayOf(v), ok = free(v.id);
  const strip = Array.from({ length: 14 }, (_, i) => plus(iso(), i)).map((d) => `<button type="button" class="day ${taken(v.id, d) ? 'booked' : ''}" data-act="stripDay" data-id="${esc(v.id)}|${d}" title="${d}">${Number(d.slice(8))}</button>`).join('');
  return `<article class="villa"><div class="pic" data-act="detail" data-id="${esc(v.id)}"><div class="slides">${v.photos.map((p) => `<img src="${esc(safeUrl(p.url))}" alt="${esc(v.name)}" loading="lazy">`).join('')}</div><span class="tag ${ok ? 'ok' : 'bad'}">${ok ? 'TERSEDIA' : 'PENUH'}</span><button type="button" class="fav" data-act="fav" data-id="${esc(v.id)}" aria-label="Favorit">${favs.includes(v.id) ? '♥' : '♡'}</button></div>
    <div class="info"><b>${esc(v.name)}</b><br><small>📍 ${esc(v.area)} · 👥 ${v.capacity} · 🛏 ${v.bedrooms} · 🛁 ${v.bathrooms}</small><div class="strip">${strip}</div>
    <div class="row"><span class="price">${rp(stay.total + markup(stay.nights))}</span><small>${isTransit() ? 'transit' : stay.nights + ' malam'}</small></div>
    <div class="two"><button type="button" class="btn alt" data-act="surveyForm" data-id="${esc(v.id)}">Survey</button><button type="button" class="btn" data-act="detail" data-id="${esc(v.id)}">Booking</button></div></div></article>`;
}
function grid() {
  const list = data.villas.filter((v) => v.active && `${v.name} ${v.area}`.toLowerCase().includes(keyword.toLowerCase()) && (!guests || v.capacity >= guests) && (page !== 'favorites' || favs.includes(v.id)))
    .sort((a, b) => free(b.id) - free(a.id) || a.priceWd - b.priceWd);
  return `<div class="villas">${list.map(card).join('') || empty(page === 'favorites' ? 'Belum ada favorit. Ketuk ♡ pada villa.' : 'Tidak ada villa yang cocok.')}</div>`;
}
const views = {
  home: () => `<section class="hero"><span class="badge">${esc(S().heroRating)}</span><h2>${esc(S().heroTitle)} <span>${esc(S().heroHighlight)}</span></h2><p><small>${esc(S().heroSubtitle)}</small></p>
      ${field('kw', 'Cari villa / lokasi', keyword)}<div class="two"><div><label for="in">Check-in</label><input type="date" id="in" min="${iso()}" value="${checkIn}"></div><div><label for="dur">Durasi</label>${durationSelect('dur')}</div></div>${field('guests', 'Jumlah tamu', guests || '', 'type="number" min="0" placeholder="Bebas"')}</section>
    ${online === false ? '<p class="tag warn">Offline: ketersediaan mungkin belum terbaru</p>' : ''}<h3>${esc(S().catalogTitle)}</h3><div id="list">${grid()}</div>
    <h3>${esc(S().featuresTitle)}</h3><div class="features"><div class="panel"><i>🔒</i>Jadwal terkunci setelah DP</div><div class="panel"><i>🔍</i>Survey lokasi gratis</div><div class="panel"><i>🧾</i>E-Voucher resmi</div></div><footer>${esc(S().footerText)}</footer>`,
  favorites: () => grid(),
  history: () => `<div class="panel">${field('code', 'Cek E-Voucher dengan kode', '', 'placeholder="INV-..."')}${btn('lookup', 'Cari')}</div>` + (mine.map((o) => `<button class="item" data-act="voucher" data-id="${esc(o.code)}"><span><b>${esc(o.villaName)}</b><small>${esc(o.code)} · ${esc(o.guestName)} · ${tgl(o.checkIn)}</small></span><b>${rp(o.total + (o.markup || 0))}</b></button>`).join('') || empty('Belum ada E-Voucher di perangkat ini.')),
  broker() {
    return `${me.active ? `<div class="grid"><div class="panel"><small>Booking diajukan</small><b>${mine.filter((o) => o.brokerName).length}</b></div><div class="panel"><small>Perkiraan untung</small><b>${rp(mine.reduce((s, o) => s + (o.markup || 0), 0))}</b></div></div>` : ''}
      <div class="panel"><label><input type="checkbox" id="bActive" ${me.active ? 'checked' : ''}>Aktifkan Mode Broker</label>${field('bName', 'Nama broker', me.name, 'maxlength="60"')}${field('bWa', 'Nomor WA broker', me.wa, 'inputmode="tel" maxlength="16"')}${money('bMarkup', 'Keuntungan saya per malam', me.markup)}${btn('saveBroker', 'Simpan')}</div>
      ${me.active ? btn('shareList', 'Bagikan daftar villa kosong', '', 'wa') : ''}`;
  },
};
function render() {
  document.body.classList.toggle('light', store.get('vp_light', false));
  $('brand').textContent = S().brandName;
  $('sub').textContent = me.active ? `Mode Broker · ${me.name}` : `${S().brandBadge} · ${S().brandTagline}`;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.id === page));
  $('view').innerHTML = views[page]();
}

function detail() {
  const v = villa(detailId);
  if (!v) return closeSheet();
  openSheet(`<div class="row"><h3>${esc(v.name)}</h3><button class="ghost" data-act="close">✕</button></div><small>📍 ${esc(v.area)} · 👥 maks ${v.capacity} · 🛏 ${v.bedrooms} · 🛁 ${v.bathrooms}</small>
    <div class="gallery">${v.photos.map((p) => `<img src="${esc(safeUrl(p.url))}" alt="Foto ${esc(v.name)}">`).join('')}</div>
    <div class="chips">${v.facilities.map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</div><p class="muted">${esc(v.description || '')}</p>
    <div class="line"><span>Minggu–Kamis</span><b>${rp(v.priceWd + markup(1))}</b></div><div class="line"><span>Jumat & Sabtu</span><b>${rp(v.priceWe + markup(1))}</b></div>
    <div id="calBox"></div><div class="two"><div><label for="dIn">Check-in</label><input type="date" id="dIn" min="${iso()}" value="${checkIn}"></div><div><label for="dDur">Durasi</label>${durationSelect('dDur')}</div></div>
    ${data.addons.length ? '<h3>Layanan tambahan</h3>' : ''}${data.addons.map((a) => `<div class="line"><span style="text-align:left">${esc(a.name)}<br><small>${rp(a.price)} ${esc(a.unit)}</small></span><span class="stepper"><button type="button" class="ghost" data-act="addon" data-id="${esc(a.id)}|-1">−</button><b id="q-${esc(a.id)}">${addonQty[a.id] || 0}</b><button type="button" class="ghost" data-act="addon" data-id="${esc(a.id)}|1">+</button></span></div>`).join('')}
    ${field('promo', 'Kode promo (opsional)', promo, 'maxlength="20"')}<div id="quote" class="panel" style="margin-top:12px"></div>
    ${field('gName', me.active ? 'Nama klien' : 'Nama lengkap', '', 'maxlength="60"')}${field('gWa', me.active ? 'No. WA klien' : 'No. WhatsApp', '', 'inputmode="tel" maxlength="16"')}${field('gQty', 'Jumlah tamu', guests || 10, 'type="number" min="1"')}${field('gNote', 'Catatan (opsional)', '', 'maxlength="200"')}
    ${btn('book', 'Booking via WhatsApp', v.id, 'wa')}${btn('surveyForm', 'Jadwalkan survey dulu', v.id, 'alt')}${btn('share', me.active ? 'Kirim penawaran ke klien' : 'Bagikan villa', v.id, 'alt')}`);
  quote();
}
const myStay = (v) => stayOf(v, { addons: data.addons, qty: addonQty, promo });
function quote() {
  const v = villa(detailId);
  if (!v || !$('calBox')) return;
  const sel = stayDates(checkIn, checkOut());
  $('calBox').innerHTML = `<div class="row"><button class="ghost" data-act="month" data-id="-1">‹</button><small>Merah: terisi · Biru: pilihan Anda</small><button class="ghost" data-act="month" data-id="1">›</button></div>${monthGrid(month, (d) => (taken(v.id, d) ? 'booked' : sel.includes(d) ? 'sel' : ''), 'pick')}`;
  const s = myStay(v), m = markup(s.nights);
  const line = (k, val) => `<div class="line"><span>${k}</span><b>${val}</b></div>`;
  $('quote').innerHTML = !free(v.id) ? '<span class="tag bad">Tanggal sudah terisi, pilih tanggal lain</span>'
    : line(isTransit() ? 'Tarif transit' : `${s.nights} malam (${s.weekend} akhir pekan)`, rp(s.room + m)) + (s.season ? line('Termasuk tarif musim liburan', rp(s.season)) : '') + (s.extras ? line('Layanan tambahan', rp(s.extras)) : '') + (s.discount ? line('Diskon promo', '− ' + rp(s.discount)) : '') + line('Total', rp(s.total + m)) + line(`DP ${S().dpPercent}%`, rp(s.dp)) + line('Sisa pelunasan', rp(s.total + m - s.dp));
}
async function send(payload) {
  try { await fbFetch('inbox', { method: 'POST', body: JSON.stringify({ ...payload, createdAt: { '.sv': 'timestamp' } }) }); toast('Terkirim ke admin.'); }
  catch (_) { toast('Kirim pesan WhatsApp-nya agar admin menerima.'); }
}
function voucher(o) {
  const s = S(), qris = safeUrl(s.qrisUrl), total = o.total + (o.markup || 0);
  openSheet(`<div class="row"><h3>E-Voucher ${esc(o.code)}</h3><button class="ghost" data-act="close">✕</button></div><span class="tag ${o.status === 'Baru' ? 'warn' : o.status === 'Batal' ? 'bad' : 'ok'}">${esc(o.status.toUpperCase())}</span>
    ${[['Villa', o.villaName], ['Nama', o.guestName], ['Check-in', `${tgl(o.checkIn)} (${o.transit ? 'transit' : nightsOf(o.checkIn, o.checkOut) + ' malam'})`], ['Tamu', `${o.qty} orang`], ['Tambahan', o.addonText || '-'], ['Total', rp(total)], ['Minimal DP', rp(o.dp)]].map(([k, v]) => `<div class="line"><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('')}
    ${o.status === 'Baru' || o.status === 'DP Lunas' ? `${qris ? `<img class="qris" src="${esc(qris)}" alt="QRIS">` : ''}${btn('copy', `${esc(s.bank)} ${esc(s.bankNumber)} a.n ${esc(s.bankHolder)} 📋`, s.bankNumber, 'alt')}<div class="two">${o.status === 'Baru' ? btn('paid', 'Sudah bayar DP', `${o.code}|DP`, 'wa') : ''}${btn('paid', 'Sudah lunas', `${o.code}|LUNAS`, 'wa')}</div>` : ''}
    ${btn('image', 'Simpan gambar', o.code)}${btn('print', 'Cetak / PDF', '', 'alt')}${btn('copy', 'Salin link voucher', `${location.href.split(/[?#]/)[0]}?voucher=${o.code}`, 'alt')}`);
}
let shown = null;
async function openVoucher(code) {
  code = String(code).trim().toUpperCase();
  let o = mine.find((x) => x.code === code);
  if (validCode(code)) {
    try { const cloud = await fbFetch('voucher/' + code); if (cloud) { o = { ...o, ...cloud }; const i = mine.findIndex((x) => x.code === code); if (i >= 0) { mine[i] = o; store.set('vp_orders', mine); } } } catch (_) { /* pakai salinan lokal */ }
  }
  if (!o) return toast('E-Voucher belum ditemukan. Cek kodenya.');
  shown = o; voucher(o);
}

wire({
  go: (id) => { page = id; render(); window.scrollTo(0, 0); },
  theme: () => { store.set('vp_light', !store.get('vp_light', false)); render(); },
  fav: (id) => { favs = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]; store.set('vp_favs', favs); render(); },
  detail: (id) => { detailId = id; month = 0; addonQty = {}; promo = ''; detail(); },
  stripDay: (key) => { const [id, date] = key.split('|'); if (taken(id, date)) return toast('Tanggal itu sudah terisi.'); checkIn = date; detailId = id; month = 0; addonQty = {}; promo = ''; detail(); },
  close: closeSheet,
  month: (step) => { month = Math.max(0, Math.min(11, month + Number(step))); quote(); },
  pick: (date) => { if (date < iso()) return; checkIn = date; $('dIn').value = date; quote(); },
  addon: (key) => { const [id, step] = key.split('|'); addonQty[id] = Math.max(0, Math.min(99, (addonQty[id] || 0) + Number(step))); $('q-' + id).textContent = addonQty[id]; quote(); },
  async book(id) {
    const v = villa(id), s = myStay(v);
    const guestName = $('gName').value.trim(), guestWa = waNum($('gWa').value);
    if (!free(id) || checkIn < iso()) return toast('Pilih tanggal yang masih kosong.');
    if (!guestName || guestWa.length < 9) return toast('Isi nama dan nomor WA dengan benar.');
    const code = newCode(), m = markup(s.nights);
    const order = { type: 'order', code, villaId: v.id, villaName: v.name, guestName, guestWa, qty: num($('gQty').value) || 1, note: $('gNote').value.trim(), checkIn, checkOut: checkOut(), transit: isTransit(), addons: Object.entries(addonQty).filter(([, q]) => q).map(([k, q]) => `${k}:${q}`).join(','), promo: s.discount ? promo.trim().toUpperCase() : '', total: s.total, markup: m, brokerName: me.active ? me.name : '', brokerWa: me.active ? waNum(me.wa) : '' };
    sendWa(S().adminWa, `*BOOKING VILLA BARU - ${S().brandName}*\nKode: *${code}*\nVilla: *${v.name}*\nNama: ${guestName}\nWA: ${guestWa}\nCheck-in: ${tgl(checkIn)} (${isTransit() ? 'transit' : s.nights + ' malam'})\nTamu: ${order.qty} orang\nTambahan: ${s.addonText || '-'}\nTotal: *${rp(s.total)}*\nDP ${S().dpPercent}%: *${rp(s.dp)}*${me.active ? `\nBroker: ${me.name} (${waNum(me.wa)})` : ''}${order.note ? `\nCatatan: ${order.note}` : ''}`);
    const local = { ...order, dp: s.dp, addonText: s.addonText, status: 'Baru' };
    mine.unshift(local); store.set('vp_orders', mine.slice(0, 100));
    shown = local; render(); voucher(local);
    await send(order);
  },
  voucher: openVoucher,
  lookup: () => openVoucher($('code').value),
  image: () => voucherImage(shown, S()),
  print: () => (nativePlugins() ? toast('Di aplikasi, pakai Simpan gambar.') : window.print()),
  copy: (text) => { navigator.clipboard?.writeText(text); toast('Disalin.'); },
  async paid(key) {
    const [code, claim] = key.split('|');
    sendWa(S().adminWa, `*KONFIRMASI PEMBAYARAN (${claim})*\nKode: *${code}*\nVilla: ${shown.villaName}\nNama: ${shown.guestName}\nNominal: ${rp(claim === 'DP' ? shown.dp : shown.total + (shown.markup || 0))}\nBukti transfer saya lampirkan.`);
    await send({ type: 'paid', code, claim, villaId: shown.villaId || '-', guestName: shown.guestName, guestWa: shown.guestWa || '-', checkIn: shown.checkIn, checkOut: shown.checkOut });
  },
  surveyForm(id) {
    openSheet(`<div class="row"><h3>Jadwal Survey</h3><button class="ghost" data-act="close">✕</button></div><p class="muted">${esc(villa(id).name)}</p>${field('sName', 'Nama', '', 'maxlength="60"')}${field('sWa', 'No. WhatsApp', '', 'inputmode="tel" maxlength="16"')}<div class="two"><div>${field('sDate', 'Tanggal', plus(iso(), 1), `type="date" min="${iso()}"`)}</div><div>${field('sTime', 'Jam', '10:00', 'type="time"')}</div></div>${field('sNote', 'Catatan', '', 'maxlength="200"')}${btn('survey', 'Kirim jadwal', id, 'wa')}`);
  },
  async survey(id) {
    const v = villa(id), x = { type: 'survey', villaId: v.id, villaName: v.name, guestName: $('sName').value.trim(), guestWa: waNum($('sWa').value), checkIn: $('sDate').value, checkOut: $('sDate').value, time: $('sTime').value, note: $('sNote').value.trim() };
    if (!x.guestName || x.guestWa.length < 9 || x.checkIn < iso()) return toast('Lengkapi nama, WA, dan tanggal.');
    sendWa(S().adminWa, `*JADWAL SURVEY VILLA*\nVilla: ${v.name}\nNama: ${x.guestName}\nWA: ${x.guestWa}\nWaktu: ${tgl(x.checkIn)} ${x.time}${x.note ? '\nCatatan: ' + x.note : ''}`);
    closeSheet(); await send(x);
  },
  share(id) {
    const v = villa(id), s = stayOf(v);
    window.open('https://wa.me/?text=' + encodeURIComponent(`*${v.name}* — ${v.area}\n👥 ${v.capacity} orang · 🛏 ${v.bedrooms} · 🛁 ${v.bathrooms}\n✨ ${v.facilities.join(', ')}\n📅 ${tgl(checkIn)} (${isTransit() ? 'transit' : s.nights + ' malam'}): ${free(id) ? 'TERSEDIA' : 'PENUH'}\n💰 ${rp(s.total + markup(s.nights))}${me.active ? `\n\nHubungi ${me.name}: https://wa.me/${waNum(me.wa)}` : ''}`), '_blank');
  },
  shareList() {
    const rows = data.villas.filter((v) => v.active && free(v.id)).map((v) => { const s = stayOf(v); return `• *${v.name}* (${v.area}, ${v.capacity} org) — ${rp(s.total + markup(s.nights))}`; });
    if (!rows.length) return toast('Tidak ada villa kosong di tanggal ini.');
    window.open('https://wa.me/?text=' + encodeURIComponent(`Villa kosong ${tgl(checkIn)}:\n${rows.join('\n')}\n\nInfo: ${me.name} https://wa.me/${waNum(me.wa)}`), '_blank');
  },
  saveBroker() {
    const next = { active: $('bActive').checked, name: $('bName').value.trim(), wa: $('bWa').value.trim(), markup: num($('bMarkup').value) };
    if (next.active && (!next.name || waNum(next.wa).length < 9)) return toast('Isi nama dan nomor WA broker.');
    me = next; store.set('vp_broker', me); render(); toast('Disimpan.');
  },
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'kw') { keyword = e.target.value; $('list').innerHTML = grid(); }
  if (e.target.id === 'promo') { promo = e.target.value; quote(); }
});
document.addEventListener('change', (e) => {
  const { id, value } = e.target;
  if (id === 'in' || id === 'dIn') checkIn = value >= iso() ? value : iso();
  else if (id === 'dur' || id === 'dDur') dur = value;
  else if (id === 'guests') guests = num(value);
  else return;
  if (id[0] === 'd' && id !== 'dur') quote();
  render();
});
// Geser foto katalog otomatis
setInterval(() => { if (document.hidden || $('modal').classList.contains('open')) return; document.querySelectorAll('.villa .slides').forEach((el) => el.scrollTo({ left: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 ? 0 : el.scrollLeft + el.clientWidth, behavior: 'smooth' })); }, 4200);
render();
sync().then(() => { const code = new URLSearchParams(location.search).get('voucher'); if (code) openVoucher(code); });
setInterval(() => { if (!document.hidden && !$('modal').classList.contains('open')) sync(); }, 45000);
