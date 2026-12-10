/** Qual arquivo de log está aberto (o principal, zululog.db, ou outro escolhido pelo usuário). */

export const LOGFILE_KEY = 'zululog.arquivo';

/** Caminho do log aberto ('' = o principal). */
export function currentLogFile(): string {
  try {
    return (localStorage.getItem(LOGFILE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

/** Endereço para o plugin SQL (caminho absoluto ou o nome do principal na pasta do app). */
export function sqliteUrl(path: string): string {
  return path.trim() ? `sqlite:${path.trim()}` : 'sqlite:zululog.db';
}

/** "D:\\Logs\\Expedicao PY0F.db" → "Expedicao PY0F"; '' → '' (principal). */
export function logName(path: string): string {
  const f = path.trim().split(/[\\/]/).pop() ?? '';
  return f.replace(/\.(db|sqlite3?)$/i, '');
}

/** Nome seguro para a pasta de backup de um log que não é o principal. */
export function backupSubdir(path: string): string {
  return logName(path).replace(/[^\w.-]+/g, '_').slice(0, 60);
}

/** Lista dos últimos logs abertos (mais recente primeiro, sem repetir, até 6). */
export function pushRecent(list: string[], path: string): string[] {
  const p = path.trim();
  if (!p) return list;
  return [p, ...list.filter((x) => x.toLowerCase() !== p.toLowerCase())].slice(0, 6);
}
