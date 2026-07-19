# Fire Monitoring System Documentation

Dokumentasi ini menjelaskan struktur dan fungsi setiap bagian dari project **Fire Monitoring System**.

---

# Gambaran Umum Sistem

Sistem ini digunakan untuk memantau potensi kebakaran secara **real-time**, sekaligus menghasilkan **prediksi berbasis machine learning** dari data sensor historis.

Alur kerja sistem:

```
ESP32 → Server Go → Database + WebSocket → Browser
                         ↓
                   ML Pipeline (Python)
                         ↓
                  Tabel data_prediksi
```

Penjelasan singkat:

* **ESP32** mengirim data sensor setiap ~3 detik
* **Server Go** memproses, mengautentikasi, dan menyebarkan data
* **Database** menyimpan data historis dan hasil prediksi
* **ML Pipeline** membaca data historis lalu menghasilkan prediksi dan menyimpannya ke tabel `data_prediksi`
* **Browser** menampilkan data real-time dan prediksi

---

# Struktur Folder & Fungsinya

## 1. cmd/

### cmd/server/main.go

File ini adalah **titik awal aplikasi**.

Fungsi:

* Menjalankan server HTTP pada port yang dikonfigurasi (default `:8888`)
* Menghubungkan semua komponen (config, DB, repositori, service, handler, WebSocket)
* Menjalankan API dan WebSocket
* Menjalankan **scheduler prediksi otomatis** via goroutine — `scheduleDailyPrediction()` menjalankan `predict.py` setiap hari pukul 00:05
* Menjalankan **prediksi awal (startup)** saat server mulai — `runPrediction()` dieksekusi langsung sebagai goroutine

```go
// Scheduler otomatis berjalan sebagai goroutine terpisah
go scheduleDailyPrediction()

// Prediksi awal saat startup
go runPrediction()
```

---

## 2. internal/

Folder ini berisi semua logika utama backend.

### config/config.go

Fungsi:

* Membaca file `.env`
* Mengambil konfigurasi: `PORT`, `DEVICE_SAMPLE_INTERVAL`, `DB_*`
* `DEVICE_SAMPLE_INTERVAL` dibaca dari `.env` menggunakan `strconv.Atoi`, bukan hardcoded

---

### database/db.go

Fungsi:

* Menghubungkan aplikasi ke MySQL
* Menyediakan koneksi database ke bagian lain

---

### handlers/handlers.go

Fungsi:

* Menerima request dari client (browser / ESP32)
* Mengatur semua endpoint API
* Setiap handler didefinisikan sebagai struct dengan dependency injection

#### IoTHandler

* `POST /api/iot/data` — Menerima data dari ESP32
  * **Autentikasi**: Header `X-API-Key` harus sesuai dengan env `IOT_API_KEY`
  * Jika `IOT_API_KEY` kosong, autentikasi dinonaktifkan (tidak disarankan untuk production)
* `GET /api/iot/realtime` — Snapshot real-time semua device

#### DeviceHandler

* `GET /api/devices` — Daftar semua device
* `GET /api/devices/{id}` — Detail satu device
* `POST /api/devices` — Tambah device baru
  * **Autentikasi**: Header `X-API-Key` harus sesuai dengan env `IOT_API_KEY`
  * Jika `IOT_API_KEY` kosong, autentikasi dinonaktifkan
* `PUT /api/devices/{id}` — Ubah data device
  * **Autentikasi**: Header `X-API-Key` harus sesuai dengan env `IOT_API_KEY`
* `DELETE /api/devices/{id}` — Hapus device
  * **Autentikasi**: Header `X-API-Key` harus sesuai dengan env `IOT_API_KEY`

#### SensorHandler

* `GET /api/sensor` — Data historis sensor dengan filter `group_by` dan auto date range
  * Parameter: `id_device`, `group_by` (hari/bulan/minggu/tahun)
  * Jika tidak ada `start`/`end`, handler otomatis menghitung date range berdasarkan `group_by`
* `GET /api/sensor/latest` — Data sensor terakhir dari satu device

#### PredictionHandler

* `GET /api/prediction` — Data prediksi dengan filter date range
* `GET /api/prediction/upcoming` — Prediksi 2 hari ke depan

#### MLHandler

