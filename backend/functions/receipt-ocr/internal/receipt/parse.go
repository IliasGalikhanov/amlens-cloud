// Package receipt turns the OCR text of a Kazakhstan cash receipt into the
// fields transactions-service checks: total, time, fiscal sign, seller BIN
// and merchant name. It only reads; deciding whether the receipt matches the
// purchase is done by transactions-service.
package receipt

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Fields is what was found. Empty values mean "not found".
type Fields struct {
	Total        string // decimal with two digits, e.g. "1500.00"
	Currency     string // KZT, RUB, USD or EUR
	IssuedAt     time.Time
	FiscalSign   string
	SellerBIN    string
	MerchantName string
}

// Readable reports whether the receipt can be checked at all: without a
// total there is nothing to compare with the purchase.
func (f Fields) Readable() bool { return f.Total != "" }

// Total keywords, strongest first. Kazakh: БАРЛЫҒЫ, ЖИЫНЫ (total).
var totalKeywords = []string{"ИТОГО К ОПЛАТЕ", "К ОПЛАТЕ", "ИТОГО", "БАРЛЫҒЫ", "ЖИЫНЫ", "ИТОГ", "ВСЕГО", "TOTAL"}

// Words that look like a total keyword but are not the final total.
var notTotal = []string{"ПОДИТОГ", "ПРОМЕЖУТ", "SUBTOTAL"}

var (
	// 1 500,00 | 1500.00 | 1500 | =1 500.5
	amountRe = regexp.MustCompile(`(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d{1,2}))?`)

	// 07.12.2026 15:04[:05] | 07/12/26 15:04 | 2026-12-07 15:04:05
	// The leading non-digit stops "2026-12-07" from being read as 26-12-07.
	dmyRe = regexp.MustCompile(`(?:^|\D)(\d{2})[./-](\d{2})[./-](\d{4}|\d{2})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?`)
	ymdRe = regexp.MustCompile(`(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?`)

	// ФП: 1234567890 | ФИСКАЛЬНЫЙ ПРИЗНАК № 123456 | ФИСКАЛДЫҚ БЕЛГІ 123456
	fiscalRe = regexp.MustCompile(`(?:^|[^\p{L}])(?:ФП|Ф\.П\.|ФИСКАЛЬНЫЙ ПРИЗНАК|ФИСКАЛДЫҚ БЕЛГІ|FISCAL SIGN)\s*[:№#]?\s*(\d{6,20})`)

	// БИН 900101300017 | ИИН: ... | Kazakh БСН/ЖСН
	binRe = regexp.MustCompile(`(?:^|[^\p{L}])(?:БИН|ИИН|БСН|ЖСН|BIN|IIN)\s*[:№]?\s*(\d{12})(?:\D|$)`)

	// ТОО "MAGNUM CASH&CARRY", ИП Ахметов, АО «...», ЖШС ...
	merchantRe = regexp.MustCompile(`(?:^|[^\p{L}])(?:ТОО|ИП|АО|ООО|ЖШС|LLP|LLC)(?:[^\p{L}]|$)`)
)

// Parse reads OCR text. zone is the time zone printed times are in.
func Parse(text string, zone *time.Location) Fields {
	lines := normalise(text)
	f := Fields{Currency: currency(lines)}
	f.Total = total(lines)
	f.IssuedAt = issuedAt(lines, zone)
	f.FiscalSign = firstGroup(fiscalRe, lines)
	f.SellerBIN = firstGroup(binRe, lines)
	f.MerchantName = merchant(lines)
	return f
}

// normalise upper-cases, unifies spaces and fixes common OCR slips inside
// numbers (letter O read instead of zero).
func normalise(text string) []string {
	raw := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	out := make([]string, 0, len(raw))
	for _, l := range raw {
		l = strings.ToUpper(l)
		l = strings.Map(func(r rune) rune {
			switch r {
			case ' ', ' ', ' ', '\t':
				return ' '
			}
			return r
		}, l)
		l = strings.Join(strings.Fields(l), " ")
		if l != "" {
			out = append(out, fixDigits(l))
		}
	}
	return out
}

// fixDigits replaces Latin/Cyrillic O between digits with 0: "15O0" -> "1500".
func fixDigits(s string) string {
	r := []rune(s)
	for i := range r {
		if (r[i] == 'O' || r[i] == 'О') && i > 0 && i < len(r)-1 && unicode.IsDigit(r[i-1]) &&
			(unicode.IsDigit(r[i+1]) || r[i+1] == 'O' || r[i+1] == 'О' || r[i+1] == ',' || r[i+1] == '.') {
			r[i] = '0'
		}
	}
	return string(r)
}

