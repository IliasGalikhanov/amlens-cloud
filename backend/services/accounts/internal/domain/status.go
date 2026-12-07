package domain

// Status is the lifecycle state of an account.
//
//	active  --Block-->   blocked
//	blocked --Unblock--> active
//	active, blocked --Close--> closed   (final)
type Status string

const (
	StatusActive  Status = "active"
	StatusBlocked Status = "blocked"
	StatusClosed  Status = "closed"
)

// ParseStatus validates a status value from input.
func ParseStatus(s string) (Status, error) {
	switch st := Status(s); st {
	case StatusActive, StatusBlocked, StatusClosed:
		return st, nil
	}
	return "", invalid("status", "must be active, blocked or closed")
}
