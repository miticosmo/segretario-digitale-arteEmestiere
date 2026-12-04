import type { ClientType, VatRate } from './types';

/** Regola IVA per tipo cliente: valore INIZIALE delle voci nuove, sempre modificabile.
 *  Arriva da organizations.settings.iva — da confermare con il commercialista. */
export type VatRule = Record<ClientType | 'default', VatRate>;
export const DEFAULT_VAT_RULE: VatRule = { privato: 10, azienda: 22, condominio: 22, default: 22 };
export const vatFor = (rule: VatRule, t: ClientType | null): VatRate => (t ? rule[t] : rule.default);
