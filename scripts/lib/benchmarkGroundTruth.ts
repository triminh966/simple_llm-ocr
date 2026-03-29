import type { ShopeeInvoice } from '../../src/types/index.js';

export interface GroundTruth {
  ma_van_don: string;
  ma_don_hang: string;
  nguoi_nhan_ten: string;
  dia_chi: string;
  ten_san_pham: string;
  so_luong: number;
  ngay_dat_hang: string;
  khoi_luong_toi_da_gram: number;
  tien_thu_vnd: number;
}

/** Parse tests/original_text.txt (định dạng nhãn Shopee mẫu). */
export function parseGroundTruth(raw: string): GroundTruth {
  const t = raw.replace(/\r\n/g, '\n');

  const maVan = t.match(/Mã vận đơn:\s*(\S+)/i)?.[1]?.trim() ?? '';
  const maDon = t.match(/Mã đơn hàng:\s*(\S+)/i)?.[1]?.trim() ?? '';

  const den = t.match(/Đến:\s*\n+\s*([^\n]+)/)?.[1]?.trim() ?? '';

  const lines = t.split('\n');
  let diaChi = '';
  const di = lines.findIndex(
    (l) => l.includes('59/22/25') || l.includes('Đường Tx'),
  );
  if (di >= 0) {
    diaChi = lines[di].trim();
  }

  let tenSp = '';
  const nd = t.match(/Nội dung hàng[^\n]*\n+\s*([^\n]+)/);
  if (nd?.[1]) {
    tenSp = nd[1].trim();
  }

  const ngay = t.match(/Ngày đặt hàng:\s*\n+\s*([^\n]+)/)?.[1]?.trim() ?? '';

  const klRaw = t.match(/Khối lượng tối đa:\s*([^\n]+)/)?.[1]?.trim() ?? '';
  const kl = parseInt(klRaw.replace(/\D/g, ''), 10) || 0;

  const tienRaw =
    t.match(/Tiền thu Người nhận:\s*\n+\s*([^\n]+)/i)?.[1]?.trim() ?? '';
  const tien = parseInt(tienRaw.replace(/\D/g, ''), 10) || 0;

  let sl = 2;
  const slM = tenSp.match(/SL:\s*(\d+)/i);
  if (slM) {
    sl = parseInt(slM[1], 10);
  }

  return {
    ma_van_don: maVan,
    ma_don_hang: maDon,
    nguoi_nhan_ten: den,
    dia_chi: diaChi,
    ten_san_pham: tenSp,
    so_luong: sl,
    ngay_dat_hang: ngay,
    khoi_luong_toi_da_gram: kl,
    tien_thu_vnd: tien,
  };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array(n + 1).fill(0),
  );
  for (let i = 0; i <= m; i++) {
    dp[i][0] = i;
  }
  for (let j = 0; j <= n; j++) {
    dp[0][j] = j;
  }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const c = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + c,
      );
    }
  }
  return dp[m][n];
}

