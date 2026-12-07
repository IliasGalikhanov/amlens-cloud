package domain

import (
	"strings"
	"testing"
)

func TestParseEmail(t *testing.T) {
	if got, err := ParseEmail("  Analyst@Bank.KZ "); err != nil || got != "analyst@bank.kz" {
		t.Fatalf("got %q, %v", got, err)
	}
	for _, in := range []string{"", "no-at-sign", "Name <a@b.kz>", "a@"} {
		if _, err := ParseEmail(in); err == nil {
			t.Errorf("ParseEmail(%q) accepted", in)
		}
	}
}

func TestValidatePassword(t *testing.T) {
	if err := ValidatePassword("correct horse"); err != nil {
		t.Fatal(err)
	}
	if err := ValidatePassword("short"); err == nil {
		t.Fatal("short password accepted")
	}
	if err := ValidatePassword(strings.Repeat("a", 73)); err == nil {
		t.Fatal("73-byte password accepted")
	}
}

func TestParseUserRole(t *testing.T) {
	if _, err := ParseUserRole("analyst"); err != nil {
		t.Fatal(err)
	}
	if _, err := ParseUserRole("service"); err == nil {
		t.Fatal("service is not a user role")
	}
}
