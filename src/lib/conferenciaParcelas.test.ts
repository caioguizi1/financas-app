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

describe('v2.64.2 · compra lançada à mão + importada (a "Love Suites")', () => {
  const it2: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 };
  const manual: Lancamento = { id: 'man', tipo: 'saida', valor: 40400, cat: 'lazer', data: '2026-09-25', desc: 'Love Suites', cartaoId: 'it', meio: 'credito', parcelas: 3, criado: 1 };
  const Dm = (ls: Lancamento[]): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-11-30', ts: 1 }, recorrentes: [], cartoes: [it2], uso: {}, lancamentos: ls });
  const PDF2 = 'Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n19/09 LOVESUITES MOTEL 03/03 134,66\n05/11 MERCADO 50,00';
  const linhas = () => lerTextoPDF(PDF2, '2026-11-30', true);

  it('agora a linha do PDF reconhece a compra lançada à mão (outro nome, outra data, centavos de diferença) — não cria uma 2ª', () => {
    const its = preparar(Dm([manual]), linhas(), 'fatura', it2);
    const love = its.find((i) => /LOVE/.test(i.desc))!;
    expect([love.incluir, love.motivo, love.jaLancado]).toEqual([false, 'parcela', 'man']);
    expect(conferirParcelas(Dm([manual]), it2, '2026-12-07', its).naoVieram).toEqual([]);
  });
  it('quem já tem as duas no app: a conferência acusa "mesma compra 2×" e sugere apagar a repetida', () => {
    const importada: Lancamento = { id: 'imp', tipo: 'saida', valor: 40398, cat: 'lazer', data: '2026-09-19', desc: 'LOVESUITES MOTEL', cartaoId: 'it', meio: 'credito', parcelas: 3, fatura: '2026-10-07', importado: true, criado: 2 };
    const D2 = Dm([manual, importada]);
    const its = preparar(D2, linhas(), 'fatura', it2);
    expect(its.find((i) => /LOVE/.test(i.desc))!.jaLancado).toBe('imp'); // casa com a de mesma data e nome
    const c = conferirParcelas(D2, it2, '2026-12-07', its);
    expect(c.naoVieram.map((p) => [p.lanc.id, p.i, p.n, p.gemea?.id, p.mesmaData, p.sugestao, p.temLinha])).toEqual([['man', 3, 3, 'imp', false, undefined, true]]); // datas 25/09 × 19/09: não afirma que é cópia
    const depois = aplicarFimParcelas(D2.lancamentos, [{ id: 'man', i: 3, escolha: 'duplicada' }], '2026-12-07');
    expect(depois.map((l) => l.id)).toEqual(['imp']);
    expect(eventosEntre({ ...D2, lancamentos: depois }, '2026-12-01', '2026-12-31').filter((e) => e.venc === '2026-12-07').map((e) => e.desc)).toEqual(['LOVESUITES MOTEL 3/3']);
    // desfazer a importação traz a repetida de volta
    const d1 = registrar({ ...D2, lancamentos: depois }, { tipo: 'fatura', cartaoId: 'it', venc: '2026-12-07', total: 18466, ids: [], removidos: [manual],
      parcelas: { vieram: 1, naoVieram: [{ id: 'man', desc: 'Love Suites', i: 3, n: 3, valor: 13466, escolha: 'duplicada' }] } });
    expect(resumoParcelas(d1.importacoes![0])).toBe('1 parcela conferida · 1 repetida apagada');
    expect(remover(d1, d1.importacoes![0].id).lancamentos.map((l) => l.id).sort()).toEqual(['imp', 'man']);
  });
  it('duas compras de verdade iguais (mesma loja, valor e parcelas): cada linha casa com uma — nenhuma "não veio"', () => {
    const a: Lancamento = { id: 'a', tipo: 'saida', valor: 30000, cat: 'compras', data: '2026-10-03', desc: 'LOJA X', cartaoId: 'it', meio: 'credito', parcelas: 3, fatura: '2026-11-07', importado: true, criado: 1 };
    const b: Lancamento = { ...a, id: 'b', data: '2026-10-20' };
    const PDF3 = 'Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n03/10 LOJA X 02/03 100,00\n20/10 LOJA X 02/03 100,00';
    const Db = Dm([a, b]);
    const its = preparar(Db, lerTextoPDF(PDF3, '2026-11-30', true), 'fatura', it2);
    expect(its.map((i) => i.jaLancado)).toEqual(['a', 'b']);
    expect(conferirParcelas(Db, it2, '2026-12-07', its).naoVieram).toEqual([]);
  });
  it('linha que o app não leu: diz que não achou nenhuma linha com aquele valor', () => {
    const its = preparar(Dm([manual]), lerTextoPDF('Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n05/11 MERCADO 50,00', '2026-11-30', true), 'fatura', it2);
    const p = conferirParcelas(Dm([manual]), it2, '2026-12-07', its).naoVieram[0];
    expect([p.lanc.id, p.temLinha, p.gemea]).toEqual(['man', false, undefined]);
  });
});

