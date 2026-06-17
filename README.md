# Fire Monitoring System

**Fire Monitoring System** adalah sistem pemantauan kebakaran lahan terpadu berbasis *Internet of Things* (IoT) dan *Machine Learning*. 

**Tujuan Sistem:**
Mendeteksi potensi kebakaran sedini mungkin melalui pemantauan parameter lingkungan secara **real-time**, sekaligus menghasilkan prediksi atau estimasi kondisi masa depan untuk memfasilitasi tindakan preventif mitigasi bencana.

**Cara Kerja Singkat:**
1. **IoT (ESP32)** membaca sensor (Suhu, Asap, Hujan, Angin) di lapangan dan mengirimkan pembacaannya ke server setiap interval pendek.
2. **Backend Server (Go)** menerima data, mem-broadcast data secara realtime ke antarmuka pengguna via WebSocket, dan menyimpan log historis secara terstruktur ke Database MySQL.
3. **ML Pipeline (Python)** berjalan di latar belakang secara berkala; membaca data historis untuk diolah melalui model prediktif, kemudian menyimpan hasil prediksi kondisi esok hari ke dalam database.
4. **Dashboard (Web Browser)** menampilkan peta sebaran *device*, indikator real-time peringatan bahaya, dan memvisualisasikan data historis serta prediksi ML.

---

## Project Structure

```
fire-monitoring/
├── cmd/
│   └── server/
│       └── main.go              ← Entry point server
├── internal/
│   ├── config/
│   │   └── config.go            ← Load .env
│   ├── database/
│   │   └── db.go                ← MySQL connection
│   ├── handlers/
│   │   └── handlers.go          ← HTTP handlers (REST + WS)
│   ├── models/
│   │   └── models.go            ← Semua struct domain
│   ├── repository/
│   │   ├── device_repo.go       ← Query tabel devices
│   │   ├── sensor_repo.go       ← Query tabel data_sensor
│   │   └── prediction_repo.go   ← Query tabel data_prediksi
│   ├── services/
│   │   └── iot_service.go       ← Logika IoT
│   └── websocket/
│       └── hub.go               ← WebSocket hub
├── frontend/
│   └── static/
│       ├── index.html           ← UI Website
│       └── js/
│           ├── api.js              ← API client
│           └── app.js              ← UI logic
├── ml/                             ← ML Pipeline (Python)
│   ├── models/                     ← Trained models
│   ├── predict.py                  ← Prediction script
│   ├── config.py                   ← ML config
│   └── requirements.txt            ← Python dependencies

├── scripts/
│   └── schema.sql                  ← Database DDL
├── deteksi_kebakaran_updated/      ← Folder ESP32 firmware utama
│   └── deteksi_kebakaran_updated.ino
├── .env.example                    ← Environment variables template
├── .air.toml                       ← Hot reload config (development)
├── Makefile                        ← Build commands
└── go.mod                          ← Go dependencies
```

---

## Quick Start

### Prerequisites
- **Go** ≥ 1.21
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
make run     # Start server di http://localhost:9000
```

### 4. Setup ML Pipeline

```bash
cd ml/
pip install -r requirements.txt
python predict.py  # Jalankan prediksi manual
```

### 5. Configure & Upload ESP32

Edit `deteksi_kebakaran_updated/deteksi_kebakaran_updated.ino`:
```cpp
const char* SERVER_URL = "http://192.168.1.X:9000/api/iot/data";
const int DEVICE_ID = 1;
```

Upload firmware utama ini ke ESP32 via Arduino IDE.

---



## API Overview

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| POST | `/api/iot/data` | Receive real-time data dari ESP32 |
| GET | `/api/iot/realtime` | Snapshot real-time semua device |
| GET | `/api/devices` | Daftar semua device |
| GET | `/api/sensor` | Data historis sensor (dengan filter) |
| GET | `/api/prediction` | Data prediksi (dengan filter) |
| GET | `/ws` | WebSocket untuk real-time broadcast |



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

File `.env` mengontrol:

```env
# Server
PORT=9000                   # Server port
ENV=development             # development / production

# Database
DB_USER=your_db_username
DB_PASS=your_password
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=fire_monitoring

# IoT
DEVICE_SAMPLE_INTERVAL=X   # Save to DB setiap X menit
```



---

## System Architecture

```
┌──────┐
│ ESP32│  Real-time sensor data
└──┬───┘
   │ POST /api/iot/data (setiap ~3 detik)
   │
   ▼
┌─────────────────┐
│ Go Server       │
├─────────────────┤
│ ├─ Memory cache │ → WebSocket broadcast
│ ├─ Database     │
│ └─ APIs         │
└────────┬────────┘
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
┌──────────────────┐
│ ML Pipeline (ML) │  Prediksi berbasis historis
├──────────────────┤
│ ├─ Read data     │
│ ├─ Preprocessing │
│ ├─ Load models   │
│ └─ Generate pred │
└──────────────────┘
    │
    ▼
┌──────────────────┐
│ data_prediksi    │  Browser baca via /api/prediction
└──────────────────┘
```



---

## Key Features

- **Real-time Monitoring**
  - WebSocket live updates setiap ~3 detik
  - Map dengan Leaflet
  - Status indicators (Aman/Siaga/Waspada/Bahaya)

- **Historical Data**
  - Data sensor disimpan ke database setiap 15 menit
  - Filter by date range, group by period
  - Charts untuk visualisasi trend

- **ML Predictions**
  - Prediksi suhu, asap, angin, hujan
  - Berbasis data historis
  - Automatic atau on-demand execution

- **Multi-Device Support**
  - Monitor multiple ESP32 devices
  - Per-device configuration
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
- **Backend:** Go 1.21+ with chi, gorilla/websocket, mysql driver
- **Frontend:** Vanilla JavaScript, Leaflet, Chart.js
- **ML:** Python 3.9+ dengan pandas, scikit-learn, tensorflow (optional)

### Performance Tuning

**DEVICE_SAMPLE_INTERVAL:**
- Default: 15 menit
- Lebih kecil = lebih sering write DB (lebih detail tapi lebih boros resource)
- Lebih besar = lebih jarang write DB (lebih cepat tapi kurang detail)

**WebSocket Broadcast:**
- Data dikirim dari ESP32 setiap ~3 detik
- Broadcast ke semua connected clients
- Memory-efficient karena hanya keep latest state

---
