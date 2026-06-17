package handlers

import (
	"encoding/json"
	"net/http"
	"strconv"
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
type IoTHandler struct{ svc *services.IoTService }

func NewIoTHandler(svc *services.IoTService) *IoTHandler { return &IoTHandler{svc: svc} }

func (h *IoTHandler) Ingest(w http.ResponseWriter, r *http.Request) {
	var payload models.IoTPayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	h.svc.Handle(payload) // Handle() mengurus realtime WS + Save DB
	w.WriteHeader(http.StatusOK)
}

func (h *IoTHandler) RealtimeSnapshot(w http.ResponseWriter, r *http.Request) {
	states := h.svc.GetAllStates()
	jsonResponse(w, http.StatusOK, states)
}

// DEVICE HANDLER
type DeviceHandler struct{ repo *repository.DeviceRepository }

func NewDeviceHandler(repo *repository.DeviceRepository) *DeviceHandler {
	return &DeviceHandler{repo: repo}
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

	// Fallback ke hari ini jika parameter kosong
	if start == "" {
		start = time.Now().AddDate(0, 0, -7).Format("2006-01-02")
	}
	if end == "" {
		end = time.Now().Format("2006-01-02")
	}

	data, err := h.repo.GetData(deviceID, start, end)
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
