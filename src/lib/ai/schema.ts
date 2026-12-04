import { z } from 'zod';
import { Type } from '@google/genai';

/** Schema "estrazione-v2.2": quello che il modello DEVE restituire.
 *  Doppia difesa: responseSchema lato Gemini + validazione zod lato server. */
export const ExtractedItem = z.object({
  id: z.string().nullable(),
  catalogo_id: z.string().nullable(),
  descr_libera: z.string().nullable(),
  unita: z.string(),
  qta: z.union([z.number(), z.string()]).nullable(),    // tollerato come testo: lo normalizza parseQty
  numero_incerto: z.boolean().default(false),
  prezzo_dettato: z.union([z.number(), z.string()]).nullable(),
  evidenza: z.string().default(''),
  confermata: z.boolean().default(false),
  modificata: z.boolean().default(false),
});

export const Extraction = z.object({
  trascrizione: z.string().default(''),
  oggetto: z.string().nullable(),
  tipo_cliente: z.enum(['privato', 'azienda', 'condominio']).nullable(),
  cliente: z.object({
    nome: z.string().nullable(), indirizzo: z.string().nullable(),
    citta: z.string().nullable(), telefono: z.string().nullable(),
  }),
  voci: z.array(ExtractedItem).max(30),
  rimosse: z.array(z.string()).default([]),
  domande: z.array(z.string()).max(5).default([]),
});
export type Extraction = z.infer<typeof Extraction>;

const S = { type: Type.STRING }, SN = { type: Type.STRING, nullable: true };
/** Stesso schema nel formato OpenAPI di Gemini (responseSchema). */
export const geminiResponseSchema = {
  type: Type.OBJECT,
  required: ['trascrizione', 'oggetto', 'tipo_cliente', 'cliente', 'voci', 'rimosse', 'domande'],
  properties: {
    trascrizione: S,
    oggetto: SN,
    tipo_cliente: { type: Type.STRING, nullable: true, enum: ['privato', 'azienda', 'condominio'] },
    cliente: { type: Type.OBJECT, required: ['nome', 'indirizzo', 'citta', 'telefono'],
      properties: { nome: SN, indirizzo: SN, citta: SN, telefono: SN } },
    voci: { type: Type.ARRAY, items: { type: Type.OBJECT,
      required: ['id', 'catalogo_id', 'descr_libera', 'unita', 'qta', 'numero_incerto', 'prezzo_dettato', 'evidenza', 'confermata', 'modificata'],
      properties: {
        id: SN, catalogo_id: SN, descr_libera: SN,
        unita: { type: Type.STRING, enum: ['Mq', 'Ml', 'A corpo', 'gg', 'Q.tà', 'Pezzo'] },
        qta: { type: Type.NUMBER, nullable: true }, numero_incerto: { type: Type.BOOLEAN },
        prezzo_dettato: { type: Type.NUMBER, nullable: true }, evidenza: S,
        confermata: { type: Type.BOOLEAN }, modificata: { type: Type.BOOLEAN },
      } } },
    rimosse: { type: Type.ARRAY, items: S },
    domande: { type: Type.ARRAY, items: S },
  },
} as const;
