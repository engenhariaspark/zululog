/** 0.42.1: a janela só roda o código do próprio programa (CSP). */
import { describe, expect, it } from 'vitest';
import conf from '../../src-tauri/tauri.conf.json';
import index from '../../index.html?raw';

const csp = conf.app.security.csp as Record<string, string>;

describe('proteção da janela', () => {
  it('nada de código de fora, escrito na página ou montado na hora', () => {
    expect([csp['default-src'], csp['script-src'], csp['object-src'], csp['base-uri']]).toEqual(["'none'", "'self'", "'none'", "'none'"]);
    // a tela não fala direto com a internet: tudo passa pelo Rust, que tem a lista de sites
    expect(csp['connect-src']).toBe("'self' ipc: http://ipc.localhost");
    expect(JSON.stringify(csp)).not.toMatch(/unsafe-eval|\*/);
  });
  it('o que o programa usa continua liberado', () => {
    // foto do QRZ/HamQTH, fundo do cartão (data:) e leitura da imagem escolhida (blob:)
    for (const x of ['data:', 'blob:', 'https:', 'http:']) expect(csp['img-src']).toContain(x);
    expect(csp['media-src']).toContain('blob:'); // mensagens de voz
    expect(csp['style-src']).toContain("'unsafe-inline'"); // barras, mapas e impressão
    // sem isto o Tauri põe um número no style-src, e aí o 'unsafe-inline' deixa de valer
    expect(conf.app.security.dangerousDisableAssetCspModification).toEqual(['style-src']);
  });
  it('o index.html não tem código escrito dentro', () => {
    expect(index).not.toMatch(/<script(?![^>]*\bsrc=)|\son\w+=/);
  });
});
