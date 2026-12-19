import { describe, expect, it } from 'vitest';
import { filtrarNomes, indiceNomes, prefixoDigitado } from './sugestaoNome';
import type { Lancamento } from './types';

const HOJE = '2026-12-19';
let n = 0;
const g = (desc: string, data: string, o: Partial<Lancamento> = {}): Lancamento =>
  ({ id: `l${n++}`, tipo: 'saida', valor: 1000, cat: 'outros', data, desc, cartaoId: null, parcelas: 1, criado: 1, meio: 'pix', ...o });
const limpa = (d: string) => (d === 'UBER *TRIP' ? 'Uber' : d);
const nomes = (ls: Lancamento[], txt: string, tipo: 'saida' | 'entrada' = 'saida') => filtrarNomes(indiceNomes({ lancamentos: ls }, tipo, HOJE, limpa), txt).map((x) => x.nome);

describe('autocompletar do nome (v2.75)', () => {
  const base = [g('Uber', '2026-12-18'), g('Uber', '2026-12-10'), g('Uber', '2026-12-02'), g('Uber Eats', '2026-12-14'), g('iFood', '2026-12-17'), g('Farmácia São João', '2026-12-01')];
  it('começo do nome, sem acento nem maiúscula', () => {
    expect(nomes(base, 'u')).toEqual(['Uber', 'Uber Eats']);
    expect(nomes(base, 'IF')).toEqual(['iFood']);
    expect(nomes(base, 'farma')).toEqual(['Farmácia São João']);
  });
  it('também pelo começo de outra palavra, depois dos que começam igual', () => {
    expect(nomes(base, 'sao')).toEqual(['Farmácia São João']);
    expect(nomes([...base, g('Eataly', '2026-12-01')], 'eat')).toEqual(['Eataly', 'Uber Eats']);
  });
  it('nome já digitado inteiro some; campo vazio não sugere', () => {
    expect(nomes(base, 'uber')).toEqual(['Uber Eats']);
    expect(nomes(base, '  ')).toEqual([]);
  });
  it('no máximo 3, os mais usados e recentes primeiro', () => {
    const ls = [g('Padaria A', '2026-06-01'), g('Padaria B', '2026-12-18'), g('Padaria C', '2026-12-10'), g('Padaria C', '2026-12-11'), g('Padaria C', '2026-12-12'), g('Padaria D', '2026-11-01')];
    expect(nomes(ls, 'pad')).toEqual(['Padaria C', 'Padaria B', 'Padaria D']);
  });
  it('só do mesmo tipo, sem pagamento de fatura, só dos últimos ~8 meses', () => {
    const ls = [g('Salário', '2026-12-05', { tipo: 'entrada' }), g('Sapato', '2026-12-05'), g('Pagamento fatura', '2026-12-07', { cat: 'fatura' }), g('Sacolão', '2026-03-01')];
    expect(nomes(ls, 'sa')).toEqual(['Sapato']);
    expect(nomes(ls, 'sa', 'entrada')).toEqual(['Salário']);
    expect(nomes(ls, 'pag')).toEqual([]);
  });
  it('importado entra com o nome limpo (o do extrato)', () => {
    expect(nomes([g('UBER *TRIP', '2026-12-18', { importado: true })], 'ub')).toEqual(['Uber']);
  });
  it('destaca só o que foi digitado no começo', () => {
    expect(prefixoDigitado('Uber Eats', 'ub')).toBe(2);
    expect(prefixoDigitado('Farmácia', 'farma')).toBe(5);
    expect(prefixoDigitado('Uber Eats', 'eat')).toBe(0);
  });
});
