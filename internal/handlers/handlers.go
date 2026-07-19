package handlers

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"fire-monitoring/internal/models"
	"fire-monitoring/internal/repository"
	"fire-monitoring/internal/services"
	ws "fire-monitoring/internal/websocket"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
)

// Helper: JSON response
func jsonResponse(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if data != nil {
		json.NewEncoder(w).Encode(data)
	}
}

// IOT HANDLER
type IoTHandler struct {
	svc    *services.IoTService
	apiKey string
}

func NewIoTHandler(svc *services.IoTService) *IoTHandler {
	return &IoTHandler{svc: svc, apiKey: os.Getenv("IOT_API_KEY")}
}

func (h *IoTHandler) Ingest(w http.ResponseWriter, r *http.Request) {
	if h.apiKey != "" {
		provided := r.Header.Get("X-API-Key")
		if provided != h.apiKey {
			jsonResponse(w, http.StatusUnauthorized, map[string]string{
				"message": "Unauthorized — API key tidak valid",
			})
			return
		}
	}

	var payload models.IoTPayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	h.svc.Handle(payload)
	w.WriteHeader(http.StatusOK)
}

func (h *IoTHandler) RealtimeSnapshot(w http.ResponseWriter, r *http.Request) {
	states := h.svc.GetAllStates()
	jsonResponse(w, http.StatusOK, states)
}

// DEVICE HANDLER
type DeviceHandler struct {
	repo   *repository.DeviceRepository
	apiKey string
}

func NewDeviceHandler(repo *repository.DeviceRepository) *DeviceHandler {
	return &DeviceHandler{repo: repo, apiKey: os.Getenv("IOT_API_KEY")}
}

func (h *DeviceHandler) GetAll(w http.ResponseWriter, r *http.Request) {
	devices, err := h.repo.GetAll()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	jsonResponse(w, http.StatusOK, devices)
}

func (h *DeviceHandler) GetByID(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(chi.URLParam(r, "id"))
	device, err := h.repo.GetByID(id)
	if err != nil {
		http.Error(w, "Not Found", http.StatusNotFound)
		return
	}
	jsonResponse(w, http.StatusOK, device)
}

func (h *DeviceHandler) Create(w http.ResponseWriter, r *http.Request) {
	if h.apiKey != "" {
		provided := r.Header.Get("X-API-Key")
		if provided != h.apiKey {
			jsonResponse(w, http.StatusUnauthorized, map[string]string{
				"message": "Unauthorized — API key tidak valid",
			})
			return
		}
	}

	var req models.CreateDeviceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{
			"message": "Bad Request — body tidak valid",
		})
		return
	}

	if req.NamaLokasi == "" {
		jsonResponse(w, http.StatusBadRequest, map[string]string{
			"message": "Bad Request — nama_lokasi wajib diisi",
		})
		return
	}

	device := models.Device{
		NamaLokasi: req.NamaLokasi,
		Latitude:   req.Latitude,
		Longitude:  req.Longitude,
	}

	created, err := h.repo.Create(device)
	if err != nil {
		jsonResponse(w, http.StatusInternalServerError, map[string]string{
			"message": "Gagal menyimpan device: " + err.Error(),
		})
		return
	}

	jsonResponse(w, http.StatusCreated, created)
}

func (h *DeviceHandler) Update(w http.ResponseWriter, r *http.Request) {
	if h.apiKey != "" {
		provided := r.Header.Get("X-API-Key")
		if provided != h.apiKey {
			jsonResponse(w, http.StatusUnauthorized, map[string]string{
				"message": "Unauthorized — API key tidak valid",
			})
			return
		}
	}

	id, _ := strconv.Atoi(chi.URLParam(r, "id"))

	var req models.UpdateDeviceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{
			"message": "Bad Request — body tidak valid",
		})
		return
	}

	if req.NamaLokasi == "" {
		jsonResponse(w, http.StatusBadRequest, map[string]string{
			"message": "Bad Request — nama_lokasi wajib diisi",
		})
		return
	}

	device := models.Device{
		NamaLokasi: req.NamaLokasi,
		Latitude:   req.Latitude,
		Longitude:  req.Longitude,
	}

	updated, err := h.repo.Update(id, device)
	if err != nil {
		jsonResponse(w, http.StatusNotFound, map[string]string{
			"message": "Device tidak ditemukan",
		})
		return
	}

	jsonResponse(w, http.StatusOK, updated)
}

func (h *DeviceHandler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.apiKey != "" {
		provided := r.Header.Get("X-API-Key")
		if provided != h.apiKey {
			jsonResponse(w, http.StatusUnauthorized, map[string]string{
				"message": "Unauthorized — API key tidak valid",
			})
			return
		}
	}

	id, _ := strconv.Atoi(chi.URLParam(r, "id"))

	if err := h.repo.Delete(id); err != nil {
		jsonResponse(w, http.StatusNotFound, map[string]string{
			"message": "Device tidak ditemukan",
		})
		return
	}

	jsonResponse(w, http.StatusOK, map[string]string{
		"message": "Device berhasil dihapus",
	})
}

// SENSOR HANDLER
type SensorHandler struct{ repo *repository.SensorRepository }

func NewSensorHandler(repo *repository.SensorRepository) *SensorHandler {
	return &SensorHandler{repo: repo}
}

