// app.js — main SPA entry point
// Dimuat setelah api.js via <script> tag di index.html

// STATE
let DEVICES = [];   // [{id_device, nama_lokasi, latitude, longitude}]
let REALTIME = {};   // {id_device: RealtimePayload}
let SENSOR_CACHE = {};   // {`${deviceId}_${groupBy}`: [...]}
let PRED_CACHE = {};   // {`${deviceId}`: [...]}

let currentPage = 'dashboard';
let mapInstance = null;
let mapDateFilter = null;
let dashboardFilters = { status: 'realtime', suhu: 'realtime', asap: 'realtime', hujan: 'realtime' };
let regionChartFilters = {};
let chartInstances = {};

// BOOTSTRAP
async function boot() {
  try {
    DEVICES = await Api.getDevices();
  } catch (e) {
    console.warn('[boot] could not fetch devices, using empty list', e);
    DEVICES = [];
  }

  try {
    const snap = await Api.getRealtimeSnapshot();
    (snap || []).forEach(rt => { REALTIME[rt.id_device] = rt; });
  } catch (e) {
    console.warn('[boot] realtime snapshot unavailable', e);
  }

  buildNav();

  const path = window.location.pathname.substring(1);
  const initialPage = path || 'dashboard';
  history.replaceState({ page: initialPage }, '', '/' + initialPage);
  navigate(initialPage, false);

  startWebSocket();
  updateClock();
  setInterval(updateClock, 1000);
}

// WEBSOCKET
let ws;
function startWebSocket() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => console.log('[ws] connected');
  ws.onclose = () => { console.log('[ws] closed — reconnecting in 3s'); setTimeout(startWebSocket, 3000); };
  ws.onerror = (e) => console.error('[ws] error', e);
  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'realtime') {
        const rt = msg.payload;
        REALTIME[rt.id_device] = rt;
        onRealtimeUpdate(rt);
      }
    } catch (err) { console.error('[ws] parse error', err); }
  };
}

function onRealtimeUpdate(rt) {
  if (currentPage === 'dashboard') {
    updateDashboardCards();
    updateMapMarkers();
  }
  const device = DEVICES.find(d => d.id_device === rt.id_device);
  if (device && currentPage === slugify(device.nama_lokasi)) {
    updateRegionSummaryCards(rt);
  }
}

// NAVIGATION
function buildNav() {
  const nav = document.getElementById('mainNav');
  [...nav.querySelectorAll('.custom-dropdown-container')].forEach(el => el.remove());
  [...nav.querySelectorAll('[data-page]')].forEach(el => {
    if (el.dataset.page !== 'dashboard' && el.dataset.page !== 'profil') el.remove();
  });

  if (DEVICES.length > 0) {
    const dropdownContainer = document.createElement('div');
    dropdownContainer.className = 'custom-dropdown-container';

    const dropdownToggle = document.createElement('div');
    dropdownToggle.className = 'custom-dropdown-toggle';
    dropdownToggle.textContent = 'Pilih Daerah';
    dropdownToggle.onclick = (e) => {
      e.stopPropagation();
      dropdownMenu.classList.toggle('show');
    };

    const dropdownMenu = document.createElement('div');
    dropdownMenu.className = 'custom-dropdown-menu';

    DEVICES.forEach(d => {
      const item = document.createElement('div');
      item.className = 'custom-dropdown-item';
      item.textContent = d.nama_lokasi;
      item.onclick = (e) => {
        e.stopPropagation();
        navigate(slugify(d.nama_lokasi));
        dropdownMenu.classList.remove('show');
      };
      dropdownMenu.appendChild(item);
    });

    dropdownContainer.appendChild(dropdownToggle);
    dropdownContainer.appendChild(dropdownMenu);
    nav.appendChild(dropdownContainer);

    // Close when clicking outside
    document.addEventListener('click', () => {
      dropdownMenu.classList.remove('show');
    });
  }

  const footer = document.getElementById('footerRegions');
  if (footer) {
    footer.innerHTML = DEVICES.map(d =>
      `<a style="font-size:13px;opacity:.7;cursor:pointer;text-decoration:none;color:#cbd5e1"
          onclick="navigate('${slugify(d.nama_lokasi)}')">${d.nama_lokasi}</a>`
    ).join('');
  }
}

function slugify(name) {
  return name.toLowerCase().replace(/\s+/g, '_');
}

function deviceBySlug(slug) {
  return DEVICES.find(d => slugify(d.nama_lokasi) === slug);
}

function navigate(page, pushState = true) {
  currentPage = page;

  if (pushState) {
    history.pushState({ page }, '', '/' + page);
  }

  document.querySelectorAll('.nav-link').forEach(el => {
    // Mark dashboard active on dashboard, profil active on profil/* pages
    const isProfilPage = page === 'profil' || page.startsWith('profil_');
    if (el.dataset.page === 'profil') {
      el.classList.toggle('active', isProfilPage);
    } else {
      el.classList.toggle('active', el.dataset.page === page);
    }
  });

  const toggle = document.querySelector('.custom-dropdown-toggle');
  if (toggle) {
    if (page === 'dashboard') {
      toggle.textContent = 'Pilih Daerah';
    } else {
      const dev = deviceBySlug(page);
      if (dev) toggle.textContent = dev.nama_lokasi;
    }
  }

  regionChartFilters = {};
  destroyCharts();
  renderPage();
}

// RENDER ROUTER
function renderPage() {
  const mc = document.getElementById('mainContent');
  if (currentPage === 'dashboard') renderDashboard(mc);
  else if (currentPage === 'profil') renderProfilList(mc);
  else if (currentPage.startsWith('profil_')) renderProfilDetail(mc, currentPage);
  else renderRegion(mc, currentPage);
}

// CLOCK
const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function updateClock() {
  const n = new Date();
  document.getElementById('topDate').textContent =
    dayNames[n.getDay()] + ', ' + n.getDate() + ' ' + monthNames[n.getMonth()] + ' ' + n.getFullYear();
  document.getElementById('topTime').textContent =
    n.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
}

function formatDate(d) {
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dayNames[dt.getDay()] + ', ' + dt.getDate() + ' ' + monthNames[dt.getMonth()] + ' ' + dt.getFullYear();
}

// STATUS HELPERS
function renderModernIcon(svgPath, colorHex) {
  let r = 148, g = 163, b = 184;
  if (colorHex && colorHex.length === 7) {
    r = parseInt(colorHex.substring(1, 3), 16);
    g = parseInt(colorHex.substring(3, 5), 16);
    b = parseInt(colorHex.substring(5, 7), 16);
  } else { colorHex = '#94a3b8'; }
  const bg = `rgba(${r}, ${g}, ${b}, 0.15)`;
  return `<div style="width:48px;height:48px;border-radius:14px;background:${bg};display:flex;align-items:center;justify-content:center;color:${colorHex};margin-bottom:12px"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 2px 4px ${bg})">${svgPath}</svg></div>`;
}

function getLoadingEmoji() {
  return renderModernIcon('<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>', '#94a3b8');
}

