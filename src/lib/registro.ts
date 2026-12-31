/**
 * Registro opcional de uso: com a permissão do usuário, o Papa Yankee Logger avisa o autor (PR8EP)
 * que esta estação usa o programa. Vai só o indicativo, a versão, o idioma, o grid de
 * 4 letras e, se a pessoa quiser, um e-mail para avisos de versão nova. Nada do log.
 * Manda uma vez por versão (assim o autor sabe quantos usam cada versão).
 */

export const REGISTRO_URL = 'https://zululog.engenhariaspark.com.br/api/registro';

export type RegistroChoice = '' | 'yes' | 'no';

export interface RegistroCfg {
  /** '' = ainda não perguntado; 'yes' = pode avisar; 'no' = não avisar */
  choice: RegistroChoice;
  /** e-mail opcional, só para aviso de versão nova */
  email: string;
  /** o que já foi mandado (para não repetir na mesma versão) */
  sentVersion: string;
  sentCall: string;
  sentEmail: string;
}

export const REGISTRO_DEFAULT: RegistroCfg = { choice: '', email: '', sentVersion: '', sentCall: '', sentEmail: '' };

export function parseRegistro(raw: string | null): RegistroCfg {
  try {
    const j = JSON.parse(raw ?? '') as Partial<RegistroCfg>;
    const choice: RegistroChoice = j.choice === 'yes' || j.choice === 'no' ? j.choice : '';
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return { choice, email: str(j.email), sentVersion: str(j.sentVersion), sentCall: str(j.sentCall), sentEmail: str(j.sentEmail) };
  } catch {
    return { ...REGISTRO_DEFAULT };
  }
}

/** Indicativo como o servidor aceita: letras, números e barra, com pelo menos um número. */
export function normCall(call: string): string {
  const c = call.trim().toUpperCase();
  return /^[A-Z0-9/]{3,15}$/.test(c) && /\d/.test(c) ? c : '';
}

export function emailOk(email: string): boolean {
  const e = email.trim();
  return e === '' || (e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

/** Grid de 4 letras (GI75); o resto do locator fica em casa. */
export function grid4(grid: string): string {
  const g = grid.trim().toUpperCase().slice(0, 4);
  return /^[A-R]{2}\d{2}$/.test(g) ? g : '';
}

/** Precisa mandar agora? Só com permissão, com indicativo válido e se algo mudou. */
export function shouldSend(cfg: RegistroCfg, version: string, call: string): boolean {
  const c = normCall(call);
  if (cfg.choice !== 'yes' || !c || !emailOk(cfg.email)) return false;
  return cfg.sentVersion !== version || cfg.sentCall !== c || cfg.sentEmail !== cfg.email.trim();
}

export interface RegistroPayload {
  call: string;
  version: string;
  lang: string;
  grid: string;
  email: string;
}

export function registroPayload(call: string, version: string, lang: string, grid: string, email: string): RegistroPayload {
  return { call: normCall(call), version, lang, grid: grid4(grid), email: email.trim() };
}
