package fraudmodel

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

// The notebook stores inputs with the answers scikit-learn gave.
func TestRiskMatchesPython(t *testing.T) {
	var file struct {
		Features  []string `json:"features"`
		TestCases []struct {
			X    []float64 `json:"x"`
			Risk float64   `json:"risk"`
		} `json:"test_cases"`
	}
	if err := json.Unmarshal(embedded, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.TestCases) == 0 {
		t.Fatal("model.json has no test cases")
	}
	m := MustLoad(file.Features)
	for i, c := range file.TestCases {
		if got, _ := m.Risk(c.X); math.Abs(got-c.Risk) > 1e-9 {
			t.Errorf("case %d: risk %v, Python says %v", i, got, c.Risk)
		}
	}
}

func TestParseRejectsUnusableModels(t *testing.T) {
	valid := `{"type":"logistic_regression","features":["a"],"mean":[0],"scale":[1],"coef":[2],"intercept":0}`
	if _, err := parse([]byte(valid), []string{"a"}); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string]string{
		"not json":       `{`,
		"other type":     strings.Replace(valid, "logistic_regression", "forest", 1),
		"other features": strings.Replace(valid, `["a"]`, `["b"]`, 1),
		"missing weight": strings.Replace(valid, `"coef":[2]`, `"coef":[]`, 1),
		"zero scale":     strings.Replace(valid, `"scale":[1]`, `"scale":[0]`, 1),
	} {
		if _, err := parse([]byte(data), []string{"a"}); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}
