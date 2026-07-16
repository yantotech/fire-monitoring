# Fire Monitoring System

**Fire Monitoring System** adalah sistem pemantauan kebakaran lahan terpadu berbasis *Internet of Things* (IoT) dan *Machine Learning*. 

**Tujuan Sistem:**
Mendeteksi potensi kebakaran sedini mungkin melalui pemantauan parameter lingkungan secara **real-time**, sekaligus menghasilkan prediksi atau estimasi kondisi masa depan untuk memfasilitasi tindakan preventif mitigasi bencana.

**Cara Kerja Singkat:**
1. **IoT (ESP32)** membaca sensor (Suhu, Asap, Hujan, Angin) di lapangan dan mengirimkan pembacaannya ke server setiap ~3 detik dengan autentikasi API key.
2. **Backend Server (Go)** menerima data, memvalidasi API key, mem-broadcast data secara realtime ke antarmuka pengguna via WebSocket, dan menyimpan log historis secara terstruktur ke Database MySQL.
3. **ML Pipeline (Python)** berjalan **otomatis saat startup server** dan **setiap hari pukul 00:05** atau di-trigger manual via API; membaca data historis untuk diolah melalui model GSTAR(1;1), kemudian menyimpan hasil prediksi kondisi 2 hari ke depan ke dalam database.
4. **Dashboard (Web Browser)** menampilkan peta sebaran *device*, indikator real-time peringatan bahaya, dan memvisualisasikan data historis serta prediksi ML.

---

## Project Structure

```
fire-monitoring/
├── cmd/
│   └── server/
│       └── main.go              ← Entry point server + daily scheduler
├── internal/
│   ├── config/
│   │   └── config.go            ← Load .env (PORT, DEVICE_SAMPLE_INTERVAL, etc.)
│   ├── database/
│   │   └── db.go                ← MySQL connection
│   ├── handlers/
│   │   └── handlers.go          ← HTTP handlers (REST + WS + Auth)
│   ├── models/
│   │   └── models.go            ← Semua struct domain
│   ├── repository/
│   │   ├── device_repo.go       ← Query tabel devices
│   │   ├── sensor_repo.go       ← Query tabel data_sensor (termasuk GetGrouped)
│   │   └── prediction_repo.go   ← Query tabel data_prediksi
│   ├── services/
│   │   └── iot_service.go       ← Logika IoT + memory cache
│   └── websocket/
│       └── hub.go               ← WebSocket hub
├── frontend/
│   └── static/
│       ├── index.html           ← UI Website
│       └── js/
│           ├── api.js              ← API client
│           └── app.js              ← UI logic (SPA, charts, Leaflet)
├── ml/                             ← ML Pipeline (Python)
│   ├── predict.py                  ← GSTAR(1;1) + fallback prediction script
│   ├── config.py                   ← ML config (DB, params)
│   └── requirements.txt            ← Python dependencies
├── scripts/
│   └── schema.sql                  ← Database DDL
├── deteksi_kebakaran_updated/      ← Folder ESP32 firmware utama
│   └── deteksi_kebakaran_updated.ino
├── .env.example                    ← Environment variables template
├── .air.toml                       ← Hot reload config (development)
├── Makefile                        ← Build commands
└── go.mod                          ← Go dependencies (go 1.22)
```

---

## Quick Start

### Prerequisites
- **Go** ≥ 1.22
- **MySQL** ≥ 8.0
- **Python** ≥ 3.9
- **Arduino IDE** ≥ 2.x (untuk upload code ke ESP32)

### 1. Setup Database

```bash
mysql -u root -p < scripts/schema.sql
```

### 2. Configure Server

```bash
cp .env.example .env
# Edit .env dengan database credentials Anda
```

### 3. Run Server

```bash
make tidy    # Download dependencies
make run     # Start server di http://localhost:8888
```

### 4. Setup ML Pipeline

```bash
cd ml/
pip install -r requirements.txt
python predict.py  # Jalankan prediksi manual
```

ML Pipeline menggunakan algoritma **GSTAR(1;1)** (Generalized Space Time Autoregressive) 
untuk memprediksi suhu, asap, kecepatan angin, dan status hujan 2 hari ke depan.
Jika data < 14 hari, sistem otomatis fallback ke **Moving Average adaptif**.
Prediksi pertama dijalankan otomatis saat server startup.

Prediksi otomatis berjalan saat startup server dan setiap hari pukul 00:05, atau bisa di-trigger manual 
via `POST /api/prediction/run` dengan header `X-API-Token`.

### 5. Configure & Upload ESP32

Edit `deteksi_kebakaran_updated/deteksi_kebakaran_updated.ino`:
```cpp
const char* SERVER_URL = "http://192.168.1.X:8888/api/iot/data";
const int DEVICE_ID = 1;
// const char* API_KEY = "your-api-key";  // harus cocok dengan IOT_API_KEY di .env
```

Upload firmware utama ini ke ESP32 via Arduino IDE.

---

## API Overview

| Method | Endpoint | Deskripsi | Autentikasi |
|--------|----------|-----------|-------------|
| POST | `/api/iot/data` | Receive real-time data dari ESP32 | Header `X-API-Key` |
| GET | `/api/iot/realtime` | Snapshot real-time semua device | — |
| GET | `/api/devices` | Daftar semua device | — |
| GET | `/api/devices/{id}` | Detail satu device berdasarkan ID | — |
| GET | `/api/sensor` | Data historis sensor (filter: `id_device`, `group_by`, auto date range) | — |
| GET | `/api/sensor/latest` | Data sensor terakhir dari satu device | — |
| GET | `/api/prediction` | Data prediksi (filter: `id_device`, date range) | — |
| GET | `/api/prediction/upcoming` | Prediksi 2 hari ke depan | — |
| POST | `/api/prediction/run` | Trigger prediksi manual | Header `X-API-Token` atau localhost |
| GET | `/ws` | WebSocket untuk real-time broadcast | — |

