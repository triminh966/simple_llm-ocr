import { preprocessInvoiceImage } from './core/imageProcessor.js';
import {
  extractInvoiceWithGroq,
  DEFAULT_GROQ_MODELS,
} from './core/groqClient.js';
import { extractInvoiceWithGemini } from './core/geminiClient.js';
import { parseGroqInvoiceJson } from './core/dataParser.js';
import { createDebugLogger } from './core/logger.js';
import type { DebugLogFn } from './core/logger.js';
import type { ShopeeInvoice } from './types/index.js';

export type {
  ShopeeInvoice,
  ShopeeInvoiceProduct,
  VanChuyenLoai,
} from './types/index.js';
export { preprocessInvoiceImage } from './core/imageProcessor.js';
export {
  extractInvoiceWithGroq,
  DEFAULT_GROQ_MODELS,
} from './core/groqClient.js';
export { extractInvoiceWithGemini } from './core/geminiClient.js';
export {
  parseGroqInvoiceJson,
  parseVndAmount,
  parseGrams,
  extractJsonObjectString,
  SimpleLlmOcrParseError,
} from './core/dataParser.js';
export { createDebugLogger } from './core/logger.js';
export type { DebugLogFn } from './core/logger.js';

/** Engine vision: Groq (Llama 4 Scout) hoặc Google Gemini. */
export type OcrProvider = 'groq' | 'gemini';

function resolveGroqModels(explicit?: string[]): string[] {
  if (explicit && explicit.length > 0) {
    return [...explicit];
  }
  const raw = process.env.GROQ_MODELS?.trim();
  if (!raw) {
    return [...DEFAULT_GROQ_MODELS];
  }
  const parsed = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_GROQ_MODELS];
}

function groqFallbackEnabled(): boolean {
  const v = process.env.OCR_GROQ_FALLBACK?.toLowerCase();
  if (v === '0' || v === 'false' || v === 'no') {
    return false;
  }
  return true;
}

function imageInputMeta(image: Buffer | string): Record<string, unknown> {
  if (Buffer.isBuffer(image)) {
    return { kind: 'buffer', bytes: image.length };
  }
  const trimmed = image.trim();
  const b64 = trimmed.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  return {
    kind: 'base64_string',
    approxBytes: Math.floor((b64.length * 3) / 4),
    chars: b64.length,
  };
}

function resolveProvider(explicit?: OcrProvider): OcrProvider {
  if (explicit) {
    return explicit;
  }
  const e = process.env.OCR_PROVIDER?.toLowerCase();
  if (e === 'groq') {
    return 'groq';
  }
  return 'gemini';
}

type VisionEngine = 'gemini' | 'groq';

async function extractVisionJsonMaybeGroqFallback(
  processed: Buffer,
  primary: OcrProvider,
  opts: {
    primaryApiKey: string;
    groqApiKey?: string;
    groqModels: string[];
    debugLog: DebugLogFn;
    userHint?: string;
  },
): Promise<{ rawText: string; engine: VisionEngine }> {
  if (primary === 'groq') {
    const rawText = await extractVisionJson(processed, 'groq', {
      apiKey: opts.primaryApiKey,
      models: opts.groqModels,
      debugLog: opts.debugLog,
      userHint: opts.userHint,
    });
    return { rawText, engine: 'groq' };
  }

  try {
    const rawText = await extractVisionJson(processed, 'gemini', {
      apiKey: opts.primaryApiKey,
      debugLog: opts.debugLog,
      userHint: opts.userHint,
    });
    return { rawText, engine: 'gemini' };
  } catch (err) {
    const groqKey = opts.groqApiKey?.trim();
    if (!groqFallbackEnabled() || !groqKey) {
      throw err;
    }
    opts.debugLog('gemini_failed_try_groq_fallback', {
      reason: err instanceof Error ? err.message : String(err),
      models: opts.groqModels,
    });
    const rawText = await extractVisionJson(processed, 'groq', {
      apiKey: groqKey,
      models: opts.groqModels,
      debugLog: opts.debugLog,
      userHint: opts.userHint,
    });
    return { rawText, engine: 'groq' };
  }
}

async function extractVisionJson(
  processed: Buffer,
  provider: OcrProvider,
  opts: {
    apiKey: string;
    models?: string[];
    debugLog: DebugLogFn;
    userHint?: string;
  },
): Promise<string> {
  if (provider === 'gemini') {
    return extractInvoiceWithGemini(processed, opts.apiKey, {
      debugLog: opts.debugLog,
      userHint: opts.userHint,
    });
  }
  return extractInvoiceWithGroq(
    processed,
    opts.apiKey,
    opts.models,
    opts.debugLog,
    opts.userHint,
  );
}

/**
 * End-to-end Shopee label OCR: preprocess image → vision LLM (Gemini hoặc Groq) → validate JSON.
 *
 * - **Gemini** (mặc định): `apiKey` = [Google AI Studio](https://aistudio.google.com/apikey). Nếu Gemini lỗi và `OCR_GROQ_FALLBACK` không tắt, thử Groq với `GROQ_API_KEY` + `models` / `GROQ_MODELS`.
 * - **Chỉ Groq**: `provider: 'groq'` hoặc env `OCR_PROVIDER=groq`, `apiKey` = Groq (`gsk_...`).
 *
 * Set `debug: true` (hoặc `SIMPLE_LLM_OCR_DEBUG=1`) để log ra stderr.
 */
