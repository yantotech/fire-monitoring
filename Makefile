.PHONY: run build dev tidy clean ml-predict

# Menjalankan server secara langsung
run:
	go run cmd/server/main.go

# Menjalankan server dengan hot-reload (perlu install air: go install github.com/cosmtrek/air@latest)
dev:
	air

# Mengunduh dan merapikan dependensi
tidy:
	go mod tidy

# Membuat file binary
build:
	go build -o bin/server cmd/server/main.go

# Membersihkan file temporer
clean:
    @echo "Membersihkan file temporer..."
ifdef OS
ifeq ($(OS),Windows_NT)
    if exist tmp rmdir /s /q tmp
    if exist bin rmdir /s /q bin
else
    rm -rf tmp
    rm -rf bin
endif
else
    rm -rf tmp
    rm -rf bin
endif

# Menjalankan script prediksi ML (Python)
ml-predict:
	python ml/predict.py