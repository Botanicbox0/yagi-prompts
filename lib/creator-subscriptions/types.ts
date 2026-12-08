import type { SqlRunner } from '@/lib/db/sql-runner';
import type { TossPayment } from '@/lib/billing/toss-gateway';

export type BillingEnvironment = 'test' | 'live';
export type SubscriptionPlanId = 'starter' | 'creator' | 'pro' | 'ultra';
export type StoredSubscriptionPlanId = SubscriptionPlanId | 'premium';
/** How a subscription row is paid (0227). Rows read before that migration carry no value: card (`toss`). */
export type SubscriptionProvider = 'toss' | 'apple';
export type SubscriptionStatus ='awaiting_auth' | 'authorizing' | 'active' | 'past_due' | 'refund_pending' | 'refunded' | 'ended';
export type Failure = { ok: false; code: string };
export interface BillingKeyCipher {
  encrypt(value: string, context: string): string;
  decrypt(value: string, context: string): string;
}
export interface SubscriptionGateway {
  readonly kind: BillingEnvironment;
  issue(input: { authKey: string; customerKey: string; idempotencyKey: string }): Promise<{ billingKey: string; customerKey: string }>;
  charge(input: { billingKey: string; customerKey: string; orderId: string; orderName: string; amount: number; idempotencyKey: string }): Promise<TossPayment>;
  retrieveOrder(orderId: string): Promise<TossPayment | null>;
  cancel(input: { paymentKey: string; reason: string; idempotencyKey: string }): Promise<TossPayment>;
  revokeBillingKey(input: { billingKey: string; idempotencyKey: string }): Promise<void>;
}
export interface SubscriptionDeps {
  sql: SqlRunner;
  gateway: SubscriptionGateway;
  cipher: BillingKeyCipher;
  environment: BillingEnvironment;
  consentVersion: string;
  /** Optional server-approved quota captured when enrolling in Pro/Ultra while prompt editing is enabled. */
  premiumEditLimit?: number | null;
  now?: () => Date;
}
/** Server records: never return these rows through an API. */
export interface SubscriptionRow {
  id: string; user_id: string; environment: BillingEnvironment; plan_id: StoredSubscriptionPlanId;
  plan_version: string; amount_krw: number; monthly_units: number; consent_version: string;
  premium_edit_limit: number | null;
  locale: 'ko' | 'en'; customer_key: string; billing_key_ciphertext: string | null;
  auth_fingerprint: string | null; auth_lease_until: Date | string | null;
  status: SubscriptionStatus; cancel_at_period_end: boolean;
  anchor_at: Date | string | null; current_period_index: number;
  anchor_period_index?: number;
  scheduled_plan_id?: SubscriptionPlanId | null;
  scheduled_plan_at?: Date | string | null;
  scheduled_image_only_ack_at?: Date | string | null;
  scheduled_image_only_ack_version?: string | null;
  next_billing_at: Date | string | null; created_at: Date | string; expires_at: Date | string;
  /** 0227 columns: absent on a row read before the migration. */
  provider?: SubscriptionProvider | null;
  image_only_ack_at?: Date | string | null; image_only_ack_version?: string | null;
  store_original_transaction_id?: string | null; store_product_id?: string | null;
  store_auto_renew?: boolean | null; store_status_signed_at?: Date | string | null;
}
/** One paid plan upgrade (0227). The row id is the provider order id. Server record: never returned by an API. */
export interface PlanChangeRow {
  id: string; subscription_id: string; period_id: string; environment: BillingEnvironment; request_id: string;
  from_plan_id: 'starter' | 'creator' | 'pro'; to_plan_id: 'creator' | 'pro' | 'ultra';
  amount_krw: number; units_delta: number; new_amount_krw: number; new_monthly_units: number;
  prorated_credit_krw?: number; remaining_days?: number; total_days?: number;
  new_period_starts_at?: Date | string | null; new_period_ends_at?: Date | string | null;
  plan_version: string; consent_version: string; consent_at: Date | string; premium_edit_limit: number | null;
  status: 'pending' | 'charging' | 'paid' | 'failed' | 'refund_pending' | 'refunded';
  payment_key: string | null; lease_until: Date | string | null; charge_started_at: Date | string | null;
  attempts: number; failure_code: string | null;
  paid_at: Date | string | null; refunded_at: Date | string | null; created_at: Date | string;
}
export interface PeriodRow {
  id: string; subscription_id: string; period_index: number; environment: BillingEnvironment;
  starts_at: Date | string; ends_at: Date | string; amount_krw: number; monthly_units: number;
  reserved_units: number; consumed_units: number;
  status: 'pending' | 'charging' | 'paid' | 'failed' | 'refund_pending' | 'refunded';
  payment_key: string | null; lease_until: Date | string | null; charge_started_at: Date | string | null;
  attempts: number;
  failure_code: string | null;
  plan_change_id?: string | null;
}
export interface SubscriptionSummary {
  id: string; planId: SubscriptionPlanId; status: SubscriptionStatus; environment: BillingEnvironment;
  cancelAtPeriodEnd: boolean; periodStart: string | null; periodEnd: string | null;
  nextBillingAt: string | null; remainingPercent: number; usedPercent: number; hasAccess: boolean;
  monthlyCredits: number; remainingCredits: number; usedCredits: number; allowsVideo: boolean;
  scheduledPlanId?: SubscriptionPlanId | null;
  scheduledPlanAt?: string | null;
  /** Who takes the money: a card on the web (`toss`) or the App Store (`apple`). The screen offers only that side's controls. */
  provider: SubscriptionProvider;
}
