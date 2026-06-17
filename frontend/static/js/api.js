// api.js — semua pemanggilan API ke backend Go
// Dimuat sebelum app.js via <script> tag di index.html
// Base URL otomatis mengikuti origin (localhost:8080 saat dev)
const BASE_URL = window.location.origin;
const WS_URL = (window.location.protocol === 'https:' ? 'wss' : 'ws') +
  '://' + window.location.host + '/ws';

// HELPER
async function apiFetch(path) {
  const res = await fetch(BASE_URL + path);
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${path}`);
  return res.json();
}

// PUBLIC API OBJECT
const Api = {

  // GET /api/devices
  // Returns: [{id_device, nama_lokasi, latitude, longitude}, ...]
  getDevices() {
    return apiFetch('/api/devices');
  },

  // GET /api/devices/:id
  getDeviceByID(id) {
    return apiFetch(`/api/devices/${id}`);
  },

  // GET /api/iot/realtime
  // Returns: [{id_device, nama_lokasi, latitude, longitude, suhu, asap,
  //            status_hujan, kecepatan_angin, status, timestamp}, ...]
  getRealtimeSnapshot() {
    return apiFetch('/api/iot/realtime');
  },

  // GET /api/sensor?device_id=&group_by=hari|minggu|bulan|tahun
  // Returns: [{reading_time, suhu, asap, status_hujan, kecepatan_angin, status}, ...]
  getSensorGrouped(deviceId, groupBy) {
    return apiFetch(`/api/sensor?device_id=${deviceId}&group_by=${groupBy}`);
  },

  // GET /api/sensor/latest?device_id=
  // Returns: {reading_time, suhu, asap, status_hujan, kecepatan_angin, status}
  getSensorLatest(deviceId) {
    return apiFetch(`/api/sensor/latest?device_id=${deviceId}`);
  },

  // GET /api/sensor?device_id=&start=YYYY-MM-DD&end=YYYY-MM-DD
  getSensorRange(deviceId, start, end) {
    return apiFetch(`/api/sensor?device_id=${deviceId}&start=${start}&end=${end}`);
  },

  // GET /api/prediction?device_id=&start=&end=
  getPrediction(deviceId, start, end) {
    return apiFetch(`/api/prediction?device_id=${deviceId}&start=${start}&end=${end}`);
  },

  // GET /api/prediction/upcoming?device_id=
  // Returns: [{id_device, prediction_date, suhu_prediction, asap_prediction,
  //            status_hujan_prediction, kecepatan_angin_prediction, status_prediction, ...}, ...]
  getPredictionUpcoming(deviceId) {
    return apiFetch(`/api/prediction/upcoming?device_id=${deviceId}`);
  },
};
