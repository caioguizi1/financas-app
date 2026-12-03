import { describe, expect, it } from 'vitest';
import { pagamentoCartao, projecao } from './engine';
import { agruparFaturas, ajusteFatura, diaDoCiclo, faturasAtuais, fechamentoDe, ultimaFechada } from './faturas';
import { eventosEntre } from './engine';
import type { Data } from './types';

const HOJE = '2026-11-23';
const itau = { id: 'it', nome: 'Itaú', fechamento: 20, vencimento: 28 };
const picpay = { id: 'pp', nome: 'PicPay', fechamento: 25, vencimento: 5 };
const base = (over: Partial<Data> = {}): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 500_000, data: HOJE, ts: 1 }, recorrentes: [], cartoes: [itau, picpay], lancamentos: [], uso: {}, ...over });

describe('ciclos de fatura', () => {
  it('fechamento do ciclo', () => {
    expect(fechamentoDe(itau, '2026-11-28')).toBe('2026-11-20');
    expect(fechamentoDe(picpay, '2026-12-05')).toBe('2026-11-25');
  });
  it('dia do ciclo cai sempre na fatura certa', () => {
    for (const c of [itau, picpay]) for (const v of ['2026-11-28', '2026-12-28', '2027-01-05', '2027-03-05']) {
      const venc = `${v.slice(0, 8)}${String(c.vencimento).padStart(2, '0')}`;
      expect(pagamentoCartao(c, diaDoCiclo(c, venc))).toBe(venc);
    }
  });
  it('entre fechamento e vencimento existem 2 faturas (fechada + aberta)', () => {
    const f = faturasAtuais(base(), itau, HOJE);
    expect(f.map((x) => [x.status, x.vencimento])).toEqual([['fechada', '2026-11-28'], ['aberta', '2026-12-28']]);
  });
  it('antes do fechamento só existe a aberta', () => {
    expect(faturasAtuais(base(), picpay, HOJE).map((x) => [x.status, x.vencimento])).toEqual([['aberta', '2026-12-05']]);
  });
});

describe('conferir com o banco', () => {
  it('ajuste faz a fatura fechada descontar no vencimento (o bug reportado)', () => {
    let D = base();
    expect(projecao(D, 40, HOJE).saldoEm('2026-11-28')).toBe(500_000); // antes: nada descontava
    const [fechada, aberta] = faturasAtuais(D, itau, HOJE);
    D = { ...D, lancamentos: [ajusteFatura(fechada, 120_000)!, ajusteFatura(aberta, 45_000)!] };
    const p = projecao(D, 40, HOJE);
    expect(p.saldoEm('2026-11-28')).toBe(380_000);
    expect(p.saldoEm('2026-12-28')).toBe(335_000);
  });
  it('ajuste considera o que já foi lançado (só a diferença)', () => {
    let D = base({ lancamentos: [{ id: 'c', tipo: 'saida', valor: 30_000, cat: 'compras', desc: 'Tênis', data: '2026-11-23', cartaoId: 'it', criado: 2 }] });
    const aberta = faturasAtuais(D, itau, HOJE)[1];
    expect(aberta.total).toBe(30_000);
    const aj = ajusteFatura(aberta, 45_000)!;
    expect([aj.tipo, aj.valor]).toEqual(['saida', 15_000]);
    D = { ...D, lancamentos: [...D.lancamentos, aj] };
    expect(faturasAtuais(D, itau, HOJE)[1].total).toBe(45_000);
    expect(ajusteFatura(faturasAtuais(D, itau, HOJE)[1], 45_000)).toBeNull();
  });
  it('se o app tem mais do que o banco, o ajuste reduz', () => {
    const D = base({ lancamentos: [{ id: 'c', tipo: 'saida', valor: 50_000, cat: 'compras', desc: 'X', data: '2026-11-23', cartaoId: 'it', criado: 2 }] });
    const aj = ajusteFatura(faturasAtuais(D, itau, HOJE)[1], 40_000)!;
    expect([aj.tipo, aj.valor]).toEqual(['entrada', 10_000]);
  });
});

describe('agrupar', () => {
  it('compras do mesmo cartão e vencimento viram 1 item', () => {
    const D = base({ lancamentos: [
      { id: 'a', tipo: 'saida', valor: 10_000, cat: 'compras', desc: 'A', data: '2026-11-21', cartaoId: 'it', criado: 2 },
      { id: 'b', tipo: 'saida', valor: 5_000, cat: 'comida', desc: 'B', data: '2026-11-23', cartaoId: 'it', criado: 2 },
      { id: 'p', tipo: 'saida', valor: 2_000, cat: 'comida', desc: 'Pix', data: '2026-11-30', criado: 2 },
    ] });
    const g = agruparFaturas(eventosEntre(D, HOJE, '2027-01-31'), D.cartoes);
    expect(g.map((e) => [e.data, e.desc, e.valor, e.itens?.length ?? 0])).toEqual([['2026-11-30', 'Pix', -2_000, 0], ['2026-12-28', 'Fatura Itaú', -15_000, 2]]);
  });
});

import { estimativas } from './engine';
import { pagarFatura } from './faturas';

