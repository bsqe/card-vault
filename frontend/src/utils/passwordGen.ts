const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+?";

export interface PasswordGenOptions {
  length: number;
  includeUpper: boolean;
  includeDigits: boolean;
  includeSymbols: boolean;
}

function randomInt(max: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / max) * max;
  let value = 0;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % max;
}

/**
 * Generates a cryptographically strong password locally in the browser.
 */
export function generateStrongPassword(options: PasswordGenOptions): string {
  const length = Math.max(8, Math.min(32, Math.round(options.length)));
  const pools: string[] = [LOWER];
  if (options.includeUpper) pools.push(UPPER);
  if (options.includeDigits) pools.push(DIGITS);
  if (options.includeSymbols) pools.push(SYMBOLS);

  const allChars = pools.join("");
  const result: string[] = [];

  // Guarantee at least one character from every selected pool.
  for (const pool of pools) {
    result.push(pool[randomInt(pool.length)]);
  }
  while (result.length < length) {
    result.push(allChars[randomInt(allChars.length)]);
  }

  // Fisher-Yates shuffle with CSPRNG.
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }

  return result.join("");
}
