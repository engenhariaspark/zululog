/**
 * Senhas e chaves dos serviços. No programa instalado elas ficam no Gerenciador de Credenciais do Windows (cofre.rs), e
 * as configurações guardam só o campo vazio. Até a 0.38.2 iam em texto comum no localStorage: a primeira abertura as leva
 * para o cofre, confere, e só então apaga de lá.
 *
 * O main.ts espera o `openVault` antes de carregar o programa: assim cada configuração já nasce com a sua senha.
 * Se o cofre falhar, a senha continua (ou volta) nas configurações, e a tela avisa: ninguém fica sem enviar QSO.
 */
import { invoke } from './native';
import { isTauri } from './store';

/** Os campos secretos de cada configuração do localStorage. Um novo precisa entrar também na lista do cofre.rs. */
const SECRETS: Record<string, readonly string[]> = {
  'zululog.qsl': ['lotwPassword', 'eqslPassword', 'clublogToken', 'qrzlogKey', 'wavelogKey', 'hrdlogCode'],
  'zululog.lookup': ['password'],
  'zululog.alertas': ['telegramToken'],
};
const nameOf = (key: string, field: string) => `${key.replace('zululog.', '')}.${field}`;
export const SECRET_NAMES = Object.entries(SECRETS).flatMap(([k, fs]) => fs.map((f) => nameOf(k, f)));

type Cfg = Record<string, unknown>;
type Trouble = 'ler' | 'gravar' | 'apagar' | 'volta';

/** Nomes (nunca as senhas) do que o operador apagou e o cofre não deixou apagar: não volta ao reabrir, e tenta de novo (0.48.3). */
const GONE_KEY = 'zululog.cofre.apagar';
const gone = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(GONE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((n) => SECRET_NAMES.includes(n)) : [];
  } catch {
    return [];
  }
};
/** false: não deu para guardar a marca. */
const setGone = (name: string, on: boolean): boolean => {
  const l = gone();
  if (l.includes(name) === on) return true;
  try {
    localStorage.setItem(GONE_KEY, JSON.stringify(on ? [...l, name] : l.filter((n) => n !== name)));
    return gone().includes(name) === on;
  } catch {
    return false;
  }
};

class Vault {
  /** o que está no cofre, ou a caminho dele: sempre o último valor pedido */
  private kept = new Map<string, string>();
  /** o cofre não aceitou: ficam nas configurações, como antes */
  private plain = new Set<string>();
  /** número do último pedido de cada campo: a resposta de um pedido antigo não mexe no mais novo (0.43.1) */
  private asked = new Map<string, number>();
  private opened = false;
  private chain: Promise<void> = Promise.resolve();
  /** O que não deu certo, para a tela avisar ('' = nada). */
  problem: '' | Trouble = '';
  onProblem: (kind: Trouble) => void = () => undefined;

  private fail(kind: Trouble) {
    this.problem = kind;
    this.onProblem(kind);
  }

  async open() {
    if (this.opened || !isTauri()) return;
    try {
      const all = await invoke<Record<string, string>>('cofre_ler');
      this.kept = new Map(Object.entries(all ?? {}));
    } catch {
      this.fail('ler');
    }
    this.opened = true;
    for (const name of gone()) {
      this.kept.delete(name);
      await this.put(name, '');
    }
    for (const key of Object.keys(SECRETS))
      try {
        await this.migrate(key);
      } catch {
        // sem espaço para regravar as configurações: a senha segue nelas, e o programa abre assim mesmo (0.47.1)
        this.fail('gravar');
      }
  }

  /** Leva para o cofre o que ainda estiver em texto comum. O das configurações é o mais novo: manda. */
  private async migrate(key: string) {
    const cfg = this.raw(key);
    if (!cfg) return;
    for (const f of SECRETS[key]) {
      const v = cfg[f];
      if (typeof v !== 'string' || !v) continue;
      if (!(await this.put(nameOf(key, f), v))) continue;
      this.kept.set(nameOf(key, f), v);
      cfg[f] = '';
    }
    localStorage.setItem(key, JSON.stringify(cfg));
  }

  private raw(key: string): Cfg | undefined {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? 'null');
      return v && typeof v === 'object' ? (v as Cfg) : undefined;
    } catch {
      return undefined;
    }
  }

  private async put(name: string, value: string): Promise<boolean> {
    // a marca vem antes: se o programa fechar no meio, a próxima abertura termina de apagar (0.48.4)
    const marked = !value && setGone(name, true);
    // senha nova: a marca antiga sai ANTES de gravar, senão a próxima abertura apagaria a nova. Se ela não sai, a senha fica
    // nas configurações, e a próxima abertura a leva para o cofre depois de atender a marca (0.48.6)
    const free = !value || setGone(name, false);
    try {
      if (!free) throw new Error('marca');
      await invoke('cofre_gravar', { nome: name, valor: value });
      this.plain.delete(name);
      setGone(name, false);
      return true;
    } catch {
      this.plain.add(name);
      this.fail(value ? 'gravar' : marked ? 'apagar' : 'volta');
      return false;
    }
  }

  /** A configuração lida do localStorage, com as senhas do cofre nos campos vazios. */
  fill<T extends object>(key: string, cfg: T): T {
    const out = { ...cfg } as Cfg;
    for (const f of SECRETS[key]) if (!out[f] && this.kept.has(nameOf(key, f))) out[f] = this.kept.get(nameOf(key, f));
    return out as T;
  }

  /** Grava a configuração sem as senhas, e no cofre as que mudaram. */
  save(key: string, cfg: object) {
    const out = { ...cfg } as Cfg;
    if (this.opened)
      for (const f of SECRETS[key]) {
        const name = nameOf(key, f);
        const v = typeof out[f] === 'string' ? (out[f] as string) : '';
        const before = this.kept.get(name) ?? '';
        // sem mudança não toca no cofre: se ele não pôde ser lido, o campo vazio não pode apagar a senha que está lá
        if (v === before && !this.plain.has(name)) out[f] = '';
        else if (this.plain.has(name) && v) this.later(key, f, v);
        else {
          out[f] = '';
          this.kept.set(name, v);
          this.later(key, f, v);
        }
      }
    localStorage.setItem(key, JSON.stringify(out));
  }

  /** Um de cada vez, na ordem em que foram digitados. */
  private later(key: string, field: string, value: string) {
    const name = nameOf(key, field);
    const n = (this.asked.get(name) ?? 0) + 1;
    this.asked.set(name, n);
    const job = async () => {
      const ok = await this.put(name, value);
      if (this.asked.get(name) !== n) return;
      if (ok) this.kept.set(name, value);
      const cfg = this.raw(key);
      if (!cfg) return;
      cfg[field] = ok ? '' : value;
      localStorage.setItem(key, JSON.stringify(cfg));
    };
    // uma falha avisa e não para a fila: as senhas seguintes ainda são gravadas (0.47.1)
    this.chain = this.chain.then(job).catch(() => {
      if (this.asked.get(name) === n) this.plain.add(name);
      this.fail('gravar');
    });
  }

  /** Espera as gravações pendentes. */
  settled(): Promise<void> {
    return this.chain;
  }
}

export const vault = new Vault();

/** Tira dos erros de rede o endereço do pedido: o LoTW, o eQSL, o QRZ e o Telegram levam a senha nele. */
export const hideUrl = (s: string): string => s.replace(/(https?:\/\/[^\s/?#()"']+)[^\s()"']*/gi, '$1/…');
