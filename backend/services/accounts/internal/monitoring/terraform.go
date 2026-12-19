package monitoring

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"time"
)

// Terraform is the summary written by scripts/terraform-status.mjs. The state
// itself holds secrets and is never read here: decoding keeps only these
// fields, so nothing else from the file can reach the browser.
type Terraform struct {
	Environment string            `json:"environment"`
	CheckedAt   time.Time         `json:"checked_at"`
	Revision    string            `json:"revision,omitempty"`
	Version     string            `json:"terraform_version,omitempty"`
	Drift       string            `json:"drift"` // none, changes, unknown
	Total       int               `json:"total"`
	Modules     []TerraformModule `json:"modules"`
}

// TerraformModule is how many resources one module manages.
type TerraformModule struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// readTerraform returns nil when no summary was published yet.
func readTerraform(path string) (*Terraform, error) {
	if path == "" {
		return nil, nil
	}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var t Terraform
	if err := json.Unmarshal(raw, &t); err != nil {
		return nil, fmt.Errorf("terraform status: %w", err)
	}
	if t.Environment == "" || t.CheckedAt.IsZero() {
		return nil, errors.New("terraform status: environment and checked_at are required")
	}
	if t.Drift != "none" && t.Drift != "changes" {
		t.Drift = "unknown"
	}
	if t.Modules == nil {
		t.Modules = []TerraformModule{}
	}
	return &t, nil
}
