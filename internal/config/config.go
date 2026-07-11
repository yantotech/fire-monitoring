package config

import (
	"log"
	"os"
	"strconv"
	"time"

	"github.com/joho/godotenv"
)

type AppConfig struct {
	DBDSN                string
	Port                 string
	DeviceSampleInterval time.Duration
}

var C AppConfig

func Load() {
	err := godotenv.Load()
	if err != nil {
		log.Println("[config] Warning: .env file tidak ditemukan, menggunakan environment sistem atau default")
	}
	// Defaults jika tidak ada environment variables
	dbUser := getEnv("DB_USER", "root")
	dbPass := getEnv("DB_PASS", "")
	dbHost := getEnv("DB_HOST", "127.0.0.1")
	dbPort := getEnv("DB_PORT", "3306")
	dbName := getEnv("DB_NAME", "fire_monitoring")

	sampleMinutes := 15
	if v := os.Getenv("DEVICE_SAMPLE_INTERVAL"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			sampleMinutes = parsed
		}
	}

	C = AppConfig{
		DBDSN:                dbUser + ":" + dbPass + "@tcp(" + dbHost + ":" + dbPort + ")/" + dbName + "?parseTime=true&allowNativePasswords=true&allowCleartextPasswords=true",
		Port:                 getEnv("PORT", "8888"),
		DeviceSampleInterval: time.Duration(sampleMinutes) * time.Minute,
	}
	log.Println("[config] Configuration loaded.")
}

func getEnv(key, fallback string) string {
	if value, exists := os.LookupEnv(key); exists {
		return value
	}
	return fallback
}
