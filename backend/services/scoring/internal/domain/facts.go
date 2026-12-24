package domain

import "time"

// Facts are what the rules look at: the transaction itself plus what the
// application layer gathered about the account's recent activity.
type Facts struct {
	TransactionID  string
	AccountID      string
	Kind           string
	Amount         Money
	MerchantName   string
	CounterpartyID string
	OccurredAt     time.Time
	// LocalHour is the hour of OccurredAt in the bank time zone.
	LocalHour int
	// RecentCounts holds, for each window a velocity rule asked for, how
	// many earlier transactions of the account fall into that window.
	RecentCounts map[time.Duration]int
	// Graphs holds, per window a graph rule asked for, the transfers around
	// the sender and receiver, including this transfer.
	Graphs map[time.Duration][]Transfer
	// History is loaded only when a model rule is enabled.
	History *AccountHistory
}
