import { GoogleGenerativeAI } from '@google/generative-ai';
import type { DebugLogFn } from './logger.js';
import { INVOICE_SYSTEM_PROMPT, buildInvoiceUserText } from './invoicePrompts.js';

/**
 * Model mặc định (ổn định, multimodal). `gemini-2.0-flash` đã deprecated cho API key mới.
 * @see https://ai.google.dev/gemini-api/docs/models
 */
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * Vision OCR qua Google Gemini (Google AI Studio key).
 */
export async function extractInvoiceWithGemini(
  processedImage: Buffer,
  apiKey: string,
  options?: {
    model?: string;
    debugLog?: DebugLogFn;
    userHint?: string;
  },
): Promise<string> {
  const modelName =
    options?.model?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_GEMINI_MODEL;

  const maxOut = (() => {
    const raw = process.env.GEMINI_MAX_OUTPUT_TOKENS?.trim();
    if (raw) {
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && n >= 256 && n <= 8192) {
        return n;
      }
    }
    /** JSON hoá đơn nhỏ; giới hạn hợp lý giúp phản hồi nhanh hơn so với 8192 mặc định cũ */
    return 4096;
  })();

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    systemInstruction: INVOICE_SYSTEM_PROMPT,
    generationConfig: {
      temperature: 0,
      maxOutputTokens: maxOut,
      responseMimeType: 'application/json',
    },
  });

  const base64 = processedImage.toString('base64');
  const userText = buildInvoiceUserText(options?.userHint);

  options?.debugLog?.('gemini_request', {
    model: modelName,
    maxOutputTokens: maxOut,
    jpegBytes: processedImage.length,
    base64Chars: base64.length,
  });

  const result = await model.generateContent([
    { text: userText },
    {
      inlineData: {
        mimeType: 'image/jpeg',
        data: base64,
      },
    },
  ]);

  const text = result.response.text();
  if (!text || text.trim() === '') {
    throw new Error('[simple_shopee_ocr] Empty response from Gemini');
  }

  options?.debugLog?.('gemini_response', {
    model: modelName,
    chars: text.length,
    preview: text.slice(0, 1200),
  });

  return text;
}
