export type ThermalPaperWidth = '58mm' | '80mm';
export type BarcodeSuffix = 'Enter' | 'Tab';

export interface TerminalPrinterConfig {
  printerName: string;
  paperWidth: ThermalPaperWidth;
  autoPrintReceipt: boolean;
  autoOpenDrawer: boolean;
  copies: 1 | 2;
  /** Optional footer printed on thermal slips. */
  receiptFooter: string;
}

export interface TerminalScannerConfig {
  enabled: boolean;
  suffix: BarcodeSuffix;
  minLength: number;
  maxIntervalMs: number;
}

export interface TerminalHardwareConfig {
  printer: TerminalPrinterConfig;
  scanner: TerminalScannerConfig;
  updatedAt?: string;
}

const STORAGE_KEY = 'lodgecore.spa.terminal_hardware.v1';

export const DEFAULT_TERMINAL_HARDWARE_CONFIG: TerminalHardwareConfig = {
  printer: {
    printerName: '',
    paperWidth: '80mm',
    autoPrintReceipt: true,
    autoOpenDrawer: true,
    copies: 1,
    receiptFooter: 'Thank you for visiting us!',
  },
  scanner: {
    enabled: true,
    suffix: 'Enter',
    minLength: 4,
    maxIntervalMs: 65,
  },
};

export function loadTerminalHardwareConfig(): TerminalHardwareConfig {
  if (typeof window === 'undefined') {
    return DEFAULT_TERMINAL_HARDWARE_CONFIG;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TERMINAL_HARDWARE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<TerminalHardwareConfig>;
    return {
      printer: {
        printerName:
          typeof parsed.printer?.printerName === 'string'
            ? parsed.printer.printerName
            : DEFAULT_TERMINAL_HARDWARE_CONFIG.printer.printerName,
        paperWidth: parsed.printer?.paperWidth === '58mm' ? '58mm' : '80mm',
        autoPrintReceipt:
          typeof parsed.printer?.autoPrintReceipt === 'boolean'
            ? parsed.printer.autoPrintReceipt
            : DEFAULT_TERMINAL_HARDWARE_CONFIG.printer.autoPrintReceipt,
        autoOpenDrawer:
          typeof parsed.printer?.autoOpenDrawer === 'boolean'
            ? parsed.printer.autoOpenDrawer
            : DEFAULT_TERMINAL_HARDWARE_CONFIG.printer.autoOpenDrawer,
        copies: parsed.printer?.copies === 2 ? 2 : 1,
        receiptFooter:
          typeof parsed.printer?.receiptFooter === 'string'
            ? parsed.printer.receiptFooter
            : DEFAULT_TERMINAL_HARDWARE_CONFIG.printer.receiptFooter,
      },
      scanner: {
        enabled:
          typeof parsed.scanner?.enabled === 'boolean'
            ? parsed.scanner.enabled
            : DEFAULT_TERMINAL_HARDWARE_CONFIG.scanner.enabled,
        suffix: parsed.scanner?.suffix === 'Tab' ? 'Tab' : 'Enter',
        minLength: clampNumber(
          parsed.scanner?.minLength,
          2,
          24,
          DEFAULT_TERMINAL_HARDWARE_CONFIG.scanner.minLength,
        ),
        maxIntervalMs: clampNumber(
          parsed.scanner?.maxIntervalMs,
          15,
          250,
          DEFAULT_TERMINAL_HARDWARE_CONFIG.scanner.maxIntervalMs,
        ),
      },
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return DEFAULT_TERMINAL_HARDWARE_CONFIG;
  }
}

export function saveTerminalHardwareConfig(
  config: TerminalHardwareConfig,
): TerminalHardwareConfig {
  const next: TerminalHardwareConfig = {
    printer: {
      ...config.printer,
      printerName: config.printer.printerName.trim(),
      paperWidth: config.printer.paperWidth === '58mm' ? '58mm' : '80mm',
      copies: config.printer.copies === 2 ? 2 : 1,
      receiptFooter: config.printer.receiptFooter.trim(),
    },
    scanner: {
      ...config.scanner,
      suffix: config.scanner.suffix === 'Tab' ? 'Tab' : 'Enter',
      minLength: clampNumber(config.scanner.minLength, 2, 24, 4),
      maxIntervalMs: clampNumber(config.scanner.maxIntervalMs, 15, 250, 65),
    },
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('lodgecore:terminal-hardware-updated', { detail: next }));
  }
  return next;
}

export function resetTerminalHardwareConfig(): TerminalHardwareConfig {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(
      new CustomEvent('lodgecore:terminal-hardware-updated', {
        detail: DEFAULT_TERMINAL_HARDWARE_CONFIG,
      }),
    );
  }
  return DEFAULT_TERMINAL_HARDWARE_CONFIG;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
