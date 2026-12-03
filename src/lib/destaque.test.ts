import { describe, expect, it } from 'vitest';
import { destaqueDoDia } from './destaque';
import type { Cartao, Evento } from './types';

const c: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 3 };
const ev = (data: string, valor: number, desc: string, x: Partial<Evento> = {}): Evento => ({ data, valor, desc, cat: 'outros', ref: desc, ...x } as Evento);
const H = '2026-12-03';
describe('destaque do dia', () => {
  it('o maior valor que sai, seja fatura ou apartamento; total e quantos quando há mais de um', () => {
    const evs = [
      ev(H, -15000, 'Café'), ev(H, -290000, 'Apartamento'),
      ev(H, -300000, 'TV 2/10', { cartaoId: 'it', venc: H, lanc: true }), ev(H, -225307, 'Mercado', { cartaoId: 'it', venc: H, lanc: true }),
      ev(H, 650000, 'Salário'), ev('2026-12-04', -999999, 'Amanhã'),
    ];
    const d = destaqueDoDia(evs, [c], H);
    expect(d.sai!.maior.valor).toBe(-525307); // fatura (TV + Mercado) = 5.253,07, maior que o apartamento
    expect([d.sai!.n, d.sai!.total]).toEqual([3, -830307]);
    expect([d.entra!.maior.desc, d.entra!.n]).toEqual(['Salário', 1]);
    expect(d.proximo).toBeUndefined();
  });
  it('dia do apartamento sem fatura: o apartamento é o destaque', () => {
    const d = destaqueDoDia([ev(H, -290000, 'Apartamento'), ev(H, -15000, 'Café')], [c], H);
    expect(d.sai!.maior.desc).toBe('Apartamento');
    expect(d.entra).toBeUndefined();
  });
  it('nada hoje: mostra o próximo grande (em quantos dias); nada no mês: vazio', () => {
    const d = destaqueDoDia([ev('2026-12-05', -290000, 'Aluguel'), ev('2026-12-05', -1000, 'Pão'), ev('2026-12-09', -900000, 'Depois')], [c], H);
    expect([d.proximo!.e.desc, d.proximo!.dias]).toEqual(['Aluguel', 2]);
    expect(destaqueDoDia([ev('2027-02-01', -1, 'Longe')], [c], H)).toEqual({});
  });
});