func (h *SensorHandler) GetLatest(w http.ResponseWriter, r *http.Request) {
	deviceID, _ := strconv.Atoi(r.URL.Query().Get("device_id"))
	data, err := h.repo.GetLatest(deviceID)
	if err != nil {
		http.Error(w, "No data", http.StatusNotFound)
		return
	}
	jsonResponse(w, http.StatusOK, data)
}

func (h *SensorHandler) GetData(w http.ResponseWriter, r *http.Request) {
	deviceID, _ := strconv.Atoi(r.URL.Query().Get("device_id"))
	start := r.URL.Query().Get("start")
	end := r.URL.Query().Get("end")
	groupBy := r.URL.Query().Get("group_by")

	if start == "" || end == "" {
		now := time.Now()
		switch groupBy {
		case "tahun":
			start = time.Date(now.Year(), 1, 1, 0, 0, 0, 0, now.Location()).Format("2006-01-02")
			end = now.Format("2006-01-02")
		case "bulan":
			start = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location()).Format("2006-01-02")
			end = now.Format("2006-01-02")
		case "minggu":
			start = now.AddDate(0, 0, -7).Format("2006-01-02")
			end = now.Format("2006-01-02")
		default: // hari
			start = now.AddDate(0, 0, -1).Format("2006-01-02")
			end = now.Format("2006-01-02")
		}
	}

	var (
		data []models.SensorData
		err  error
	)
	if groupBy != "" {
		data, err = h.repo.GetGrouped(deviceID, groupBy, start, end)
	} else {
		data, err = h.repo.GetData(deviceID, start, end)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	jsonResponse(w, http.StatusOK, data)
}

// PREDICTION HANDLER
type PredictionHandler struct {
	repo *repository.PredictionRepository
}

func NewPredictionHandler(repo *repository.PredictionRepository) *PredictionHandler {
	return &PredictionHandler{repo: repo}
}

func (h *PredictionHandler) GetUpcoming(w http.ResponseWriter, r *http.Request) {
	deviceID, _ := strconv.Atoi(r.URL.Query().Get("device_id"))
	data, err := h.repo.GetUpcoming(deviceID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	jsonResponse(w, http.StatusOK, data)
}

func (h *PredictionHandler) GetData(w http.ResponseWriter, r *http.Request) {
	deviceID, _ := strconv.Atoi(r.URL.Query().Get("device_id"))
	start := r.URL.Query().Get("start")
	end := r.URL.Query().Get("end")

	data, err := h.repo.GetData(deviceID, start, end)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	jsonResponse(w, http.StatusOK, data)
}

// ML PREDICTION HANDLER
type MLHandler struct {
	mu      sync.Mutex
	running bool
	token   string
}

func NewMLHandler() *MLHandler {
	token := os.Getenv("ML_API_TOKEN")
	return &MLHandler{token: token}
}

func (h *MLHandler) RunPrediction(w http.ResponseWriter, r *http.Request) {
	// Cek token jika sudah dikonfigurasi
	if h.token != "" {
		provided := r.Header.Get("X-API-Token")
		if provided != h.token {
			jsonResponse(w, http.StatusUnauthorized, map[string]string{
				"message": "Unauthorized — token tidak valid",
			})
			return
		}
	} else {
		// Jika token kosong, hanya izinkan dari localhost
		remote := r.RemoteAddr
		if !strings.HasPrefix(remote, "127.0.0.1") && !strings.HasPrefix(remote, "[::1]") {
			jsonResponse(w, http.StatusForbidden, map[string]string{
				"message": "Forbidden — prediksi hanya bisa dijalankan dari localhost",
			})
			return
		}
	}
	h.mu.Lock()
	if h.running {
		h.mu.Unlock()
		jsonResponse(w, http.StatusConflict, map[string]string{
			"message": "Prediksi sedang berjalan, coba lagi nanti",
		})
		return
	}
	h.running = true
	h.mu.Unlock()

	defer func() {
		h.mu.Lock()
		h.running = false
		h.mu.Unlock()
	}()

	pythonCmd := "python"
	if runtime.GOOS == "windows" {
		pythonCmd = "python"
	} else {
		pythonCmd = "python3"
	}

	cmd := exec.Command(pythonCmd, "predict.py")
	cmd.Dir = filepath.Join(".", "ml")
	output, err := cmd.CombinedOutput()

	if err != nil {
		log.Printf("[ml] prediction error: %v\n%s", err, output)
		jsonResponse(w, http.StatusInternalServerError, map[string]string{
			"message": "Gagal menjalankan prediksi: " + err.Error(),
			"output":  string(output),
		})
		return
	}

	log.Printf("[ml] prediction success:\n%s", output)
	jsonResponse(w, http.StatusOK, map[string]string{
		"message": "Prediksi berhasil dijalankan",
		"output":  string(output),
	})
}

// WEBSOCKET HANDLER
var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true }, // Izinkan semua origin di dev
}

type WSHandler struct{ hub *ws.Hub }

func NewWSHandler(hub *ws.Hub) *WSHandler { return &WSHandler{hub: hub} }

func (h *WSHandler) ServeWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	h.hub.Register(conn)

	// Keep alive & detect disconnect
	go func() {
		defer h.hub.Unregister(conn)
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				break
			}
		}
	}()
}