* `POST /api/prediction/run` — Trigger prediksi manual
  * **Autentikasi**: Header `X-API-Token` harus sesuai dengan env `ML_API_TOKEN`
  * Jika `ML_API_TOKEN` kosong, hanya bisa dijalankan dari **localhost** (127.0.0.1)
  * Menggunakan **mutex** — mencegah 2 prediksi berjalan bersamaan (HTTP 409 Conflict)

---

### models/models.go

Fungsi:

* Mendefinisikan struktur data (struct)
* Representasi data dari database dan API

Struct yang didefinisikan:

* `Device` — representasi tabel `devices`
* `CreateDeviceRequest` — body request untuk menambah device baru
* `UpdateDeviceRequest` — body request untuk mengubah device
* `IoTPayload` — data POST dari ESP32
* `RealtimePayload` — data yang dikirim via WebSocket & API Realtime
* `SensorData` — representasi tabel `data_sensor`
* `PredictionData` — representasi tabel `data_prediksi`
* `WSMessage` — format standar pesan WebSocket

---

### repository/

Berfungsi untuk komunikasi langsung ke database.

#### device_repo.go

* `GetAll()` — Mengambil semua device dari tabel `devices`
* `GetByID(id)` — Mengambil satu device berdasarkan ID
* `Create(device)` — Menambah device baru ke tabel `devices`, mengembalikan device dengan ID yang di-generate
* `Update(id, device)` — Mengubah data device berdasarkan ID
* `Delete(id)` — Menghapus device berdasarkan ID

#### sensor_repo.go

* `Insert(payload)` — Menyimpan data sensor baru ke `data_sensor`
* `GetData(deviceID, start, end)` — Mengambil data mentah dalam rentang tanggal
* `GetGrouped(deviceID, groupBy, start, end)` — Mengambil data teragregasi per periode
   * `groupBy = "tahun"` → GROUP BY bulan (YYYY-MM-01)
   * `groupBy = "bulan"` → GROUP BY tanggal (DATE)
   * `groupBy = "minggu"` → GROUP BY tanggal (DATE)
   * `groupBy = "hari"` → GROUP BY jam (YYYY-MM-DD HH:00)
  * Setiap grup menggunakan `AVG()` untuk suhu, asap, angin
  * Status hujan: `HUJAN` jika ada minimal 1 pembacaan HUJAN dalam periode
* `GetLatest(deviceID)` — Mengambil data sensor terakhir

#### prediction_repo.go

* `GetData(deviceID, start, end)` — Mengambil data prediksi dari `data_prediksi`
* `GetUpcoming(deviceID)` — Mengambil prediksi 2 hari ke depan
* Tabel `data_prediksi` **diisi oleh ML Pipeline**, bukan oleh server Go secara langsung

---

### services/iot_service.go

Fungsi:

* Menerima data dari ESP32
* Menyimpan data sementara di memory (real-time)
* Mengirim data ke browser via WebSocket
* Menyimpan data ke database setiap `DEVICE_SAMPLE_INTERVAL` menit

---

### websocket/hub.go

Fungsi:

* Mengelola koneksi WebSocket
* Mengirim data real-time ke semua client yang terhubung

---

## 3. frontend/

Berisi tampilan aplikasi (client side).

### static/index.html

Fungsi:

* Tampilan utama (UI)
* Struktur halaman web
* Cache-buster pada script tags (`?v=6`) untuk mencegah cache browser

---

### js/api.js

Fungsi:

* Menghubungkan frontend dengan backend (API)
* Fungsi-fungsi untuk fetch data devices, sensor, prediksi

---

### js/app.js

Fungsi:

* Mengatur logika tampilan SPA (Single Page Application)
* Update data real-time via WebSocket
* Menampilkan peta (Leaflet) dan grafik (Chart.js)
* Menampilkan data prediksi dari tabel `data_prediksi`
* **Konversi kecepatan angin**: dari m/s (database) ke km/h untuk tampilan (`× 3.6`)
* **5 level status kebakaran** dengan warna dan ikon berbeda:
  * AMAN — hijau
  * SIAGA — kuning
  * WASPADA — oranye
  * KEBAKARAN — merah
  * KEBAKARAN_BESAR — merah
* **Label model** ditampilkan pada prediksi: `GSTAR(1;1)` atau `MovingAvg(N)`

---

## 4. scripts/

### schema.sql

Fungsi:

* Membuat struktur database
* Membuat tabel:
  * `devices` — informasi device
  * `data_sensor` — data sensor historis
  * `data_prediksi` — hasil prediksi ML

---

