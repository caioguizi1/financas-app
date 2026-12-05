import { describe, expect, it } from 'vitest';
import { projecao } from './engine';
import { desfazerReembolsoCaiu, marcarReembolsoCaiu, reembolsosDoMomento } from './reembolso';
import type { Data, Recorrente } from './types';

/**
 * v2.72 · "Já caiu": o reembolso das sessões de novembro (5 × R$ 200, 100%) é previsto até 07/12. Em 05/12 ele
 * cai — um toque faz valer hoje e somar no saldo, sem mexer no dia padrão (7). Valores fictícios.
 */
const terapia: Recorrente = {
  id: 't', tipo: 'saida', desc: 'Terapia', cat: 'saude', valor: 20_000, dia: 1, inicio: '2026-11',
  freq: 'semanal', semana: 1, meio: 'pix', agrupar: { dia: 30 }, reembolso: { pct: 100, dia: 7 }, criado: 1,
};
const base = (over: Partial<Data> = {}): Data => ({
  v: 1, onboarded: true, perfil: { nome: 'Teste' },
  saldo: { valor: 300_000, data: '2026-12-05', ts: 5_000 },
  recorrentes: [terapia], cartoes: [], lancamentos: [], uso: {}, ...over,
});
const HOJE = '2026-12-05';

describe('reembolso "já caiu"', () => {
  it('o próximo é o de novembro, previsto pra 07/12', () => {
    expect(reembolsosDoMomento(base(), terapia, HOJE)).toEqual({ proximo: { rec: 't', mk: '2026-11', data: '2026-12-07', valor: 100_000, n: 5, caiuEm: undefined }, recente: undefined });
  });

  it('marcar: vale hoje, soma no saldo de hoje (mesmo com o saldo informado hoje mais cedo) e sai do dia 7', () => {
    const antes = projecao(base(), 10, HOJE);
    const D = marcarReembolsoCaiu(base(), 't', '2026-11', HOJE, 9_000);
    const p = projecao(D, 10, HOJE);
    expect(p.saldoEm(HOJE)).toBe(antes.saldoEm(HOJE)! + 100_000);
    expect(p.saldoEm('2026-12-07')).toBe(antes.saldoEm('2026-12-07')); // no dia 7 dá no mesmo: não conta 2×
    expect(D.recorrentes[0].reembolso).toEqual({ pct: 100, dia: 7, datas: { '2026-11': HOJE }, caiu: { '2026-11': { em: 9_000 } } });
    const m = reembolsosDoMomento(D, terapia, HOJE);
    expect(m.recente).toMatchObject({ mk: '2026-11', data: HOJE, caiuEm: 9_000 });
    expect(m.proximo).toBeUndefined(); // o de dezembro só cai em janeiro: ainda não é hora de perguntar
  });

  it('desfazer volta exatamente como era (inclusive uma previsão ajustada antes)', () => {
    expect(desfazerReembolsoCaiu(marcarReembolsoCaiu(base(), 't', '2026-11', HOJE, 9_000), 't', '2026-11').recorrentes[0]).toEqual(terapia);
    const ajustada = { ...terapia, reembolso: { pct: 100, dia: 7, datas: { '2026-11': '2026-12-06' } } };
    const D0 = base({ recorrentes: [ajustada] });
    expect(desfazerReembolsoCaiu(marcarReembolsoCaiu(D0, 't', '2026-11', HOJE, 9_000), 't', '2026-11').recorrentes[0]).toEqual(ajustada);
  });

  it('com o saldo atualizado DEPOIS de marcar (já com o reembolso dentro), não conta de novo', () => {
    const D = { ...marcarReembolsoCaiu(base(), 't', '2026-11', HOJE, 9_000), saldo: { valor: 400_000, data: HOJE, ts: 12_000 } };
    expect(projecao(D, 10, HOJE).saldoEm(HOJE)).toBe(400_000);
  });
});
