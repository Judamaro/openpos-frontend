// SPDX-License-Identifier: AGPL-3.0-or-later
// The backend has no endpoint listing template variables, so this is the reference taken from its
// TemplateEngine (command markers) and DefaultTemplates (receipt / Z report data). Logic-less Mustache.

export interface TemplateVariable {
  /** Snippet inserted into the editor. */
  snippet: string;
  /** i18n key under `admin.printing.reference.items.*`. */
  id: string;
}

export interface TemplateReferenceGroup {
  /** i18n key suffix under `admin.printing.reference.groups.*`. */
  id: string;
  items: readonly TemplateVariable[];
}

const v = (id: string, snippet: string): TemplateVariable => ({ id, snippet });

export const COMMON_REFERENCE: readonly TemplateReferenceGroup[] = [
  {
    id: 'commands',
    items: [
      v('bold', '{{#bold}}text{{/bold}}'),
      v('center', '{{#center}}text{{/center}}'),
      v('right', '{{#right}}text{{/right}}'),
      v('big', '{{#big}}text{{/big}}'),
      v('cols', '{{#cols}}left|right{{/cols}}'),
      v('qr', '{{#qr}}{{qr_content}}{{/qr}}'),
      v('rule', '{{rule}}'),
      v('cut', '{{cut}}'),
      v('drawer', '{{drawer}}'),
      v('logo', '{{{logo}}}'),
    ],
  },
  {
    id: 'business',
    items: [
      v('legalName', '{{business.legal_name}}'),
      v('tradeName', '{{business.trade_name}}'),
      v('taxId', '{{business.tax_id}}'),
      v('address', '{{business.address}}'),
      v('city', '{{business.city}}'),
    ],
  },
];

export const RECEIPT_REFERENCE: readonly TemplateReferenceGroup[] = [
  ...COMMON_REFERENCE,
  {
    id: 'sale',
    items: [
      v('ticketNumber', '{{ticket_number}}'),
      v('issuedAt', '{{issued_at}}'),
      v('cashier', '{{cashier}}'),
      v('register', '{{register}}'),
      v('customerName', '{{customer.name}}'),
      v('customerDocument', '{{customer.document}}'),
      v('subtotal', '{{subtotal}}'),
      v('discountTotal', '{{discount_total}}'),
      v('total', '{{symbol}}{{total}}'),
      v('roundingAdjustment', '{{rounding_adjustment}}'),
      v('changeTotal', '{{change_total}}'),
    ],
  },
  {
    id: 'lists',
    items: [
      v('lines', '{{#lines}}{{name}} {{quantity}} x {{unit_price}} {{total}}{{/lines}}'),
      v('taxes', '{{#taxes}}{{name}} {{rate}} {{amount}}{{/taxes}}'),
      v('payments', '{{#payments}}{{method}} {{amount}}{{/payments}}'),
    ],
  },
  {
    id: 'flags',
    items: [
      v('hasCustomer', '{{#has_customer}}...{{/has_customer}}'),
      v('isVoided', '{{#is_voided}}{{void_legend}}{{/is_voided}}'),
      v('isCopy', '{{#is_copy}}COPIA No. {{reprint_number}}{{/is_copy}}'),
      v('hasChange', '{{#has_change}}...{{/has_change}}'),
    ],
  },
];

export const Z_REPORT_REFERENCE: readonly TemplateReferenceGroup[] = [
  ...COMMON_REFERENCE,
  {
    id: 'session',
    items: [
      v('sessionRegister', '{{session.register}}'),
      v('sessionNumber', '{{session.number}}'),
      v('openedAt', '{{session.opened_at}}'),
      v('closedAt', '{{session.closed_at}}'),
      v('openedBy', '{{session.opened_by}}'),
      v('salesCount', '{{sales.count}}'),
      v('salesGross', '{{symbol}}{{sales.gross}}'),
    ],
  },
];

export function referenceFor(type: string): readonly TemplateReferenceGroup[] {
  if (type === 'RECEIPT') return RECEIPT_REFERENCE;
  if (type === 'Z_REPORT') return Z_REPORT_REFERENCE;
  return COMMON_REFERENCE;
}