## 5. ml/ (Pipeline Machine Learning)

Folder ini berisi semua kode Python untuk prediksi berbasis data historis sensor.

### ml/predict.py

File utama untuk menjalankan pipeline prediksi.

**Algoritma**: GSTAR(1;1) (Generalized Space Time Autoregressive) dengan per-device per-variable, atau **Moving Average adaptif** sebagai fallback.

Fungsi:

1. **Ambil data historis** dari tabel `data_sensor` (agregasi per hari via `GROUP BY DATE`)
2. **Handle gap data**:
   * Gap 1–2 hari → **carry forward** (pakai nilai hari terakhir)
   * Gap >2 hari → **interpolasi linier** (rata-rata 2 titik terdekat)
3. **Prediksi per device** — jika data ≥ 14 hari → GSTAR(1;1):
   * **Suhu** — log-transform, prediksi, inverse-transform
   * **Asap (CO2 PPM)** — log-transform, prediksi, inverse-transform
   * **Kecepatan Angin (m/s)** — log-transform, prediksi, inverse-transform
   * **Status Hujan** — prediksi probabilitas → threshold 0.5 → HUJAN/TIDAK_HUJAN
4. **Fallback** — jika data < 14 hari → Moving Average adaptif:
   * Window = `min(jumlah_hari_data, 7)`
   * Label model: `MovingAvg(N)` (N = jumlah hari yang dipakai)
   * Jika data < 3 hari → log warning "prediksi sangat kasar"
5. **Tentukan status kebakaran** dari hasil prediksi:
   * AMAN (default)
   * SIAGA — suhu ≥ 35 **ATAU** asap ≥ 700
   * WASPADA — suhu ≥ 45 **ATAU** asap ≥ 1000
   * KEBAKARAN — suhu ≥ 55 **DAN** asap ≥ 2000
   * KEBAKARAN_BESAR — KEBAKARAN + angin > 10
   * Override: jika HUJAN dan bukan KEBAKARAN_BESAR → AMAN
6. **Simpan hasil prediksi** ke tabel `data_prediksi`:
   * DELETE-then-INSERT (prediksi terbaru selalu menimpa yang lama)
   * 1 baris per device per tanggal prediksi

Cara menjalankan:

```bash
# Manual
cd ml/
python predict.py

# Atau via Makefile
make ml-predict

# Atau via API (dari localhost atau dengan token)
POST /api/prediction/run
Header: X-API-Token: <ML_API_TOKEN>
```

Prediksi otomatis berjalan saat startup server dan setiap hari pukul 00:05 via goroutine di `main.go`.

### ml/config.py

Konfigurasi ML pipeline:

* Koneksi database (membaca dari `.env`)
* `MIN_HISTORY_DAYS = 14` — minimum data historis untuk GSTAR
* `FORECAST_STEPS = 2` — prediksi 2 hari ke depan (besok & lusa)

### ml/requirements.txt

Daftar dependensi Python:

```
pandas
numpy
pymysql
sqlalchemy
python-dotenv
```

---

## 6. File ESP32

### deteksi_kebakaran_updated.ino

Fungsi:

* Membaca sensor suhu (DS18B20), asap (MQ2/CO2), hujan, dan kecepatan angin (anemometer)
* Mengirim data JSON ke server setiap ~3 detik (POST /api/iot/data)
* **Autentikasi**: Header `X-API-Key` dikirim ke server
* Status kebakaran ditentukan di sisi firmware dengan **5 level**:
  * AMAN (default)
  * SIAGA — suhu ≥ 35 **ATAU** asap ≥ 700
  * WASPADA — suhu ≥ 45 **ATAU** asap ≥ 1000
  * KEBAKARAN — suhu ≥ 55 **DAN** asap ≥ 2000
  * KEBAKARAN_BESAR — KEBAKARAN + angin > 10
  * Override: jika HUJAN dan bukan KEBAKARAN_BESAR → AMAN
* Kecepatan angin dikirim dalam satuan **m/s**

---

## 7. File Konfigurasi & Tools

### .env.example

* Contoh konfigurasi environment
* Port default: `8888`
* `DEVICE_SAMPLE_INTERVAL`: interval menit penyimpanan data sensor ke database (default: `15`)
* `ML_API_TOKEN`: token autentikasi untuk endpoint trigger prediksi manual
* `IOT_API_KEY`: API key autentikasi untuk data masuk dari ESP32

### .air.toml

