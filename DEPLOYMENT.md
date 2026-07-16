# Deployment Guide — Fire Monitoring System (Siagaapi)

Panduan lengkap untuk meng-hosting sistem Fire Monitoring di server produksi.

---

## Arsitektur Deploy

```
┌─────────────┐     ┌─────────────────────────────┐     ┌──────────────┐
│   ESP32     │────▶│       VPS / Cloud Server     │────▶│  MySQL       │
│   (IoT)     │     │                              │     │  (RDS/Local) │
└─────────────┘     │  ┌────────────────────────┐  │     └──────────────┘
                    │  │   Nginx (Reverse Proxy) │  │            │
┌─────────────┐     │  │   - HTTPS termination   │  │            │
│   Browser   │◀───▶│  │   - Rate limiting       │  │            │
│   (User)    │     │  └──────────┬─────────────┘  │            │
└─────────────┘     │             │                  │            │
                    │  ┌──────────▼─────────────┐  │            │
                    │  │   Go Server :8888       │  │            │
                    │  │   - REST API            │  │            │
                    │  │   - WebSocket           │  │     ┌──────┘
                    │  │   - Static Frontend     │  │     │
                    │  └──────────┬─────────────┘  │     │
                    │             │ exec python     │     │
                    │  ┌──────────▼─────────────┐  │     │
                    │  │   ML predict.py         │──┼─────┘
                    │  └────────────────────────┘  │
                    └─────────────────────────────┘
```

---

## 1. Prerequisites

### Server Minimum Requirements

| Komponen | Minimum | Rekomendasi |
|----------|---------|-------------|
| OS | Ubuntu 20.04 / Debian 11 | Ubuntu 22.04 LTS |
| RAM | 512 MB | 1 GB+ |
| Storage | 10 GB | 20 GB+ |
| CPU | 1 vCPU | 2 vCPU |
| Port | 8888, 3306, 80, 443 | — |

### Software yang Harus Terinstall

| Software | Versi Minimum | Cek Instalasi |
|----------|---------------|----------------|
| Go | 1.22+ | `go version` |
| Python | 3.9+ | `python3 --version` |
| pip | — | `pip3 --version` |
| MySQL | 8.0+ | `mysql --version` |
| Nginx | — | `nginx -v` (opsional, untuk reverse proxy) |

---

## 2. Setup Server (Ubuntu/Debian)

### 2.1 Install Go

```bash
# Download Go terbaru
wget https://go.dev/dl/go1.22.4.linux-amd64.tar.gz

# Install ke /usr/local
sudo tar -C /usr/local -xzf go1.22.4.linux-amd64.tar.gz

# Tambahkan ke PATH
echo 'export PATH=$PATH:/usr/local/go/bin' >> ~/.profile
echo 'export PATH=$PATH:$HOME/go/bin' >> ~/.profile
source ~/.profile

# Verifikasi
go version
```

### 2.2 Install Python & Dependencies

```bash
# Install Python 3 dan pip
sudo apt update
sudo apt install -y python3 python3-pip python3-venv

# Verifikasi
python3 --version
pip3 --version
```

### 2.3 Install MySQL

```bash
# Install MySQL Server
sudo apt install -y mysql-server

# Setup security
sudo mysql_secure_installation

# Verifikasi
mysql --version
```

### 2.4 Install Nginx (Opsional, untuk Reverse Proxy)

```bash
sudo apt install -y nginx
sudo systemctl enable nginx
```

---

## 3. Setup Database

### 3.1 Buat Database & User

```bash
# Login ke MySQL
sudo mysql -u root -p

# Buat user khusus (GANTI PASSWORD!)
CREATE USER 'fireuser'@'localhost' IDENTIFIED BY 'your_strong_password_here';
GRANT ALL PRIVILEGES ON fire_monitoring.* TO 'fireuser'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

### 3.2 Import Schema

```bash
# Jalankan schema.sql
mysql -u fireuser -p fire_monitoring < scripts/schema.sql
```

### 3.3 Sesuaikan Data Device

```sql
-- Login ke MySQL
mysql -u fireuser -p fire_monitoring

