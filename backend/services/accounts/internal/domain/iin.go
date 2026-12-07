package domain

import "strings"

// IIN is a Kazakhstan individual identification number: 12 digits, the last
// one a checksum. Validating it rejects typos before they reach the database.
type IIN string

// ParseIIN checks length, digits and the checksum.
func ParseIIN(s string) (IIN, error) {
	s = strings.TrimSpace(s)
	if len(s) != 12 || !digits(s) {
		return "", invalid("holder_iin", "must be 12 digits")
	}
	if iinChecksum(s) != int(s[11]-'0') {
		return "", invalid("holder_iin", "checksum does not match")
	}
	return IIN(s), nil
}

// iinChecksum returns the control digit, or -1 if no valid digit exists.
// First pass uses weights 1..11; if the result is 10, a second pass uses
// weights 3..11,1,2; a second 10 means the number cannot be valid.
func iinChecksum(s string) int {
	sum := func(weights [11]int) int {
		total := 0
		for i, w := range weights {
			total += int(s[i]-'0') * w
		}
		return total % 11
	}
	c := sum([11]int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11})
	if c == 10 {
		c = sum([11]int{3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2})
		if c == 10 {
			return -1
		}
	}
	return c
}