export async function analyzeInvoice(options: {
  image: Buffer | string;
  /** Key của provider đã chọn: Gemini khi mặc định / `OCR_PROVIDER=gemini`, Groq khi `provider: 'groq'`. */
  apiKey: string;
  /** Khi primary là Gemini và cần fallback Groq: key Groq (hoặc env `GROQ_API_KEY`). */
  groqApiKey?: string;
  /** `gemini` (mặc định / env) hoặc `groq` khi `OCR_PROVIDER=groq`. */
  provider?: OcrProvider;
  /** Danh sách model Groq (chuỗi fallback trong `extractInvoiceWithGroq`). Áp dụng khi dùng Groq (primary hoặc fallback). */
  models?: string[];
  debug?: boolean;
  ocrHint?: string;
  refinement?: boolean;
}): Promise<ShopeeInvoice> {
  const debugEnabled =
    options.debug === true ||
    process.env.SIMPLE_LLM_OCR_DEBUG === '1' ||
    process.env.SIMPLE_LLM_OCR_DEBUG === 'true';

  const refinementEnvOff =
    process.env.SIMPLE_LLM_OCR_REFINEMENT === '0' ||
    process.env.SIMPLE_LLM_OCR_REFINEMENT === 'false';
  const refinementEnvOn =
    process.env.SIMPLE_LLM_OCR_REFINEMENT === '1' ||
    process.env.SIMPLE_LLM_OCR_REFINEMENT === 'true';
  const refinementEnabled = refinementEnvOff
    ? false
    : refinementEnvOn || options.refinement === true;

  const provider = resolveProvider(options.provider);
  const groqModels = resolveGroqModels(options.models);
  const groqApiKey =
    options.groqApiKey?.trim() || process.env.GROQ_API_KEY?.trim() || undefined;

  const debugLog = createDebugLogger(debugEnabled);
  debugLog('0_input', {
    ...imageInputMeta(options.image),
    provider,
    groqFallback:
      provider === 'gemini' ? groqFallbackEnabled() && Boolean(groqApiKey) : false,
  });

  const processed = await preprocessInvoiceImage(options.image);
  debugLog('1_after_preprocess', {
    jpegBytes: processed.length,
    pipeline:
      'grayscale → linear(1.5) → resize fit inside 2048 (allow upscale) → sharpen → jpeg',
  });

  const firstVision = await extractVisionJsonMaybeGroqFallback(
    processed,
    provider,
    {
      primaryApiKey: options.apiKey,
      groqApiKey,
      groqModels,
      debugLog,
      userHint: options.ocrHint,
    },
  );
  const rawText = firstVision.rawText;
  const visionEngine: VisionEngine = firstVision.engine;

  let parsed = parseGroqInvoiceJson(rawText);
  debugLog('2_after_first_parse', {
    ma_don_hang: parsed.ma_don_hang,
    ma_van_don: parsed.ma_van_don,
    ngay_dat_hang: parsed.ngay_dat_hang,
    nguoi_nhan: parsed.nguoi_nhan,
    van_chuyen: parsed.van_chuyen,
    khoi_luong_toi_da_gram: parsed.khoi_luong_toi_da_gram,
    productsCount: parsed.don_hang.danh_sach_san_pham.length,
    tien_thu: parsed.tai_chinh.tien_thu_nguoi_nhan,
  });

  if (refinementEnabled) {
    const verifyHint = `SECOND PASS — chỉ xác minh mã in trên nhãn (không đoán).
Lần 1 đã đọc: ma_don_hang="${parsed.ma_don_hang ?? ''}", ma_van_don="${parsed.ma_van_don ?? ''}".
Hãy nhìn lại ảnh tại dòng "Mã đơn hàng" và "Mã vận đơn", đọc từng ký tự.
Chú ý: số 9 vs chữ S (E9 vs ES); số 5 vs số 9 (E5 vs E9); không copy máy móc lần 1 nếu ảnh khác.
Trả về đủ JSON theo schema; các field khác vẫn phải khớp ảnh.`;

    const refinementHint = [options.ocrHint?.trim(), verifyHint]
      .filter((s) => s && s.length > 0)
      .join('\n\n---\n\n');

    try {
      const groqKeyForPass =
        visionEngine === 'groq'
          ? provider === 'groq'
            ? options.apiKey
            : groqApiKey
          : undefined;
      const raw2 =
        visionEngine === 'gemini'
          ? await extractVisionJson(processed, 'gemini', {
              apiKey: options.apiKey,
              debugLog,
              userHint: refinementHint,
            })
          : await extractVisionJson(processed, 'groq', {
              apiKey: groqKeyForPass ?? options.apiKey,
              models: groqModels,
              debugLog,
              userHint: refinementHint,
            });
      const parsed2 = parseGroqInvoiceJson(raw2);
      parsed = {
        ...parsed,
        ma_don_hang: parsed2.ma_don_hang,
        ma_van_don: parsed2.ma_van_don,
      };
      debugLog('2b_after_code_refinement', {
        ma_don_hang: parsed.ma_don_hang,
        ma_van_don: parsed.ma_van_don,
      });
    } catch (e) {
      debugLog('2b_refinement_failed', {
        keptFirstPass: true,
        reason: e instanceof Error ? e.message : String(e),
      });
    }
  }

  debugLog('3_final', {
    ma_don_hang: parsed.ma_don_hang,
    ma_van_don: parsed.ma_van_don,
    refinementRan: refinementEnabled,
    provider,
    visionEngine,
  });

  return parsed;
}
