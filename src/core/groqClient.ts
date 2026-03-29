import Groq from 'groq-sdk';
import type { DebugLogFn } from './logger.js';
import { INVOICE_SYSTEM_PROMPT, buildInvoiceUserText } from './invoicePrompts.js';

/** Groq-supported multimodal model (replaces decommissioned llama-3.2-*-vision-preview). @see https://console.groq.com/docs/vision */
export const DEFAULT_GROQ_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
] as const;

/**
 * Run Groq vision chat with model fallback (e.g. rate limits).
 *
 * @param processedImage - Preprocessed image buffer (JPEG/PNG bytes).
 * @param apiKey - Groq API key.
 * @param models - Optional model ids; defaults to Llama 4 Scout vision.
 * @param debugLog - Optional step logging (stderr).
 * @param userHint - Optional extra instructions (e.g. benchmark feedback from previous OCR attempt).
 * @returns Raw assistant message string (expected to be JSON).
 */
export async function extractInvoiceWithGroq(
  processedImage: Buffer,
  apiKey: string,
  models: string[] = [...DEFAULT_GROQ_MODELS],
  debugLog?: DebugLogFn,
  userHint?: string,
): Promise<string> {
  const client = new Groq({ apiKey });
  const base64 = processedImage.toString('base64');
  const dataUrl = `data:image/jpeg;base64,${base64}`;

  for (const model of models) {
    try {
      debugLog?.('groq_request', {
        model,
        imageBase64Chars: base64.length,
        jpegBytes: processedImage.length,
      });

      const userText = buildInvoiceUserText(userHint);

      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: INVOICE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: userText,
              },
              {
                type: 'image_url',
                image_url: { url: dataUrl },
              },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 4096,
        response_format: { type: 'json_object' },
      });

      const text = completion.choices[0]?.message?.content;
      if (!text || text.trim() === '') {
        throw new Error('Empty response content from Groq');
      }

      debugLog?.('groq_response', {
        model,
        chars: text.length,
        preview: text.slice(0, 1200),
      });

      return text;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      debugLog?.('groq_model_failed', { model, error: msg });
      console.warn(
        `[simple_shopee_ocr] Groq model "${model}" failed (${msg}). Trying next model if available.`,
      );
    }
  }

  throw new Error('[simple_shopee_ocr] All Groq models failed.');
}
