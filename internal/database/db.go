package database

import (
	"database/sql"
	"log"

	"fire-monitoring/internal/config"

	_ "github.com/go-sql-driver/mysql"
)

var DB *sql.DB

func Connect() {
	var err error
	DB, err = sql.Open("mysql", config.C.DBDSN)
	if err != nil {
		log.Fatalf("[db] Error connecting to database: %v", err)
	}

	if err = DB.Ping(); err != nil {
		log.Fatalf("[db] Database unreachable: %v", err)
	}

	log.Println("[db] Connected to MySQL database successfully.")
}
