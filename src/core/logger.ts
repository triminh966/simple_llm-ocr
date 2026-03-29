const PREFIX = '[simple_shopee_ocr]';

export type DebugLogFn = (phase: string, detail: Record<string, unknown>) => void;

/** Gửi log debug ra stderr để không lẫn stdout (JSON). */
export function createDebugLogger(enabled: boolean | undefined): DebugLogFn {
  if (!enabled) {
    return () => {};
  }
  return (phase, detail) => {
    const line = `${PREFIX} [${phase}] ${JSON.stringify(detail)}`;
    console.error(line);
  };
}