describe('v2.64.3 · casar pela parcela (i/n) desta fatura', () => {
  const it3: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 };
  const L3 = (id: string, data: string, valor: number, fatura: string): Lancamento => ({ id, tipo: 'saida', valor, cat: 'lazer', data, desc: 'LOVE SUITES', cartaoId: 'it', meio: 'credito', parcelas: 3, fatura, importado: true, criado: 1 });
  // compra de set (3x 134,66) + uma cópia dela; compra de out (1ª parcela 137,34, as outras 134,66 — o app supôs 3x 137,34)
  const D3: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-11-30', ts: 1 }, recorrentes: [], cartoes: [it3], uso: {},
    lancamentos: [L3('out', '2026-10-28', 41202, '2026-11-07'), L3('set', '2026-09-20', 40398, '2026-10-07'), L3('copia', '2026-09-20', 40398, '2026-10-07')] };
  const PDF3 = 'Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n20/09 LOVE SUITES 03/03 134,66\n28/10 LOVE SUITES 02/03 134,66';
  it('a 2/3 casa com a compra cuja 2ª parcela cai nesta fatura (mesmo com R$ 2,68 de diferença); a cópia é acusada', () => {
    const its = preparar(D3, lerTextoPDF(PDF3, '2026-11-30', true), 'fatura', it3, '2026-12-07');
    expect(its.map((i) => `${i.parcela!.i}/3→${i.jaLancado}`)).toEqual(['3/3→set', '2/3→out']);
    const c = conferirParcelas(D3, it3, '2026-12-07', its);
    expect(c.naoVieram.map((p) => [p.lanc.id, p.gemea?.id, p.sugestao])).toEqual([['copia', 'set', 'duplicada']]);
  });
  it('sem o vencimento (como era antes): a 2/3 pegava a cópia da 3/3 e a compra certa ficava "não veio"', () => {
    const its = preparar(D3, lerTextoPDF(PDF3, '2026-11-30', true), 'fatura', it3);
    expect(its.map((i) => i.jaLancado)).toEqual(['set', 'copia']);
  });
});

describe('v2.64.4 · a data da compra separa cópia de outra compra no mesmo lugar', () => {
  const c4: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 };
  const L4 = (id: string, data: string, valor: number): Lancamento => ({ id, tipo: 'saida', valor, cat: 'lazer', data, desc: 'LOVE SUITES', cartaoId: 'it', meio: 'credito', parcelas: 3, fatura: '2026-10-07', importado: true, criado: 1 });
  const D4 = (ls: Lancamento[]): Data => ({ v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-11-30', ts: 1 }, recorrentes: [], cartoes: [c4], uso: {}, lancamentos: ls });
  const PDF4 = 'Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n20/09 LOVE SUITES 03/03 134,66';
  it('mesma data (cópia): sugere apagar a repetida', () => {
    const D = D4([L4('a', '2026-09-20', 40398), L4('b', '2026-09-20', 40398)]);
    const p = conferirParcelas(D, c4, '2026-12-07', preparar(D, lerTextoPDF(PDF4, '2026-11-30', true), 'fatura', c4, '2026-12-07')).naoVieram[0];
    expect([p.gemea?.id, p.mesmaData, p.sugestao]).toEqual(['a', true, 'duplicada']);
  });
  it('datas diferentes (duas compras no mesmo lugar): avisa, mas não escolhe "apagar" sozinho', () => {
    const D = D4([L4('a', '2026-09-20', 40398), L4('b', '2026-09-08', 40398)]);
    const p = conferirParcelas(D, c4, '2026-12-07', preparar(D, lerTextoPDF(PDF4, '2026-11-30', true), 'fatura', c4, '2026-12-07')).naoVieram[0];
    expect([p.lanc.id, p.gemea?.id, p.mesmaData, p.sugestao]).toEqual(['b', 'a', false, undefined]);
  });
});

describe('v2.64.4 · linha de parcela diferente e data longe é outra compra', () => {
  it('a linha "2/3" de 28/10 não casa com a compra de 08/09 que o app espera como 3/3 — entra como compra nova', () => {
    const c5: Cartao = { id: 'it', nome: 'Itaú', fechamento: 30, vencimento: 7 };
    const D: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-11-30', ts: 1 }, recorrentes: [], cartoes: [c5], uso: {},
      lancamentos: [{ id: 'set', tipo: 'saida', valor: 40398, cat: 'lazer', data: '2026-09-08', desc: 'LOVE SUITES', cartaoId: 'it', meio: 'credito', parcelas: 3, fatura: '2026-10-07', importado: true, criado: 1 }] };
    const its = preparar(D, lerTextoPDF('Vencimento: 07/12/2026 | Fechamento: 30/11/2026\n28/10 LOVE SUITES 02/03 134,66', '2026-11-30', true), 'fatura', c5, '2026-12-07');
    expect([its[0].incluir, its[0].jaLancado]).toEqual([true, undefined]);
  });
});
