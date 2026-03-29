import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGroundTruth } from '../scripts/lib/benchmarkGroundTruth.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('parseGroundTruth', () => {
  it('parses tests/original_text.txt consistently', () => {
    const raw = readFileSync(join(__dirname, 'original_text.txt'), 'utf-8');
    const gt = parseGroundTruth(raw);
    expect(gt.ma_don_hang).toBe('250708KK2E9SEF');
    expect(gt.ma_van_don).toBe('SPXVN056097265627');
    expect(gt.nguoi_nhan_ten).toBe('mia mia');
    expect(gt.dia_chi).toContain('59/22/25');
    expect(gt.dia_chi).toContain('Tx 22');
    expect(gt.tien_thu_vnd).toBe(76460);
    expect(gt.khoi_luong_toi_da_gram).toBe(7100);
    expect(gt.so_luong).toBe(2);
    expect(gt.ngay_dat_hang).toContain('2025');
    expect(gt.ten_san_pham).toContain('CATSDO');
  });
});
