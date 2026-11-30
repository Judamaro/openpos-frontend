// SPDX-License-Identifier: AGPL-3.0-or-later
export const COUNTRY_CODES = [
  'CO',
  'MX',
  'AR',
  'CL',
  'PE',
  'EC',
  'BO',
  'PY',
  'UY',
  'VE',
  'PA',
  'CR',
  'GT',
  'HN',
  'SV',
  'NI',
  'DO',
  'CU',
  'PR',
  'US',
  'CA',
  'ES',
  'BR',
  'PT',
  'GB',
  'FR',
  'DE',
  'IT',
] as const;

export const LOCALES = [
  'es-CO',
  'es-MX',
  'es-AR',
  'es-CL',
  'es-PE',
  'es-EC',
  'es-ES',
  'es-US',
  'en-US',
  'en-GB',
  'pt-BR',
] as const;

/** Sensible defaults per country, applied only while the user has not touched the field. */
export const COUNTRY_DEFAULTS: Record<
  string,
  { currency: string; timezone: string; locale: string }
> = {
  CO: { currency: 'COP', timezone: 'America/Bogota', locale: 'es-CO' },
  MX: { currency: 'MXN', timezone: 'America/Mexico_City', locale: 'es-MX' },
  AR: { currency: 'ARS', timezone: 'America/Argentina/Buenos_Aires', locale: 'es-AR' },
  CL: { currency: 'CLP', timezone: 'America/Santiago', locale: 'es-CL' },
  PE: { currency: 'PEN', timezone: 'America/Lima', locale: 'es-PE' },
  EC: { currency: 'USD', timezone: 'America/Guayaquil', locale: 'es-EC' },
  US: { currency: 'USD', timezone: 'America/New_York', locale: 'en-US' },
  ES: { currency: 'EUR', timezone: 'Europe/Madrid', locale: 'es-ES' },
  BR: { currency: 'BRL', timezone: 'America/Sao_Paulo', locale: 'pt-BR' },
};

/** IANA zones of the runtime (`Intl.supportedValuesOf`), always including the defaults. */
export function timeZones(): string[] {
  let zones: string[];
  try {
    zones =
      (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
        'timeZone',
      ) ?? [];
  } catch {
    zones = [];
  }
  const set = new Set([...zones, 'America/Bogota', 'UTC']);
  return [...set].sort();
}

/** Field-less backend codes -> form path, for problems that arrive without `errors[]`. */
export const CODE_FIELD: Record<string, string> = {
  INVALID_TAX_ID: 'business.tax_id',
  PASSWORD_TOO_SHORT: 'admin.password',
  PASSWORD_COMPROMISED: 'admin.password',
  PASSWORD_CONTAINS_USERNAME: 'admin.password',
};
