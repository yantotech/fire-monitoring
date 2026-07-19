#!/usr/bin/env python3
"""
Fire Monitoring — GSTAR(1;1) Prediction Pipeline
=================================================
Membaca data historis dari MySQL, menjalankan GSTAR per-device,
memprediksi suhu, asap, kecepatan_angin, status_hujan untuk besok & lusa,
lalu menentukan status kebakaran dan menyimpan ke tabel data_prediksi.

Cara jalankan:
    python ml/predict.py
"""

import sys
import json
import logging
from datetime import datetime, timedelta
from math import exp, log, sqrt, pi

import numpy as np
import pandas as pd
from sqlalchemy import create_engine, text

from config import DB_URI, MIN_HISTORY_DAYS, FORECAST_STEPS

logging.basicConfig(level=logging.INFO, format="[predict] %(message)s")
logger = logging.getLogger(__name__)

engine = create_engine(DB_URI, pool_pre_ping=True)


# =============================================================================
# 1. FUNGSI UTILITAS
# =============================================================================

def safe_log(x):
    """Log-transformasi: log(x + 1), aman untuk nilai 0."""
    return np.log(np.asarray(x, dtype=float) + 1)


def safe_exp(y):
    """Inverse log-transformasi: exp(y) - 1."""
    return np.exp(np.asarray(y, dtype=float)) - 1


def moving_average(series, window=3):
    """Rata-rata bergerak sederhana."""
    s = pd.Series(series)
    return s.rolling(window=window, min_periods=1).mean().values


# =============================================================================
# 2. GSTAR(1;1) — GENERALIZED SPACE TIME AUTOREGRESSIVE
# =============================================================================

class GSTAR11:
    """
    Model GSTAR Orde (1;1) per-device.
    
    Formula:
        Y(t) = Phi10 * Y(t-1) + Phi11 * W * Y(t-1) + e(t)
    
    Untuk per-device (1 lokasi), W = identity matrix (1x1),
    sehingga model efektifnya:
        Y(t) = beta * Y(t-1) + e(t)
    
    Parameter diestimasi via OLS: beta = (X'X)^-1 * X'Z
    """

    def __init__(self):
        self.beta = None
        self.residual_std = None
        self.fitted = None

    def fit(self, y: np.ndarray):
        """
        Fit model GSTAR(1;1) pada data 1D (sudah log-transformed).
        
        Args:
            y: array data time series (log-transformed)
        Returns:
            self
        """
        T = len(y)
        if T < 3:
            raise ValueError("Minimal 3 data points untuk GSTAR")

        # Y(t-1) sebagai predictor
        Y_lag1 = y[:-1].reshape(-1, 1)
        # Y(t) sebagai target
        Z = y[1:].reshape(-1, 1)

        # OLS: beta = (X'X)^-1 * X'Z
        X = Y_lag1
        XtX = X.T @ X
        XtZ = X.T @ Z

        try:
            self.beta = np.linalg.solve(XtX, XtZ).item()
        except np.linalg.LinAlgError:
            self.beta = (Z.T @ X).item() / (X.T @ X).item()

        # Fitted values dan residual
        self.fitted = self.beta * Y_lag1.flatten()
        residuals = Z.flatten() - self.fitted
        self.residual_std = np.std(residuals, ddof=1) if len(residuals) > 1 else 0.01

        return self

    def predict(self, last_value: float, steps: int = 2) -> np.ndarray:
        """
        Prediksi h langkah ke depan (iteratif).
        
        Args:
            last_value: nilai terakhir (log-transformed)
            steps: jumlah langkah prediksi
        Returns:
            array prediksi (log-transformed)
        """
        predictions = []
        current = last_value
        for _ in range(steps):
            next_val = self.beta * current
            predictions.append(next_val)
            current = next_val
        return np.array(predictions)


# =============================================================================
# 3. BACA DATA HISTORIS DARI DATABASE
# =============================================================================

