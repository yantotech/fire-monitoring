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

func (r *SensorRepository) GetGrouped(deviceID int, groupBy, start, end string) ([]models.SensorData, error) {
	var timeExpr, selectExpr string
	switch groupBy {
	case "tahun":
		timeExpr = "DATE_FORMAT(reading_time, '%Y-%m-01')"
		selectExpr = "DATE_FORMAT(MIN(reading_time), '%Y-%m-01')"
	case "bulan":
		timeExpr = "YEARWEEK(reading_time, 1)"
		selectExpr = "DATE_FORMAT(MIN(reading_time), '%Y-%m-%d')"
	case "minggu":
		timeExpr = "DATE(reading_time)"
		selectExpr = "DATE_FORMAT(MIN(reading_time), '%Y-%m-%d')"
	default: // hari
		timeExpr = "DATE_FORMAT(reading_time, '%Y-%m-%d %H:00:00')"
		selectExpr = "DATE_FORMAT(MIN(reading_time), '%Y-%m-%dT%H:00:00')"
	}

	query := "SELECT " + selectExpr + " AS reading_time, " +
		"ROUND(AVG(suhu), 2) AS suhu, " +
		"ROUND(AVG(asap)) AS asap, " +
		"CASE WHEN SUM(CASE WHEN status_hujan = 'HUJAN' THEN 1 ELSE 0 END) > 0 THEN 'HUJAN' ELSE 'TIDAK_HUJAN' END AS status_hujan, " +
		"ROUND(AVG(kecepatan_angin), 2) AS kecepatan_angin, " +
		"(SELECT s2.status FROM data_sensor s2 WHERE s2.id_device = ? AND DATE(s2.reading_time) BETWEEN ? AND ? GROUP BY s2.status ORDER BY COUNT(*) DESC LIMIT 1) AS status " +
		"FROM data_sensor WHERE id_device = ? AND DATE(reading_time) BETWEEN ? AND ? " +
		"GROUP BY " + timeExpr + " ORDER BY MIN(reading_time) ASC"

	rows, err := r.db.Query(query, deviceID, start, end, deviceID, start, end)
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