func total(lines []string) string {
	for _, kw := range totalKeywords {
		// The last occurrence wins: receipts print subtotals before the total.
		for i := len(lines) - 1; i >= 0; i-- {
			l := lines[i]
			idx := strings.Index(l, kw)
			if idx < 0 || containsAny(l, notTotal) {
				continue
			}
			if amount, ok := firstAmount(l[idx+len(kw):]); ok {
				return amount
			}
			// OCR often puts the amount column on the next line.
			if i+1 < len(lines) {
				if amount, ok := firstAmount(lines[i+1]); ok {
					return amount
				}
			}
		}
	}
	return ""
}

func firstAmount(s string) (string, bool) {
	m := amountRe.FindStringSubmatch(s)
	if m == nil {
		return "", false
	}
	whole := strings.ReplaceAll(m[1], " ", "")
	frac := m[2]
	for len(frac) < 2 {
		frac += "0"
	}
	n, err := strconv.ParseInt(whole, 10, 64)
	if err != nil || n > 1_000_000_000_000 {
		return "", false
	}
	return strconv.FormatInt(n, 10) + "." + frac, true
}

func issuedAt(lines []string, zone *time.Location) time.Time {
	for _, l := range lines {
		if m := ymdRe.FindStringSubmatch(l); m != nil {
			if t, ok := makeTime(atoi(m[1]), atoi(m[2]), atoi(m[3]), atoi(m[4]), atoi(m[5]), atoi(m[6]), zone); ok {
				return t
			}
		}
		if m := dmyRe.FindStringSubmatch(l); m != nil {
			year := atoi(m[3])
			if len(m[3]) == 2 {
				year += 2000
			}
			if t, ok := makeTime(year, atoi(m[2]), atoi(m[1]), atoi(m[4]), atoi(m[5]), atoi(m[6]), zone); ok {
				return t
			}
		}
	}
	return time.Time{}
}

func makeTime(y, mo, d, h, mi, s int, zone *time.Location) (time.Time, bool) {
	if mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59 || y < 2000 || y > 2100 {
		return time.Time{}, false
	}
	t := time.Date(y, time.Month(mo), d, h, mi, s, 0, zone)
	if t.Day() != d { // 31.02 rolls over: not a real date
		return time.Time{}, false
	}
	return t.UTC(), true
}

func atoi(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}

func firstGroup(re *regexp.Regexp, lines []string) string {
	for _, l := range lines {
		if m := re.FindStringSubmatch(l); m != nil {
			return m[1]
		}
	}
	return ""
}

func currency(lines []string) string {
	text := strings.Join(lines, "\n")
	switch {
	case containsAny(text, []string{"₸", " ТГ", "ТЕНГЕ", "KZT"}):
		return "KZT"
	case containsAny(text, []string{"₽", "РУБ", "RUB"}):
		return "RUB"
	case containsAny(text, []string{"USD", "$"}):
		return "USD"
	case containsAny(text, []string{"EUR", "€"}):
		return "EUR"
	}
	return "KZT" // receipts from Kazakhstan rarely print the currency
}

var serviceLines = []string{"ФИСКАЛЬНЫЙ ЧЕК", "ФИСКАЛДЫҚ ЧЕК", "КАССОВЫЙ ЧЕК", "ПРОДАЖА", "САТУ", "ЧЕК №", "ККМ", "РНМ"}

func merchant(lines []string) string {
	for _, l := range lines {
		if merchantRe.MatchString(l) {
			return cleanName(l)
		}
	}
	// Otherwise the first line with letters that is not a service line.
	for _, l := range lines {
		if strings.IndexFunc(l, unicode.IsLetter) >= 0 && !containsAny(l, serviceLines) &&
			!containsAny(l, totalKeywords) && fiscalRe.FindString(l) == "" && binRe.FindString(l) == "" {
			return cleanName(l)
		}
	}
	return ""
}

func cleanName(s string) string {
	s = strings.Map(func(r rune) rune {
		switch r {
		case '"', '«', '»', '“', '”', '\'':
			return -1
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 200 {
		s = string(r[:200])
	}
	return s
}

func containsAny(s string, subs []string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}