def fetch_daily_data(device_id: int, days: int = 60) -> pd.DataFrame:
    """
    Ambil data sensor harian dari database.
    Handle hari kosong (gap):
      - Gap 1-2 hari  → carry forward (pakai data terakhir)
      - Gap >2 hari   → interpolasi linier (rata-rata 2 titik terdekat)
    """
    query = text("""
        SELECT 
            DATE(reading_time) AS date,
            ROUND(AVG(suhu), 2) AS suhu_avg,
            ROUND(AVG(asap)) AS asap_avg,
            CASE 
                WHEN SUM(CASE WHEN status_hujan = 'HUJAN' THEN 1 ELSE 0 END) > 0 
                THEN 'HUJAN' 
                ELSE 'TIDAK_HUJAN' 
            END AS status_hujan_mode,
            ROUND(AVG(kecepatan_angin), 4) AS kecepatan_angin_avg
        FROM data_sensor
        WHERE id_device = :device_id
          AND reading_time >= DATE_SUB(CURDATE(), INTERVAL :days DAY)
        GROUP BY DATE(reading_time)
        ORDER BY date ASC
    """)

    with engine.connect() as conn:
        df = pd.read_sql(query, conn, params={"device_id": device_id, "days": days})

    if df.empty or len(df) < 2:
        return df

    df["date"] = pd.to_datetime(df["date"])
    df = df.set_index("date")

    # Buat range tanggal lengkap (termasuk hari kosong)
    full_idx = pd.date_range(start=df.index.min(), end=df.index.max(), freq="D")
    df = df.reindex(full_idx)
    df.index.name = "date"

    numeric_cols = ["suhu_avg", "asap_avg", "kecepatan_angin_avg"]
    for col in numeric_cols:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Identifikasi ukuran gap di setiap kolom
    for col in numeric_cols:
        is_nan = df[col].isna()
        if not is_nan.any():
            continue

        # Cari run-length setiap blok NaN
        groups = (~is_nan).cumsum()
        for grp_id, grp in df.loc[is_nan].groupby(groups):
            gap_len = len(grp)
            if gap_len <= 2:
                # Gap pendek → carry forward
                last_valid = df[col].loc[:grp.index[0]].last_valid_index()
                if last_valid is not None:
                    df.loc[grp.index, col] = df.loc[last_valid, col]
            # Gap panjang (>2) dibiarkan dulu, diisi oleh interpolasi di bawah

    # Interpolasi untuk gap panjang yang masih tersisa
    df[numeric_cols] = df[numeric_cols].interpolate(
        method="linear", limit_direction="both"
    )

    # Status hujan: carry forward, lalu backward fill jika masih kosong
    df["status_hujan_mode"] = df["status_hujan_mode"].ffill().bfill()

    df = df.reset_index()
    return df


def get_all_devices() -> list:
    """Ambil daftar semua device dari database."""
    query = text("SELECT id_device, nama_lokasi FROM devices ORDER BY id_device")
    with engine.connect() as conn:
        result = conn.execute(query)
        return [{"id": row[0], "nama": row[1]} for row in result]


# =============================================================================
# 4. PREDIKSI PER DEVICE
# =============================================================================

