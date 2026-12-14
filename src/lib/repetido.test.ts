import { describe, expect, it } from 'vitest';
import { lancamentosParecidos } from './repetido';
import type { Data, Lancamento } from './types';

/** v2.74 · "Parece que já foi lançado": o que conta como o mesmo lançamento. Dados fictícios. */
const AGORA = new Date('2026-12-14T08:40:00-03:00').getTime();
const l = (id: string, over: Partial<Lancamento> = {}): Lancamento => ({ id, tipo: 'saida', valor: 2390, cat: 'transporte', desc: 'Uber', data: '2026-12-14', meio: 'pix', cartaoId: null, parcelas: 1, criado: AGORA - 5 * 60_000, ...over });
const D = (lancamentos: Lancamento[]): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-12-14', ts: 1 }, recorrentes: [], cartoes: [{ id: 'roxo', nome: 'Roxo', fechamento: 8, vencimento: 15 }], lancamentos, uso: {} });
const ids = (ps: ReturnType<typeof lancamentosParecidos>) => ps.map((p) => p.l.id);

describe('parece já lançado', () => {
  it('mesmo nome, valor, dia e forma de pagamento → parecido (com há quantos minutos)', () => {
    const ps = lancamentosParecidos(D([l('a')]), l('', { criado: 0 }), AGORA);
    expect(ps).toEqual([{ l: l('a'), dv: 0, dd: 0, minutos: 5 }]);
  });
  it('centavos de diferença e nome parecido ("UBER *TRIP") também', () => {
    expect(ids(lancamentosParecidos(D([l('a', { desc: 'UBER *TRIP', valor: 2410, importado: true, criado: 1 })]), l('', { criado: 0 }), AGORA))).toEqual(['a']);
  });
  it('outra forma de pagamento, outro cartão, outro nº de parcelas, entrada × saída → não', () => {
    const base = D([l('pix'), l('cartao', { meio: 'credito', cartaoId: 'roxo' }), l('parc', { parcelas: 3 }), l('ent', { tipo: 'entrada', meio: undefined })]);
    expect(ids(lancamentosParecidos(base, l('', { meio: 'boleto', criado: 0 }), AGORA))).toEqual([]);
    expect(ids(lancamentosParecidos(base, l('', { meio: 'credito', cartaoId: 'roxo', criado: 0 }), AGORA))).toEqual(['cartao']);
  });
  it('valor bem diferente ou data longe (e não lançado há pouco) → não', () => {
    expect(ids(lancamentosParecidos(D([l('a', { valor: 3500 }), l('b', { data: '2026-12-09', criado: AGORA - 5 * 86400_000 })]), l('', { criado: 0 }), AGORA))).toEqual([]);
  });
  it('lançado há pouco (até 2h) com o mesmo valor: conta até com outro nome e até 7 dias', () => {
    expect(ids(lancamentosParecidos(D([l('a', { desc: 'corrida', data: '2026-12-10' })]), l('', { desc: 'Uber pra casa', criado: 0 }), AGORA))).toEqual(['a']);
  });
  it('sem nome: vale a categoria', () => {
    expect(ids(lancamentosParecidos(D([l('a', { desc: '' })]), l('', { desc: '', criado: 0 }), AGORA))).toEqual(['a']);
    expect(ids(lancamentosParecidos(D([l('a', { desc: '', cat: 'comida', criado: 1 })]), l('', { desc: '', criado: 0 }), AGORA))).toEqual([]);
  });
});
