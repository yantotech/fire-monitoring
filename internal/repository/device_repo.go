package repository

import (
	"database/sql"
	"fire-monitoring/internal/models"
)

type DeviceRepository struct {
	db *sql.DB
}

func NewDeviceRepository(db *sql.DB) *DeviceRepository {
	return &DeviceRepository{db: db}
}

func (r *DeviceRepository) GetAll() ([]models.Device, error) {
	rows, err := r.db.Query("SELECT id_device, nama_lokasi, latitude, longitude FROM devices")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var devices []models.Device
	for rows.Next() {
		var d models.Device
		if err := rows.Scan(&d.IDDevice, &d.NamaLokasi, &d.Latitude, &d.Longitude); err != nil {
			continue
		}
		devices = append(devices, d)
	}
	return devices, nil
}

func (r *DeviceRepository) GetByID(id int) (models.Device, error) {
	var d models.Device
	err := r.db.QueryRow("SELECT id_device, nama_lokasi, latitude, longitude FROM devices WHERE id_device = ?", id).
		Scan(&d.IDDevice, &d.NamaLokasi, &d.Latitude, &d.Longitude)
	return d, err
}

func (r *DeviceRepository) Create(d models.Device) (models.Device, error) {
	res, err := r.db.Exec(
		"INSERT INTO devices (nama_lokasi, latitude, longitude) VALUES (?, ?, ?)",
		d.NamaLokasi, d.Latitude, d.Longitude,
	)
	if err != nil {
		return models.Device{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return models.Device{}, err
	}
	d.IDDevice = int(id)
	return d, nil
}

func (r *DeviceRepository) Update(id int, d models.Device) (models.Device, error) {
	res, err := r.db.Exec(
		"UPDATE devices SET nama_lokasi = ?, latitude = ?, longitude = ? WHERE id_device = ?",
		d.NamaLokasi, d.Latitude, d.Longitude, id,
	)
	if err != nil {
		return models.Device{}, err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return models.Device{}, sql.ErrNoRows
	}
	d.IDDevice = id
	return d, nil
}

func (r *DeviceRepository) Delete(id int) error {
	res, err := r.db.Exec("DELETE FROM devices WHERE id_device = ?", id)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return sql.ErrNoRows
	}
	return nil
}