def predict_device(device_id: int, device_name: str) -> list:
    """
    Jalankan GSTAR(1;1) untuk satu device, prediksi besok & lusa.
    
    Returns:
        list of dict, setiap dict berisi prediksi untuk satu hari
    """
    df = fetch_daily_data(device_id, days=60)

    if len(df) < MIN_HISTORY_DAYS:
        logger.warning(
            f"  Device {device_name} (id={device_id}): "
            f"hanya {len(df)} hari data (minimal {MIN_HISTORY_DAYS}). "
            f"Menggunakan moving average fallback."
        )
        return fallback_predict(df, device_id, device_name)

    logger.info(
        f"  Device {device_name} (id={device_id}): "
        f"{len(df)} hari data → GSTAR(1;1)"
    )

    results = []
    today = datetime.now().date()

    # --- SUHU ---
    suhu_values = df["suhu_avg"].values.astype(float)
    gstar_suhu = GSTAR11().fit(safe_log(suhu_values))
    suhu_preds_log = gstar_suhu.predict(safe_log(suhu_values[-1]), FORECAST_STEPS)
    suhu_preds = [safe_exp(v) for v in suhu_preds_log]
    suhu_preds = [max(v, 0) for v in suhu_preds]  # tidak negatif

    # --- ASAP ---
    asap_values = df["asap_avg"].values.astype(float)
    gstar_asap = GSTAR11().fit(safe_log(asap_values))
    asap_preds_log = gstar_asap.predict(safe_log(asap_values[-1]), FORECAST_STEPS)
    asap_preds = [safe_exp(v) for v in asap_preds_log]
    asap_preds = [max(v, 0) for v in asap_preds]

    # --- KECEPATAN ANGIN ---
    angin_values = df["kecepatan_angin_avg"].values.astype(float)
    gstar_angin = GSTAR11().fit(safe_log(angin_values + 1))
    angin_preds_log = gstar_angin.predict(safe_log(angin_values[-1] + 1), FORECAST_STEPS)
    angin_preds = [safe_exp(v) - 1 for v in angin_preds_log]
    angin_preds = [max(v, 0) for v in angin_preds]

    # --- STATUS HUJAN (probabilitas → klasifikasi) ---
    hujan_binary = (df["status_hujan_mode"] == "HUJAN").astype(float).values
    gstar_hujan = GSTAR11().fit(hujan_binary)
    hujan_preds_raw = gstar_hujan.predict(hujan_binary[-1], FORECAST_STEPS)
    hujan_preds = ["HUJAN" if p > 0.5 else "TIDAK_HUJAN" for p in hujan_preds_raw]

    # --- GABUNGKAN & TENTUKAN STATUS KEBAKARAN ---
    for i in range(FORECAST_STEPS):
        pred_date = today + timedelta(days=i + 1)
        suhu = round(suhu_preds[i], 2)
        asap = int(round(asap_preds[i]))
        angin = round(angin_preds[i], 4)
        hujan = hujan_preds[i]

        status = determine_fire_status(suhu, asap, angin, hujan)

        results.append({
            "id_device": device_id,
            "prediction_date": pred_date.isoformat(),
            "suhu_prediction": suhu,
            "suhu_model": "GSTAR(1;1)",
            "asap_prediction": asap,
            "asap_model": "GSTAR(1;1)",
            "status_hujan_prediction": hujan,
            "hujan_model": "GSTAR(1;1)",
            "kecepatan_angin_prediction": angin,
            "angin_model": "GSTAR(1;1)",
            "status_prediction": status,
        })

    return results


# =============================================================================
# 5. FALLBACK: MOVING AVERAGE (jika data < 14 hari)
# =============================================================================

def fallback_predict(df: pd.DataFrame, device_id: int, device_name: str) -> list:
    """
    Prediksi fallback menggunakan rata-rata bergerak.
    Window menyesuaikan jumlah data yang tersedia:
      - 1 hari  → pakai nilai terakhir (tidak ada rata-rata)
      - 2-6 hari → MA sesuai jumlah hari
      - 7+ hari → MA7
    """
    results = []
    today = datetime.now().date()

    if df.empty:
        logger.warning(f"  {device_name}: Tidak ada data sama sekali, prediksi kosong")
        return results

    n = len(df)
    window = min(n, 7)

    suhu_ma = moving_average(df["suhu_avg"].values, window)
    asap_ma = moving_average(df["asap_avg"].values, window)
    angin_ma = moving_average(df["kecepatan_angin_avg"].values, window)

    hujan_recent = df["status_hujan_mode"].tail(min(n, 7)).values
    hujan_prob = np.mean(hujan_recent == "HUJAN") if len(hujan_recent) > 0 else 0

    model_label = f"MovingAvg({window})"

    if n < 3:
        logger.warning(
            f"  {device_name}: Hanya {n} hari data — "
            "prediksi sangat kasar, segera tambah data"
        )

    for i in range(FORECAST_STEPS):
        pred_date = today + timedelta(days=i + 1)
        suhu = round(float(suhu_ma[-1]), 2)
        asap = int(round(float(asap_ma[-1])))
        angin = round(float(angin_ma[-1]), 4)
        hujan = "HUJAN" if hujan_prob > 0.5 else "TIDAK_HUJAN"

        status = determine_fire_status(suhu, asap, angin, hujan)

        results.append({
            "id_device": device_id,
            "prediction_date": pred_date.isoformat(),
            "suhu_prediction": suhu,
            "suhu_model": model_label,
            "asap_prediction": asap,
            "asap_model": model_label,
            "status_hujan_prediction": hujan,
            "hujan_model": model_label,
            "kecepatan_angin_prediction": angin,
            "angin_model": model_label,
            "status_prediction": status,
        })

    return results