describe('pagar em outra data', () => {
  const comCompra = () => base({ lancamentos: [{ id: 'c', tipo: 'saida', valor: 50_000, cat: 'compras', desc: 'X', data: '2026-11-23', cartaoId: 'it', criado: 2 }] });
  it('adiantar a fatura (28/12 → 20/12) move a saída e mantém a fatura', () => {
    const D = pagarFatura(comCompra(), itau, '2026-12-28', '2026-12-20');
    const p = projecao(D, 60, HOJE);
    expect(p.saldoEm('2026-12-19')).toBe(500_000);
    expect(p.saldoEm('2026-12-20')).toBe(450_000);
    const aberta = faturasAtuais(D, itau, HOJE)[1];
    expect([aberta.total, aberta.pagaEm, aberta.antecipada]).toEqual([50_000, '2026-12-20', true]);
  });
  it('"paguei hoje" desconta hoje mesmo com saldo informado hoje', () => {
    const D = pagarFatura(comCompra(), itau, '2026-12-28', HOJE);
    expect(projecao(D, 10, HOJE).saldoEm(HOJE)).toBe(450_000);
  });
  it('voltar pro vencimento', () => {
    const D = pagarFatura(pagarFatura(comCompra(), itau, '2026-12-28', '2026-12-20'), itau, '2026-12-28', null);
    expect(faturasAtuais(D, itau, HOJE)[1].pagaEm).toBe('2026-12-28');
  });
});

describe('gasto típico por fatura (estimativa)', () => {
  it('completa faturas abertas e futuras com a diferença; não mexe na fechada', () => {
    const it2 = { ...itau, estimativa: 150_000 };
    const D = base({ cartoes: [it2], lancamentos: [{ id: 'c', tipo: 'saida', valor: 50_000, cat: 'compras', desc: 'X', data: '2026-11-23', cartaoId: 'it', criado: 2 }] });
    const est = estimativas(D, [], HOJE, '2027-02-28');
    expect(est.map((e) => [e.data, e.valor])).toEqual([['2026-12-28', -150_000], ['2027-01-28', -150_000], ['2027-02-28', -150_000]]);
    const p = projecao(D, 100, HOJE);
    expect(p.saldoEm('2026-11-28')).toBe(500_000); // fechada: sem estimativa
    expect(p.saldoEm('2026-12-28')).toBe(350_000); // 50 lançado + 100 estimado = típico 150
    expect(p.saldoEm('2027-01-28')).toBe(200_000);
  });
});

import { faturasAnteriores } from './faturas';
describe('histórico de faturas', () => {
  it('lista as faturas que já venceram, mais recente primeiro, só as que têm lançamento', () => {
    const pp = { id: 'pp', nome: 'PicPay', fechamento: 9, vencimento: 15 };
    const l = (id: string, data: string, valor: number) => ({ id, tipo: 'saida' as const, valor, cat: 'comida', desc: id, data, cartaoId: 'pp', meio: 'credito' as const, criado: 1 });
    const D = { v: 1, onboarded: true, perfil: { nome: 'X' }, saldo: { valor: 0, data: '2026-11-24', ts: 1 }, recorrentes: [], cartoes: [pp], uso: {},
      lancamentos: [l('set', '2026-08-20', 1000), l('nov', '2026-10-20', 2000), l('dez', '2026-11-20', 3000)] } as never;
    const fs = faturasAnteriores(D, pp, '2026-11-24');
    expect(fs.map((f) => [f.vencimento, f.total])).toEqual([['2026-11-15', 2000], ['2026-09-15', 1000]]);
  });
});

describe('v2.70 · última fatura fechada (a que se paga agora, e depois a que acabou de sair)', () => {
  const laranja = { id: 'la', nome: 'Laranja', fechamento: 30, vencimento: 7 };
  const D = base({ cartoes: [laranja], lancamentos: [
    { id: 'a', tipo: 'saida', valor: 10_000, cat: 'mercado', data: '2026-11-10', desc: 'Mercado', cartaoId: 'la', parcelas: 1, criado: 1, meio: 'credito' },
    { id: 'b', tipo: 'saida', valor: 4_000, cat: 'comida', data: '2026-12-02', desc: 'Café', cartaoId: 'la', parcelas: 1, criado: 2, meio: 'credito' },
  ] });
  it('fechou e ainda não venceu: a de dezembro, a pagar (a compra de 02/12 fica na de janeiro)', () => {
    const f = ultimaFechada(D, laranja, '2026-12-03');
    expect([f.vencimento, f.paga, f.total]).toEqual(['2026-12-07', false, 10_000]);
    expect(f.itens.map((e) => e.ref)).toEqual(['a']);
  });
  it('paga antes do vencimento: continua a mesma, marcada como paga', () => {
    const pago = pagarFatura(D, laranja, '2026-12-07', '2026-12-03');
    expect(ultimaFechada(pago, laranja, '2026-12-03').paga).toBe(true);
  });
  it('depois do vencimento, até a próxima fechar, segue sendo a de dezembro (paga)', () => {
    const f = ultimaFechada(D, laranja, '2026-12-20');
    expect([f.vencimento, f.paga]).toEqual(['2026-12-07', true]);
  });
  it('quando a próxima fecha, passa a ser ela', () => {
    expect(ultimaFechada(D, laranja, '2027-01-02').vencimento).toBe('2027-01-07');
  });
});
