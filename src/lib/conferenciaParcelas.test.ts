/**
 * v2.64 — conferência das parcelas na importação, gasto típico à vista e a migração do típico antigo.
 * Cartão Itaú (fictício): fecha 30, vence 7. Fatura de dezembro: vence 07/12/2026.
 */
import { describe, expect, it } from 'vitest';
import { eventosEntre, projecao } from './engine';
import { analisar, aplicarFimParcelas, conferirParcelas, lerTextoPDF, preparar } from './importar';
import { registrar, remover, resumoParcelas } from './importacoes';
import { tipicoAVista } from '../store';
import type { Cartao, Data, Lancamento } from './types';

const itau: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 };
const L = (id: string, desc: string, data: string, valor: number, parcelas: number, fatura: string): Lancamento =>
  ({ id, tipo: 'saida', valor, cat: 'compras', data, desc, cartaoId: 'it', meio: 'credito', parcelas, fatura, importado: true, criado: 1 });
const base = (): Data => ({
  v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 500_000, data: '2026-11-30', ts: 1 }, recorrentes: [], cartoes: [itau], uso: {},
  lancamentos: [
    L('mov', 'Loja de Móveis', '2026-10-10', 100_000, 5, '2026-11-07'), // 2/5 em 07/12
    L('cur', 'Curso Online', '2026-10-12', 48_000, 4, '2026-11-07'), // 2/4 em 07/12
    L('cel', 'Celular', '2026-09-15', 250_000, 10, '2026-10-07'), // 3/10 em 07/12
  ],
});
const PDF = `Vencimento: 07/12/2026 | Fechamento: 30/11/2026
10/10 LOJA DE MOVEIS 02/05 200,00
12/10 CURSO ONLINE 02/04 120,00
05/11 MERCADO BOM PRECO 182,30
18/11 POSTO AVENIDA 150,00
24/11 ANTECIPACAO CELULAR -2.000,00
26/11 ESTORNO PADARIA -24,20`;
const itens = (D: Data) => preparar(D, lerTextoPDF(PDF, '2026-11-30', true), 'fatura', itau);

describe('conferência das parcelas', () => {
  it('2 vieram, o Celular 3/10 não veio — e o crédito de R$ 2.000 (8 × 250) sugere "antecipada"', () => {
    const D = base();
    const c = conferirParcelas(D, itau, '2026-12-07', itens(D));
    expect(c.vieram.map((e) => e.ref).sort()).toEqual(['cur', 'mov']);
    expect(c.naoVieram.map((p) => [p.lanc.id, p.i, p.n, p.valor, p.faltam, p.restante, p.sugestao])).toEqual([['cel', 3, 10, 25_000, 8, 200_000, 'antecipada']]);
    expect(c.creditos.map((i) => i.desc).sort()).toEqual(['ANTECIPACAO CELULAR', 'ESTORNO PADARIA']);
  });
  it('sem crédito que bata, não sugere nada (fica "vem depois" até a pessoa escolher)', () => {
    const D = base();
    const its = itens(D).filter((i) => !/ANTECIP/.test(i.desc));
    expect(conferirParcelas(D, itau, '2026-12-07', its).naoVieram[0].sugestao).toBeUndefined();
  });
  it('antecipada: só as 2 parcelas antes de dezembro acontecem; 3/10 em diante somem das próximas faturas', () => {
    const D = base();
    const lancamentos = aplicarFimParcelas(D.lancamentos, [{ id: 'cel', i: 3, escolha: 'antecipada' }], '2026-12-07');
    expect(lancamentos.find((l) => l.id === 'cel')!.fimParcelas).toEqual({ ate: 2, motivo: 'antecipada', venc: '2026-12-07' });
    const evs = eventosEntre({ ...D, lancamentos }, '2026-10-01', '2027-08-31').filter((e) => e.ref === 'cel');
    expect(evs.map((e) => e.desc)).toEqual(['Celular 1/10', 'Celular 2/10']);
    // "vem depois" não muda nada
    expect(aplicarFimParcelas(D.lancamentos, [{ id: 'cel', i: 3, escolha: 'depois' }], '2026-12-07')).toBe(D.lancamentos);
  });
  it('a projeção deixa de contar as 8 parcelas (R$ 2.000) que já foram quitadas', () => {
    const D = base();
    const antes = projecao(D, 300, '2026-11-30').saldoEm('2027-08-31')!;
    const depois = projecao({ ...D, lancamentos: aplicarFimParcelas(D.lancamentos, [{ id: 'cel', i: 3, escolha: 'antecipada' }], '2026-12-07') }, 300, '2026-11-30').saldoEm('2027-08-31')!;
    expect(depois - antes).toBe(200_000);
  });
  it('a importação guarda o resumo; desfazer a importação volta as parcelas encerradas', () => {
    const D = base();
    const d1 = registrar({ ...D, lancamentos: aplicarFimParcelas(D.lancamentos, [{ id: 'cel', i: 3, escolha: 'antecipada' }], '2026-12-07') },
      { tipo: 'fatura', cartaoId: 'it', venc: '2026-12-07', total: 65_230, ids: [], parcelas: { vieram: 2, naoVieram: [{ id: 'cel', desc: 'Celular', i: 3, n: 10, valor: 25_000, escolha: 'antecipada' }] } });
    expect(resumoParcelas(d1.importacoes![0])).toBe('2 parcelas conferidas · 1 antecipada');
    const d2 = remover(d1, d1.importacoes![0].id);
    expect(d2.lancamentos.find((l) => l.id === 'cel')!.fimParcelas).toBeUndefined();
  });
});

