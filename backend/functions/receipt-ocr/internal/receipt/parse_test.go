package receipt

import (
	"testing"
	"time"
)

var almaty = time.FixedZone("ALA", 5*3600)

// Synthetic receipts in the layouts used by Kazakhstan online cash registers.
const russianReceipt = `ТОО "MAGNUM CASH&CARRY"
БИН 900101300017
г. Алматы, пр. Абая 10
ККМ ЗНМ SWK00412345  РНМ 010101234567
ФИСКАЛЬНЫЙ ЧЕК
ПРОДАЖА
Чек № 1234          Смена № 56
Молоко 2.5% 1 л     1 x 650,00 = 650,00
Хлеб                1 x 850,00 = 850,00
ПОДИТОГ:                         1 500,00
ИТОГО:                       1 500,00 ₸
Наличные:                     2 000,00
Сдача:                          500,00
Дата и время: 07.12.2026 15:04:05
ФП: 1234567890
ОФД: АО "Казахтелеком"`

const kazakhReceipt = `ЖШС «Small Market»
БСН: 900101300017
ФИСКАЛДЫҚ ЧЕК
САТУ
Нан 1 x 300,00
БАРЛЫҒЫ
12 450,5 тг
Күні: 2026-12-07 09:15
Фискалдық белгі № 987654321`

// OCR mistakes: letter O instead of zero, amount on the next line, short year.
const messyReceipt = `ИП Ахметов А.
ИИН 9OO1O13OOO17
ИТОГО
=1 5OO,OO
07/12/26 23:59
Ф.П. 00012345`

func TestParseRussianReceipt(t *testing.T) {
	f := Parse(russianReceipt, almaty)
	want := Fields{Total: "1500.00", Currency: "KZT", FiscalSign: "1234567890", SellerBIN: "900101300017",
		MerchantName: "ТОО MAGNUM CASH&CARRY", IssuedAt: time.Date(2026, 12, 7, 10, 4, 5, 0, time.UTC)}
	if f != want {
		t.Fatalf("got  %+v\nwant %+v", f, want)
	}
	if !f.Readable() {
		t.Fatal("not readable")
	}
}

func TestParseKazakhReceipt(t *testing.T) {
	f := Parse(kazakhReceipt, almaty)
	if f.Total != "12450.50" || f.SellerBIN != "900101300017" || f.FiscalSign != "987654321" ||
		f.MerchantName != "ЖШС SMALL MARKET" || !f.IssuedAt.Equal(time.Date(2026, 12, 7, 4, 15, 0, 0, time.UTC)) {
		t.Fatalf("got %+v", f)
	}
}

func TestParseMessyOCR(t *testing.T) {
	f := Parse(messyReceipt, almaty)
	if f.Total != "1500.00" || f.SellerBIN != "900101300017" || f.FiscalSign != "00012345" ||
		f.MerchantName != "ИП АХМЕТОВ А." || !f.IssuedAt.Equal(time.Date(2026, 12, 7, 18, 59, 0, 0, time.UTC)) {
		t.Fatalf("got %+v", f)
	}
}

func TestSubtotalIsNotTotal(t *testing.T) {
	f := Parse("ПОДИТОГ 900,00\nСКИДКА 100,00\nИТОГО 800,00", almaty)
	if f.Total != "800.00" {
		t.Fatalf("total = %q", f.Total)
	}
}

func TestUnreadableAndCurrencies(t *testing.T) {
	if f := Parse("какой-то размытый текст без суммы", almaty); f.Readable() {
		t.Fatalf("readable: %+v", f)
	}
	if f := Parse("ИТОГО 99,90 РУБ", almaty); f.Currency != "RUB" || f.Total != "99.90" {
		t.Fatalf("rub: %+v", f)
	}
	if f := Parse("31.02.2026 10:00\nИТОГО 1", almaty); !f.IssuedAt.IsZero() {
		t.Fatalf("impossible date accepted: %v", f.IssuedAt)
	}
}
