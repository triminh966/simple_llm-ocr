import sharp from 'sharp';

/**
 * Normalize arbitrary base64 input: strip data-URL prefix if present and return raw base64.
 */
function stripDataUrlBase64(input: string): string {
  const trimmed = input.trim();
  const dataUrlMatch = /^data:image\/[a-zA-Z+]+;base64,/.exec(trimmed);
  if (dataUrlMatch) {
    return trimmed.slice(dataUrlMatch[0].length);
  }
  return trimmed;
}

/**
 * Load image bytes from a Buffer or a base64 string (optionally as a data URL).
 */
function toImageBuffer(image: Buffer | string): Buffer {
  if (Buffer.isBuffer(image)) {
    return image;
  }
  return Buffer.from(stripDataUrlBase64(image), 'base64');
}

/**
 * Preprocess a Shopee label image for vision OCR: grayscale, contrast, optional upscale
 * (ảnh chụp xa → phóng lên giúp model đọc chữ nhỏ), sharpen nhẹ, JPEG.
 *
 * @param image - Raw image bytes or base64 (with or without `data:image/...;base64,` prefix).
 * @returns Processed JPEG buffer suitable for LLM vision input.
 */
function maxEdgeFromEnv(): number {
  const raw = process.env.OCR_MAX_IMAGE_EDGE?.trim();
  if (!raw) {
    return 2048;
  }
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n)) {
    return 2048;
  }
  return Math.min(2048, Math.max(768, n));
}

export async function preprocessInvoiceImage(image: Buffer | string): Promise<Buffer> {
  const input = toImageBuffer(image);
  const maxEdge = maxEdgeFromEnv();

  return sharp(input)
    .grayscale()
    .linear(1.5, 0)
    /** Nhãn nhiệt chụp nhỏ: cho phép upscale tối đa cạnh dài (mặc định 2048; giảm bằng OCR_MAX_IMAGE_EDGE để upload nhanh hơn) */
    .resize({
      width: maxEdge,
      height: maxEdge,
      fit: 'inside',
      withoutEnlargement: false,
    })
    .sharpen({ sigma: 0.8, m1: 0.5, m2: 3 })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}
