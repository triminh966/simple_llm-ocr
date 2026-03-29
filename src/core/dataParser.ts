import { z } from 'zod';
import type { ShopeeInvoice, VanChuyenLoai } from '../types/index.js';

const SYSTEM_TAG = '[simple_shopee_ocr]';

export class SimpleLlmOcrParseError extends Error {
  constructor(message: string) {
    super(`${SYSTEM_TAG} ${message}`);
    this.name = 'SimpleLlmOcrParseError';
  }
}

const CARRIER_LOAI = new Set<VanChuyenLoai>([
  'SPX_SHOPEE',
  'GHN',
  'VIETTEL_POST',
  'VN_POST',
  'KHAC',
]);

function normalizeCarrierLoai(input: unknown): VanChuyenLoai | null {
  if (input === null || input === undefined) {
    return null;
  }
  const s = String(input).trim();
  if (s === '') {
    return null;
  }
  if (CARRIER_LOAI.has(s as VanChuyenLoai)) {
    return s as VanChuyenLoai;
  }
  return 'KHAC';
}

/**
 * Parse Vietnamese currency strings (e.g. "76,460 VND", "76.460 đ") into an integer VND amount.
 */
export function parseVndAmount(input: unknown): number | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.round(input);
  }
  if (typeof input === 'string') {
    const digitsOnly = input.replace(/\D/g, '');
    if (digitsOnly === '') {
      return null;
    }
    return parseInt(digitsOnly, 10);
  }
  return null;
}

/**
 * Parse weight strings like "7,100 g", "7100g", 7100 → integer grams.
 */
export function parseGrams(input: unknown): number | null {
  return parseVndAmount(input);
}

const productSchema = z.object({
  ten_san_pham: z.string(),
  so_luong: z.coerce.number(),
});

const shopeeInvoiceSchema = z.object({
  ma_van_don: z.string().nullable(),
  ma_don_hang: z.string().nullable(),
  ngay_dat_hang: z.string().nullable(),
  nguoi_nhan: z.object({
    ten: z.string().nullable(),
    dia_chi: z.string().nullable(),
  }),
  van_chuyen: z.object({
    ten_tren_nhan: z.string().nullable(),
    loai: z
      .union([z.string(), z.null()])
      .transform((v) => normalizeCarrierLoai(v)),
  }),
  don_hang: z.object({
    danh_sach_san_pham: z.array(productSchema),
    ghi_chu: z.string().nullable(),
  }),
  khoi_luong_toi_da_gram: z
    .union([z.number(), z.string(), z.null()])
    .transform((v) => parseGrams(v)),
  tai_chinh: z.object({
    tien_thu_nguoi_nhan: z
      .union([z.number(), z.string(), z.null()])
      .transform((v) => parseVndAmount(v)),
  }),
});

/**
 * Remove common LLM wrappers: markdown fences and leading/trailing prose outside `{...}`.
 */
/** @internal exported for tests / advanced use */
export function extractJsonObjectString(raw: string): string {
  let s = raw.trim();

  const fence = /^```(?:json)?\s*([\s\S]*?)```$/im.exec(s);
  if (fence) {
    s = fence[1].trim();
  }

  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    s = s.slice(firstBrace, lastBrace + 1);
  }

  return s.trim();
}

/**
 * Parse and validate Groq output into a {@link ShopeeInvoice}.
 *
 * @throws {SimpleLlmOcrParseError} When JSON is invalid or fails Zod validation.
 */
export function parseGroqInvoiceJson(rawText: string): ShopeeInvoice {
  const jsonString = extractJsonObjectString(rawText);

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new SimpleLlmOcrParseError(`Malformed JSON: ${reason}`);
  }

  const result = shopeeInvoiceSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.flatten();
    throw new SimpleLlmOcrParseError(
      `Validation failed: ${JSON.stringify(detail)}`,
    );
  }

  return result.data as ShopeeInvoice;
}
