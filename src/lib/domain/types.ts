/** Tipi di dominio del Segretario Digitale. Importi sempre in centesimi interi. */
export const UNITS = ['Mq', 'Ml', 'A corpo', 'gg', 'Q.tà', 'Pezzo'] as const;
export type Unit = (typeof UNITS)[number];
export const VAT_RATES = [22, 10, 4, 0] as const;
export type VatRate = (typeof VAT_RATES)[number];
export const CLIENT_TYPES = ['privato', 'azienda', 'condominio'] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export interface CatalogItem {
  code: string;            // es. "v001": l'id che il prompt mostra al modello
  category: string;
  unit: Unit;
  descrShort: string;
  descrLong: string;
  priceCents: number;
  minCents?: number;
  maxCents?: number;
  historyCount: number;
  active?: boolean;        // false = nascosta (non proposta né riconosciuta)
  custom?: boolean;        // aggiunta dall'utente, non dai preventivi storici
}

export type PriceSource = 'listino' | 'dettato' | 'manuale';

export interface QuoteItem {
  id: string;
  catalogCode: string | null;   // null = voce libera
  descr: string;
  unit: Unit;
  qty: number | null;
  priceCents: number | null;
  vatRate: VatRate;
  priceSource: PriceSource;
  evidence: string;             // frase della dettatura da cui nasce
  needsCheck: boolean;          // proposta AI non ancora confermata
  uncertainNumber: boolean;
  mergeNote?: string;
  mergeParts?: [number, number];
}

export interface Client { nome: string; indirizzo: string; citta: string; telefono: string }

export interface Discount { kind: 'pct' | 'eur'; value: number }   // pct: 0-100 · eur: euro (non centesimi)

export interface QuoteDraft {
  client: Client;
  clientType: ClientType | null;
  subject: string;
  items: QuoteItem[];
  questions: string[];
  discount?: Discount | null;   // sconto sull'imponibile, ripartito per aliquota IVA
  notes?: string;               // note libere stampate nel preventivo (es. "esclusi ponteggi")
}

export const QUOTE_STATUSES = ['bozza', 'inviato', 'accettato', 'rifiutato'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** Dati dell'impresa stampati nel PDF. In prova restano nel browser; nella versione completa in organizations.settings. */
export interface CompanySettings {
  ragioneSociale: string; indirizzo: string; piva: string; telefono: string; email: string;
  iban: string; condizioni: string; validitaGiorni: number;
}
export const DEFAULT_COMPANY: CompanySettings = {
  ragioneSociale: 'Arte e Mestiere', indirizzo: '', piva: '', telefono: '', email: '', iban: '',
  condizioni: 'Eventuali lavorazioni non indicate saranno quotate a parte.',   // le condizioni di pagamento le scrive l'impresa
  validitaGiorni: 30,
};
