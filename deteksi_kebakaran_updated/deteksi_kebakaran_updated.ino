/*
 * deteksi_kebakaran.ino (updated for Go backend)
 *
 * Strategi komunikasi:
 *  - Setiap loop (~3 detik)  : kirim data ke POST /api/iot/data
 *    → Server meneruskan ke browser via WebSocket (real-time)
 *    → Server menyimpan ke DB hanya setiap SAMPLE_INTERVAL (15 menit)
 *
 * Dengan cara ini:
 *  - Browser mendapat update real-time
 *  - Database tidak dibanjiri data (hanya 1 baris per 15 menit)
 *  - ESP32 tetap sederhana: hanya HTTP POST biasa
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// WIFI
const char* ssid     = "ICON+ Rumah";
const char* password = "Ponti4n4k";

// SERVER GO, sesuaikan IP & port
const char* SERVER_URL = "http://192.168.1.15:8888/api/iot/data";

// API KEY — harus sama dengan IOT_API_KEY di .env server
// Kosongkan "" jika server tidak pakai auth
const char* API_KEY = "";

// KONFIGURASI PERANGKAT
const int   DEVICE_ID    = 1;         // harus sesuai dengan id_device di tabel devices
const float OFFSET_SUHU  = -3.0;
const unsigned long SEND_INTERVAL = 3000;  // ms — kirim ke server setiap 3 detik

// PIN SENSOR
const int PIN_MQ2   = 34;
const int PIN_DS18  = 4;
const int PIN_ANEMO = 14;
const int PIN_HUJAN = 27;

// DS18B20
OneWire oneWire(PIN_DS18);
DallasTemperature sensors(&oneWire);

// ANEMOMETER
volatile int pulseCount = 0;
volatile unsigned long lastInterrupt = 0;
unsigned long lastWindRead = 0;
float kecepatanAngin = 0;

// TIMER KIRIM
unsigned long lastSendTime = 0;

// Parameter ADC & MQ2
#define ADC_RESOLUTION         4095.0
#define VREF                   3.3
#define VOLTAGE_DIVIDER_FACTOR 1.5   // R1=10k, R2=20k
#define RL_VALUE  10.0    // kOhm
#define VC_VALUE   5.0    // Volt (tegangan kerja sensor)

#define READ_SAMPLE   10
#define READ_INTERVAL 50

#define CALIBRATION_MODE false
#define CO2_REF_PPM      506.0
float   R0_VALUE       = 542.517;

#define CO_CURVE_M  -0.685
#define CO_CURVE_B   0.721

bool sensorReady      = false;
bool calibrated       = false;
unsigned long heatStart = 0;

// INTERRUPT
void IRAM_ATTR countPulse() {
  unsigned long now = micros();
  if (now - lastInterrupt > 3000) {
    pulseCount++;
    lastInterrupt = now;
  }
}

// Fungsi Baca ADC MQ2
float readADCavg() {
  float total = 0;
  for (int i = 0; i < READ_SAMPLE; i++) {
    total += analogRead(PIN_MQ2);
    delay(READ_INTERVAL);
  }
  return total / READ_SAMPLE;
}

float readVoltageSensor() {
  float adcValue      = readADCavg();
  float voltageADC    = (adcValue / ADC_RESOLUTION) * VREF;
  float voltageSensor = voltageADC * VOLTAGE_DIVIDER_FACTOR;
  return voltageSensor;
}

float calculateRs(float voltageSensor) {
  if (voltageSensor <= 0.01) return 0;
  return ((VC_VALUE / voltageSensor) - 1.0) * RL_VALUE;
}

float getCO2PPM(float ratio) {
  if (ratio <= 0.001) return 5000;
  float ppm = pow(10.0, (log10(ratio) - CO_CURVE_B) / CO_CURVE_M);
  if (ppm < 300)  ppm = 300;
  if (ppm > 5000) ppm = 5000;
  return ppm;
}

void runCalibration() {
  Serial.println("\n--- KALIBRASI DIMULAI ---");
  Serial.println("Referensi CO2: " + String(CO2_REF_PPM, 1) + " ppm");
  Serial.println("Mengambil 100 sampel (±10 detik)...");

  float totalRs = 0;
  for (int i = 1; i <= 100; i++) {
    float v  = readVoltageSensor();
    float rs = calculateRs(v);
    totalRs += rs;

    if (i % 10 == 0) {
      Serial.println("  Sampel " + String(i) + "/100 | Rs = " + String(rs, 3) + " kOhm");
    }
    delay(100);
  }

  float avgRs = totalRs / 100.0;
  float targetRatio = pow(10.0, CO_CURVE_M * log10(CO2_REF_PPM) + CO_CURVE_B);
  float newR0       = avgRs / targetRatio;

  Serial.println("\n--- HASIL KALIBRASI ---");
  Serial.println("Rs rata-rata   : " + String(avgRs, 3) + " kOhm");
  Serial.println("Ratio target   : " + String(targetRatio, 4));
  Serial.println("R0 hasil kalib : " + String(newR0, 3) + " kOhm\n");
  Serial.println(">>> SALIN NILAI INI KE KODE:");
  Serial.println("    float R0_VALUE = " + String(newR0, 3) + ";");
  Serial.println();
  
  R0_VALUE   = newR0;
  calibrated = true;
}

// WIFI CONNECT
void connectWiFi() {
  WiFi.begin(ssid, password);
  Serial.print("Connecting WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi Connected: " + WiFi.localIP().toString());
}

// SETUP
void setup() {
  Serial.begin(115200);
  
  // Konfigurasi ADC MQ2
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_MQ2, ADC_11db);
  heatStart = millis();

  sensors.begin();
  pinMode(PIN_HUJAN, INPUT);
  pinMode(PIN_ANEMO, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_ANEMO), countPulse, RISING);
  connectWiFi();
}

// LOOP
void loop() {
  unsigned long elapsed = millis() - heatStart;
  unsigned long elapsedSec = elapsed / 1000;

  // Tampilkan countdown pemanasan tiap 30 detik
  static unsigned long lastCountdown = 0;
  if (!sensorReady && (millis() - lastCountdown > 30000)) {
    lastCountdown = millis();
    int remaining = max(0, (int)(300 - (int)elapsedSec));
    Serial.println("[Pemanasan] " + String(elapsedSec) + " detik berlalu | "
                   + String(remaining) + " detik lagi hingga stabil");
  }

  // Tandai sensor siap setelah 5 menit
  if (!sensorReady && elapsed >= 300000UL) {
    sensorReady = true;
    Serial.println();
    Serial.println(">>> Sensor sudah panas dan stabil!");
    if (!calibrated) {
      Serial.println(">>> Ketik 'c' + Enter untuk mulai kalibrasi.");
    }
    Serial.println();
  }

  // Cek input Serial (perintah kalibrasi)
  if (Serial.available()) {
    char cmd = Serial.read();
    while (Serial.available()) Serial.read(); // flush

    if (cmd == 'c' || cmd == 'C') {
      if (!sensorReady) {
        int remaining = max(0, (int)(300 - (int)elapsedSec));
        Serial.println("[!] Sensor belum stabil. Tunggu " + String(remaining) + " detik lagi.");
      } else {
        runCalibration();
      }
    } else if (cmd == 'f' || cmd == 'F') {
      Serial.println("[!] Kalibrasi paksa — sensor mungkin belum stabil.");
      runCalibration();
    }
  }

  // Hitung angin setiap 3 detik
  if (millis() - lastWindRead >= 3000) {
    detachInterrupt(digitalPinToInterrupt(PIN_ANEMO));
    float rps = pulseCount / 3.0;
    kecepatanAngin = rps * 1.2;   // kalibrasi ke m/s
    pulseCount = 0;
    lastWindRead = millis();
    attachInterrupt(digitalPinToInterrupt(PIN_ANEMO), countPulse, RISING);
  }

  // Baca Suhu 
  sensors.requestTemperatures();
  float suhu = sensors.getTempCByIndex(0);
  if (suhu == DEVICE_DISCONNECTED_C) {
    Serial.println("Sensor suhu error");
    delay(2000);
    return;
  }
  suhu += OFFSET_SUHU;

  // Baca Asap (MQ2 Estimasi CO2 ppm)
  float vsensor = readVoltageSensor();
  float rs      = calculateRs(vsensor);
  float ratio   = (R0_VALUE > 0) ? rs / R0_VALUE : 0;
  int asap      = (int)getCO2PPM(ratio);

  // Baca Hujan
  String statusHujan = (digitalRead(PIN_HUJAN) == LOW) ? "HUJAN" : "TIDAK_HUJAN";

  // Logika Status Kebakaran
  // Catatan: Ambang batas asap telah disesuaikan untuk nilai CO2 ppm.
  // Udara segar biasanya ~400 ppm. Jika ada asap tebal, bisa naik drastis.
  String status = "AMAN";
  if      (suhu >= 55 && asap >= 2000) status = "KEBAKARAN";
  else if (suhu >= 45 || asap >= 1000) status = "WASPADA";
  else if (suhu >= 35 || asap >= 700) status = "SIAGA";

  if (status == "KEBAKARAN" && kecepatanAngin > 10) status = "KEBAKARAN_BESAR";
  if (statusHujan == "HUJAN" && status != "KEBAKARAN_BESAR") status = "AMAN";

  // Serial Monitor
  Serial.println("\n--- Sensor Reading ---");
  Serial.printf("Suhu           : %.2f °C\n", suhu);
  Serial.printf("Asap           : %d\n", asap);
  Serial.printf("Status Hujan   : %s\n", statusHujan.c_str());
  Serial.printf("Kecepatan Angin: %.2f m/s\n", kecepatanAngin);
  Serial.printf("Status         : %s\n", status.c_str());

  // Kirim ke Server setiap SEND_INTERVAL
  unsigned long now = millis();
  if (now - lastSendTime >= SEND_INTERVAL) {
    lastSendTime = now;

    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("WiFi disconnected — reconnecting...");
      connectWiFi();
      return;
    }

    HTTPClient http;
    http.begin(SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    if (strlen(API_KEY) > 0) {
      http.addHeader("X-API-Key", API_KEY);
    }
    http.setTimeout(5000);

    // Build JSON payload
    String json = "{";
    json += "\"id_device\":"        + String(DEVICE_ID)           + ",";
    json += "\"suhu\":"             + String(suhu, 2)             + ",";
    json += "\"asap\":"             + String(asap)                + ",";
    json += "\"status_hujan\":\""   + statusHujan                 + "\",";
    json += "\"kecepatan_angin\":" + String(kecepatanAngin, 2)   + ",";
    json += "\"status\":\""         + status                      + "\"";
    json += "}";

    Serial.println("POST → " + String(SERVER_URL));
    int code = http.POST(json);
    Serial.printf("HTTP Response  : %d\n", code);

    if (code <= 0) {
      Serial.printf("HTTP error: %s\n", http.errorToString(code).c_str()); 
    }

    http.end();
  }

  delay(100);   // small yield to keep interrupt handler responsive
}