describe('gasto típico à vista', () => {
  it('a sugestão é o à vista desta fatura (sem parcelas nem créditos), não o total', () => {
    const D = base();
    const a = analisar(itens(D), '2026-11-30', itau, { vencimento: '2026-12-07' });
    expect(a.total).toBe(65_230); // 200 + 120 + 182,30 + 150
    expect(a.avistaTipico).toBe(33_230); // 182,30 + 150
    expect(a.tipicoSugerido).toBe(33_000);
  });
  it('na previsão, o típico à vista completa só as compras sem parcela: parcelas vêm por cima, sem dobrar', () => {
    const D = { ...base(), cartoes: [{ ...itau, estimativa: 50_000 }] };
    const f = eventosEntre(D, '2027-01-01', '2027-01-31').filter((e) => e.venc === '2027-01-07');
    const est = projecao(D, 60, '2026-11-30').evs.filter((e) => e.estimativa && e.venc === '2027-01-07');
    expect(f.map((e) => e.desc).sort()).toEqual(['Celular 4/10', 'Curso Online 3/4', 'Loja de Móveis 3/5']);
    expect(est.map((e) => e.valor)).toEqual([-50_000]); // nenhuma compra à vista lançada ainda → o típico inteiro
  });
});

describe('migração do típico antigo (uma vez)', () => {
  it('típico que veio da caixinha (= total da fatura importada) vira o à vista daquela importação', () => {
    const D: Data = {
      ...base(), cartoes: [{ ...itau, estimativa: 152_000 }],
      lancamentos: [...base().lancamentos, L('a1', 'Mercado', '2026-11-05', 60_000, 1, '2026-12-07'), L('a2', 'Posto', '2026-11-18', 23_000, 1, '2026-12-07'), L('p1', 'TV', '2026-11-10', 690_000, 10, '2026-12-07')],
      importacoes: [{ id: 'i', tipo: 'fatura', cartaoId: 'it', venc: '2026-12-07', total: 152_000, ids: ['a1', 'a2', 'p1'], quando: 5 }],
    };
    const m = tipicoAVista(D);
    expect(m.cartoes[0].estimativa).toBe(83_000); // 600 + 230 à vista (a TV parcelada não conta)
    expect(m.cartoes[0].estimativaModo).toBeUndefined();
    expect(tipicoAVista(m)).toBe(m); // só uma vez
  });
  it('típico digitado à mão continua funcionando como antes (modo "total")', () => {
    const m = tipicoAVista({ ...base(), cartoes: [{ ...itau, estimativa: 70_000 }], importacoes: [] });
    expect(m.cartoes[0]).toMatchObject({ estimativa: 70_000, estimativaModo: 'total' });
  });
});
