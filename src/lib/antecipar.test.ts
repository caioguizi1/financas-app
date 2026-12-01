/**
 * v2.65 — antecipar/cancelar parcelas no lançamento (fictício: compra 12x de R$ 738,19 no Itaú, fecha 30 vence 7,
 * comprada em 21/01/2026; hoje 30/11/2026 → falta a 11/12 (07/12) e a 12/12 (07/01)).
 */
import { describe, expect, it } from 'vitest';
import { antecipar, desfazerAntecipacao, parcelasFuturas, planoAntecipacao } from './antecipar';
import { eventosEntre, projecao } from './engine';
import { lerArquivo, paraLancamentos, preparar, proximasFaltando } from './importar';
import type { Data, Lancamento } from './types';

const HOJE = '2026-11-30';
const compra: Lancamento = { id: 'sh', tipo: 'saida', valor: 738_19 * 12, cat: 'mercado', data: '2026-01-21', desc: 'SHOPEE *Loja', cartaoId: 'it', meio: 'credito', parcelas: 12, fatura: '2026-02-07', importado: true, criado: 1 };
const D = (extra: Partial<Data> = {}): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 1_000_000, data: HOJE, ts: 1 }, recorrentes: [], uso: {},
  cartoes: [{ id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 }], lancamentos: [compra], ...extra });
const doCartao = (d: Data) => eventosEntre(d, '2026-12-01', '2027-02-28').map((e) => `${e.desc} ${e.venc}`);

describe('antecipar no lançamento', () => {
  it('faltam a 11/12 e a 12/12', () => {
    expect(parcelasFuturas(D(), compra, HOJE).map((e) => `${e.parcela!.i}/${e.parcela!.n} ${e.venc}`)).toEqual(['11/12 2026-12-07', '12/12 2027-01-07']);
  });
  it('antecipou 1 em janeiro/2026 (fatura já paga): só a 12/12 sai, nada é lançado a mais', () => {
    const d = antecipar(D(), 'sh', { motivo: 'antecipada', qtd: 1, quando: '2026-01-25', pago: 738_19 }, HOJE);
    expect(doCartao(d)).toEqual(['SHOPEE *Loja 11/12 2026-12-07']);
    expect(d.lancamentos).toHaveLength(1);
    expect(d.lancamentos[0].fimParcelas).toEqual({ ate: 11, motivo: 'antecipada', venc: '2027-01-07', em: '2026-01-25', pago: 738_19 });
  });
  it('antecipou hoje (a fatura aberta ainda não veio): a 12/12 sai de janeiro e a cobrança entra na fatura de 07/01 — sem sumir dinheiro', () => {
    const p = planoAntecipacao(D(), compra, { motivo: 'antecipada', qtd: 1, quando: HOJE, pago: 700_00 }, HOJE);
    expect([p.vencQuando, p.lancarCobranca]).toEqual(['2027-01-07', true]);
    const d = antecipar(D(), 'sh', { motivo: 'antecipada', qtd: 1, quando: HOJE, pago: 700_00 }, HOJE);
    expect(doCartao(d)).toEqual(['SHOPEE *Loja 11/12 2026-12-07', 'Antecipação · SHOPEE *Loja 2027-01-07']);
    const s = (x: Data) => projecao(x, 70, HOJE).saldoEm('2027-01-31')!;
    expect(s(d) - s(D())).toBe(38_19); // pagou R$ 700 em vez de R$ 738,19 (desconto)
  });
  it('fatura do dia já importada: não lança de novo', () => {
    const imp = { importacoes: [{ id: 'i', tipo: 'fatura' as const, cartaoId: 'it', venc: '2026-12-07', total: 1, ids: [], quando: 1 }] };
    expect(planoAntecipacao(D(imp), compra, { motivo: 'antecipada', qtd: 1, quando: '2026-11-20' }, HOJE).lancarCobranca).toBe(false);
  });
  it('cancelada: todas as que faltam saem; desfazer volta tudo (e tira a cobrança lançada)', () => {
    const c = antecipar(D(), 'sh', { motivo: 'cancelada', qtd: 1, quando: HOJE }, HOJE);
    expect(doCartao(c)).toEqual([]);
    const a = antecipar(D(), 'sh', { motivo: 'antecipada', qtd: 1, quando: HOJE }, HOJE);
    expect(desfazerAntecipacao(a, 'sh').lancamentos).toEqual([compra]);
  });
});

describe('próximas faturas do PDF × o que o app prevê', () => {
  const PDF = `Vencimento: 07/12/2026 | Fechamento: 30/11/2026
Lançamentos: compras e saques
21/01 SHOPEE *Loja 11/12 738,19
10/10 LOJA DE MOVEIS 02/05 200,00
05/11 MERCADO 182,30
Compras parceladas - próximas faturas
10/10 LOJA DE MOVEIS 03/05 200,00
Próxima fatura 200,00`;
  it('lê a lista do banco e aponta a SHOPEE 12/12, que não está nela', () => {
    const r = lerArquivo('f.pdf', PDF, HOJE);
    expect(r.meta.proximas!.map((l) => `${l.desc} ${l.parcela!.i}/${l.parcela!.n}`)).toEqual(['LOJA DE MOVEIS 3/5']);
    expect(r.linhas.map((l) => l.desc)).toEqual(['SHOPEE *Loja', 'LOJA DE MOVEIS', 'MERCADO']); // a lista não vira compra
    const its = preparar(D(), r.linhas, 'fatura', D().cartoes[0], '2026-12-07');
    expect(proximasFaltando(its, r.meta.proximas).map((i) => `${i.desc} ${i.parcela!.i}/${i.parcela!.n}`)).toEqual(['SHOPEE *Loja 11/12']);
  });
  it('compra nova na fatura com a próxima faltando: entra já encerrada nesta parcela', () => {
    const r = lerArquivo('f.pdf', PDF, HOJE);
    const its = preparar({ ...D(), lancamentos: [] }, r.linhas, 'fatura', D().cartoes[0], '2026-12-07');
    const falt = proximasFaltando(its, r.meta.proximas);
    expect(falt.map((i) => i.desc)).toEqual(['SHOPEE *Loja']);
    const novos = paraLancamentos(its, 'fatura', D().cartoes[0], '2026-12-07', new Map(falt.map((i) => [i.id, 'antecipada' as const])));
    expect(novos.find((l) => l.desc === 'SHOPEE *Loja')!.fimParcelas).toMatchObject({ ate: 11, motivo: 'antecipada' });
    expect(novos.find((l) => l.desc === 'LOJA DE MOVEIS')!.fimParcelas).toBeUndefined();
  });
  it('sem a lista no PDF, não acusa nada', () => {
    const r = lerArquivo('f.pdf', PDF.split('Compras parceladas')[0], HOJE);
    expect(proximasFaltando(preparar(D(), r.linhas, 'fatura', D().cartoes[0], '2026-12-07'), r.meta.proximas)).toEqual([]);
  });
});
