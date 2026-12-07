package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	pg "github.com/IliasGalikhanov/amlens-cloud/backend/platform/postgres"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// Receipts implements domain.ReceiptRepository.
type Receipts struct{ pool *pgxpool.Pool }

// NewReceipts wraps a pool.
func NewReceipts(pool *pgxpool.Pool) *Receipts { return &Receipts{pool: pool} }

const receiptColumns = `id, transaction_id, object_key, content_type, status, total_minor, total_currency,
	issued_at, fiscal_sign, seller_bin, merchant_name, mismatches, created_at, updated_at, processed_at`

func (r *Receipts) Create(ctx context.Context, rc *domain.Receipt) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO transactions.receipts (`+receiptColumns+`)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`, receiptArgs(rc)...)
	if pg.IsUniqueViolation(err, "receipts_transaction_key") {
		return domain.ErrReceiptExists
	}
	if err != nil {
		return fmt.Errorf("insert receipt: %w", err)
	}
	return nil
}

func (r *Receipts) Get(ctx context.Context, id domain.ID) (*domain.Receipt, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+receiptColumns+` FROM transactions.receipts WHERE id = $1`, id)
	return collectReceipt(rows)
}

func (r *Receipts) GetByTransaction(ctx context.Context, txID domain.ID) (*domain.Receipt, error) {
	rows, _ := r.pool.Query(ctx, `SELECT `+receiptColumns+` FROM transactions.receipts WHERE transaction_id = $1`, txID)
	return collectReceipt(rows)
}

func (r *Receipts) Update(ctx context.Context, id domain.ID, change func(*domain.Receipt) error) (*domain.Receipt, error) {
	var updated *domain.Receipt
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		rows, _ := tx.Query(ctx, `SELECT `+receiptColumns+` FROM transactions.receipts WHERE id = $1 FOR UPDATE`, id)
		rc, err := collectReceipt(rows)
		if err != nil {
			return err
		}
		if err := change(rc); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE transactions.receipts SET object_key = $3, content_type = $4, status = $5,
			total_minor = $6, total_currency = $7, issued_at = $8, fiscal_sign = $9, seller_bin = $10,
			merchant_name = $11, mismatches = $12, updated_at = $14, processed_at = $15
			WHERE id = $1 AND transaction_id = $2 AND created_at = $13`, receiptArgs(rc)...)
		if err != nil {
			return fmt.Errorf("update receipt: %w", err)
		}
		updated = rc
		return nil
	})
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func receiptArgs(rc *domain.Receipt) []any {
	d := rc.Extracted()
	var (
		totalMinor *int64
		currency   *string
		issuedAt   *time.Time
		processed  *time.Time
	)
	if d.HasTotal {
		m, c := d.Total.Minor(), string(d.Total.Currency())
		totalMinor, currency = &m, &c
	}
	if !d.IssuedAt.IsZero() {
		issuedAt = &d.IssuedAt
	}
	if p := rc.ProcessedAt(); !p.IsZero() {
		processed = &p
	}
	mismatches := rc.Mismatches()
	if mismatches == nil {
		mismatches = []string{}
	}
	return []any{rc.ID(), rc.TransactionID(), rc.ObjectKey(), rc.ContentType(), rc.Status(), totalMinor, currency,
		issuedAt, d.FiscalSign, d.SellerBIN, d.MerchantName, mismatches, rc.CreatedAt(), rc.UpdatedAt(), processed}
}

func collectReceipt(rows pgx.Rows) (*domain.Receipt, error) {
	rc, err := pgx.CollectExactlyOneRow(rows, scanReceipt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrReceiptNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load receipt: %w", err)
	}
	return rc, nil
}

func scanReceipt(row pgx.CollectableRow) (*domain.Receipt, error) {
	var (
		id, txID, key, contentType, status string
		totalMinor                         *int64
		currency                           *string
		issuedAt, processedAt              *time.Time
		fiscalSign, sellerBIN, merchant    string
		mismatches                         []string
		createdAt, updatedAt               time.Time
	)
	if err := row.Scan(&id, &txID, &key, &contentType, &status, &totalMinor, &currency, &issuedAt,
		&fiscalSign, &sellerBIN, &merchant, &mismatches, &createdAt, &updatedAt, &processedAt); err != nil {
		return nil, err
	}
	data := domain.ReceiptData{FiscalSign: fiscalSign, SellerBIN: sellerBIN, MerchantName: merchant}
	if totalMinor != nil && currency != nil {
		m, err := domain.NewMoney(*totalMinor, domain.Currency(*currency))
		if err != nil {
			return nil, err
		}
		data.Total, data.HasTotal = m, true
	}
	if issuedAt != nil {
		data.IssuedAt = issuedAt.UTC()
	}
	p := domain.RestoreReceiptParams{
		ID: domain.ID(id), TransactionID: domain.ID(txID), ObjectKey: key, ContentType: contentType,
		Status: domain.ReceiptStatus(status), Extracted: data, Mismatches: mismatches,
		CreatedAt: createdAt, UpdatedAt: updatedAt,
	}
	if processedAt != nil {
		p.ProcessedAt = processedAt.UTC()
	}
	if len(p.Mismatches) == 0 {
		p.Mismatches = nil
	}
	return domain.RestoreReceipt(p), nil
}
