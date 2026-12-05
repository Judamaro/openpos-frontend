// SPDX-License-Identifier: AGPL-3.0-or-later
// Snake_case wire models of the admin endpoints (Organization, Identity, Cash). Money = decimal string.

export type {
  BusinessSettings,
  CurrencyInfo,
  RoundingMode,
} from '@core/settings/business-settings.models';
import type { RoundingMode } from '@core/settings/business-settings.models';

/** Fields accepted by `PATCH /settings/business` (all optional; `cash_rounding_increment` "0" clears it). */
export interface BusinessSettingsPatch {
  legal_name?: string;
  trade_name?: string;
  tax_id?: string;
  address?: string;
  city?: string;
  country_code?: string;
  base_currency?: string;
  timezone?: string;
  locale?: string;
  prices_include_tax?: boolean;
  rounding_mode?: RoundingMode;
  cash_rounding_increment?: string;
  require_discount_reason?: boolean;
}

// ---- Identity ----
export type UserStatus = 'ACTIVE' | 'LOCKED' | 'DISABLED';

export interface RoleAssignment {
  role_id: string;
  role_code: string;
  branch_id: string | null;
}

/** Input of `POST /users` and `PUT /users/{id}/roles` (role by id; `branch_id` null = all branches). */
export interface RoleAssignmentInput {
  role_id: string;
  branch_id: string | null;
}

export interface AdminUser {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
  status: UserStatus;
  is_service_account: boolean;
  must_change_password: boolean;
  has_pin: boolean;
  last_login_at: string | null;
  locked_until: string | null;
  roles: RoleAssignment[];
  version: number;
}

export interface CreateUserRequest {
  username: string;
  full_name: string;
  email?: string | null;
  password?: string | null;
  pin?: string | null;
  must_change_password?: boolean;
  /** API-01: service accounts own API keys and can be created without a password. */
  is_service_account?: boolean;
  roles?: RoleAssignmentInput[];
}

export interface PasswordReset {
  user_id: string;
  temporary_password: string | null;
}

export interface RoleLimits {
  /** Percent as number or decimal string; null = unlimited. */
  max_discount_percent: number | string | null;
  /** Money string; null = unlimited. */
  max_void_amount: string | null;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  limits: RoleLimits;
  permissions: string[];
  user_count: number;
  version: number;
}

export interface PermissionInfo {
  code: string;
  module: string;
  description: string;
  is_sensitive: boolean;
}

export interface CreateRoleRequest {
  code: string;
  name?: string;
  limits?: RoleLimits;
  permissions?: string[];
  clone_from?: string;
}

export interface UpdateRoleRequest {
  name?: string;
  limits?: RoleLimits;
  permissions?: string[];
}

export interface SecuritySettings {
  min_length: number;
  lockout_threshold: number;
  lockout_window_minutes: number;
  lockout_duration_minutes: number;
  require_2fa_for_admins: boolean;
  version: number;
}

// ---- Organization ----
export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  timezone: string | null;
  fiscal_establishment_code: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  is_main: boolean;
  version: number;
}

export interface Register {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  ticket_prefix: string;
  next_ticket_number: number;
  status: 'ACTIVE' | 'INACTIVE';
  default_printer_id: string | null;
  version: number;
}

export interface Terminal {
  id: string;
  register_id: string;
  name: string;
  platform: string;
  app_version: string | null;
  last_seen_at: string | null;
  status: 'ACTIVE' | 'REVOKED';
  paired_at: string;
  revoked_at: string | null;
  version: number;
}

/** `POST /branches`. The code (2 to 10 of A-Z, 0-9 and -) is immutable afterwards. */
export interface CreateBranchRequest {
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  timezone: string | null;
  fiscal_establishment_code: string | null;
}

/** `PATCH /branches/{id}`: absent leaves a field unchanged; an empty string clears an optional text. */
export type UpdateBranchRequest = Partial<Omit<CreateBranchRequest, 'code'>>;

/** `POST /registers`. Code: 1 to 10 of A-Z, 0-9 and -; ticket prefix: 0 to 10, unique among registers. */
export interface CreateRegisterRequest {
  branch_id: string;
  code: string;
  name: string;
  ticket_prefix: string;
  next_ticket_number: number | null;
}

/** `PATCH /registers/{id}`: absent leaves a field unchanged; the next ticket number can only go up. */
export interface UpdateRegisterRequest {
  name?: string;
  ticket_prefix?: string;
  next_ticket_number?: number;
}

export interface PairingCode {
  code: string;
  expires_at: string;
}

// ---- Cash ----
export type PaymentKind = 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER' | 'STORE_CREDIT' | 'OTHER';
export const PAYMENT_KINDS: readonly PaymentKind[] = [
  'CASH',
  'CARD',
  'TRANSFER',
  'VOUCHER',
  'STORE_CREDIT',
  'OTHER',
];

export interface PaymentMethod {
  id: string;
  code: string;
  name: string;
  kind: PaymentKind;
  requires_reference: boolean;
  opens_drawer: boolean;
  plugin_provider: string | null;
  sort_order: number;
  status: 'ACTIVE' | 'INACTIVE';
  /** null = every branch. */
  branch_ids: string[] | null;
  version: number;
}

export interface CreatePaymentMethodRequest {
  code: string;
  name: string;
  kind: PaymentKind;
  requires_reference: boolean;
  opens_drawer: boolean;
  sort_order: number;
  branch_ids: string[] | null;
}

export interface UpdatePaymentMethodRequest {
  name?: string;
  kind?: PaymentKind;
  requires_reference?: boolean;
  opens_drawer?: boolean;
  sort_order?: number;
  status?: 'ACTIVE' | 'INACTIVE';
  branch_ids?: string[] | null;
}

export interface RegisterCashSettings {
  register_id: string;
  allow_shared_session: boolean;
  blind_close: boolean;
  opening_difference_threshold: string;
  closing_tolerance: string;
  withdrawal_approval_threshold: string | null;
  /** 0 while the register has no stored settings. */
  version: number;
}

export type RegisterCashSettingsRequest = Omit<
  RegisterCashSettings,
  'register_id' | 'version' | 'withdrawal_approval_threshold'
> & {
  /** JSON number: the backend binds `Patchable<decimal?>` without a string converter. `null` = no approval. */
  withdrawal_approval_threshold: number | null;
};
