package domain

// DemoIIN turns a random number into a 12-digit IIN with a valid control
// digit. The first six digits are zeros instead of a birth date, so it can
// never be the number of a real person: the demo bank asks nobody for theirs.
func DemoIIN(random uint32) string {
	for n := random % 100000; ; n = (n + 1) % 100000 {
		var d [12]byte
		rest := n
		for i := 10; i >= 0; i-- {
			d[i] = byte(rest % 10)
			rest /= 10
		}
		check := controlDigit(d, 1)
		if check == 10 {
			check = controlDigit(d, 3)
		}
		if check == 10 {
			continue // no valid control digit exists for this number
		}
		d[11] = byte(check)
		for i := range d {
			d[i] += '0'
		}
		return string(d[:])
	}
}

// controlDigit uses weights first, first+1, ... wrapping after 11.
func controlDigit(d [12]byte, first int) int {
	sum := 0
	for i := range 11 {
		sum += int(d[i]) * ((first-1+i)%11 + 1)
	}
	return sum % 11
}
