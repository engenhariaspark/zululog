/**
 * Senha para abrir o Papa Yankee Logger. Só impede abrir a tela: o arquivo do log (SQLite) não é
 * cifrado. Guarda só o resumo (PBKDF2) da senha e de um código de recuperação.
 */

export const LOCK_KEY = 'zululog.senha';

export interface LockData {
  salt: string;
  hash: string;
  /** Resumo do código de recuperação (para quem esquecer a senha). */
  recovery: string;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function digest(secret: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 120_000 }, key, 256);
  return hex(bits);
}

function randomText(n: number, alphabet: string): string {
  const v = crypto.getRandomValues(new Uint8Array(n));
  return [...v].map((x) => alphabet[x % alphabet.length]).join('');
}

/** Código de recuperação fácil de anotar: XXXX-XXXX-XXXX (sem 0/O, 1/I). */
export function newRecoveryCode(): string {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [randomText(4, a), randomText(4, a), randomText(4, a)].join('-');
}

export async function makeLock(password: string, recoveryCode: string): Promise<LockData> {
  const salt = randomText(16, 'abcdefghijklmnopqrstuvwxyz0123456789');
  return { salt, hash: await digest(password, salt), recovery: await digest(recoveryCode.toUpperCase().replace(/[^A-Z0-9]/g, ''), salt) };
}

/** A senha (ou o código de recuperação) abre? */
export async function checkLock(d: LockData, typed: string): Promise<boolean> {
  if ((await digest(typed, d.salt)) === d.hash) return true;
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === 12 && (await digest(code, d.salt)) === d.recovery;
}

export function readLock(): LockData | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCK_KEY) ?? 'null');
    return v && typeof v.hash === 'string' && typeof v.salt === 'string' ? v : null;
  } catch {
    return null;
  }
}