-- Hapus sample data
DELETE FROM devices;

-- Insert device production Anda
INSERT INTO devices (id_device, nama_lokasi, latitude, longitude) VALUES
  (1, 'Lokasi 1', -0.1000000, 109.4000000),
  (2, 'Lokasi 2', 0.3500000, 109.5500000);
```

---

## 4. Deploy Backend Server

### 4.1 Upload Project ke Server

```bash
# Dari lokal, upload ke server
scp -r fire-monitoring/ user@your-server:/home/user/

# Atau clone dari Git
git clone <your-repo-url> /home/user/fire-monitoring
```

### 4.2 Setup Environment Variables

```bash
cd /home/user/fire-monitoring

# Copy template
cp .env.example .env

# Edit .env
nano .env
```

**Isi `.env` dengan konfigurasi production:**

```env
# Server
PORT=8888

# Database (GANTI SEMUA!)
DB_USER=fireuser
DB_PASS=your_strong_password_here
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=fire_monitoring

# IoT
DEVICE_SAMPLE_INTERVAL=15

# Autentikasi (WAJIB DIISI untuk production!)
IOT_API_KEY=your_very_strong_api_key_here
ML_API_TOKEN=your_very_strong_ml_token_here
```

**Generate API key yang kuat:**

```bash
# Linux
openssl rand -hex 32
# Atau
python3 -c "import secrets; print(secrets.token_hex(32))"
```

### 4.3 Build Binary

```bash
cd /home/user/fire-monitoring

# Download dependencies
go mod tidy

# Build binary
go build -o bin/server cmd/server/main.go

# Verifikasi
ls -la bin/server
```

### 4.4 Install Python Dependencies

```bash
cd /home/user/fire-monitoring

# Install dependencies
pip3 install -r ml/requirements.txt

# Verifikasi
pip3 list | grep -E "pandas|numpy|pymysql|sqlalchemy"
```

### 4.5 Test Run (Manual)

```bash
cd /home/user/fire-monitoring

# Jalankan server
./bin/server

# Test akses
curl http://localhost:8888/api/devices
# Seharusnya return JSON daftar device

# Stop dengan Ctrl+C
```

---

## 5. Setup Systemd Service (Auto-Restart)

Buat server berjalan otomatis dan restart jika crash.

### 5.1 Buat Service File

```bash
sudo nano /etc/systemd/system/fire-monitoring.service
```

**Isi file:**

```ini
[Unit]
Description=Fire Monitoring Server
After=network.target mysql.service
Requires=mysql.service

[Service]
Type=simple
User=root
WorkingDirectory=/home/user/fire-monitoring
ExecStart=/home/user/fire-monitoring/bin/server
Restart=always
RestartSec=5
Environment=HOME=/home/user

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=fire-monitoring

[Install]
WantedBy=multi-user.target
```

> **Catatan:** Ganti `/home/user/fire-monitoring` dengan path aktual Anda.

### 5.2 Enable & Start Service

```bash
# Reload systemd
sudo systemctl daemon-reload

# Enable service (start saat boot)
sudo systemctl enable fire-monitoring

# Start service
sudo systemctl start fire-monitoring

# Cek status
sudo systemctl status fire-monitoring
```

### 5.3 Perintah Manage Service

```bash
# Cek status
sudo systemctl status fire-monitoring

# Restart
sudo systemctl restart fire-monitoring

# Stop
sudo systemctl stop fire-monitoring

# Lihat logs
sudo journalctl -u fire-monitoring -f

