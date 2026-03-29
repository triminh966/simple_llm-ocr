/**
 * Chạy thử OCR với ảnh tests/sample1.png.
 * Mặc định Gemini (GEMINI_API_KEY); Groq khi OCR_PROVIDER=groq (GROQ_API_KEY).
 * Nếu Gemini lỗi: fallback Groq khi có GROQ_API_KEY (xem OCR_GROQ_FALLBACK trong .env.example).
 *
 * Tốc độ: mặc định **một lần** vision (nhanh). Hai lần (refinement như benchmark):
 *   SIMPLE_LLM_OCR_REFINEMENT=1 npm run sample
 * Thu nhỏ ảnh trước khi gửi (đổi độ chính xác / tốc độ): OCR_MAX_IMAGE_EDGE=1536
 *
 * Debug log (stderr): SIMPLE_LLM_OCR_DEBUG=1
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeInvoice } from '../src/index.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const imagePath = join(__dirname, '../tests/sample1.png');

const useGroqOnly = process.env.OCR_PROVIDER?.toLowerCase() === 'groq';
const apiKey = useGroqOnly
  ? process.env.GROQ_API_KEY?.trim()
  : process.env.GEMINI_API_KEY?.trim();

if (!apiKey) {
  console.error(
    useGroqOnly
      ? [
          'Thiếu GROQ_API_KEY (khi OCR_PROVIDER=groq).',
          '',
          '  GROQ_API_KEY=gsk_...',
          '  OCR_PROVIDER=groq',
        ].join('\n')
      : [
          'Thiếu GEMINI_API_KEY (mặc định Gemini).',
          '',
          '  GEMINI_API_KEY=...',
          '',
          'Chỉ Groq: OCR_PROVIDER=groq và GROQ_API_KEY=...',
        ].join('\n'),
  );
  process.exit(1);
}

const image = readFileSync(imagePath);
const debug =
  process.env.SIMPLE_LLM_OCR_DEBUG === '1' ||
  process.env.SIMPLE_LLM_OCR_DEBUG === 'true';

const result = await analyzeInvoice({
  image,
  apiKey,
  provider: useGroqOnly ? 'groq' : 'gemini',
  debug,
});

console.log(JSON.stringify(result, null, 2));
