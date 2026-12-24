// Shapes from the OpenAPI specs in backend/services/*/internal/transport/http/openapi.yaml.

export type Currency = 'KZT' | 'USD' | 'EUR' | 'RUB';
export const currencies: Currency[] = ['KZT', 'USD', 'EUR', 'RUB'];

/** Decimal string with up to two fraction digits, e.g. "1500.50". */
export interface Money {
  amount: string;
  currency: Currency;
}

export interface Page<T> {
  items: T[];
  limit: number;
  offset: number;
}

// accounts-service

export type Role = 'admin' | 'analyst';

export interface User {
  id: string;
  email: string;
  role: Role;
  created_at: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at: string;
  user: User;
}

export type AccountStatus = 'active' | 'blocked' | 'closed';

export interface Account {
  id: string;
  number: string;
  holder_name: string;
  holder_iin: string;
  currency: Currency;
  status: AccountStatus;
  block_reason?: string;
  daily_limit: Money;
  can_transact: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountFilter {
  status?: AccountStatus;
  holder_iin?: string;
  limit?: number;
  offset?: number;
}

// transactions-service

export type TransactionKind = 'purchase' | 'transfer' | 'withdrawal';
export type TransactionStatus = 'pending' | 'review' | 'approved' | 'declined';
export type ReviewReason = 'risk_score' | 'scoring_unavailable';

export interface Transaction {
  id: string;
  account_id: string;
  kind: TransactionKind;
  amount: Money;
  merchant_name?: string;
  counterparty_account_id?: string;
  description?: string;
  status: TransactionStatus;
  /** account_not_active, counterparty_not_active, daily_limit_exceeded, risk_score_too_high or an analyst's text. */
  decline_reason?: string;
  /** system, scoring or the analyst's user id. */
  decided_by?: string;
  risk_score?: number;
  review_reason?: ReviewReason;
  created_at: string;
  updated_at: string;
}

export interface TransactionFilter {
  account_id?: string;
  status?: TransactionStatus;
  limit?: number;
  offset?: number;
}

export type ReceiptStatus = 'awaiting_upload' | 'verified' | 'mismatch' | 'unreadable';
export type ReceiptContentType = 'image/jpeg' | 'image/png' | 'application/pdf';
export const receiptContentTypes: ReceiptContentType[] = ['image/jpeg', 'image/png', 'application/pdf'];
export type ReceiptMismatch =
  | 'amount_mismatch' | 'currency_mismatch' | 'date_mismatch' | 'fiscal_sign_missing' | 'seller_bin_invalid';

export interface Receipt {
  id: string;
  transaction_id: string;
  status: ReceiptStatus;
  object_key: string;
  content_type: ReceiptContentType;
  extracted?: {
    total?: Money;
    issued_at?: string;
    fiscal_sign?: string;
    seller_bin?: string;
    merchant_name?: string;
  };
  mismatches?: ReceiptMismatch[];
  created_at: string;
  updated_at: string;
  processed_at?: string;
  download_url?: string;
  download_expires_at?: string;
}

export interface ReceiptUpload {
  receipt: Receipt;
  upload: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    expires_at: string;
  };
}

// scoring-service

export type RuleKind =
  | 'amount_above' | 'velocity' | 'night_time' | 'merchant_keywords' | 'transfer_cycle' | 'fraud_ring' | 'ml_model';

export interface RuleParamsByKind {
  amount_above: { min_amount: string; currency: Currency };
  velocity: { max_count: number; window_minutes: number };
  night_time: { from_hour: number; to_hour: number };
  merchant_keywords: { keywords: string[] };
  transfer_cycle: { max_length: number; window_hours: number };
  fraud_ring: { min_members: number; min_transfers: number; window_hours: number };
  ml_model: { min_risk: number };
}

export interface Rule {
  id: string;
  name: string;
  kind: RuleKind;
  params: Record<string, unknown>;
  score: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface RuleInput {
  name: string;
  kind: RuleKind;
  params: Record<string, unknown>;
  score: number;
  enabled: boolean;
}

export interface Policy {
  review_at: number;
  decline_at: number;
  max_score: number;
}

export type Decision = 'approve' | 'review' | 'decline';

export interface EvaluationHit {
  rule_id: string;
  rule_name: string;
  kind: RuleKind;
  score: number;
  detail: string;
}

export interface Evaluation {
  transaction_id: string;
  account_id: string;
  score: number;
  decision: Decision;
  hits: EvaluationHit[];
  occurred_at: string;
  evaluated_at: string;
}