# =============================================================================
# 6. LOGIKA STATUS KEBAKARAN (sesuai deteksi_kebakaran_updated.ino)
# =============================================================================

def determine_fire_status(suhu: float, asap: int, angin: float, hujan: str) -> str:
    """
    Menentukan status kebakaran berdasarkan logika firmware ESP32.
    
    Logika dari deteksi_kebakaran_updated.ino:
        1. AMAN (default)
        2. SIAGA   — suhu >= 35  ATAU asap >= 700
        3. WASPADA — suhu >= 45  ATAU asap >= 1000
        4. KEBAKARAN — suhu >= 55  DAN asap >= 2000
        5. KEBAKARAN_BESAR — KEBAKARAN + angin > 10
        6. Override: jika HUJAN dan bukan KEBAKARAN_BESAR → AMAN
    """
    status = "AMAN"

    if suhu >= 55 and asap >= 2000:
        status = "KEBAKARAN"
    elif suhu >= 45 or asap >= 1000:
        status = "WASPADA"
    elif suhu >= 35 or asap >= 700:
        status = "SIAGA"

    if status == "KEBAKARAN" and angin > 10:
        status = "KEBAKARAN_BESAR"

    if hujan == "HUJAN" and status != "KEBAKARAN_BESAR":
        status = "AMAN"

    return status


# =============================================================================
# 7. SIMPAN HASIL PREDIKSI KE DATABASE
# =============================================================================

def save_predictions(predictions: list):
    """Simpan hasil prediksi ke tabel data_prediksi."""
    if not predictions:
        return

    delete_query = text("""
        DELETE FROM data_prediksi 
        WHERE id_device = :id_device 
          AND prediction_date = :prediction_date
    """)

    insert_query = text("""
        INSERT INTO data_prediksi (
            id_device, prediction_date,
            suhu_prediction, suhu_model,
            asap_prediction, asap_model,
            status_hujan_prediction, hujan_model,
            kecepatan_angin_prediction, angin_model,
            status_prediction
        ) VALUES (
            :id_device, :prediction_date,
            :suhu_prediction, :suhu_model,
            :asap_prediction, :asap_model,
            :status_hujan_prediction, :hujan_model,
            :kecepatan_angin_prediction, :angin_model,
            :status_prediction
        )
    """)

    with engine.begin() as conn:
        for p in predictions:
            conn.execute(delete_query, {
                "id_device": p["id_device"],
                "prediction_date": p["prediction_date"],
            })
            conn.execute(insert_query, p)

    logger.info(f"  ✓ {len(predictions)} prediksi disimpan ke database")


# =============================================================================
# 8. MAIN — JALANKAN PIPELINE
# =============================================================================

def run():
    """Jalankan seluruh pipeline prediksi untuk semua device."""
    logger.info("=" * 60)
    logger.info("FIRE MONITORING — GSTAR(1;1) PREDICTION PIPELINE")
    logger.info("=" * 60)
    logger.info(f"Waktu: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")

    devices = get_all_devices()
    if not devices:
        logger.error("Tidak ada device ditemukan di database!")
        sys.exit(1)

    logger.info(f"Device ditemukan: {len(devices)}")

    all_predictions = []

    for dev in devices:
        logger.info(f"\n[{dev['nama']}]")
        preds = predict_device(dev["id"], dev["nama"])
        all_predictions.extend(preds)

        for p in preds:
            logger.info(
                f"  {p['prediction_date']}: "
                f"Suhu={p['suhu_prediction']}°C, "
                f"Asap={p['asap_prediction']}PPM, "
                f"Angin={p['kecepatan_angin_prediction']}m/s, "
                f"Hujan={p['status_hujan_prediction']}, "
                f"Status={p['status_prediction']}"
            )

    save_predictions(all_predictions)

    logger.info(f"\nSelesai! Total {len(all_predictions)} prediksi untuk {len(devices)} device.")
    return all_predictions


if __name__ == "__main__":
    run()