# Lihat logs (100 baris terakhir)
sudo journalctl -u fire-monitoring -n 100
```

---

## 6. Setup Nginx Reverse Proxy (Rekomendasi)

### 6.1 Buat Config

```bash
sudo nano /etc/nginx/sites-available/fire-monitoring
```

**Isi config:**

```nginx
server {
    listen 80;
    server_name api.yourdomain.com;

    # Rate limiting
    limit_req_zone $binary_remote_addr zone=api:10m rate=10r/s;

    # API endpoints
    location /api/ {
        limit_req zone=api burst=20 nodelay;
        proxy_pass http://127.0.0.1:8888;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WebSocket
    location /ws {
        proxy_pass http://127.0.0.1:8888;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }

    # Static files
    location /static/ {
        proxy_pass http://127.0.0.1:8888;
        expires 7d;
        add_header Cache-Control "public, immutable";
    }

    # SPA fallback
    location / {
        proxy_pass http://127.0.0.1:8888;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### 6.2 Aktifkan Config

```bash
# Buat symlink
sudo ln -s /etc/nginx/sites-available/fire-monitoring /etc/nginx/sites-enabled/

# Hapus default config (opsional)
sudo rm /etc/nginx/sites-enabled/default

# Test config
sudo nginx -t

# Restart nginx
sudo systemctl restart nginx
```

### 6.3 Setup SSL dengan Certbot (HTTPS)

```bash
# Install certbot
sudo apt install -y certbot python3-certbot-nginx

# Dapatkan SSL certificate
sudo certbot --nginx -d api.yourdomain.com

# Auto-renewal sudah di-setup otomatis oleh certbot
# Test renewal
sudo certbot renew --dry-run
```

---

## 7. Konfigurasi ESP32 Firmware

### 7.1 Update WiFi & Server URL

Buka `deteksi_kebakaran_updated/deteksi_kebakaran_updated.ino`:

```cpp
// WiFi — ganti sesuai lokasi
const char* ssid     = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Server — ganti ke IP/domain production
const char* SERVER_URL = "https://api.yourdomain.com/api/iot/data";

// API Key — harus sama dengan IOT_API_KEY di .env server
const char* API_KEY = "your_very_strong_api_key_here";

// Device ID — sesuaikan dengan id_device di database
const int DEVICE_ID = 1;
```

### 7.2 Upload Firmware

1. Buka Arduino IDE
2. Install library: `OneWire`, `DallasTemperature`
3. Pilih board: `ESP32 Dev Module`
4. Pilih port COM yang sesuai
5. Upload firmware

### 7.3 Verifikasi Koneksi

Buka Serial Monitor (115200 baud) dan pastikan:

```
Connecting WiFi......
WiFi Connected: 192.168.x.x
POST → https://api.yourdomain.com/api/iot/data
HTTP Response  : 200
```

---

## 8. Security Checklist

Sebelum go-live, pastikan semua ini sudah dilakukan:

### Server

- [ ] `.env` **TIDAK** di-commit ke Git repository
- [ ] `IOT_API_KEY` diisi dengan string yang kuat (minimal 32 karakter)
- [ ] `ML_API_TOKEN` diisi dengan string yang kuat
- [ ] MySQL user **bukan** `root`
- [ ] MySQL password kuat dan berbeda dari user lain
- [ ] Firewall hanya buka port 80, 443, dan 22
- [ ] SSH disable password login, gunakan key-based auth
- [ ] CORS `AllowedOrigins` restrict ke domain Anda
- [ ] WebSocket `CheckOrigin` restrict ke domain Anda
- [ ] Nginx rate limiting aktif

### ESP32

- [ ] WiFi credentials sesuai lokasi production
- [ ] Server URL menggunakan HTTPS (bukan HTTP)
- [ ] `API_KEY` cocok dengan `IOT_API_KEY` di server
- [ ] `DEVICE_ID` sesuai dengan data di database

### Database

- [ ] Sample data dari `schema.sql` sudah dihapus/diganti
- [ ] User MySQL hanya punya akses ke `fire_monitoring` database
- [ ] MySQL tidak bisa diakses dari luar (bind-address = 127.0.0.1)

---

## 9. Monitoring & Maintenance

### 9.1 Cek Log Server

```bash
# Real-time log
sudo journalctl -u fire-monitoring -f

# Log hari ini
sudo journalctl -u fire-monitoring --since today

# Log error saja
sudo journalctl -u fire-monitoring -p err
```

### 9.2 Cek Kesehatan Service

```bash
# Status service
sudo systemctl status fire-monitoring

# Cek apakah port terbuka
ss -tlnp | grep 8888

# Test API
curl -s http://localhost:8888/api/devices | python3 -m json.tool
```

### 9.3 Backup Database

```bash
# Manual backup
mysqldump -u fireuser -p fire_monitoring > backup_$(date +%Y%m%d).sql

# Automate dengan cron (backup harian jam 2 malam)
crontab -e
# Tambah baris:
0 2 * * * mysqldump -u fireuser -p'your_password' fire_monitoring | gzip > /home/user/backups/fire_monitoring_$(date +\%Y\%m\%d).sql.gz
```

### 9.4 Update Aplikasi

```bash
cd /home/user/fire-monitoring

# Pull perubahan terbaru
git pull origin main

# Rebuild binary
go build -o bin/server cmd/server/main.go

# Restart service
sudo systemctl restart fire-monitoring
```

---

## 10. Troubleshooting

### Server tidak bisa start

```bash
# Cek log error
sudo journalctl -u fire-monitoring -n 50

# Penyebab umum:
# 1. .env tidak ditemukan — pastikan WorkingDirectory benar
# 2. MySQL tidak bisa diakses — cek DB_HOST, DB_PORT, DB_USER, DB_PASS
# 3. Port sudah terpakai — ganti PORT di .env
```

### WebSocket tidak connect

```bash
# Cek apakah nginx config benar
sudo nginx -t

# Cek apakah WebSocket header di-forward
curl -i -H "Upgrade: websocket" -H "Connection: Upgrade" http://localhost/ws
```

### Data sensor tidak masuk database

```bash
# Cek log server
sudo journalctl -u fire-monitoring | grep "iot"

# Penyebab umum:
# 1. IOT_API_KEY tidak cocok antara ESP32 dan server
# 2. Device ID tidak ada di tabel devices
# 3. MySQL connection error
```

### ML Prediction gagal

```bash
# Test manual
cd /home/user/fire-monitoring
python3 ml/predict.py

# Penyebab umum:
# 1. Python dependencies belum terinstall
# 2. .env tidak bisa dibaca oleh predict.py
# 3. Tidak ada data di tabel data_sensor
```

### Website tidak bisa diakses

```bash
# Cek nginx status
sudo systemctl status nginx

# Cek nginx error log
sudo tail -f /var/log/nginx/error.log

# Cek apakah Go server berjalan
curl http://localhost:8888/
```

---

## 11. Quick Reference

### Perintah Penting

```bash
# Service management
sudo systemctl start fire-monitoring
sudo systemctl stop fire-monitoring
sudo systemctl restart fire-monitoring
sudo systemctl status fire-monitoring

# Logs
sudo journalctl -u fire-monitoring -f

# Database
mysql -u fireuser -p fire_monitoring

# ML Prediction manual
cd /home/user/fire-monitoring && python3 ml/predict.py
```

### Endpoint yang Tersedia

| Method | Endpoint | Autentikasi |
|--------|----------|-------------|
| POST | `/api/iot/data` | Header `X-API-Key` |
| GET | `/api/iot/realtime` | — |
| GET | `/api/devices` | — |
| GET | `/api/devices/{id}` | — |
| GET | `/api/sensor` | — |
| GET | `/api/sensor/latest` | — |
| GET | `/api/prediction` | — |
| GET | `/api/prediction/upcoming` | — |
| POST | `/api/prediction/run` | Header `X-API-Token` |
| GET | `/ws` | — |
| GET | `/` | — (Dashboard) |

### Struktur File di Server

```
/home/user/fire-monitoring/
├── bin/server              ← Binary
├── .env                    ← Konfigurasi (JANGAN commit!)
├── frontend/
│   └── static/
│       ├── index.html
│       ├── js/
│       │   ├── api.js
│       │   └── app.js
│       └── images/
├── ml/
│   ├── predict.py
│   ├── config.py
│   └── requirements.txt
└── scripts/
    └── schema.sql          ← Untuk setup awal saja
```
