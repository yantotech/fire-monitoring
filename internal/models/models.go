package models

// Device merepresentasikan tabel devices
type Device struct {
	IDDevice   int     `json:"id_device"`
	NamaLokasi string  `json:"nama_lokasi"`
	Latitude   float64 `json:"latitude"`
	Longitude  float64 `json:"longitude"`
}

// CreateDeviceRequest merepresentasikan body POST untuk menambah device baru
type CreateDeviceRequest struct {
	NamaLokasi string  `json:"nama_lokasi"`
	Latitude   float64 `json:"latitude"`
	Longitude  float64 `json:"longitude"`
}

// UpdateDeviceRequest merepresentasikan body PUT untuk mengubah device
type UpdateDeviceRequest struct {
	NamaLokasi string  `json:"nama_lokasi"`
	Latitude   float64 `json:"latitude"`
	Longitude  float64 `json:"longitude"`
}

// IoTPayload merepresentasikan data POST dari ESP32
type IoTPayload struct {
	IDDevice       int     `json:"id_device"`
	Suhu           float64 `json:"suhu"`
	Asap           int     `json:"asap"`
	StatusHujan    string  `json:"status_hujan"`
	KecepatanAngin float64 `json:"kecepatan_angin"`
	Status         string  `json:"status"`
}

// RealtimePayload merepresentasikan data yang dikirim via WS & API Realtime
type RealtimePayload struct {
	IDDevice       int     `json:"id_device"`
	NamaLokasi     string  `json:"nama_lokasi"`
	Latitude       float64 `json:"latitude"`
	Longitude      float64 `json:"longitude"`
	Suhu           float64 `json:"suhu"`
	Asap           int     `json:"asap"`
	StatusHujan    string  `json:"status_hujan"`
	KecepatanAngin float64 `json:"kecepatan_angin"`
	Status         string  `json:"status"`
	Timestamp      string  `json:"timestamp"`
}

// SensorData merepresentasikan tabel data_sensor
type SensorData struct {
	ReadingTime    string  `json:"reading_time"`
	Suhu           float64 `json:"suhu"`
	Asap           int     `json:"asap"`
	StatusHujan    string  `json:"status_hujan"`
	KecepatanAngin float64 `json:"kecepatan_angin"`
	Status         string  `json:"status"`
}

// PredictionData merepresentasikan tabel data_prediksi
type PredictionData struct {
	PredictionDate           string  `json:"prediction_date"`
	SuhuPrediction           float64 `json:"suhu_prediction"`
	SuhuModel                string  `json:"suhu_model"`
	AsapPrediction           int     `json:"asap_prediction"`
	AsapModel                string  `json:"asap_model"`
	StatusHujanPrediction    string  `json:"status_hujan_prediction"`
	HujanModel               string  `json:"hujan_model"`
	KecepatanAnginPrediction float64 `json:"kecepatan_angin_prediction"`
	AnginModel               string  `json:"angin_model"`
	StatusPrediction         string  `json:"status_prediction"`
}

// WSMessage format standar untuk WebSocket
type WSMessage struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload"`
}
