import { describe, it, expect, vi, beforeEach } from 'vitest';

const { groqCreateMock } = vi.hoisted(() => ({
  groqCreateMock: vi.fn(),
}));

vi.mock('groq-sdk', () => ({
  default: class MockGroq {
    chat = {
      completions: {
        create: groqCreateMock,
      },
    };

    constructor(_opts?: { apiKey?: string }) {}
  },
}));

import sharp from 'sharp';
import {
  parseVndAmount,
  parseGrams,
  parseGroqInvoiceJson,
  extractJsonObjectString,
  SimpleLlmOcrParseError,
} from '../src/core/dataParser.js';
import { preprocessInvoiceImage } from '../src/core/imageProcessor.js';
import { extractInvoiceWithGroq } from '../src/core/groqClient.js';

const validPayload = {
  ma_van_don: 'SPXVN123',
  ma_don_hang: '250329ABC',
  ngay_dat_hang: '2025-03-29',
  nguoi_nhan: { ten: 'Nguyen Van A', dia_chi: 'Ha Noi' },
  van_chuyen: { ten_tren_nhan: 'SPX Express', loai: 'SPX_SHOPEE' },
  don_hang: {
    danh_sach_san_pham: [{ ten_san_pham: 'Item 1', so_luong: 2 }],
    ghi_chu: null,
  },
  khoi_luong_toi_da_gram: '7,100 g',
  tai_chinh: { tien_thu_nguoi_nhan: '76,460 VND' },
};

describe('parseGrams', () => {
  it('parses comma-separated gram strings', () => {
    expect(parseGrams('7,100 g')).toBe(7100);
  });
});

describe('parseVndAmount', () => {
  it('parses comma-separated VND strings', () => {
    expect(parseVndAmount('76,460 VND')).toBe(76460);
  });

  it('returns integers for numeric input', () => {
    expect(parseVndAmount(76460.4)).toBe(76460);
  });

  it('returns null for empty or non-numeric strings', () => {
    expect(parseVndAmount('')).toBe(null);
    expect(parseVndAmount(null)).toBe(null);
  });
});

describe('extractJsonObjectString', () => {
  it('strips markdown fences', () => {
    const raw = '```json\n{"a":1}\n```';
    expect(extractJsonObjectString(raw)).toBe('{"a":1}');
  });

  it('extracts first JSON object from noisy text', () => {
    const raw = 'Here you go: {"x": true} trailing';
    expect(extractJsonObjectString(raw)).toBe('{"x": true}');
  });
});

describe('parseGroqInvoiceJson', () => {
  it('parses and validates a full invoice JSON string', () => {
    const text = JSON.stringify(validPayload);
    const result = parseGroqInvoiceJson(text);
    expect(result.tai_chinh.tien_thu_nguoi_nhan).toBe(76460);
    expect(result.khoi_luong_toi_da_gram).toBe(7100);
    expect(result.van_chuyen.loai).toBe('SPX_SHOPEE');
    expect(result.don_hang.danh_sach_san_pham[0].ten_san_pham).toBe('Item 1');
  });

  it('throws SimpleLlmOcrParseError on malformed JSON', () => {
    expect(() => parseGroqInvoiceJson('not json')).toThrow(SimpleLlmOcrParseError);
  });

  it('throws on validation failure', () => {
    expect(() =>
      parseGroqInvoiceJson(JSON.stringify({ invalid: true })),
    ).toThrow(SimpleLlmOcrParseError);
  });
});

describe('preprocessInvoiceImage', () => {
  it('returns a JPEG buffer and respects max width', async () => {
    const input = await sharp({
      create: {
        width: 2000,
        height: 400,
        channels: 3,
        background: { r: 200, g: 180, b: 160 },
      },
    })
      .png()
      .toBuffer();

    const out = await preprocessInvoiceImage(input);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBeLessThanOrEqual(2048);
  });
});

describe('extractInvoiceWithGroq', () => {
  beforeEach(() => {
    groqCreateMock.mockReset();
  });

  it('uses the first model when it succeeds', async () => {
    groqCreateMock.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify(validPayload) } }],
    });

    const buf = Buffer.from('fake');
    const text = await extractInvoiceWithGroq(buf, 'test-key', [
      'model-a',
      'model-b',
    ]);

    expect(text).toContain('ma_van_don');
    expect(groqCreateMock).toHaveBeenCalledTimes(1);
    expect(groqCreateMock.mock.calls[0][0]).toMatchObject({ model: 'model-a' });
  });

  it('falls back to the next model on failure', async () => {
    groqCreateMock
      .mockRejectedValueOnce(new Error('429'))
      .mockResolvedValueOnce({
        choices: [{ message: { content: JSON.stringify(validPayload) } }],
      });

    const buf = Buffer.from('fake');
    await extractInvoiceWithGroq(buf, 'test-key', ['model-a', 'model-b']);

    expect(groqCreateMock).toHaveBeenCalledTimes(2);
    expect(groqCreateMock.mock.calls[1][0]).toMatchObject({ model: 'model-b' });
  });

  it('throws the canonical error when all models fail', async () => {
    groqCreateMock.mockRejectedValue(new Error('fail'));

    await expect(
      extractInvoiceWithGroq(Buffer.from('x'), 'k', ['m1', 'm2']),
    ).rejects.toThrow('[simple_shopee_ocr] All Groq models failed.');
  });
});