* Digunakan untuk hot reload saat development

### Makefile

* Shortcut command untuk menjalankan project:
  * `make run` — jalankan server
  * `make dev` — hot reload via Air
  * `make build` — compile binary
  * `make tidy` — rapikan dependencies
  * `make clean` — hapus temporary files
  * `make ml-predict` — jalankan prediksi ML

### go.mod

* Go version: **1.22**
* Mengatur dependency Go

---

# Alur Data (Flow Sistem)

## Alur Real-Time

1. ESP32 membaca sensor
2. ESP32 mengirim data ke server (POST /api/iot/data) dengan header `X-API-Key`
3. Server:
   * **Memvalidasi API key** dari header
   * Menyimpan data di memory
   * Mengirim ke browser via WebSocket
   * Menyimpan ke tabel `data_sensor` setiap `DEVICE_SAMPLE_INTERVAL` menit
4. Browser:
   * Menerima data real-time via WebSocket
   * Menampilkan ke user (suhu, asap, angin dalam km/h, status)

## Alur Prediksi (ML Pipeline)

1. Script `ml/predict.py` dijalankan:
   * **Otomatis**: saat startup server dan setiap hari pukul 00:05 via goroutine di `main.go`
   * **Manual**: via API `POST /api/prediction/run` atau via terminal
   * **Startup**: otomatis saat server mulai
2. Script mengambil data historis dari tabel `data_sensor` (agregasi per hari)
3. Gap data ditangani (carry forward untuk gap pendek, interpolasi untuk gap panjang)
4. Untuk setiap device:
   * Jika data ≥ 14 hari → jalankan GSTAR(1;1) per variabel
   * Jika data < 14 hari → fallback ke Moving Average adaptif
5. Status kebakaran ditentukan dari hasil prediksi (sesuai logika firmware ESP32)
6. Hasil prediksi disimpan ke tabel `data_prediksi` (DELETE-then-INSERT)
7. Browser membaca prediksi melalui endpoint `/api/prediction` atau `/api/prediction/upcoming`

---

# Handler Implementation Details

Semua HTTP handlers didefinisikan di `internal/handlers/handlers.go`.

Berikut mapping antara endpoint dan function yang handle:

| Endpoint | HTTP Method | Handler Function | Autentikasi |
|----------|-------------|------------------|-------------|
| `/api/iot/data` | POST | `IoTHandler.Ingest()` | Header `X-API-Key` |
| `/api/iot/realtime` | GET | `IoTHandler.RealtimeSnapshot()` | — |
| `/api/devices` | GET | `DeviceHandler.GetAll()` | — |
| `/api/devices/{id}` | GET | `DeviceHandler.GetByID()` | — |
| `/api/devices` | POST | `DeviceHandler.Create()` | Header `X-API-Key` |
| `/api/devices/{id}` | PUT | `DeviceHandler.Update()` | Header `X-API-Key` |
| `/api/devices/{id}` | DELETE | `DeviceHandler.Delete()` | Header `X-API-Key` |
| `/api/sensor` | GET | `SensorHandler.GetData()` | — |
| `/api/sensor/latest` | GET | `SensorHandler.GetLatest()` | — |
| `/api/prediction` | GET | `PredictionHandler.GetData()` | — |
| `/api/prediction/upcoming` | GET | `PredictionHandler.GetUpcoming()` | — |
| `/api/prediction/run` | POST | `MLHandler.RunPrediction()` | Header `X-API-Token` atau localhost |
| `/ws` | GET | `WSHandler.ServeWS()` | — |

---

# API Documentation

## POST /api/iot/data

Menerima data sensor dari ESP32.

### Headers

| Header | Type | Required | Description |
|--------|------|----------|-------------|
| `X-API-Key` | string | Ya* | API key untuk autentikasi IoT device |

> *Wajib jika `IOT_API_KEY` sudah dikonfigurasi di environment

### Request Body

```json
{
  "id_device": 1,
  "suhu": 36.5,
  "asap": 800,
  "status_hujan": "TIDAK_HUJAN",
  "kecepatan_angin": 5.2,
  "status": "SIAGA"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id_device` | int | Ya | ID device yang mengirim data |
| `suhu` | float | Ya | Suhu dalam °C |
| `asap` | int | Ya | Konsentrasi asap/CO2 dalam PPM |
| `status_hujan` | string | Ya | `HUJAN` atau `TIDAK_HUJAN` |
| `kecepatan_angin` | float | Ya | Kecepatan angin dalam m/s |
| `status` | string | Ya | Status kebakaran: `AMAN`, `SIAGA`, `WASPADA`, `KEBAKARAN`, `KEBAKARAN_BESAR` |

