/**
 * So sánh cùng một ảnh: Groq vs Gemini (2 key trong .env).
 *
 *   npm run compare
 *
 * Cần: GROQ_API_KEY, GEMINI_API_KEY
 * Tùy chọn: GEMINI_MODEL=gemini-2.5-flash, OCR_PROVIDER không dùng ở đây (chạy cả hai).
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeInvoice } from '../src/index.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const imagePath = join(__dirname, '../tests/sample1.png');

const groqKey = process.env.GROQ_API_KEY?.trim();
const geminiKey = process.env.GEMINI_API_KEY?.trim();

if (!groqKey || !geminiKey) {
  console.error(
    'Cần cả GROQ_API_KEY và GEMINI_API_KEY trong .env để so sánh.',
  );
  process.exit(1);
}

const image = readFileSync(imagePath);

console.error('=== Groq (meta-llama/llama-4-scout + refinement) ===\n');
const groqResult = await analyzeInvoice({
  image,
  apiKey: groqKey,
  provider: 'groq',
  refinement: true,
  debug: false,
});

console.error('=== Gemini (GEMINI_MODEL hoặc gemini-2.5-flash) + refinement ===\n');
const geminiResult = await analyzeInvoice({
  image,
  apiKey: geminiKey,
  provider: 'gemini',
  refinement: true,
  debug: false,
});

console.log(
  JSON.stringify(
    {
      groq: groqResult,
      gemini: geminiResult,
    },
    null,
    2,
  ),
);
