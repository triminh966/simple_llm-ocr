/**
 * Chạy OCR nhiều lần, so với tests/original_text.txt, in diff + gợi ý cải thiện.
 * Lần 2..N: đưa "ocrHint" từ sai lệch lần trước để model tự điều chỉnh.
 *
 * Usage:
 *   npm run benchmark
 *   $env:BENCHMARK_RUNS="10"; npm run benchmark
 *
 * Mặc định cần GEMINI_API_KEY; chỉ Groq: OCR_PROVIDER=groq + GROQ_API_KEY.
 *
 * Env:
 * - BENCHMARK_REFINEMENT=1 (mặc định): mỗi run gọi analyzeInvoice với refinement (2 lần vision) để ổn định ma_don_hang.
 * - BENCHMARK_REFINEMENT=0: tắt refinement (1 lần vision / run).
 * - BENCHMARK_ORACLE_HINT=1 (mặc định): lần 2+ dùng ground truth từ original_text làm ocrHint (như cũ).
 * - BENCHMARK_ORACLE_HINT=0: không cheat — chỉ refinement + ảnh (giống production không có file gốc).
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeInvoice } from '../src/index.ts';
import {
  aggregateSuggestions,
  buildOcrHint,
  compareToGroundTruth,
  parseGroundTruth,
  type FieldResult,
} from './lib/benchmarkGroundTruth.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

function envBool(name: string, defaultValue: boolean): boolean {
  const v = process.env[name];
  if (v === undefined) {
    return defaultValue;
  }
  return v === '1' || v.toLowerCase() === 'true';
}

async function main() {
  const useGroqOnly = process.env.OCR_PROVIDER?.toLowerCase() === 'groq';
  const apiKey = useGroqOnly
    ? process.env.GROQ_API_KEY?.trim()
    : process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error(
      useGroqOnly
        ? 'Thiếu GROQ_API_KEY (khi OCR_PROVIDER=groq).'
        : 'Thiếu GEMINI_API_KEY (mặc định Gemini). Set OCR_PROVIDER=groq nếu chỉ dùng Groq.',
    );
    process.exit(1);
  }
  const provider = useGroqOnly ? 'groq' : 'gemini';

  const runs = Math.max(
    1,
    Math.min(30, parseInt(process.env.BENCHMARK_RUNS ?? '10', 10) || 10),
  );

  const useRefinement = envBool('BENCHMARK_REFINEMENT', true);
  const useOracleHint = envBool('BENCHMARK_ORACLE_HINT', true);

  const gtPath = join(ROOT, 'tests', 'original_text.txt');
  const raw = readFileSync(gtPath, 'utf-8');
  const gt = parseGroundTruth(raw);

  console.log('=== Ground truth (parsed from tests/original_text.txt) ===');
  console.log(JSON.stringify(gt, null, 2));
  console.log('');
  console.log(
    `=== Benchmark config: provider=${provider}, refinement=${useRefinement} (~2 vision calls/run if true), oracleGroundTruthHint=${useOracleHint} ===`,
  );
  console.log('');

  const imagePath = join(ROOT, 'tests', 'sample1.png');
  const image = readFileSync(imagePath);

  let hint = '';
  const report: {
    run: number;
    overallScore: number;
    failed: string[];
    fields: FieldResult[];
    ocrHintUsed: boolean;
  }[] = [];

  for (let i = 1; i <= runs; i++) {
    const oracleThisRun = useOracleHint && hint;
    console.log(
      `\n──────── Run ${i}/${runs} ${oracleThisRun ? '(oracle ocrHint from previous vs GT)' : '(no oracle hint)'} | refinement=${useRefinement} ────────`,
    );

    const inv = await analyzeInvoice({
      image,
      apiKey,
      provider,
      ocrHint: oracleThisRun ? hint : undefined,
      refinement: useRefinement,
      debug: false,
    });

    const { fields, overallScore } = compareToGroundTruth(gt, inv);
    const failed = fields.filter((f) => !f.ok).map((f) => f.field);

    for (const f of fields) {
      const status = f.ok ? 'OK' : 'FAIL';
      console.log(
        `  [${status}] ${f.field} score=${f.score.toFixed(3)} ${f.note}`,
      );
      if (!f.ok) {
        console.log(
          `       expected: ${f.expected.slice(0, 120)}${f.expected.length > 120 ? '…' : ''}`,
        );
        console.log(
          `       got:      ${f.got.slice(0, 120)}${f.got.length > 120 ? '…' : ''}`,
        );
      }
    }

    console.log(
      `  → overallScore=${overallScore.toFixed(3)} failed=[${failed.join(', ')}]`,
    );

    hint = useOracleHint ? buildOcrHint(gt, fields) : '';
    report.push({
      run: i,
      overallScore,
      failed,
      fields,
      ocrHintUsed: Boolean(oracleThisRun),
    });
  }

  console.log(`\n\n=== Tổng hợp ${runs} lần ===`);
  const avg =
    report.reduce((s, r) => s + r.overallScore, 0) / report.length;
  console.log(`Điểm trung bình (overallScore): ${avg.toFixed(4)}`);
  const best = report.reduce((a, b) =>
    a.overallScore >= b.overallScore ? a : b,
  );
  console.log(
    `Tốt nhất: run ${best.run} score=${best.overallScore.toFixed(4)}`,
  );

  const flatFails = report.flatMap((r) => r.failed);
  const failCount: Record<string, number> = {};
  for (const f of flatFails) {
    failCount[f] = (failCount[f] ?? 0) + 1;
  }
  console.log('\nSố lần fail theo field:');
  console.log(JSON.stringify(failCount, null, 2));

  const runSummaries = report.map((r) => ({
    run: r.run,
    overallScore: r.overallScore,
    failed: r.failed,
  }));
  const suggestions = aggregateSuggestions(runSummaries, runs);
  console.log('\n=== Gợi ý cải thiện (tự động từ thống kê) ===');
  for (const s of suggestions) {
    console.log(s);
  }

  const outPath = join(ROOT, 'tests', 'benchmark-last.json');
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        benchmarkConfig: {
          provider,
          refinement: useRefinement,
          oracleGroundTruthHint: useOracleHint,
          runs,
        },
        groundTruth: gt,
        runs: report.map((r) => ({
          run: r.run,
          overallScore: r.overallScore,
          failed: r.failed,
          ocrHintUsed: r.ocrHintUsed,
          fields: r.fields.map((f) => ({
            field: f.field,
            ok: f.ok,
            score: f.score,
            expected: f.expected,
            got: f.got,
          })),
        })),
        avgOverallScore: avg,
        failCount,
        suggestions,
      },
      null,
      2,
    ),
    'utf-8',
  );
  console.log(`\nĐã ghi chi tiết: ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