function getStatusLabel(s) {
  const m = { AMAN: 'Aman', SIAGA: 'Siaga', WASPADA: 'Waspada', KEBAKARAN: 'Kebakaran', KEBAKARAN_BESAR: 'Kebakaran Besar' };
  return m[s] || s;
}
function getStatusColor(s) {
  const l = getStatusLabel(s);
  if (l === 'Data Belum Tersedia') return '#94a3b8';
  if (l === 'Aman') return '#16a34a';
  if (l === 'Siaga') return '#eab308';
  if (l === 'Waspada') return '#f97316';
  return '#dc2626'; // Kebakaran / Kebakaran Besar
}
function getStatusEmoji(s) {
  const l = getStatusLabel(s);
  const c = getStatusColor(s);
  if (l === 'Data Belum Tersedia') return renderModernIcon('<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>', c);
  if (l === 'Aman') return renderModernIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>', c);
  if (l === 'Siaga') return renderModernIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/>', c);
  if (l === 'Waspada') return renderModernIcon('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>', c);
  return renderModernIcon('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c-1.38 0-2-1-2-2a2 2 0 0 1 2-2c0-1.5 1.5-3 3-3s3 1.5 3 3a2 2 0 0 1 2 2c0 1-.62 2-2 2a2.5 2.5 0 0 0 2.5 2.5c.53 0 1-.21 1.4-.55A5.5 5.5 0 0 1 12 22a5.5 5.5 0 0 1-8.9-4.05 2.5 2.5 0 0 0 1.4.55Z"/>', c);
}
function getSuhuKategori(t) { return t <= 19 ? 'Dingin' : t <= 29 ? 'Hangat' : 'Panas'; }
function getSuhuColor(t) { return t <= 19 ? '#3b82f6' : t <= 29 ? '#f59e0b' : '#ef4444'; }
function windMsToKmh(ms) { return typeof ms === 'number' ? Math.round(ms * 3.6 * 10) / 10 : ms; }
function getSuhuEmoji(t) {
  const c = getSuhuColor(t);
  if (t <= 19) return renderModernIcon('<path d="m10 20-4-4 4-4"/><path d="M2 12h8"/><path d="m14 4 4 4-4 4"/><path d="M22 12h-8"/><path d="m4 10 4-4-4-4"/><path d="M12 2v8"/><path d="m20 14-4 4 4 4"/><path d="M12 22v-8"/>', c);
  if (t <= 29) return renderModernIcon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>', c);
  return renderModernIcon('<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/><path d="M12 9v2"/><path d="M4 14h2"/><path d="M20 14h-2"/><path d="m6 8 1.5 1.5"/><path d="m18 8-1.5 1.5"/><path d="m6 20 1.5-1.5"/><path d="m18 20-1.5-1.5"/>', c);
}
function getAsapLabel(a) { return a <= 100 ? 'Normal' : a <= 200 ? 'Kabut Asap Tipis' : 'Kabut Asap Tebal'; }
function getAsapColor(a) { return a <= 100 ? '#16a34a' : a <= 200 ? '#ea580c' : '#dc2626'; }
function getAsapEmoji(a) {
  const c = getAsapColor(a);
  if (a <= 100) return renderModernIcon('<path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/>', c);
  if (a <= 200) return renderModernIcon('<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 17H7"/><path d="M17 21H9"/>', c);
  return renderModernIcon('<path d="M21 4H3"/><path d="M18 8H6"/><path d="M19 12H9"/><path d="M16 16h-6"/><path d="M11 20H9"/>', c);
}
function getHujanEmoji(h) {
  const c = getHujanColor(h);
  if (h) return renderModernIcon('<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/>', c);
  return renderModernIcon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>', c);
}
function getHujanColor(h) { return h ? '#2563eb' : '#f59e0b'; }
function isHujan(v) { return v === 'HUJAN' || v === true || v === 1; }

// MAP DATE FILTER
function updateMapDateFilter() {
  const day = document.getElementById('mapFilterDay')?.value;
  const month = document.getElementById('mapFilterMonth')?.value;
  const year = document.getElementById('mapFilterYear')?.value;
  if (day && month && year) {
    mapDateFilter = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    renderPage();
  }
}

function resetMapDateFilter() {
  mapDateFilter = null;
  if (document.getElementById('mapFilterDay')) document.getElementById('mapFilterDay').value = '';
  if (document.getElementById('mapFilterMonth')) document.getElementById('mapFilterMonth').value = '';
  if (document.getElementById('mapFilterYear')) document.getElementById('mapFilterYear').value = '';
  renderPage();
}

// TIME FILTER BUTTONS (Dashboard)
const TIME_OPTIONS = [
  { key: 'realtime', label: 'Saat Ini' },
  { key: 'kemarin', label: 'Kemarin' },
  { key: 'besok', label: 'Besok' },
  { key: 'lusa', label: 'Lusa' },
];

function renderFilterBtns(group, activeKey) {
  return TIME_OPTIONS.map(o =>
    `<button class="filter-btn ${o.key === activeKey ? 'active' : ''}" onclick="setFilter('${group}','${o.key}')">${o.label}</button>`
  ).join('');
}

function setFilter(group, key) {
  dashboardFilters[group] = key;
  renderPage();
}

// DATA RESOLUTION — pilih sumber data sesuai filter key
function getDeviceData(deviceId, key) {
  const rt = REALTIME[deviceId];
  const today = new Date().toISOString().split('T')[0];

  if (key === 'realtime') {
    if (rt) return {
      suhu: rt.suhu,
      asap: rt.asap,
      hujan: isHujan(rt.status_hujan),
      angin: rt.kecepatan_angin,
      status: getStatusLabel(rt.status),
      date: rt.timestamp || today,
      source: 'realtime',
    };
  }

  if (key === 'kemarin') {
    const d = new Date(); d.setDate(d.getDate() - 1);
    const dateStr = d.toISOString().split('T')[0];
    const cacheKey = `${deviceId}_range_${dateStr}`;

    if (SENSOR_CACHE[cacheKey] !== undefined) {
      const cachedArr = SENSOR_CACHE[cacheKey];
      if (cachedArr.length > 0) return sensorToDisplay(cachedArr[0]);
      return { suhu: '--', asap: '--', hujan: false, angin: '--', status: 'Data Belum Tersedia', date: dateStr, source: 'empty' };
    }
    loadSensorRange(deviceId, dateStr, dateStr);
  }

  if (key === 'besok' || key === 'lusa') {
    const off = key === 'besok' ? 1 : 2;
    const d = new Date(); d.setDate(d.getDate() + off);
    const dateStr = d.toISOString().split('T')[0];
    const preds = PRED_CACHE[`${deviceId}`];

    if (preds !== undefined) {
      const p = preds.find(x => x.prediction_date && x.prediction_date.startsWith(dateStr));
      if (p) return predToDisplay(p, dateStr);
      return { suhu: '--', asap: '--', hujan: false, angin: '--', status: 'Data Belum Tersedia', date: dateStr, source: 'empty' };
    }
    loadPredictions(deviceId);
  }

  return { suhu: '--', asap: '--', hujan: false, angin: '--', status: 'Data Belum Tersedia', date: today, source: 'loading' };
}

function sensorToDisplay(s) {
  return {
    suhu: s.suhu,
    asap: s.asap,
    hujan: isHujan(s.status_hujan),
    angin: s.kecepatan_angin,
    status: getStatusLabel(s.status),
    date: s.reading_time || new Date().toISOString(),
    source: 'data_sensor',
  };
}

function predToDisplay(p, date) {
  return {
    suhu: p.suhu_prediction,
    asap: p.asap_prediction,
    hujan: isHujan(p.status_hujan_prediction),
    angin: p.kecepatan_angin_prediction,
    status: getStatusLabel(p.status_prediction),
    date,
    source: 'data_prediksi',
  };
}

