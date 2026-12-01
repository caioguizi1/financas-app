import { describe, expect, it } from 'vitest';
import { ondeFicamOsDados, sistema } from './armazenamento';
describe('onde ficam os dados (por sistema)', () => {
  it('reconhece o sistema', () => {
    expect(sistema('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('ios');
    expect(sistema('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios'); // iPad
    expect(sistema('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('outro');
    expect(sistema('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe('android');
  });
  it('nunca promete nuvem automática; sempre aponta o backup; avisa do Safari só fora da Tela de Início', () => {
    for (const so of ['ios', 'android', 'outro'] as const) for (const app of [true, false]) {
      const o = ondeFicamOsDados(so, app);
      const txt = o.itens.join(' ');
      expect(txt).toContain('Exportar backup');
      expect(txt).toContain('Não existe servidor');
      expect(txt).not.toMatch(/fica (salvo|guardado) no iCloud|sincroniza/i);
      expect(!!o.dica).toBe(so === 'ios' && !app);
    }
  });
});