### Response

**200 OK** — Data berhasil diterima

**401 Unauthorized** — API key tidak valid

**400 Bad Request** — Body tidak valid

---

## POST /api/devices

Menambah device baru ke database.

### Headers

| Header | Type | Required | Description |
|--------|------|----------|-------------|
| `X-API-Key` | string | Ya* | API key untuk autentikasi IoT device |

> *Wajib jika `IOT_API_KEY` sudah dikonfigurasi di environment

### Request Body

```json
{
  "nama_lokasi": "Pontianak",
  "latitude": -0.0263,
  "longitude": 109.3425
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `nama_lokasi` | string | Ya | Nama lokasi device |
| `latitude` | float | Tidak | Latitude lokasi (default: 0) |
| `longitude` | float | Tidak | Longitude lokasi (default: 0) |

### Response

**201 Created** — Device berhasil ditambahkan

```json
{
  "id_device": 5,
  "nama_lokasi": "Pontianak",
  "latitude": -0.0263,
  "longitude": 109.3425
}
```

**401 Unauthorized** — API key tidak valid

```json
{
  "message": "Unauthorized — API key tidak valid"
}
```

**400 Bad Request** — Body tidak valid atau nama_lokasi kosong

```json
{
  "message": "Bad Request — body tidak valid"
}
```

**500 Internal Server Error** — Gagal menyimpan ke database

```json
{
  "message": "Gagal menyimpan device: <error detail>"
}
```

---

## GET /api/devices

Mengambil daftar semua device.

### Response

**200 OK**

```json
[
  {
    "id_device": 1,
    "nama_lokasi": "Kuburaya",
    "latitude": -0.1,
    "longitude": 109.4
  }
]
```

---

## GET /api/devices/{id}

Mengambil detail satu device berdasarkan ID.

### Path Parameter

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | int | ID device |

### Response

**200 OK**

```json
{
  "id_device": 1,
  "nama_lokasi": "Kuburaya",
  "latitude": -0.1,
  "longitude": 109.4
}
```

**404 Not Found** — Device tidak ditemukan

---

## PUT /api/devices/{id}

Mengubah data device yang sudah ada.

### Headers

| Header | Type | Required | Description |
|--------|------|----------|-------------|
| `X-API-Key` | string | Ya* | API key untuk autentikasi IoT device |

> *Wajib jika `IOT_API_KEY` sudah dikonfigurasi di environment

### Path Parameter

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | int | ID device yang akan diubah |

### Request Body

```json
{
  "nama_lokasi": "Pontianak Kota",
  "latitude": -0.0263,
  "longitude": 109.3425
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `nama_lokasi` | string | Ya | Nama lokasi device |
| `latitude` | float | Tidak | Latitude lokasi (default: 0) |
| `longitude` | float | Tidak | Longitude lokasi (default: 0) |

### Response

**200 OK** — Device berhasil diubah

```json
{
  "id_device": 5,
  "nama_lokasi": "Pontianak Kota",
  "latitude": -0.0263,
  "longitude": 109.3425
}
```

**401 Unauthorized** — API key tidak valid

```json
{
  "message": "Unauthorized — API key tidak valid"
}
```

**400 Bad Request** — Body tidak valid atau nama_lokasi kosong

```json
{
  "message": "Bad Request — body tidak valid"
}
```

**404 Not Found** — Device tidak ditemukan

```json
{
  "message": "Device tidak ditemukan"
}
```

---

## DELETE /api/devices/{id}

Menghapus device dari database.

### Headers

| Header | Type | Required | Description |
|--------|------|----------|-------------|
| `X-API-Key` | string | Ya* | API key untuk autentikasi IoT device |

> *Wajib jika `IOT_API_KEY` sudah dikonfigurasi di environment

### Path Parameter

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | int | ID device yang akan dihapus |

### Response

**200 OK** — Device berhasil dihapus

```json
{
  "message": "Device berhasil dihapus"
}
```

**401 Unauthorized** — API key tidak valid

```json
{
  "message": "Unauthorized — API key tidak valid"
}
```

**404 Not Found** — Device tidak ditemukan

```json
{
  "message": "Device tidak ditemukan"
}
```

---

## GET /api/sensor

Mengambil data historis sensor dengan filter.

### Query Parameter

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `device_id` | int | Tidak | ID device (kosongkan untuk semua device) |
| `start` | string | Tidak | Tanggal awal `YYYY-MM-DD` |
| `end` | string | Tidak | Tanggal akhir `YYYY-MM-DD` |
| `group_by` | string | Tidak | Agregasi: `hari`, `minggu`, `bulan`, `tahun` |

### Response

**200 OK**

```json
[
  {
    "reading_time": "2024-01-15",
    "suhu": 34.5,
    "asap": 650,
    "status_hujan": "TIDAK_HUJAN",
    "kecepatan_angin": 4.2,
    "status": "AMAN"
  }
]
```

---

## GET /api/sensor/latest

Mengambil data sensor terakhir dari suatu device.

### Query Parameter

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `device_id` | int | Ya | ID device |

### Response

**200 OK**

```json
{
  "reading_time": "2024-01-15 14:30:00",
  "suhu": 36.5,
  "asap": 800,
  "status_hujan": "TIDAK_HUJAN",
  "kecepatan_angin": 5.2,
  "status": "SIAGA"
}
```

---

## GET /api/prediction

Mengambil data prediksi dari database.

### Query Parameter

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `device_id` | int | Tidak | ID device |
| `start` | string | Tidak | Tanggal awal `YYYY-MM-DD` |
| `end` | string | Tidak | Tanggal akhir `YYYY-MM-DD` |

### Response

**200 OK**

```json
[
  {
    "prediction_date": "2024-01-16",
    "suhu_prediction": 35.2,
    "suhu_model": "GSTAR(1;1)",
    "asap_prediction": 720,
    "asap_model": "GSTAR(1;1)",
    "status_hujan_prediction": "TIDAK_HUJAN",
    "hujan_model": "GSTAR(1;1)",
    "kecepatan_angin_prediction": 4.8,
    "angin_model": "GSTAR(1;1)",
    "status_prediction": "SIAGA"
  }
]
```

---

## GET /api/prediction/upcoming

Mengambil prediksi 2 hari ke depan.

### Query Parameter

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `device_id` | int | Tidak | ID device |

### Response

**200 OK** — Format sama seperti `GET /api/prediction`

---

## POST /api/prediction/run

Trigger prediksi ML secara manual.

### Headers

| Header | Type | Required | Description |
|--------|------|----------|-------------|
| `X-API-Token` | string | Ya* | Token autentikasi ML |

> *Wajib jika `ML_API_TOKEN` sudah dikonfigurasi. Jika kosong, hanya bisa dijalankan dari localhost.

### Response

**200 OK**

```json
{
  "message": "Prediksi berhasil dijalankan",
  "output": "..."
}
```

**409 Conflict** — Prediksi sedang berjalan

**500 Internal Server Error** — Gagal menjalankan prediksi

---

## GET /ws

WebSocket endpoint untuk data real-time.

### Response

Upgrade connection ke WebSocket. Client akan menerima pesan JSON dengan format:

```json
{
  "type": "sensor_update",
  "payload": {
    "id_device": 1,
    "nama_lokasi": "Kuburaya",
    "latitude": -0.1,
    "longitude": 109.4,
    "suhu": 36.5,
    "asap": 800,
    "status_hujan": "TIDAK_HUJAN",
    "kecepatan_angin": 5.2,
    "status": "SIAGA",
    "timestamp": "2024-01-15 14:30:00"
  }
}
```

---

# Kesimpulan

* Sistem ini menggunakan konsep **real-time + database historis + prediksi ML**
* WebSocket digunakan untuk update cepat tanpa reload
* **Autentikasi** diterapkan pada endpoint IoT dan ML trigger
* ML Pipeline berjalan **otomatis setiap hari** dan bisa di-trigger manual via API
* Prediksi menggunakan **GSTAR(1;1)** dengan fallback **Moving Average adaptif**
* Struktur kode rapi, modular, dan scalable

---

# Catatan Tambahan

Kamu bisa mengembangkan sistem ini dengan:

* Menambahkan notifikasi kebakaran otomatis via email/SMS/Telegram
* Meningkatkan akurasi model ML dengan lebih banyak data historis
* Menambahkan visualisasi tren prediksi di dashboard
* Mengembangkan mobile client untuk pemantauan dari mana saja

---

Dokumentasi selesai
