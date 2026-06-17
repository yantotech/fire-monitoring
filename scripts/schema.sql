-- Fire Monitoring System Database Schema
-- Usage: mysql -u root -p < scripts/schema.sql

CREATE DATABASE IF NOT EXISTS fire_monitoring
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE fire_monitoring;

-- Table: devices
CREATE TABLE IF NOT EXISTS devices (
  id_device    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama_lokasi  VARCHAR(100) NOT NULL,
  latitude     DECIMAL(10,7) NOT NULL,
  longitude    DECIMAL(10,7) NOT NULL,
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Table: data_sensor
CREATE TABLE IF NOT EXISTS data_sensor (
  id_data_sensor   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  id_device       INT UNSIGNED NOT NULL,
  reading_time     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  suhu             DECIMAL(6,2) NOT NULL,
  asap             SMALLINT UNSIGNED NOT NULL,
  status_hujan     ENUM('HUJAN','TIDAK_HUJAN') NOT NULL DEFAULT 'TIDAK_HUJAN',
  kecepatan_angin  DECIMAL(6,2) NOT NULL DEFAULT 0,
  status           VARCHAR(30) NOT NULL DEFAULT 'AMAN',
  INDEX idx_device_time (id_device, reading_time),
  FOREIGN KEY (id_device) REFERENCES devices(id_device) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Table: data_prediksi
CREATE TABLE IF NOT EXISTS data_prediksi (
  id_data_prediksi            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  id_device                   INT UNSIGNED NOT NULL,
  prediction_date             DATE NOT NULL,
  suhu_prediction             DECIMAL(6,2),
  suhu_model                  VARCHAR(50),
  asap_prediction             SMALLINT UNSIGNED,
  asap_model                  VARCHAR(50),
  status_hujan_prediction     ENUM('HUJAN','TIDAK_HUJAN'),
  hujan_model                 VARCHAR(50),
  kecepatan_angin_prediction  DECIMAL(6,2),
  angin_model                 VARCHAR(50),
  status_prediction           VARCHAR(30),
  created_at                  DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_device_date (id_device, prediction_date),
  FOREIGN KEY (id_device) REFERENCES devices(id_device) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Sample Data (Hapus atau sesuaikan untuk production)

INSERT IGNORE INTO devices (id_device, nama_lokasi, latitude, longitude) VALUES
  (1, 'Kuburaya',   -0.1000000, 109.4000000),
  (2, 'Landak',      0.3500000, 109.5500000),
  (3, 'Sanggau',     0.1300000, 110.6000000),
  (4, 'Singkawang',  0.9000000, 108.9800000);
