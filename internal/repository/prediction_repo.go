package repository

import (
	"database/sql"
	"fire-monitoring/internal/models"
)

type PredictionRepository struct {
	db *sql.DB
}

func NewPredictionRepository(db *sql.DB) *PredictionRepository {
	return &PredictionRepository{db: db}
}

func (r *PredictionRepository) GetUpcoming(deviceID int) ([]models.PredictionData, error) {
	query := `
		SELECT prediction_date, suhu_prediction, suhu_model, asap_prediction, asap_model, 
		       status_hujan_prediction, hujan_model, kecepatan_angin_prediction, angin_model, status_prediction
		FROM data_prediksi 
		WHERE id_device = ? AND prediction_date > CURDATE() 
		ORDER BY prediction_date ASC LIMIT 2`
	return r.fetchPredictions(query, deviceID)
}

func (r *PredictionRepository) GetData(deviceID int, start, end string) ([]models.PredictionData, error) {
	query := `
		SELECT prediction_date, suhu_prediction, suhu_model, asap_prediction, asap_model, 
		       status_hujan_prediction, hujan_model, kecepatan_angin_prediction, angin_model, status_prediction
		FROM data_prediksi 
		WHERE id_device = ? AND prediction_date BETWEEN ? AND ? 
		ORDER BY prediction_date ASC`
	return r.fetchPredictions(query, deviceID, start, end)
}

func (r *PredictionRepository) fetchPredictions(query string, args ...interface{}) ([]models.PredictionData, error) {
	rows, err := r.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var data []models.PredictionData
	for rows.Next() {
		var p models.PredictionData
		if err := rows.Scan(
			&p.PredictionDate, &p.SuhuPrediction, &p.SuhuModel, &p.AsapPrediction, &p.AsapModel,
			&p.StatusHujanPrediction, &p.HujanModel, &p.KecepatanAnginPrediction, &p.AnginModel, &p.StatusPrediction,
		); err == nil {
			data = append(data, p)
		}
	}
	return data, nil
}
