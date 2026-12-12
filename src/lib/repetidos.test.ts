import { describe, expect, it } from 'vitest';
import { parearRepetidos, preparar, seusSemPar } from './importar';
import { remover, registrar } from './importacoes';
import type { Data, Lancamento } from './types';

/**
 * v2.73 · Importar a fatura sem duplicar o que você lançou à mão: igual (mesmo valor e data) não entra; parecido
 * (centavos ou um dia de diferença) fica de fora pra você confirmar; o seu que não achou par aparece. Dados fictícios.
 */
const pp = { id: 'pp', nome: 'PicPay', fechamento: 9, vencimento: 15 };
const meu = (id: string, desc: string, valor: number, data: string, extra: Partial<Lancamento> = {}): Lancamento => ({ id, tipo: 'saida', valor, cat: 'comida', desc, data, cartaoId: 'pp', meio: 'credito', criado: 1, ...extra });
const D = (lancamentos: Lancamento[]): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-12-12', ts: 1 }, recorrentes: [], cartoes: [pp], lancamentos, uso: {} });
const VENC = '2026-12-15';

describe('conferência com o que você lançou', () => {
  it('igual → já lançado; 20 centavos ou 1 dia → provável; longe → novo', () => {
    const base = D([meu('a', 'Café', 1250, '2026-12-03'), meu('b', 'Uber', 2390, '2026-12-04'), meu('c', 'Mercado', 15000, '2026-12-01')]);
    const its = preparar(base, [
      { data: '2026-12-03', desc: 'CAFETERIA FICTICIA', valor: 1250 },
      { data: '2026-12-05', desc: 'UBER *TRIP', valor: 2410 }, // R$ 0,20 a mais, 1 dia depois
      { data: '2026-12-01', desc: 'MERCADO FICTICIO', valor: 18990 }, // muito diferente: outra compra
    ], 'fatura', pp, VENC);
    expect(its.map((i) => [i.desc, i.motivo ?? null, i.jaLancado ?? null, i.incluir, i.parecido ?? null])).toEqual([
      ['CAFETERIA FICTICIA', 'duplicado', 'a', false, null],
      ['UBER *TRIP', 'provavel', 'b', false, { dv: 20, dd: 1 }],
      ['MERCADO FICTICIO', null, null, true, null],
    ]);
    expect(seusSemPar(base, its, pp, VENC).map((l) => l.id)).toEqual(['c']); // o seu Mercado não achou par
  });

  it('dois cafés iguais no app e dois na fatura: cada um casa com um (antes, os dois podiam pegar o mesmo)', () => {
    const base = D([meu('a', 'Café', 1250, '2026-12-03'), meu('b', 'Café', 1250, '2026-12-03')]);
    const its = preparar(base, [{ data: '2026-12-03', desc: 'CAFE', valor: 1250 }, { data: '2026-12-03', desc: 'CAFE', valor: 1250 }], 'fatura', pp, VENC);
    expect(its.map((i) => i.jaLancado).sort()).toEqual(['a', 'b']);
  });

  it('casa a mais parecida, não a primeira que aparece', () => {
    const base = D([meu('a', 'Padaria', 1000, '2026-12-03')]);
    const pares = parearRepetidos(base, [{ data: '2026-12-07', desc: 'PADARIA X', valor: 1000 }, { data: '2026-12-03', desc: 'PADARIA X', valor: 1010 }], 'fatura', pp);
    expect([...pares].map(([k, p]) => [k, p.x.id, p.certeza])).toEqual([[1, 'a', 'provavel']]); // 10 centavos no mesmo dia vence 4 dias depois
  });

  it('nome parecido aceita um pouco mais (R$ 2 / 10%, até 7 dias)', () => {
    const base = D([meu('a', 'Posto Shell', 15000, '2026-12-02')]);
    const its = preparar(base, [{ data: '2026-12-08', desc: 'SHELL POSTO AV', valor: 15180 }], 'fatura', pp, VENC);
    expect([its[0].motivo, its[0].jaLancado]).toEqual(['provavel', 'a']);
  });

  it('crédito só casa com crédito; outro cartão não conta; compra parcelada tem regra própria', () => {
    const base = D([meu('a', 'Loja', 5000, '2026-12-03', { tipo: 'entrada' }), meu('b', 'Loja', 5000, '2026-12-03', { cartaoId: 'outro' })]);
    const its = preparar(base, [{ data: '2026-12-03', desc: 'LOJA', valor: 5000 }], 'fatura', pp, VENC);
    expect(its[0].motivo).toBeUndefined();
  });

  it('desfazer a importação devolve o valor/data de antes e o que foi apagado', () => {
    const a = meu('a', 'Uber', 2390, '2026-12-04'), c = meu('c', 'Mercado', 15000, '2026-12-01');
    const depois: Data = { ...D([{ ...a, valor: 2410, data: '2026-12-05' }]) };
    const reg = registrar(depois, { tipo: 'fatura', cartaoId: 'pp', venc: VENC, total: 0, ids: [], ajustados: [a], removidos: [c] });
    const volta = remover(reg, reg.importacoes![0].id);
    expect(volta.lancamentos.map((l) => [l.id, l.valor, l.data])).toEqual([['a', 2390, '2026-12-04'], ['c', 15000, '2026-12-01']]);
  });
});