---

## Development Commands

```bash
make tidy         # Download & tidy dependencies
make run          # Run server
make dev          # Run dengan hot reload (Air)
make build        # Compile ke binary
make clean        # Hapus temporary files
make ml-predict   # Run ML prediction script
```

### Hot Reload Development

```bash
make dev
```

File `.air.toml` sudah dikonfigurasi untuk auto-restart saat ada perubahan file `.go`.

---

## Configuration

File `.env` mengontrol semua konfigurasi sistem:

```env
# Server
PORT=8888                   # Server port (default: 8888)
ENV=development             # development / production

# Database
DB_USER=your_db_username
DB_PASS=your_password
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=fire_monitoring

# IoT
DEVICE_SAMPLE_INTERVAL=15   # Save to DB setiap X menit (default: 15)

# Autentikasi
ML_API_TOKEN=               # Token untuk trigger prediksi manual (kosong = hanya localhost)
IOT_API_KEY=                # API key untuk data masuk ESP32 (kosong = disable auth)
```

---

## System Architecture

```
┌──────┐
│ ESP32│  Real-time sensor data
└──┬───┘
   │ POST /api/iot/data (setiap ~3 detik, header X-API-Key)
   │
   ▼
┌─────────────────────┐
│ Go Server           │
├─────────────────────┤
│ ├─ Auth (API Key)   │
│ ├─ Memory cache     │ → WebSocket broadcast
│ ├─ Database         │
│ └─ APIs             │
└────────┬────────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
┌────────┐ ┌─────────────┐
│ MySQL  │ │ Browser     │
│ (Data) │ │ (UI)        │
└────────┘ └─────────────┘
    │
    ▼
┌──────────────────────┐
│ ML Pipeline (Python) │  Prediksi berbasis historis
├──────────────────────┤
│ ├─ Fetch data        │  GROUP BY DATE + AVG()
│ ├─ Gap handling      │  carry forward / interpolasi
│ ├─ GSTAR(1;1)        │  jika data ≥ 14 hari
│ ├─ Fallback MA(N)    │  jika data < 14 hari
│ └─ Save to DB        │  DELETE-then-INSERT
└──────────────────────┘
    │
    ▼
┌──────────────────────┐
│ data_prediksi        │  Browser baca via /api/prediction
└──────────────────────┘
```

---

## Key Features

- **Real-time Monitoring**
  - WebSocket live updates setiap ~3 detik
  - Map dengan Leaflet
  - Status indicators: AMAN, SIAGA, WASPADA, KEBAKARAN, KEBAKARAN_BESAR

- **Autentikasi**
  - IoT endpoint: header `X-API-Key` (dari env `IOT_API_KEY`)
  - ML trigger: header `X-API-Token` (dari env `ML_API_TOKEN`) atau localhost only

- **Historical Data**
  - Data sensor disimpan ke database setiap X menit (konfigurable via `DEVICE_SAMPLE_INTERVAL`)
  - Filter by date range, group by period (hari/bulan/minggu/tahun)
  - Charts untuk visualisasi trend
  - Kecepatan angin ditampilkan dalam km/h (database menyimpan m/s)

- **ML Predictions**
  - Algoritma GSTAR(1;1) untuk data ≥ 14 hari
  - Fallback Moving Average adaptif untuk data < 14 hari
  - Prediksi suhu, asap, angin, hujan untuk 2 hari ke depan
  - Label model ditampilkan: `GSTAR(1;1)` atau `MovingAvg(N)`
  - Gap handling: carry forward untuk gap 1-2 hari, interpolasi untuk >2 hari
  - Otomatis berjalan saat startup server + setiap hari pukul 00:05 + on-demand via API

- **Multi-Device Support**
  - Monitor multiple ESP32 devices
  - Prediksi berjalan per-device secara independen
  - Centralized dashboard

- **Scalable Architecture**
  - Clean Go backend dengan dependency injection
  - Modular frontend (SPA)
  - Separate ML pipeline
  - Database-driven design

---

## Development Notes

### Browser Support
- Chrome/Edge ≥ 90
- Firefox ≥ 88
- Safari ≥ 14

### Dependencies
- **Backend:** Go 1.22+ with chi, gorilla/websocket, mysql driver
- **Frontend:** Vanilla JavaScript, Leaflet, Chart.js
- **ML:** Python 3.9+ dengan pandas, numpy, pymysql, sqlalchemy, python-dotenv

### Performance Tuning

**DEVICE_SAMPLE_INTERVAL:**
- Default: 15 menit
- Lebih kecil = lebih sering write DB (lebih detail tapi lebih boros resource)
- Lebih besar = lebih jarang write DB (lebih cepat tapi kurang detail)
- ML prediction selalu menghitung rata-rata harian (`AVG()`), jadi tidak terpengaruh interval ini

**WebSocket Broadcast:**
- Data dikirim dari ESP32 setiap ~3 detik
- Broadcast ke semua connected clients
- Memory-efficient karena hanya keep latest state

**ML Pipeline:**
- GSTAR(1;1) membutuhkan minimum 14 hari data historis
- Jika data kurang dari 14 hari, fallback ke Moving Average adaptif
- Prediksi menggunakan DELETE-then-INSERT — prediksi terbaru selalu menimpa yang lama
- Mutex mencegah 2 prediksi berjalan bersamaan
- Prediksi otomatis berjalan saat startup server dan setiap hari pukul 00:05
