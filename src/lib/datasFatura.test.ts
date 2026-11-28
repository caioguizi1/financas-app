/**
 * v2.59 — datas reais de UMA fatura (vindas do PDF) quando o banco muda pelo calendário.
 * Cartão Laranja: normal fecha dia 30 e vence dia 7. A de dezembro veio: fecha 28/11, vence 05/12.
 */
import { describe, expect, it } from 'vitest';
import { eventosEntre, estimativas, pagamentoCartao, projecao } from './engine';
import { fatura, faturasAtuais } from './faturas';
import { comDatasDoPDF, paraLancamentos, type Item } from './importar';
import { registrar, remover } from './importacoes';
import type { Cartao, Data } from './types';

const normal: Cartao = { id: 'lar', nome: 'Laranja', fechamento: 30, vencimento: 7 };
const lar = comDatasDoPDF(normal, '2026-12-05', '2026-11-28');
const D = (c: Cartao, extra: Partial<Data> = {}): Data => ({
  v: 1, onboarded: true, perfil: { nome: 'A' }, saldo: { valor: 500_000, data: '2026-11-25', ts: 1 }, lancamentos: [], uso: {}, backupEm: '2026-11-25',
  cartoes: [c], recorrentes: [{ id: 'aca', tipo: 'saida', desc: 'Academia', cat: 'saude', valor: 10_000, dia: 12, inicio: '2026-01', cartaoId: 'lar', meio: 'credito' }], ...extra,
});

describe('datas do PDF valem só pra aquela fatura', () => {
  it('guarda pela identidade (o vencimento normal) e só o que mudou', () => {
    expect(lar.datas).toEqual({ '2026-12-07': { fecha: '2026-11-28', vence: '2026-12-05' } });
    expect(comDatasDoPDF(normal, '2026-12-07', '2026-11-30')).toEqual(normal); // igual ao normal: nada a guardar
    expect(comDatasDoPDF(normal, '2026-12-05', '2026-11-30').datas).toEqual({ '2026-12-07': { vence: '2026-12-05' } });
    // vencimento que vira o mês: normal dia 1, banco jogou pro dia 30 do mês anterior
    expect(comDatasDoPDF({ ...normal, fechamento: 22, vencimento: 1 }, '2026-12-30').datas).toEqual({ '2027-01-01': { vence: '2026-12-30' } });
  });
  it('compra cai na fatura certa pelo fechamento real; as próximas seguem o normal', () => {
    expect(pagamentoCartao(lar, '2026-11-02')).toBe('2026-12-05');
    expect(pagamentoCartao(lar, '2026-11-27')).toBe('2026-12-05');
    expect(pagamentoCartao(lar, '2026-11-28')).toBe('2027-01-07'); // fechou no dia 28: já é a próxima
    expect(pagamentoCartao(lar, '2026-11-29')).toBe('2027-01-07');
    expect(pagamentoCartao(lar, '2026-10-29')).toBe('2026-11-07'); // a anterior não muda
    expect(pagamentoCartao(lar, '2026-12-29')).toBe('2027-01-07');
    expect(pagamentoCartao(lar, '2026-12-30')).toBe('2027-02-07');
  });
  it('fatura que fechou MAIS TARDE que o normal segura as compras até lá', () => {
    const tarde = comDatasDoPDF(normal, '2026-12-07', '2026-12-02');
    expect(pagamentoCartao(tarde, '2026-12-01')).toBe('2026-12-07');
    expect(pagamentoCartao(tarde, '2026-12-02')).toBe('2027-01-07');
  });
  it('gráfico: a fatura sai da conta em 05/12 (não 07/12), e janeiro continua em 07/01', () => {
    const p = projecao(D(lar), 60, '2026-11-25');
    expect(p.evs.filter((e) => e.cartaoId === 'lar').map((e) => e.data)).toEqual(['2026-12-05', '2027-01-07']);
    expect(p.saldoEm('2026-12-05')).toBe(490_000);
  });
  it('conferiu o saldo em 06/12 (a fatura já saiu dia 5): não desconta de novo', () => {
    const p = projecao(D(lar, { saldo: { valor: 490_000, data: '2026-12-06', ts: 1 } }), 40, '2026-12-06');
    expect(p.evs.filter((e) => e.cartaoId === 'lar').map((e) => e.data)).toEqual(['2027-01-07']);
    // sem a data do PDF, o app esperaria a fatura em 07/12 e descontaria 2×
    const semPDF = projecao(D(normal, { saldo: { valor: 490_000, data: '2026-12-06', ts: 1 } }), 40, '2026-12-06');
    expect(semPDF.evs.filter((e) => e.cartaoId === 'lar')[0].data).toBe('2026-12-07');
  });
  it('Faturas: a fechada mostra fecha 28/11 · vence 05/12; a aberta, o normal', () => {
    const [f, a] = faturasAtuais(D(lar), lar, '2026-11-29');
    expect([f.status, f.fecha, f.vencimento, a.status, a.fecha, a.vencimento]).toEqual(['fechada', '2026-11-28', '2026-12-05', 'aberta', '2026-12-30', '2027-01-07']);
    expect(fatura(D(lar), lar, '2026-12-05', 'fechada').itens.map((e) => e.desc)).toEqual(['Academia']);
  });
  it('estimativa (gasto típico) acompanha a data real', () => {
    const c = { ...lar, estimativa: 50_000 };
    expect(estimativas(D(c), [], '2026-11-25', '2027-01-31').map((e) => e.data)).toEqual(['2026-12-05', '2027-01-07']);
  });
});

describe('importação presa à fatura do PDF', () => {
  const it0 = (desc: string, data: string, valor: number, parcela?: { i: number; n: number }): Item => ({ id: desc, desc, data, valor, cat: 'outros', ico: '•', incluir: true, ...(parcela ? { parcela } : {}) });
  it('à vista e parcelada (2/3): esta cai em 05/12, a 3/3 em 07/01', () => {
    const ls = paraLancamentos([it0('LOJA', '2026-11-27', 3_000), it0('TV', '2026-10-15', 10_000, { i: 2, n: 3 })], 'fatura', lar, '2026-12-05');
    expect(ls.map((l) => l.fatura)).toEqual(['2026-12-07', '2026-11-07']);
    const evs = eventosEntre(D(lar, { recorrentes: [], lancamentos: ls }), '2026-11-01', '2027-02-28');
    expect(evs.map((e) => `${e.desc} ${e.data}`)).toEqual(['TV 1/3 2026-11-07', 'LOJA 2026-12-05', 'TV 2/3 2026-12-05', 'TV 3/3 2027-01-07']);
  });
  it('desfazer a importação tira as datas daquela fatura junto', () => {
    const d1 = registrar(D(lar), { tipo: 'fatura', cartaoId: 'lar', venc: '2026-12-05', fechamento: '2026-11-28', total: 0, ids: [] });
    const d2 = remover(d1, d1.importacoes![0].id);
    expect(d2.cartoes[0].datas).toBeUndefined();
    expect(pagamentoCartao(d2.cartoes[0], '2026-11-27')).toBe('2026-12-07');
  });
});