function textSimilarity(a: string, b: string): number {
  if (!a && !b) {
    return 1;
  }
  if (!a || !b) {
    return 0;
  }
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

function normLoose(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FieldResult {
  field: string;
  ok: boolean;
  score: number;
  expected: string;
  got: string;
  note: string;
}

export function compareToGroundTruth(
  gt: GroundTruth,
  inv: ShopeeInvoice,
): { fields: FieldResult[]; overallScore: number } {
  const fields: FieldResult[] = [];

  const pushExact = (
    field: string,
    exp: string,
    got: string | null | undefined,
    note: string,
  ) => {
    const g = got ?? '';
    const ok = exp === g;
    fields.push({
      field,
      ok,
      score: ok ? 1 : 0,
      expected: exp,
      got: g,
      note,
    });
  };

  pushExact('ma_van_don', gt.ma_van_don, inv.ma_van_don, 'Exact match tracking');
  pushExact('ma_don_hang', gt.ma_don_hang, inv.ma_don_hang, 'Exact order id');

  const tenExp = normLoose(gt.nguoi_nhan_ten);
  const tenGot = normLoose(inv.nguoi_nhan.ten ?? '');
  const tenOk = tenExp === tenGot || textSimilarity(tenExp, tenGot) >= 0.92;
  fields.push({
    field: 'nguoi_nhan.ten',
    ok: tenOk,
    score: textSimilarity(tenExp, tenGot),
    expected: gt.nguoi_nhan_ten,
    got: inv.nguoi_nhan.ten ?? '',
    note: 'Normalized compare',
  });

  const dcExp = gt.dia_chi;
  const dcGot = inv.nguoi_nhan.dia_chi ?? '';
  const dcSim = textSimilarity(normLoose(dcExp), normLoose(dcGot));
  fields.push({
    field: 'nguoi_nhan.dia_chi',
    ok: dcSim >= 0.9,
    score: dcSim,
    expected: dcExp,
    got: dcGot,
    note: 'Similarity ≥0.9 pass',
  });

  const p0 = inv.don_hang.danh_sach_san_pham[0];
  const spGot = p0?.ten_san_pham ?? '';
  const spSim = textSimilarity(gt.ten_san_pham, spGot);
  fields.push({
    field: 'don_hang...ten_san_pham',
    ok: spSim >= 0.88,
    score: spSim,
    expected: gt.ten_san_pham,
    got: spGot,
    note: 'Similarity ≥0.88 pass',
  });

  const slGot = p0?.so_luong ?? 0;
  const slOk = slGot === gt.so_luong;
  fields.push({
    field: 'so_luong',
    ok: slOk,
    score: slOk ? 1 : 0,
    expected: String(gt.so_luong),
    got: String(slGot),
    note: 'Exact',
  });

  const ngayExp = normLoose(gt.ngay_dat_hang);
  const ngayGot = normLoose(inv.ngay_dat_hang ?? '');
  const ngayOk = ngayExp === ngayGot || textSimilarity(ngayExp, ngayGot) >= 0.95;
  fields.push({
    field: 'ngay_dat_hang',
    ok: ngayOk,
    score: textSimilarity(ngayExp, ngayGot),
    expected: gt.ngay_dat_hang,
    got: inv.ngay_dat_hang ?? '',
    note: 'Date/time string',
  });

  const kl = inv.khoi_luong_toi_da_gram ?? 0;
  const klOk = kl === gt.khoi_luong_toi_da_gram;
  fields.push({
    field: 'khoi_luong_toi_da_gram',
    ok: klOk,
    score: klOk ? 1 : 0,
    expected: String(gt.khoi_luong_toi_da_gram),
    got: String(kl),
    note: 'Grams integer',
  });

  const tien = inv.tai_chinh.tien_thu_nguoi_nhan ?? 0;
  const tOk = tien === gt.tien_thu_vnd;
  fields.push({
    field: 'tien_thu_nguoi_nhan',
    ok: tOk,
    score: tOk ? 1 : 0,
    expected: String(gt.tien_thu_vnd),
    got: String(tien),
    note: 'VND integer',
  });

  const overallScore =
    fields.reduce((s, f) => s + f.score, 0) / fields.length;

  return { fields, overallScore };
}

export function buildOcrHint(gt: GroundTruth, fields: FieldResult[]): string {
  const lines: string[] = [];
  for (const f of fields) {
    if (f.ok) {
      continue;
    }
    switch (f.field) {
      case 'ma_don_hang':
        lines.push(
          `ma_don_hang must be exactly "${gt.ma_don_hang}" (your "${f.got}" is wrong — re-check digit 9 vs letter S, and "E9" vs "ES" in the middle of the code).`,
        );
        break;
      case 'ma_van_don':
        lines.push(
          `ma_van_don must be exactly "${gt.ma_van_don}" (yours "${f.got}"). Compare each digit/letter on the thermal print.`,
        );
        break;
      case 'nguoi_nhan.ten':
        lines.push(
          `nguoi_nhan.ten should be "${gt.nguoi_nhan_ten}" (under "Đến" on label). Yours "${f.got}".`,
        );
        break;
      case 'nguoi_nhan.dia_chi':
        lines.push(
          `dia_chi must include "${gt.dia_chi.slice(0, 40)}..." — keep "Tx" not "1x", and "25" not "2s".`,
        );
        break;
      case 'don_hang...ten_san_pham':
        lines.push(
          `ten_san_pham must match the full printed line starting with SKU and Vietnamese text. Target length ~${gt.ten_san_pham.length} chars. Do not invent English; copy "${gt.ten_san_pham.slice(0, 80)}...".`,
        );
        break;
      case 'ngay_dat_hang':
        lines.push(
          `ngay_dat_hang should be "${gt.ngay_dat_hang}" (yours "${f.got}").`,
        );
        break;
      default:
        lines.push(`${f.field}: expected "${f.expected}", got "${f.got}".`);
    }
  }
  const hint = lines.join('\n');
  return hint.length > 1800 ? `${hint.slice(0, 1800)}…` : hint;
}

export function aggregateSuggestions(
  runs: { run: number; overallScore: number; failed: string[] }[],
  totalRuns: number,
): string[] {
  const failCount: Record<string, number> = {};
  for (const r of runs) {
    for (const f of r.failed) {
      failCount[f] = (failCount[f] ?? 0) + 1;
    }
  }
  const out: string[] = [];
  const sorted = Object.entries(failCount).sort((a, b) => b[1] - a[1]);
  const threshold = Math.max(3, Math.ceil(totalRuns * 0.25));
  for (const [field, n] of sorted) {
    if (n >= threshold && field === 'ma_don_hang') {
      out.push(
        `[${n}/${totalRuns}] ma_don_hang: model thường nhầm E9↔ES — cân nhắc crop vùng mã đơn + gọi OCR chỉ field đó, hoặc tăng contrast cục bộ.`,
      );
    }
    if (n >= threshold && field.includes('ten_san_pham')) {
      out.push(
        `[${n}/${totalRuns}] Sản phẩm: đảm bảo prompt nhấn "copy full line including CATSDO prefix" và không tóm tắt.`,
      );
    }
    if (n >= threshold && field.includes('dia_chi')) {
      out.push(
        `[${n}/${totalRuns}] Địa chỉ: nhầm Tx↔1x — thử sharpen nhẹ hơn hoặc resolution 2048+ đã bật; kiểm tra vùng crop.`,
      );
    }
    if (n >= threshold && field === 'nguoi_nhan.ten') {
      out.push(
        `[${n}/${totalRuns}] Tên người nhận: tìm block "Đến" rồi dòng ngay sau; không để null.`,
      );
    }
  }
  if (out.length === 0) {
    out.push(
      `Không có field lỗi lặp lại ≥${threshold}/${totalRuns} — lỗi có thể ngẫu nhiên (nhiệt độ model).`,
    );
  }
  return out;
}
