package main

import "testing"

func TestAntifraudURLNeedsHTTPS(t *testing.T) {
	for url, ok := range map[string]bool{
		"https://amlens.example": true, "http://localhost:8080": true, "http://127.0.0.1:8080": true,
		"http://amlens.example": false, "http://192.168.1.5": false, "amlens.example": false, "https://": false,
	} {
		if err := checkAntifraudURL(url); (err == nil) != ok {
			t.Errorf("%s: %v", url, err)
		}
	}
}
