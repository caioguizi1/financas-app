/**
 * v2.66.3 · "Fecha dia 31" (ou 30/29) em mês mais curto: fecha no último dia do mês, e a compra desse dia já é
 * da fatura seguinte. Caso real (dados fictícios): cartão fecha 31, vence 7; Uber em 30/11 → fatura de 07/01, não 07/12.
 */
import { describe, expect, it } from 'vitest';
import { cicloCartao, eventosEntre, fechaReal, pagamentoCartao } from './engine';
import { faturasAtuais } from './faturas';
import type { Cartao, Data } from './types';

const c31: Cartao = { id: 'it', nome: 'Itaú', fechamento: 31, vencimento: 7 };
describe('fechamento no fim do mês', () => {
  it('Uber em 30/11 num cartão que fecha 31 → fatura de 07/01 (novembro fecha no dia 30)', () => {
    expect(pagamentoCartao(c31, '2026-11-29')).toBe('2026-12-07');
    expect(pagamentoCartao(c31, '2026-11-30')).toBe('2027-01-07');
    expect(fechaReal(c31, '2026-12-07')).toBe('2026-11-30');
  });
  it('em todos os meses: o dia do fechamento real já é da próxima, o dia anterior ainda é desta', () => {
    for (const fech of [28, 29, 30, 31]) for (const venc of [5, 7, 10]) {
      const c: Cartao = { id: 'x', nome: 'X', fechamento: fech, vencimento: venc };
      for (let m = 0; m < 24; m++) {
        const ciclo = cicloCartao(c, `${2026 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-15`);
        const f = fechaReal(c, ciclo);
        const dia = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
        expect(cicloCartao(c, dia(f, -1)), `fecha ${fech} vence ${venc} · ${f}`).toBe(ciclo);
        expect(cicloCartao(c, f), `fecha ${fech} vence ${venc} · ${f}`).not.toBe(ciclo);
      }
    }
  });
  it('fevereiro: fecha 30 → fecha 28/02 (29 em ano bissexto)', () => {
    const c: Cartao = { id: 'x', nome: 'X', fechamento: 30, vencimento: 8 };
    expect([pagamentoCartao(c, '2027-02-27'), pagamentoCartao(c, '2027-02-28')]).toEqual(['2027-03-08', '2027-04-08']);
    expect([pagamentoCartao(c, '2028-02-28'), pagamentoCartao(c, '2028-02-29')]).toEqual(['2028-03-08', '2028-04-08']);
  });
  it('na tela do cartão: em 01/12 a fatura de 07/12 está fechada e o Uber de 30/11 está na aberta (07/01)', () => {
    const D: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-12-01', ts: 1 }, uso: {}, recorrentes: [], cartoes: [c31],
      lancamentos: [{ id: 'u', tipo: 'saida', valor: 2390, cat: 'transporte', desc: 'Uber', data: '2026-11-30', cartaoId: 'it', meio: 'credito', criado: 1 },
        { id: 'm', tipo: 'saida', valor: 5000, cat: 'mercado', desc: 'Mercado', data: '2026-11-29', cartaoId: 'it', meio: 'credito', criado: 1 }] };
    const fs = faturasAtuais(D, c31, '2026-12-01');
    expect(fs.map((f) => `${f.status} ${f.vencimento} ${f.itens.map((e) => e.desc).join(',')}`)).toEqual(['fechada 2026-12-07 Mercado', 'aberta 2027-01-07 Uber']);
    expect(eventosEntre(D, '2026-12-01', '2027-01-31').find((e) => e.desc === 'Uber')!.data).toBe('2027-01-07');
  });
});