async function loadSensorRange(deviceId, start, end) {
  const cacheKey = `${deviceId}_range_${start}`;
  if (SENSOR_CACHE[cacheKey] !== undefined) return;

  SENSOR_CACHE[cacheKey] = []; // Mark as loading to prevent immediate loops
  try {
    const data = await Api.getSensorRange(deviceId, start, end);
    SENSOR_CACHE[cacheKey] = (data && data.length > 0) ? data : [];
    renderPage();
  } catch (e) {
    console.warn('[sensor] range load failed', e);
    SENSOR_CACHE[cacheKey] = [];
  }
}

async function loadPredictions(deviceId) {
  if (PRED_CACHE[`${deviceId}`] !== undefined) return;

  PRED_CACHE[`${deviceId}`] = [];
  try {
    const data = await Api.getPredictionUpcoming(deviceId);
    PRED_CACHE[`${deviceId}`] = data || [];
    renderPage();
  } catch (e) { console.warn('[pred] load failed', e); }
}

// DASHBOARD
function renderDashboard(container) {
  const sf = dashboardFilters;

  container.innerHTML = `
    <div class="fade-in">

      <!-- Peta -->
      <div style="margin-bottom:28px">
        <div style="margin-bottom:12px">
          <div class="section-title">Peta Pemantauan</div>
        </div>
        <div id="mapContainer" style="height:380px;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08)"></div>
      </div>

      <!-- Status Cards -->
      <div style="margin-bottom:28px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">
          <div class="section-title">Status Kebakaran</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${renderFilterBtns('status', sf.status)}</div>
        </div>
        <div id="cards-status" class="scroll-x-container">
          ${renderStatusCards(sf.status)}
        </div>
      </div>

      <!-- Suhu Cards -->
      <div style="margin-bottom:28px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">
          <div class="section-title">Suhu</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${renderFilterBtns('suhu', sf.suhu)}</div>
        </div>
        <div id="cards-suhu" class="scroll-x-container">
          ${renderSuhuCards(sf.suhu)}
        </div>
      </div>

      <!-- Asap Cards -->
      <div style="margin-bottom:28px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">
          <div class="section-title">Asap</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${renderFilterBtns('asap', sf.asap)}</div>
        </div>
        <div id="cards-asap" class="scroll-x-container">
          ${renderAsapCards(sf.asap)}
        </div>
      </div>

      <!-- Hujan & Angin Cards -->
      <div style="margin-bottom:28px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">
          <div class="section-title">Status Hujan & Kecepatan Angin</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${renderFilterBtns('hujan', sf.hujan)}</div>
        </div>
        <div id="cards-hujan" class="scroll-x-container">
          ${renderHujanCards(sf.hujan)}
        </div>
      </div>

    </div>
  `;

  initMap();
}

// Partial update dari WS — tanpa full re-render
function updateDashboardCards() {
  const sf = dashboardFilters;
  const cs = document.getElementById('cards-status');
  const cu = document.getElementById('cards-suhu');
  const ca = document.getElementById('cards-asap');
  const ch = document.getElementById('cards-hujan');
  if (cs) cs.innerHTML = renderStatusCards(sf.status);
  if (cu) cu.innerHTML = renderSuhuCards(sf.suhu);
  if (ca) ca.innerHTML = renderAsapCards(sf.asap);
  if (ch) ch.innerHTML = renderHujanCards(sf.hujan);
}

// Card Renderers
function renderStatusCards(key) {
  return DEVICES.map(d => {
    const data = getDeviceData(d.id_device, key);
    const isNoData = data.source === 'empty' || data.source === 'loading';
    return `<div class="status-card" style="background:#fff;border-left:4px solid ${isNoData ? '#94a3b8' : getStatusColor(data.status)}" onclick="navigate('${slugify(d.nama_lokasi)}')">
      <div>${getStatusEmoji(data.status)}</div>
      <div style="font-weight:700;font-size:16px;color:#1e293b">${d.nama_lokasi}</div>
      <div style="font-size:12px;color:#64748b;margin:4px 0">${formatDate(data.date)}</div>
      ${isNoData
        ? `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:#94a3b8;background:#94a3b822;margin-top:6px">Data Belum Tersedia</div>`
        : `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:${getStatusColor(data.status)};background:${getStatusColor(data.status)}22">${data.status}</div>`
      }
    </div>`;
  }).join('');
}

function renderSuhuCards(key) {
  return DEVICES.map(d => {
    const data = getDeviceData(d.id_device, key);
    const suhu = data.suhu;
    const isNum = typeof suhu === 'number';
    return `<div class="status-card" style="background:#fff;border-left:4px solid ${isNum ? getSuhuColor(suhu) : '#94a3b8'}" onclick="navigate('${slugify(d.nama_lokasi)}')">
      <div>${isNum ? getSuhuEmoji(suhu) : getLoadingEmoji()}</div>
      <div style="font-weight:700;font-size:28px;color:${isNum ? getSuhuColor(suhu) : '#94a3b8'}">${isNum ? suhu + '°C' : (data.source === 'empty' ? '--' : suhu)}</div>
      <div style="font-weight:700;font-size:14px;color:#1e293b">${d.nama_lokasi}</div>
      <div style="font-size:12px;color:#64748b">${formatDate(data.date)}</div>
      ${data.source === 'empty' || data.source === 'loading'
        ? `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:#94a3b8;background:#94a3b822;margin-top:6px">Data Belum Tersedia</div>`
        : (isNum ? `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:${getSuhuColor(suhu)};background:${getSuhuColor(suhu)}22;margin-top:6px">${getSuhuKategori(suhu)}</div>` : '')
      }
    </div>`;
  }).join('');
}

function renderAsapCards(key) {
  return DEVICES.map(d => {
    const data = getDeviceData(d.id_device, key);
    const asap = data.asap;
    const isNum = typeof asap === 'number';
    return `<div class="status-card" style="background:#fff;border-left:4px solid ${isNum ? getAsapColor(asap) : '#94a3b8'}" onclick="navigate('${slugify(d.nama_lokasi)}')">
      <div>${isNum ? getAsapEmoji(asap) : getLoadingEmoji()}</div>
      <div style="font-weight:700;font-size:28px;color:${isNum ? getAsapColor(asap) : '#94a3b8'}">${isNum ? asap + ' PPM' : (data.source === 'empty' ? '--' : asap)}</div>
      <div style="font-weight:700;font-size:14px;color:#1e293b">${d.nama_lokasi}</div>
      <div style="font-size:12px;color:#64748b">${formatDate(data.date)}</div>
      ${data.source === 'empty' || data.source === 'loading'
        ? `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:#94a3b8;background:#94a3b822;margin-top:6px">Data Belum Tersedia</div>`
        : (isNum ? `<div style="display:inline-block;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600;color:${getAsapColor(asap)};background:${getAsapColor(asap)}22;margin-top:6px">${getAsapLabel(asap)}</div>` : '')
      }
    </div>`;
  }).join('');
}

function renderHujanCards(key) {
  return DEVICES.map(d => {
    const data = getDeviceData(d.id_device, key);
    const isNoData = data.source === 'empty' || data.source === 'loading';
    return `<div class="status-card" style="background:#fff;border-left:4px solid ${isNoData ? '#94a3b8' : getHujanColor(data.hujan)}" onclick="navigate('${slugify(d.nama_lokasi)}')">
      <div>${isNoData ? getLoadingEmoji() : getHujanEmoji(data.hujan)}</div>
      <div style="font-weight:700;font-size:14px;color:#1e293b">${d.nama_lokasi}</div>
      <div style="font-size:12px;color:#64748b">${formatDate(data.date)}</div>
      <div style="margin-top:8px;display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div>
          <span style="font-size:12px;color:#64748b;font-weight:500">Status Hujan</span><br>
          <span style="font-weight:700;color:${isNoData ? '#94a3b8' : getHujanColor(data.hujan)};display:inline-block;margin-top:4px;font-size:14px">${isNoData ? '--' : (data.hujan ? 'Ya' : 'Tidak')}</span>
        </div>
        <div>
          <span style="font-size:12px;color:#64748b;font-weight:500">Kecepatan Angin</span><br>
          <span style="font-weight:700;color:${isNoData ? '#94a3b8' : '#1e293b'};display:inline-block;margin-top:4px;font-size:14px">${typeof data.angin === 'number' ? windMsToKmh(data.angin) + ' km/h' : data.angin}</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

// MAP
function initMap() {
  setTimeout(() => {
    const el = document.getElementById('mapContainer');
    if (!el) return;
    if (mapInstance) { mapInstance.remove(); mapInstance = null; }
    mapInstance = L.map(el).setView([0.1, 109.5], 8);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap'
    }).addTo(mapInstance);
    renderMapMarkers();
    setTimeout(() => mapInstance.invalidateSize(), 200);
  }, 100);
}

