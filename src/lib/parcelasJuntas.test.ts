import { describe, expect, it } from 'vitest';
import { eventosEntre } from './engine';
import { analisar, juntasDeCompraExistente, lerArquivo, paraLancamentos, preparar, proximasFaltando } from './importar';
import type { Data } from './types';

/**
 * v2.72.2 · Parcelas da mesma compra cobradas juntas (PicPay: 1/3, 2/3 e 3/3 no mesmo dia, depois estornada).
 * Antes: a 3/3 era descartada como "próximas faturas" (a leitura dava R$ 34 a menos que o banco) e a compra ficava
 * prevista em jan e fev. Formato real do banco, dados fictícios.
 */
const PICPAY = `PicPay Mastercard BLACK
Vencimento: 15/12/2026 | Fechamento: 09/12/2026
Total da fatura R$ 156,00
Despesas do mês 259,27
15/11 PAGAMENTO DE FATURA -4.000,00
20/11 PADARIA FICTICIA 10,00
25/11 LOJA ANTIGA PARC02/04 50,00
04/12 LOJA DECOR PARC01/03 34,43
04/12 LOJA DECOR PARC03/03 34,42
04/12 LOJA DECOR PARC02/03 34,42
05/12 LOJA DECOR -103,27
06/12 MERCADO FICTICIO 96,00
Total geral dos lançamentos 259,27
Total parcelado - próximas faturas*
Total próximas faturas R$ 100,00`;
const pp = { id: 'pp', nome: 'PicPay', fechamento: 9, vencimento: 15 };
const D = (over: Partial<Data> = {}): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-12-12', ts: 1 }, recorrentes: [], cartoes: [pp], lancamentos: [], uso: {}, ...over });

describe('parcelas cobradas juntas', () => {
  it('lê as três (a soma bate com o banco) e junta numa linha só', () => {
    const { linhas, meta } = lerArquivo('f.pdf', PICPAY, '2026-12-12');
    const decor = linhas.filter((l) => l.desc === 'LOJA DECOR' && l.valor > 0);
    expect(decor).toEqual([{ data: '2026-12-04', desc: 'LOJA DECOR', valor: 3443, parcela: { i: 1, n: 3 }, juntas: { ate: 3, valor: 6884 } }]);
    const a = analisar(preparar(D(), linhas, 'fatura', pp, meta.vencimento), meta.fechamento!, pp, meta);
    expect(a.conferencia).toEqual({ banco: 25927, lido: 25927 }); // antes: lido 22485 (sem a 3/3)
    expect(a.confRestante).toEqual({ banco: 10000, calc: 10000 }); // só a LOJA ANTIGA (2 × 50); a DECOR não fica pra frente
    expect(a.creditos).toBe(10327);
  });

  it('não pede pra conferir "próximas" da compra que veio inteira', () => {
    const { linhas, meta } = lerArquivo('f.pdf', PICPAY, '2026-12-12');
    const its = preparar(D(), linhas, 'fatura', pp, meta.vencimento);
    expect(proximasFaltando(its, [{ data: '2026-11-25', desc: 'LOJA ANTIGA', valor: 5000, parcela: { i: 3, n: 4 } }]).map((i) => i.desc)).toEqual([]);
  });

  it('vira a compra em 3× com a 1ª nesta fatura + a cobrança das outras duas; nada em jan/fev', () => {
    const { linhas, meta } = lerArquivo('f.pdf', PICPAY, '2026-12-12');
    const ls = paraLancamentos(preparar(D(), linhas, 'fatura', pp, meta.vencimento), 'fatura', pp, meta.vencimento);
    const compra = ls.find((l) => l.desc === 'LOJA DECOR' && l.tipo === 'saida')!;
    expect([compra.parcelas, compra.valor, compra.fatura, compra.fimParcelas]).toEqual([3, 10329, '2026-12-15', { ate: 1, motivo: 'antecipada', venc: '2026-12-15', pago: 6884 }]);
    const cob = ls.find((l) => l.antecipacaoDe === compra.id)!;
    expect([cob.desc, cob.valor, cob.fatura, cob.cartaoId]).toEqual(['Antecipação · LOJA DECOR', 6884, '2026-12-15', 'pp']);
    const evs = eventosEntre(D({ lancamentos: ls }), '2026-12-01', '2027-03-31').filter((e) => e.ref === compra.id || e.ref === cob.id);
    expect(evs.map((e) => [e.venc, -e.valor])).toEqual([['2026-12-15', 3443], ['2026-12-15', 6884]]);
  });

  it('compra que já estava no app (3×): a linha casa com ela, a cobrança entra e as próximas param', () => {
    const ja = { id: 'dc', tipo: 'saida' as const, valor: 10329, cat: 'casa', desc: 'Loja Decor', data: '2026-12-04', cartaoId: 'pp', meio: 'credito' as const, parcelas: 3, criado: 1 };
    const base = D({ lancamentos: [ja] });
    const { linhas, meta } = lerArquivo('f.pdf', PICPAY, '2026-12-12');
    const its = preparar(base, linhas, 'fatura', pp, meta.vencimento);
    expect(its.find((i) => i.juntas)).toMatchObject({ motivo: 'parcela', jaLancado: 'dc', incluir: false });
    const r = juntasDeCompraExistente(base, its, pp, meta.vencimento!);
    expect(r.escolhas).toEqual([{ id: 'dc', i: 2, escolha: 'antecipada' }]);
    expect(r.cobrancas.map((c) => [c.valor, c.antecipacaoDe, c.fatura])).toEqual([[6884, 'dc', '2026-12-15']]);
    // e não repete numa 2ª importação da mesma fatura
    expect(juntasDeCompraExistente({ ...base, lancamentos: [ja, ...r.cobrancas] }, its, pp, meta.vencimento!).cobrancas).toEqual([]);
  });

  it('sem o total no PDF, fica o jeito de antes (não junta nem recupera a repetida: pode ser das "próximas")', () => {
    const { linhas } = lerArquivo('f.pdf', PICPAY.replace(/Total geral dos lançamentos 259,27\n/, '').replace('Despesas do mês 259,27\n', ''), '2026-12-12');
    expect(linhas.filter((l) => l.desc === 'LOJA DECOR' && l.valor > 0).map((l) => [l.parcela?.i, l.juntas?.ate ?? null])).toEqual([[1, null], [2, null]]);
  });
});
