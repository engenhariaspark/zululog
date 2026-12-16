/** Abrir e salvar arquivos: janela do Windows no programa, input/download no navegador. */
import { isTauri } from './store';

export interface PickedFile {
  name: string;
  text: string;
}

/**
 * Bytes → texto. Muito log antigo exporta em Windows-1252 (ANSI): lido como UTF-8, "São Luís"
 * virava "S�o Lu�s" no banco. Se não for UTF-8 válido, é 1252.
 */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    // quase todo em UTF-8 com um ou outro byte estragado (logs juntados): continua UTF-8
    const u = new TextDecoder('utf-8').decode(b);
    const bad = u.split('\ufffd').length - 1;
    const good = (u.match(/[\u0080-\ufffc]/g) ?? []).length;
    return good > bad ? u : new TextDecoder('windows-1252').decode(b);
  }
}

export async function pickTextFile(title: string, exts: string[]): Promise<PickedFile | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ title, multiple: false, filters: [{ name: exts.join(', '), extensions: exts }] });
    if (!path || Array.isArray(path)) return null;
    return { name: path.split(/[\\/]/).pop() ?? path, text: decodeText(await readFile(path)) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = exts.map((e) => '.' + e).join(',');
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, text: decodeText(new Uint8Array(await f.arrayBuffer())) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Salva texto; devolve o caminho/nome salvo ou null se cancelou. */
export async function saveTextFile(title: string, defaultName: string, ext: string, text: string): Promise<string | null> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ title, defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return null;
    await writeTextFile(path, text);
    return path;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return defaultName;
}
