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

```go
// Scheduler otomatis berjalan sebagai goroutine terpisah
go scheduleDailyPrediction()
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

#### sensor_repo.go

* `Insert(payload)` — Menyimpan data sensor baru ke `data_sensor`
* `GetData(deviceID, start, end)` — Mengambil data mentah dalam rentang tanggal
* `GetGrouped(deviceID, groupBy, start, end)` — Mengambil data teragregasi per periode
  * `groupBy = "tahun"` → GROUP BY bulan (YYYY-MM-01)
  * `groupBy = "bulan"` → GROUP BY minggu (YEARWEEK)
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
  * KEBAKARAN_BESAR — merah gelap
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

Prediksi otomatis berjalan setiap hari pukul 00:05 via goroutine di `main.go`.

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
   * **Otomatis**: setiap hari pukul 00:05 via goroutine di `main.go`
   * **Manual**: via API `POST /api/prediction/run` atau via terminal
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
| `/api/sensor` | GET | `SensorHandler.GetData()` | — |
| `/api/sensor/latest` | GET | `SensorHandler.GetLatest()` | — |
| `/api/prediction` | GET | `PredictionHandler.GetData()` | — |
| `/api/prediction/upcoming` | GET | `PredictionHandler.GetUpcoming()` | — |
| `/api/prediction/run` | POST | `MLHandler.RunPrediction()` | Header `X-API-Token` atau localhost |
| `/ws` | GET | `WSHandler.ServeWS()` | — |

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
