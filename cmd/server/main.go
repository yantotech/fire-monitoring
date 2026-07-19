package main

import (
	"log"
	"net/http"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"fire-monitoring/internal/config"
	"fire-monitoring/internal/database"
	"fire-monitoring/internal/handlers"
	"fire-monitoring/internal/repository"
	"fire-monitoring/internal/services"
	ws "fire-monitoring/internal/websocket"
)

func runPrediction() {
	pythonCmd := "python3"
	if runtime.GOOS == "windows" {
		pythonCmd = "python"
	}
	cmd := exec.Command(pythonCmd, "predict.py")
	cmd.Dir = filepath.Join(".", "ml")
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[ml] auto-predict error: %v\n%s", err, output)
	} else {
		log.Printf("[ml] auto-predict success:\n%s", output)
	}
}

func scheduleDailyPrediction() {
	for {
		now := time.Now()
		next := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 5, 0, 0, now.Location())
		timer := time.NewTimer(next.Sub(now))
		<-timer.C
		log.Println("[ml] Running daily prediction...")
		runPrediction()
	}
}

func main() {
	// Config & DB
	config.Load()
	database.Connect()

	// Repositories
	deviceRepo := repository.NewDeviceRepository(database.DB)
	sensorRepo := repository.NewSensorRepository(database.DB)
	predRepo := repository.NewPredictionRepository(database.DB)

	// WebSocket Hub
	hub := ws.NewHub()
	go hub.Run()

	// Services
	iotSvc := services.NewIoTService(deviceRepo, sensorRepo, hub, config.C.DeviceSampleInterval)

	// Handlers
	iotH := handlers.NewIoTHandler(iotSvc)
	deviceH := handlers.NewDeviceHandler(deviceRepo)
	sensorH := handlers.NewSensorHandler(sensorRepo)
	predH := handlers.NewPredictionHandler(predRepo)
	wsH := handlers.NewWSHandler(hub)
	mlH := handlers.NewMLHandler()

	// Router
	r := chi.NewRouter()

	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.RequestID)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-API-Key"},
		AllowCredentials: false,
	}))

	// WebSocket
	r.Get("/ws", wsH.ServeWS)

	// IoT device endpoints
	r.Post("/api/iot/data", iotH.Ingest)
	r.Get("/api/iot/realtime", iotH.RealtimeSnapshot)

	// REST API
	r.Get("/api/devices", deviceH.GetAll)
	r.Get("/api/devices/{id}", deviceH.GetByID)
	r.Post("/api/devices", deviceH.Create)
	r.Put("/api/devices/{id}", deviceH.Update)
	r.Delete("/api/devices/{id}", deviceH.Delete)

	r.Get("/api/sensor", sensorH.GetData)
	r.Get("/api/sensor/latest", sensorH.GetLatest)

	r.Get("/api/prediction", predH.GetData)
	r.Get("/api/prediction/upcoming", predH.GetUpcoming)
	r.Post("/api/prediction/run", mlH.RunPrediction)

	// Static frontend — serve everything in frontend/static
	staticFS := http.FileServer(http.Dir("./frontend/static"))
	r.Handle("/static/*", http.StripPrefix("/static", staticFS))

	// SPA fallback — serve index.html for all other routes
	r.Get("/*", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, "./frontend/static/index.html")
	})

	// Run prediction once at startup (non-blocking)
	go func() {
		log.Println("[ml] Running startup prediction...")
		runPrediction()
	}()

	// Start daily prediction scheduler
	go scheduleDailyPrediction()

	addr := ":" + config.C.Port
	log.Printf("[server] listening on http://localhost%s", addr)
	if err := http.ListenAndServe(addr, r); err != nil {
		log.Fatalf("[server] fatal: %v", err)
	}
}
