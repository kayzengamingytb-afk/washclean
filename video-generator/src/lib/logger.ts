const CSI = '\u001b[';
const paint = (code: string, text: string) => `${CSI}${code}m${text}${CSI}0m`;

const dim = (text: string) => paint('2', text);
const bold = (text: string) => paint('1', text);
const green = (text: string) => paint('32', text);
const yellow = (text: string) => paint('33', text);
const red = (text: string) => paint('31', text);
const cyan = (text: string) => paint('36', text);

const startedAt = Date.now();

const elapsed = () => dim(`[${((Date.now() - startedAt) / 1000).toFixed(1).padStart(6)}s]`);

export const logger = {
  step: (label: string, message: string): void =>
    console.log(`${elapsed()} ${cyan(bold(label))} ${message}`),
  info: (message: string): void => console.log(`${elapsed()} ${message}`),
  success: (message: string): void => console.log(`${elapsed()} ${green('OK')} ${message}`),
  warn: (message: string): void => console.warn(`${elapsed()} ${yellow('!')}  ${message}`),
  error: (message: string): void => console.error(`${elapsed()} ${red('X')}  ${message}`),
  detail: (message: string): void => console.log(`${elapsed()} ${dim(`   ${message}`)}`),
  /** Barre de progression reecrite en place ; ignoree hors TTY (CI, pipe). */
  progress: (label: string, ratio: number): void => {
    if (!process.stdout.isTTY) return;
    const width = 24;
    const clamped = Math.min(Math.max(ratio, 0), 1);
    const filled = Math.round(clamped * width);
    const bar = `${'#'.repeat(filled)}${'-'.repeat(width - filled)}`;
    process.stdout.write(`\r${elapsed()} ${label} [${bar}] ${Math.round(clamped * 100)}%  `);
  },
  progressDone: (): void => {
    if (process.stdout.isTTY) process.stdout.write('\n');
  },
};
