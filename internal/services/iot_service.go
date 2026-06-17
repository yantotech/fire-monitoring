package services

import (
	"log"
	"sync"
	"time"

	"fire-monitoring/internal/models"
	"fire-monitoring/internal/repository"
	ws "fire-monitoring/internal/websocket"
)

// DeviceState holds the latest in-memory realtime data for one device.
type DeviceState struct {
	models.RealtimePayload
	lastSaved time.Time
}

// IoTService processes incoming payloads from ESP32 devices.
type IoTService struct {
	mu          sync.RWMutex
	states      map[int]*DeviceState // keyed by id_device
	deviceRepo  *repository.DeviceRepository
	sensorRepo  *repository.SensorRepository
	hub         *ws.Hub
	sampleEvery time.Duration
}

func NewIoTService(
	deviceRepo *repository.DeviceRepository,
	sensorRepo *repository.SensorRepository,
	hub *ws.Hub,
	sampleEvery time.Duration,
) *IoTService {
	return &IoTService{
		states:      make(map[int]*DeviceState),
		deviceRepo:  deviceRepo,
		sensorRepo:  sensorRepo,
		hub:         hub,
		sampleEvery: sampleEvery,
	}
}

// Handle is called for every POST /api/iot/data from an ESP32.
func (s *IoTService) Handle(p models.IoTPayload) error {
	// Fetch device meta (location name, lat/lng).
	device, err := s.deviceRepo.GetByID(p.IDDevice)
	if err != nil {
		log.Printf("[iot] unknown device %d: %v", p.IDDevice, err)
		return err
	}

	now := time.Now()

	// Build realtime payload.
	rt := models.RealtimePayload{
		IDDevice:       device.IDDevice,
		NamaLokasi:     device.NamaLokasi,
		Latitude:       device.Latitude,
		Longitude:      device.Longitude,
		Suhu:           p.Suhu,
		Asap:           p.Asap,
		StatusHujan:    p.StatusHujan,
		KecepatanAngin: p.KecepatanAngin,
		Status:         p.Status,
		Timestamp:      now.Format(time.RFC3339),
	}

	// Update in-memory state.
	s.mu.Lock()
	state, exists := s.states[p.IDDevice]
	if !exists {
		state = &DeviceState{}
		s.states[p.IDDevice] = state
	}
	state.RealtimePayload = rt
	shouldSave := !exists || now.Sub(state.lastSaved) >= s.sampleEvery
	if shouldSave {
		state.lastSaved = now
	}
	s.mu.Unlock()

	// Broadcast to all browser clients via WebSocket.
	s.hub.Broadcast(models.WSMessage{
		Type:    "realtime",
		Payload: rt,
	})

	// Persist to DB every sampleEvery interval.
	if shouldSave {
		go func() {
			if err := s.sensorRepo.Insert(p); err != nil {
				log.Printf("[iot] db insert error device %d: %v", p.IDDevice, err)
			} else {
				log.Printf("[iot] saved sample — device %d", p.IDDevice)
			}
		}()
	}

	return nil
}

// GetAllStates returns the latest realtime snapshot for all devices.
func (s *IoTService) GetAllStates() []models.RealtimePayload {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]models.RealtimePayload, 0, len(s.states))
	for _, state := range s.states {
		result = append(result, state.RealtimePayload)
	}
	return result
}

// GetState returns the latest realtime snapshot for one device.
func (s *IoTService) GetState(deviceID int) *models.RealtimePayload {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if state, ok := s.states[deviceID]; ok {
		rt := state.RealtimePayload
		return &rt
	}
	return nil
}
