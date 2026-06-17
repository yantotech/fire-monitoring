package repository

import (
	"database/sql"
	"fire-monitoring/internal/models"
)

type SensorRepository struct {
	db *sql.DB
}

func NewSensorRepository(db *sql.DB) *SensorRepository {
	return &SensorRepository{db: db}
}

func (r *SensorRepository) Insert(p models.IoTPayload) error {
	_, err := r.db.Exec(`
		INSERT INTO data_sensor (id_device, suhu, asap, status_hujan, kecepatan_angin, status) 
		VALUES (?, ?, ?, ?, ?, ?)`,
		p.IDDevice, p.Suhu, p.Asap, p.StatusHujan, p.KecepatanAngin, p.Status,
	)
	return err
}

func (r *SensorRepository) GetLatest(deviceID int) (models.SensorData, error) {
	var s models.SensorData
	err := r.db.QueryRow(`
		SELECT reading_time, suhu, asap, status_hujan, kecepatan_angin, status 
		FROM data_sensor WHERE id_device = ? ORDER BY reading_time DESC LIMIT 1`, deviceID).
		Scan(&s.ReadingTime, &s.Suhu, &s.Asap, &s.StatusHujan, &s.KecepatanAngin, &s.Status)
	return s, err
}

func (r *SensorRepository) GetData(deviceID int, start, end string) ([]models.SensorData, error) {
	// Sederhana, mengabaikan group_by untuk saat ini, langsung return RAW data berdasar waktu
	query := `SELECT reading_time, suhu, asap, status_hujan, kecepatan_angin, status 
			  FROM data_sensor WHERE id_device = ? AND DATE(reading_time) BETWEEN ? AND ? 
			  ORDER BY reading_time ASC`
	rows, err := r.db.Query(query, deviceID, start, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var data []models.SensorData
	for rows.Next() {
		var s models.SensorData
		if err := rows.Scan(&s.ReadingTime, &s.Suhu, &s.Asap, &s.StatusHujan, &s.KecepatanAngin, &s.Status); err == nil {
			data = append(data, s)
		}
	}
	return data, nil
}
