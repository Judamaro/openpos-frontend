// SPDX-License-Identifier: AGPL-3.0-or-later
export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
}

export interface AuthLimits {
  max_discount_percent: string | number | null;
  max_void_amount: string | null;
}

/** Response of `/auth/login`, `/auth/pin-login` and `/auth/refresh`. */
export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: AuthUser;
  permissions: string[];
  limits: AuthLimits;
  branch_id: string | null;
  terminal_id: string | null;
  register_id: string | null;
  must_change_password: boolean;
}