function renderMapMarkers() {
  if (!mapInstance) return;
  DEVICES.forEach(d => {
    const rt = REALTIME[d.id_device];
    const status = rt ? getStatusLabel(rt.status) : 'Aman';
    const color = getStatusColor(status);
    const suhu = rt ? rt.suhu : '--';
    const asap = rt ? rt.asap : '--';

    const customIcon = L.divIcon({
      className: 'custom-marker-icon',
      html: `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="32" height="32" style="filter: drop-shadow(0px 2px 4px rgba(0,0,0,0.5));">
          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" fill="${color}" stroke="white" stroke-width="2"/>
          <circle cx="12" cy="9" r="3" fill="white"/>
        </svg>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
      popupAnchor: [0, -32]
    });

    L.marker([d.latitude, d.longitude], { icon: customIcon }).addTo(mapInstance)
      .bindPopup(`<strong>${d.nama_lokasi}</strong><br>Status: <span style="color:${color};font-weight:700">${status}</span><br>Suhu: ${suhu}°C<br>Asap: ${typeof asap === 'number' ? getAsapLabel(asap) : asap}`)
      .on('click', () => navigate(slugify(d.nama_lokasi)));
  });
}

function updateMapMarkers() {
  if (!mapInstance) return;
  mapInstance.eachLayer(layer => {
    if (layer instanceof L.Circle || layer instanceof L.Marker) mapInstance.removeLayer(layer);
  });
  renderMapMarkers();
}

// REGION PAGE
function renderRegion(container, slug) {
  const device = deviceBySlug(slug);
  if (!device) { container.innerHTML = '<p style="color:#64748b;padding:40px 0;text-align:center">Daerah tidak ditemukan.</p>'; return; }

  const rt = REALTIME[device.id_device];
  const d = rt ? {
    suhu: rt.suhu,
    asap: rt.asap,
    hujan: isHujan(rt.status_hujan),
    angin: rt.kecepatan_angin,
    status: getStatusLabel(rt.status),
    date: rt.timestamp || new Date().toISOString(),
    source: 'realtime',
  } : { suhu: '--', asap: '--', hujan: false, angin: '--', status: 'Data Belum Tersedia', date: new Date().toISOString(), source: 'empty' };

  container.innerHTML = `
    <div class="fade-in">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:20px;cursor:pointer" onclick="navigate('dashboard')">
        <i data-lucide="arrow-left" style="width:20px;height:20px;color:#2563eb"></i>
        <span style="color:#2563eb;font-weight:600;font-size:14px">Kembali ke Dashboard</span>
      </div>

      <h1 style="font-size:28px;font-weight:800;color:#1e293b;margin:0 0 4px">${device.nama_lokasi}</h1>
      <p style="color:#64748b;font-size:13px;margin:0 0 20px">Data saat ini — ${formatDate(d.date)}</p>

      <div id="region-summary" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px;margin-bottom:28px">
        ${renderRegionSummary(d)}
      </div>

      ${renderChartSection('status_chart', 'Grafik Status Kebakaran', 'status_chart_filter')}
      ${renderChartSection('suhu_chart', 'Grafik Suhu', 'suhu_chart_filter')}
      ${renderChartSection('asap_chart', 'Grafik Asap', 'asap_chart_filter')}
      ${renderChartSection('hujan_chart', 'Grafik Status Hujan', 'hujan_chart_filter')}
      ${renderChartSection('angin_chart', 'Grafik Kecepatan Angin', 'angin_chart_filter')}
    </div>
  `;

  lucide.createIcons();
  setTimeout(() => initCharts(device.id_device), 150);
}

function renderRegionSummary(d) {
  const isNumSuhu = typeof d.suhu === 'number';
  const isNumAsap = typeof d.asap === 'number';
  const isNumAngin = typeof d.angin === 'number';
  const isNoData = d.source === 'empty' || d.source === 'loading';

  return `
    <div style="background:#fff;border-radius:16px;padding:20px;border-left:4px solid ${isNoData ? '#94a3b8' : getStatusColor(d.status)}">
      <div>${isNoData ? getLoadingEmoji() : getStatusEmoji(d.status)}</div>
      <div style="font-size:12px;color:#64748b;font-weight:500">Status Kebakaran</div>
      <div style="font-size:22px;font-weight:800;color:${isNoData ? '#1e293b' : getStatusColor(d.status)}">${d.status}</div>
    </div>
    <div style="background:#fff;border-radius:16px;padding:20px;border-left:4px solid ${isNumSuhu ? getSuhuColor(d.suhu) : '#94a3b8'}">
      <div>${isNumSuhu ? getSuhuEmoji(d.suhu) : (isNoData ? getLoadingEmoji() : getLoadingEmoji())}</div>
      <div style="font-size:12px;color:#64748b;font-weight:500">Suhu</div>
      <div style="font-size:22px;font-weight:800;color:${isNumSuhu ? getSuhuColor(d.suhu) : '#94a3b8'}">${isNumSuhu ? d.suhu + '°C' : d.suhu}</div>
      ${isNumSuhu ? `<div style="font-size:11px;color:#64748b">${getSuhuKategori(d.suhu)}</div>` : (isNoData ? '<div style="font-size:11px;color:#94a3b8">Data Belum Tersedia</div>' : '')}
    </div>
    <div style="background:#fff;border-radius:16px;padding:20px;border-left:4px solid ${isNumAsap ? getAsapColor(d.asap) : '#94a3b8'}">
      <div>${isNumAsap ? getAsapEmoji(d.asap) : (isNoData ? getLoadingEmoji() : getLoadingEmoji())}</div>
      <div style="font-size:12px;color:#64748b;font-weight:500">Asap</div>
      <div style="font-size:22px;font-weight:800;color:${isNumAsap ? getAsapColor(d.asap) : '#94a3b8'}">${isNumAsap ? d.asap + ' PPM' : d.asap}</div>
      ${isNumAsap ? `<div style="font-size:11px;color:#64748b">${getAsapLabel(d.asap)}</div>` : (isNoData ? '<div style="font-size:11px;color:#94a3b8">Data Belum Tersedia</div>' : '')}
    </div>
    <div style="background:#fff;border-radius:16px;padding:20px;border-left:4px solid ${isNoData ? '#94a3b8' : getHujanColor(d.hujan)}">
      <div>${isNoData ? getLoadingEmoji() : getHujanEmoji(d.hujan)}</div>
      <div style="font-size:12px;color:#64748b;font-weight:500">Status Hujan & Kecepatan Angin</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:12px">
        <div>
          <div style="font-size:12px;color:#64748b;font-weight:500;margin-bottom:4px">Status Hujan</div>
          <div style="font-size:18px;font-weight:800;color:${isNoData ? '#94a3b8' : getHujanColor(d.hujan)}">${isNoData ? '--' : (d.hujan ? 'Ya' : 'Tidak')}</div>
        </div>
        <div>
          <div style="font-size:12px;color:#64748b;font-weight:500;margin-bottom:4px">Kecepatan Angin</div>
          <div style="font-size:18px;font-weight:800;color:${isNoData ? '#94a3b8' : '#1e293b'}">${isNumAngin ? windMsToKmh(d.angin) + ' km/h' : d.angin}</div>
        </div>
      </div>
    </div>
  `;
}

function updateRegionSummaryCards(rt) {
  const el = document.getElementById('region-summary');
  if (!el) return;
  const d = {
    suhu: rt.suhu,
    asap: rt.asap,
    hujan: isHujan(rt.status_hujan),
    angin: rt.kecepatan_angin,
    status: getStatusLabel(rt.status),
    date: rt.timestamp || new Date().toISOString(),
  };
  el.innerHTML = renderRegionSummary(d);
}

// CHARTS
const CHART_FILTER_OPTIONS = [
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
  { key: 'tahun', label: 'Tahun' },
];

function renderChartSection(canvasId, title, filterGroup) {
  const active = regionChartFilters[filterGroup] || 'hari';
  return `
    <div class="chart-container">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:16px">
        <div style="font-weight:700;font-size:16px;color:#1e293b">${title}</div>
        <div style="display:flex;gap:6px">
          ${CHART_FILTER_OPTIONS.map(o =>
    `<button class="filter-btn ${o.key === active ? 'active' : ''}" onclick="setChartFilter('${filterGroup}','${o.key}')">${o.label}</button>`
  ).join('')}
        </div>
      </div>
      <canvas id="${canvasId}" height="200"></canvas>
    </div>
  `;
}

function setChartFilter(group, key) {
  regionChartFilters[group] = key;
  renderPage();
}

function destroyCharts() {
  Object.values(chartInstances).forEach(c => c.destroy());
  chartInstances = {};
}

function maxTicksForFilter(f) {
  if (f === 'tahun') return 12;
  if (f === 'bulan') return 10;
  if (f === 'minggu') return 7;
  return 12;
}

function pointRadiusForFilter(f) {
  return (f === 'tahun' || f === 'bulan') ? 2 : 4;
}

function chartOpts(filter, extra) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: function(items) {
            if (!items.length) return '';
            return items[0].label;
          }
        }
      }
    },
    scales: {
      x: {
        ticks: {
          autoSkip: true,
          maxTicksLimit: maxTicksForFilter(filter),
          maxRotation: 0,
          font: { size: 11 }
        }
      },
      y: extra || {}
    }
  };
}

function genLabels(filter) {
  if (filter === 'tahun') return ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  if (filter === 'bulan') return ['Tgl 1', 'Tgl 8', 'Tgl 15', 'Tgl 22', 'Tgl 29'];
  if (filter === 'minggu') return ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  return ['00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'];
}

// Konversi array dari API sensor → labels + values untuk chart
function sensorToChartData(rows, field, filter) {
  if (!rows || rows.length === 0) {
    return { labels: genLabels(filter), values: genLabels(filter).map(() => null) };
  }
  const labels = rows.map((r, i) => {
    const t = new Date(r.reading_time);
    if (isNaN(t)) return r.reading_time || ('#' + (i + 1));
    if (filter === 'tahun') return monthNames[t.getMonth()] + ' ' + t.getFullYear();
    if (filter === 'bulan') {
      return t.getDate() + ' ' + monthNames[t.getMonth()];
    }
    if (filter === 'minggu') return dayNames[t.getDay()] + ', ' + t.getDate() + ' ' + monthNames[t.getMonth()];
    return t.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  });
  const values = rows.map(r => {
    if (field === 'hujan') return isHujan(r.status_hujan) ? 1 : 0;
    if (field === 'status') {
      const m = { AMAN: 0, SIAGA: 1, WASPADA: 2, KEBAKARAN: 3, KEBAKARAN_BESAR: 4 };
      return m[r.status] ?? 0;
    }
    return r[field];
  });
  return { labels, values };
}

async function initCharts(deviceId) {
  destroyCharts();

  const statusFilter = regionChartFilters.status_chart_filter || 'hari';
  const suhuFilter = regionChartFilters.suhu_chart_filter || 'hari';
  const asapFilter = regionChartFilters.asap_chart_filter || 'hari';
  const hujanFilter = regionChartFilters.hujan_chart_filter || 'hari';
  const anginFilter = regionChartFilters.angin_chart_filter || 'hari';

  async function getSensorData(filter) {
    try {
      const key = `${deviceId}_${filter}`;
      if (SENSOR_CACHE[key] !== undefined) return SENSOR_CACHE[key];
      const data = await Api.getSensorGrouped(deviceId, filter);
      SENSOR_CACHE[key] = data || [];
      return SENSOR_CACHE[key];
    } catch (e) { return []; }
  }

  const [statusRows, suhuRows, asapRows, hujanRows, anginRows] = await Promise.all([
    getSensorData(statusFilter),
    getSensorData(suhuFilter),
    getSensorData(asapFilter),
    getSensorData(hujanFilter),
    getSensorData(anginFilter),
  ]);

  // Status Chart
  const sData = sensorToChartData(statusRows, 'status', statusFilter);
  chartInstances.status = new Chart(document.getElementById('status_chart'), {
    type: 'line',
    data: { labels: sData.labels, datasets: [{ label: 'Status', data: sData.values, borderColor: '#1e40af', backgroundColor: '#1e40af22', fill: true, tension: 0.4, pointRadius: pointRadiusForFilter(statusFilter), pointBackgroundColor: '#1e40af', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: chartOpts(statusFilter, { ticks: { callback: v => ['Aman', 'Siaga', 'Waspada', 'Kebakaran', 'Kebakaran\nBesar'][v] || '', maxRotation: 0, font: { size: 11 } }, min: 0, max: 4, stepSize: 1 })
  });

  // Suhu Chart
  const tData = sensorToChartData(suhuRows, 'suhu', suhuFilter);
  chartInstances.suhu = new Chart(document.getElementById('suhu_chart'), {
    type: 'line',
    data: { labels: tData.labels, datasets: [{ label: 'Suhu (°C)', data: tData.values, borderColor: '#ef4444', backgroundColor: '#ef444422', fill: true, tension: 0.4, pointRadius: pointRadiusForFilter(suhuFilter), pointBackgroundColor: '#ef4444', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: chartOpts(suhuFilter, { beginAtZero: false })
  });

  // Asap Chart
  const aData = sensorToChartData(asapRows, 'asap', asapFilter);
  chartInstances.asap = new Chart(document.getElementById('asap_chart'), {
    type: 'line',
    data: { labels: aData.labels, datasets: [{ label: 'Asap (PPM)', data: aData.values, borderColor: '#8b5cf6', backgroundColor: '#8b5cf622', fill: true, tension: 0.4, pointRadius: pointRadiusForFilter(asapFilter), pointBackgroundColor: '#8b5cf6', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: chartOpts(asapFilter, { beginAtZero: false })
  });

  // Hujan Chart
  const hData = sensorToChartData(hujanRows, 'hujan', hujanFilter);
  chartInstances.hujan = new Chart(document.getElementById('hujan_chart'), {
    type: 'line',
    data: { labels: hData.labels, datasets: [{ label: 'Status Hujan', data: hData.values, borderColor: '#3b82f6', backgroundColor: '#3b82f622', fill: true, tension: 0.4, pointRadius: pointRadiusForFilter(hujanFilter), pointBackgroundColor: '#3b82f6', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: chartOpts(hujanFilter, { ticks: { callback: v => v === 0 ? 'Tidak Hujan' : 'Hujan', stepSize: 1 }, min: 0, max: 1 })
  });

  // Angin Chart
  const wData = sensorToChartData(anginRows, 'kecepatan_angin', anginFilter);
  chartInstances.angin = new Chart(document.getElementById('angin_chart'), {
    type: 'line',
    data: { labels: wData.labels, datasets: [{ label: 'Kecepatan Angin (km/h)', data: wData.values, borderColor: '#f59e0b', backgroundColor: '#f59e0b22', fill: true, tension: 0.4, pointRadius: pointRadiusForFilter(anginFilter), pointBackgroundColor: '#f59e0b', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: chartOpts(anginFilter, { beginAtZero: true })
  });
}

const PROFIL_DATA = [
  {
    id: 'yundari',
    slug: 'profil_yundari',
    photo: '/static/images/yundari.jpeg',
    name: 'Dr. Yundari, S.Si., M.Sc.',
    role: 'Associate Professor',
    nip: '198310202008012012',
    nidn: '0020108301',
    group: 'III/d',
    expertise_short: 'Pemodelan Ruang-Waktu, Pemodelan dan Simulasi, Pemodelan Matematis, serta Estimasi Parameter',
    scopus: 'https://www.scopus.com/authid/detail.uri?authorId=57219421647',
    scholar: 'https://scholar.google.co.id/citations?user=UO1WGoAAAAAJ&hl=id',
    sinta: 'https://sinta.kemdiktisaintek.go.id/authors/profile/6009698',
    education: [
      { degree: 'Sarjana (Matematika)', univ: 'UNY', year: 2005 },
      { degree: 'Magister (Matematika)', univ: 'UGM', year: 2011 },
      { degree: 'Doktor (Matematika)', univ: 'ITB', year: 2018 },
    ],
    bio: 'Dr. Yundari, S.Si., M.Sc adalah seorang dosen dari Departemen Matematika yang menempuh pendidikan doktor di bidang Matematika di Institut Teknologi Bandung. Bidang penelitiannya adalah pemodelan stokastik, termasuk pemodelan deret waktu dan pemodelan deret waktu ruang-waktu. Pemodelan ini diterapkan pada kadar mineral, resistivitas, dan data logging, dengan waktu relatif yang digunakan berupa ketebalan lapisan batuan. Selain itu, data yang memiliki ketergantungan lokasi dan waktu lainnya juga dapat digunakan dalam pemodelan ini.\n\nHibah penelitian yang telah diperoleh antara lain penelitian dasar dari perguruan tinggi unggulan serta Hibah DIPA Universitas Tanjungpura. Selain melakukan penelitian dalam bidang ilmu matematika, Dr. Yundari juga bekerja sama dengan dosen Pendidikan Matematika untuk melakukan penelitian di bidang pendidikan dan pengajaran Matematika.',
    type: 'lecturer',
  },
  {
    id: 'rahmi',
    slug: 'profil_rahmi',
    photo: '/static/images/rahmi.jpg',
    name: 'Rahmi Hidayati, S.Kom., M.Cs.',
    role: 'Assistant Professor',
    nip: '198607202015042001',
    nidn: '0020078603',
    group: 'III/d',
    expertise_short: 'Machine Learning, AIoT',
    scopus: 'https://ieeexplore.ieee.org/author/659880288679538 ',
    scholar: 'https://scholar.google.com/citations?user=L9DIprkAAAAJ&hl=id&oi=ao',
    sinta: 'https://sinta.kemdiktisaintek.go.id/authors/profile/6676861',
    education: [
      { degree: 'Sarjana (Teknik Komputer)', univ: 'UII', year: 2004 },
      { degree: 'Magister (Computer Science)', univ: 'UGM', year: 2009 },
    ],
    bio: 'Rahmi Hidayati, S.Kom., M.Cs., adalah seorang dosen di bidang Sistem Komputer, dengan penelitian yang berfokus pada pembelajaran mesin, kecerdasan buatan, dan Internet of Things (IoT). Karyanya menekankan pengembangan sistem menggunakan metode pembelajaran mesin dan kecerdasan buatan berbasis IoT.',
    type: 'lecturer',
  },
  {
    id: 'kartika',
    slug: 'profil_kartika',
    photo: '/static/images/kartika.jpeg',
    name: 'Kartika Sari, M.Cs.',
    role: 'Assistant Professor',
    nip: '199206162022032014',
    nidn: '1116069202',
    group: 'III/b',
    expertise_short: 'AIoT (Artificial Intelligence of Things), Optimasi Data',
    scopus: 'https://www.scopus.com/authid/detail.uri?authorId=57210653580',
    scholar: 'https://scholar.google.com/citations?hl=id&authuser=1&user=dTLBB24AAAAJ',
    sinta: 'https://sinta.kemdiktisaintek.go.id/authors/profile/6820886',
    education: [
      { degree: 'Sarjana (Sistem Komputer)', univ: 'UNTAN', year: 2010 },
      { degree: 'Magister (Ilmu Komputer)', univ: 'UGM', year: 2016 },
    ],
    bio: 'Kartika Sari, M.Cs adalah seorang dosen di bidang Teknik Komputer dengan fokus pada Internet of Things (IoT), jaringan komputer, dan optimasi data. Karyanya menekankan pada pengembangan sistem yang efisien dan skalabel, khususnya dalam mengintegrasikan teknologi IoT dengan infrastruktur jaringan modern. Ia juga memiliki ketertarikan pada teknik pengolahan data untuk meningkatkan kinerja dan keandalan sistem dalam berbagai aplikasi.',
    type: 'lecturer',
  },
  {
    id: 'miftahul',
    slug: 'profil_miftahul',
    photo: '/static/images/miftahul.jpeg',
    name: 'Nur\'ainul Miftahul Huda, S.Si., M.Sc.',
    role: 'Assistant Professor',
    nip: '199411142020122014',
    nidn: '0014119402',
    group: 'III/b',
    expertise_short: 'Pemodelan Ruang-Waktu, Pemodelan Deret Waktu',
    scopus: null,
    scholar: 'https://scholar.google.com/citations?hl=id&user=LKCqa2kAAAAJ',
    sinta: 'https://sinta.kemdikbud.go.id/authors/profile/6762915 ',
    education: [
      { degree: 'Sarjana (Matematika)', univ: 'UNTAN', year: 2016 },
      { degree: 'Magister (Matematika)', univ: 'ITB', year: 2019 },
    ],
    bio: 'Nur\'ainul Miftahul Huda, S.Si., M.Sc. adalah seorang dosen dari Departemen Matematika yang memperoleh gelar magister di bidang Matematika dari Institut Teknologi Bandung. Minat penelitiannya meliputi analisis data spasio-temporal. Hibah penelitian yang diperoleh adalah Hibah DIPA FMIPA UNTAN.',
    type: 'lecturer',
  },
  {
    id: 'nurfitri',
    slug: 'profil_nurfitri',
    photo: '/static/images/nurfitri.jpeg',
    name: 'Nurfitri Imro\'ah, S.Si., M.Si.',
    role: 'Assistant Professor',
    nip: '198907182019032021',
    nidn: '0018078905',
    group: 'III/c',
    expertise_short: 'Time Series Analysis and Statistical Process Control',
    scopus: 'https://www.scopus.com/authid/detail.uri?authorId=59540966800',
    scholar: 'https://scholar.google.com/citations?user=xuZu81oAAAAJ&hl=id',
    sinta: 'https://sinta.kemdiktisaintek.go.id/authors/profile/6721833',
    education: [
      { degree: 'Sarjana (Matematika)', univ: 'UNTAN', year: 2012 },
      { degree: 'Magister (Matematika)', univ: 'ITB', year: 2015 },
    ],
    bio: 'Nurfitri Imro\'ah, S.Si., M.Si. adalah dosen Statistika yang minat penelitiannya terletak pada analisis deret waktu dan perkembangannya baru-baru ini menjadi pemodelan deret waktu spasial-temporal. Karya-karya sebelumnya berfokus pada metode deret waktu klasik, sementara penelitian terbarunya menekankan penerapan model Generalized Space Time Autoregressive (GSTAR) untuk menangkap ketergantungan spasial dan temporal dalam data kompleks. Pendekatan ini diterapkan pada data lingkungan dan geospasial, termasuk pemodelan kecepatan angin dan analisis titik api (kebakaran hutan). Ia mengintegrasikan metode statistik terapan untuk mendukung pengambilan keputusan berbasis data dalam studi lingkungan dan regional. Ia telah menerima pendanaan penelitian kompetitif dari skema nasional, termasuk BRIN dan BIMA, yang menunjukkan komitmennya untuk memajukan penelitian dan inovasi dalam statistik terapan.',
    type: 'lecturer',
  },
  {
    id: 'yanto',
    slug: 'profil_yanto',
    photo: '/static/images/yanto.jpg',
    name: 'Yanto',
    role: 'Undergraduate Student',
    nim: 'H1051231012',
    prodi: 'Rekayasa Sistem Komputer',
    fakultas: 'Matematika dan Ilmu Pengetahuan Alam (MIPA)',
    univ: 'Universitas Tanjungpura',
    type: 'student',
  },
  {
    id: 'rinanda',
    slug: 'profil_rinanda',
    photo: '/static/images/rinanda.jpeg',
    name: 'Rinanda Warith Ahza',
    role: 'Undergraduate Student',
    nim: 'H1051231052',
    prodi: 'Rekayasa Sistem Komputer',
    fakultas: 'Matematika dan Ilmu Pengetahuan Alam (MIPA)',
    univ: 'Universitas Tanjungpura',
    type: 'student',
  },
];

function getProfilBySlug(slug) {
  return PROFIL_DATA.find(p => p.slug === slug);
}

// Avatar (foto atau icon default)
function renderAvatar(profil, size = 100) {
  if (profil.photo) {
    return `<img src="${profil.photo}" alt="${profil.name}"
      style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;border:3px solid #e2e8f0">`;
  }
  const initials = profil.name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const colors = ['#1e40af', '#7c3aed', '#0891b2', '#065f46', '#92400e'];
  const bg = colors[profil.id.charCodeAt(0) % colors.length];
  const fs = Math.round(size * 0.35);
  return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center;font-size:${fs}px;font-weight:800;color:#fff;border:3px solid rgba(255,255,255,.3);flex-shrink:0">${initials}</div>`;
}

// Academic link icons (Scopus / Scholar / SINTA)
function renderAcademicLinks(profil) {
  if (!profil.scopus && !profil.scholar && !profil.sinta) return '';
  const links = [];

  if (profil.scopus) {
    links.push(`
      <a href="${profil.scopus}" target="_blank" rel="noopener"
        title="Scopus Profile"
        style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0;text-decoration:none;transition:all .2s"
        onmouseover="this.style.background='#e0e7ff';this.style.borderColor='#6366f1'"
        onmouseout="this.style.background='#f1f5f9';this.style.borderColor='#e2e8f0'">
        <img src="/static/images/scopus.webp" alt="Scopus" style="height:18px;width:auto;object-fit:contain;">
        <span style="font-size:12px;font-weight:600;color:#374151">Scopus</span>
      </a>`);
  }

  if (profil.scholar) {
    links.push(`
      <a href="${profil.scholar}" target="_blank" rel="noopener"
        title="Google Scholar"
        style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0;text-decoration:none;transition:all .2s"
        onmouseover="this.style.background='#dcfce7';this.style.borderColor='#22c55e'"
        onmouseout="this.style.background='#f1f5f9';this.style.borderColor='#e2e8f0'">
        <img src="/static/images/scholar.png" alt="Google Scholar" style="height:18px;width:auto;object-fit:contain;">
        <span style="font-size:12px;font-weight:600;color:#374151">Google Scholar</span>
      </a>`);
  }

  if (profil.sinta) {
    links.push(`
      <a href="${profil.sinta}" target="_blank" rel="noopener"
        title="SINTA Profile"
        style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0;text-decoration:none;transition:all .2s"
        onmouseover="this.style.background='#dbeafe';this.style.borderColor='#3b82f6'"
        onmouseout="this.style.background='#f1f5f9';this.style.borderColor='#e2e8f0'">
        <img src="/static/images/sinta.png" alt="SINTA" style="height:18px;width:auto;object-fit:contain;">
        <span style="font-size:12px;font-weight:600;color:#374151">SINTA</span>
      </a>`);
  }

  return `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">${links.join('')}</div>`;
}

// PROFIL LIST PAGE
function renderProfilList(container) {
  const lecturers = PROFIL_DATA.filter(p => p.type === 'lecturer');
  const students = PROFIL_DATA.filter(p => p.type === 'student');

  function cardHTML(p) {
    return `
      <div onclick="navigate('${p.slug}')"
        style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e2e8f0;cursor:pointer;transition:transform .2s,box-shadow .2s;display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px"
        onmouseover="this.style.transform='translateY(-4px)';this.style.boxShadow='0 12px 24px rgba(0,0,0,.1)'"
        onmouseout="this.style.transform='';this.style.boxShadow=''">
        ${renderAvatar(p, 88)}
        <div>
          <div style="font-weight:800;font-size:15px;color:#1e293b;line-height:1.3">${p.name}</div>
          <div style="font-size:12px;color:#2563eb;font-weight:600;margin-top:4px">${p.role}</div>
          ${p.type === 'lecturer' ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px">NIDN: ${p.nidn}</div>` : ''}
          ${p.type === 'student' ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px">NIM: ${p.nim}</div>` : ''}
        </div>
        ${p.type === 'lecturer' ? `<div style="font-size:11px;color:#64748b;line-height:1.5;max-width:220px">${p.expertise_short}</div>` : ''}
        ${p.type === 'student' ? `<div style="font-size:11px;color:#64748b">${p.prodi}</div>` : ''}
        <div style="margin-top:auto;padding:6px 18px;background:#eff6ff;border-radius:20px;font-size:12px;font-weight:600;color:#1d4ed8">Lihat Profil</div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="fade-in">
      <div style="margin-bottom:28px">
        <div class="section-title">Tim Peneliti</div>
        <p style="color:#64748b;font-size:13px;margin:4px 0 0">Kenali tim di balik Sistem Siagaapi</p>
      </div>

      <!-- Dosen -->
      <div style="margin-bottom:32px">
        <div style="font-size:16px;font-weight:700;color:#1e293b;margin-bottom:16px;display:flex;align-items:center;gap:8px">
          <span style="display:inline-block;width:4px;height:18px;background:#2563eb;border-radius:2px"></span>
          Dosen
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px">
          ${lecturers.map(cardHTML).join('')}
        </div>
      </div>

      <!-- Mahasiswa -->
      <div>
        <div style="font-size:16px;font-weight:700;color:#1e293b;margin-bottom:16px;display:flex;align-items:center;gap:8px">
          <span style="display:inline-block;width:4px;height:18px;background:#7c3aed;border-radius:2px"></span>
          Mahasiswa
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px">
          ${students.map(cardHTML).join('')}
        </div>
      </div>
    </div>
  `;
}

// PROFIL DETAIL PAGE
function renderProfilDetail(container, slug) {
  const p = getProfilBySlug(slug);
  if (!p) {
    container.innerHTML = '<p style="color:#64748b;padding:40px;text-align:center">Profil tidak ditemukan.</p>';
    return;
  }

  // ── Info rows helper
  function infoRow(label, value) {
    return `
      <div style="display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #f1f5f9">
        <div style="min-width:140px;font-size:13px;color:#94a3b8;font-weight:600">${label}</div>
        <div style="font-size:13px;color:#1e293b;font-weight:500;flex:1">${value}</div>
      </div>`;
  }

  // ── Lecturer detail
  if (p.type === 'lecturer') {
    const educationHTML = (p.education || []).map(e =>
      `<div style="display:flex;align-items:baseline;gap:8px;padding:8px 0;border-bottom:1px solid #f8fafc">
        <div style="font-size:13px;color:#1e293b;font-weight:600;flex:1">${e.degree}</div>
        <div style="font-size:12px;color:#64748b">${e.univ}, ${e.year}</div>
      </div>`
    ).join('');

    const bioParas = p.bio.split('\n\n').map(para =>
      `<p style="font-size:14px;color:#374151;line-height:1.8;margin:0 0 12px">${para}</p>`
    ).join('');

    container.innerHTML = `
      <div class="fade-in">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:20px;cursor:pointer" onclick="navigate('profil')">
          <i data-lucide="arrow-left" style="width:20px;height:20px;color:#2563eb"></i>
          <span style="color:#2563eb;font-weight:600;font-size:14px">Kembali ke Profil</span>
        </div>

        <!-- Hero card -->
        <div style="background:linear-gradient(135deg,#1e3a8a,#2563eb);border-radius:20px;padding:32px;margin-bottom:24px;color:#fff;display:flex;gap:28px;align-items:flex-start;flex-wrap:wrap">
          <div style="flex-shrink:0">${renderAvatar(p, 110)}</div>
          <div style="flex:1;min-width:200px">
            <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.7;margin-bottom:6px">${p.role}</div>
            <h1 style="font-size:26px;font-weight:800;margin:0 0 8px;line-height:1.2">${p.name}</h1>
            <div style="font-size:13px;opacity:.8;margin-bottom:12px">${p.expertise_short}</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <span style="background:rgba(255,255,255,.15);border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600">NIP: ${p.nip}</span>
              <span style="background:rgba(255,255,255,.15);border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600">NIDN: ${p.nidn}</span>
              <span style="background:rgba(255,255,255,.15);border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600">Gol: ${p.group}</span>
            </div>
            ${renderAcademicLinks(p)}
          </div>
        </div>

        <!-- Grid: info + bio -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">

          <!-- Identitas -->
          <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e2e8f0">
            <div style="font-weight:700;font-size:15px;color:#1e293b;margin-bottom:8px">Identitas</div>
            ${infoRow('NIP', p.nip)}
            ${infoRow('NIDN', p.nidn)}
            ${infoRow('Golongan', p.group)}
            ${infoRow('Jabatan', p.role)}
          </div>

          <!-- Pendidikan -->
          <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e2e8f0">
            <div style="font-weight:700;font-size:15px;color:#1e293b;margin-bottom:8px">Pendidikan</div>
            ${educationHTML}
          </div>

        </div>

        <!-- Bio -->
        <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e2e8f0">
          <div style="font-weight:700;font-size:15px;color:#1e293b;margin-bottom:16px">Tentang</div>
          ${bioParas}
        </div>

      </div>
    `;
  }

  // ── Student detail
  else {
    container.innerHTML = `
      <div class="fade-in">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:20px;cursor:pointer" onclick="navigate('profil')">
          <i data-lucide="arrow-left" style="width:20px;height:20px;color:#2563eb"></i>
          <span style="color:#2563eb;font-weight:600;font-size:14px">Kembali ke Profil</span>
        </div>

        <!-- Hero card -->
        <div style="background:linear-gradient(135deg,#4c1d95,#7c3aed);border-radius:20px;padding:32px;margin-bottom:24px;color:#fff;display:flex;gap:28px;align-items:flex-start;flex-wrap:wrap">
          <div style="flex-shrink:0">${renderAvatar(p, 110)}</div>
          <div style="flex:1;min-width:200px">
            <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.7;margin-bottom:6px">${p.role}</div>
            <h1 style="font-size:26px;font-weight:800;margin:0 0 8px">${p.name}</h1>
            <div style="font-size:13px;opacity:.8">${p.prodi}</div>
            <div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px">
              <span style="background:rgba(255,255,255,.15);border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600">NIM: ${p.nim}</span>
            </div>
          </div>
        </div>

        <!-- Info -->
        <div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e2e8f0">
          <div style="font-weight:700;font-size:15px;color:#1e293b;margin-bottom:8px">Data Akademik</div>
          ${infoRow('NIM', p.nim)}
          ${infoRow('Program Studi', p.prodi)}
          ${infoRow('Fakultas', p.fakultas)}
          ${infoRow('Universitas', p.univ)}
        </div>
      </div>
    `;
  }

  lucide.createIcons();
}

// BROWSER HISTORY (Back/Forward)
window.addEventListener('popstate', (e) => {
  if (e.state && e.state.page) {
    navigate(e.state.page, false);
  } else {
    const path = window.location.pathname.substring(1);
    const initialPage = path || 'dashboard';
    navigate(initialPage, false);
  }
});

// BOOT
document.addEventListener('DOMContentLoaded', boot);
