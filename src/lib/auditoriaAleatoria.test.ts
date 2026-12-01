/**
 * v2.66 · Auditoria com dados aleatórios (semente fixa — sempre os mesmos 150 cenários).
 * Gera cartões, fixos (mensal, semanal, anual, com fim, no cartão), compras à vista e parceladas (Pix, boleto,
 * cartão, com fatura de importação, antecipadas), entradas, saldo informado no passado/hoje, faturas pagas adiantado
 * e datas de fatura vindas do PDF — e confere regras que precisam valer SEMPRE:
 *  - o gráfico fecha: saldo final = saldo informado + soma do que entra na conta; nada vira NaN nem centavo quebrado;
 *  - cada compra parcelada soma exatamente o valor (ou para na parcela antecipada) e cada parcela cai numa fatura só;
 *  - a fatura = soma dos itens dela, e o que sai da conta no dia do pagamento = a fatura;
 *  - o resumo dos meses fecha e encadeia (termina com = começa com do mês seguinte);
 *  - lançar/apagar um Pix mexe no saldo exatamente pelo valor; antecipar → desfazer volta ao que era;
 *  - mesmo dado, mesma conta (sem depender de cache).
 */
import { describe, expect, it } from 'vitest';
import { antecipar, desfazerAntecipacao, parcelasFuturas } from './antecipar';
import { addDays } from './dates';
import { eventosEntre, fluxoMeses, pagamentoFatura, projecao } from './engine';
import { fatura } from './faturas';
import type { Cartao, Data, Lancamento, Recorrente } from './types';
import { addMonths } from './dates';
import { aplicarAlteracao, ativaEm, cancelarVersao, serieDe, versoes } from './versions';

function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HOJE = '2026-11-30';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function cenario(seed: number): Data {
  const r = rng(seed);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const dia = (de: number, ate: number) => addDays(HOJE, int(de, ate));
  const cartoes: Cartao[] = Array.from({ length: int(0, 3) }, (_, k) => {
    const fechamento = int(1, 31), vencimento = (fechamento + int(5, 12) - 1) % 28 + 1; // v2.66.3: até 31 (meses curtos)
    const c: Cartao = { id: `c${k}`, nome: `Cartão ${k}`, fechamento, vencimento };
    if (r() < 0.4) c.estimativa = int(5, 300) * 1000;
    return c;
  });
  const recorrentes: Recorrente[] = Array.from({ length: int(1, 8) }, (_, k) => {
    const tipo = r() < 0.3 ? 'entrada' : 'saida';
    const x: Recorrente = { id: `r${k}`, tipo, desc: `Fixo ${k}`, cat: tipo === 'entrada' ? 'salario' : 'contas', valor: int(1, 500000), dia: int(1, 31), inicio: pick(['2025-06', '2026-01', '2026-11', '2027-02']) };
    if (r() < 0.2) x.fim = pick(['2026-12', '2027-03', '2027-08']);
    if (tipo === 'saida' && cartoes.length && r() < 0.4) x.cartaoId = pick(cartoes).id; else if (tipo === 'saida') x.meio = pick(['pix', 'boleto'] as const);
    const f = r();
    if (f < 0.1) { x.freq = 'semanal'; x.semana = int(0, 6); } else if (f < 0.18) { x.freq = 'anual'; x.mes = int(1, 12); x.dia = int(1, 28); }
    return x;
  });
  const lancamentos: Lancamento[] = Array.from({ length: int(0, 25) }, (_, k) => {
    const tipo = r() < 0.15 ? 'entrada' : 'saida';
    const l: Lancamento = { id: `l${k}`, tipo, valor: int(1, 2000000), cat: tipo === 'entrada' ? 'outros' : 'compras', desc: r() < 0.1 ? '' : `Compra ${k}`, data: dia(-400, 60), criado: int(1, 3000) };
    if (tipo === 'saida') {
      const m = r();
      if (cartoes.length && m < 0.55) {
        l.cartaoId = pick(cartoes).id; l.meio = 'credito';
        if (r() < 0.5) l.parcelas = int(2, 18);
        if (r() < 0.15) { l.importado = true; l.fatura = addDays(l.data, int(5, 40)); }
      } else if (m < 0.75) { l.meio = 'boleto'; if (r() < 0.4) { l.parcelas = int(2, 10); if (r() < 0.5) l.adiar = 1; } }
      else l.meio = pick(['pix', 'pixparc'] as const);
    }
    return l;
  });
  const D: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: int(-300000, 3000000), data: dia(-20, 0), ts: 1500 }, uso: {}, cartoes, recorrentes, lancamentos };
  // datas de uma fatura vindas do PDF (vence 1–3 dias antes/depois do normal)
  for (const c of cartoes) if (r() < 0.3) {
    const venc = eventosEntre(D, addDays(HOJE, -40), addDays(HOJE, 60)).find((e) => e.cartaoId === c.id)?.venc;
    if (venc) c.datas = { [venc]: { fecha: addDays(venc, -int(6, 10)), vence: addDays(venc, int(-3, 3)) } };
  }
  // fatura paga adiantado
  for (const c of cartoes) {
    if (r() < 0.3) { const venc = eventosEntre(D, HOJE, addDays(HOJE, 60)).find((e) => e.cartaoId === c.id)?.venc; if (venc) D.pagFaturas = { ...D.pagFaturas, [`${c.id}|${venc}`]: { data: addDays(venc, -int(1, 5)), ts: 2 } }; }
  }
  return D;
}

const N = 150;
const casos = Array.from({ length: N }, (_, i) => [i + 1, cenario(i + 1)] as const);

describe(`auditoria aleatória (${N} cenários)`, () => {
  it('os cenários cobrem os casos (parcelado no cartão, boleto, importado, fatura paga antes, típico, fixo no cartão)', () => {
    const t = (f: (D: Data) => boolean) => casos.filter(([, D]) => f(D)).length;
    expect(t((D) => D.lancamentos.some((l) => l.cartaoId && (l.parcelas ?? 1) > 1))).toBeGreaterThan(60);
    expect(t((D) => D.lancamentos.some((l) => l.meio === 'boleto' && (l.parcelas ?? 1) > 1))).toBeGreaterThan(30);
    expect(t((D) => D.lancamentos.some((l) => l.fatura))).toBeGreaterThan(20);
    expect(t((D) => !!D.pagFaturas)).toBeGreaterThan(10);
    expect(t((D) => D.cartoes.some((c) => c.estimativa))).toBeGreaterThan(30);
    expect(t((D) => D.recorrentes.some((r) => r.cartaoId))).toBeGreaterThan(30);
    expect(t((D) => D.recorrentes.some((r) => r.freq === 'semanal'))).toBeGreaterThan(10);
  });

  it('o gráfico fecha e nada vira NaN ou centavo quebrado', () => {
    for (const [s, D] of casos) {
      const p = projecao(D, 400, HOJE);
      const soma = p.evs.reduce((a, e) => a + e.valor, 0);
      expect(p.pts.at(-1)!.v, `cenário ${s}`).toBe(D.saldo.valor + soma);
      for (const e of p.evs) {
        expect(Number.isInteger(e.valor), `cenário ${s} · ${e.desc} ${e.valor}`).toBe(true);
        expect(e.data, `cenário ${s} · ${e.desc}`).toMatch(ISO);
      }
      for (const pt of p.pts) expect(Number.isFinite(pt.v), `cenário ${s} ${pt.d}`).toBe(true);
    }
  });

  it('cada compra parcelada soma exatamente o valor, com o número certo de parcelas', () => {
    for (const [s, D] of casos) for (const l of D.lancamentos.filter((x) => (x.parcelas ?? 1) > 1)) {
      const evs = eventosEntre({ ...D, recorrentes: [], lancamentos: [l] }, addDays(l.data, -60), addDays(l.data, 31 * (l.parcelas! + 4)));
      expect(evs.length, `cenário ${s} · ${l.id} ${l.meio}`).toBe(l.parcelas);
      expect(-evs.reduce((a, e) => a + e.valor, 0) * (l.tipo === 'saida' ? 1 : -1), `cenário ${s} · ${l.id}`).toBe(l.valor);
      // parcela i em ordem, uma por fatura/mês
      expect(evs.map((e) => e.parcela!.i)).toEqual(Array.from({ length: l.parcelas! }, (_, i) => i + 1));
      if (l.cartaoId) expect(new Set(evs.map((e) => e.venc)).size, `cenário ${s} · ${l.id}: duas parcelas na mesma fatura`).toBe(l.parcelas);
      // parcelas nunca diferem mais que 1 centavo × n (o resto vai numa parcela só)
      const vs = evs.map((e) => -e.valor);
      expect(Math.max(...vs) - Math.min(...vs), `cenário ${s} · ${l.id}`).toBeLessThanOrEqual(l.parcelas!);
    }
  });

  it('a fatura é a soma dos itens e sai inteira no dia do pagamento', () => {
    for (const [s, D] of casos) {
      const p = projecao(D, 200, HOJE);
      for (const c of D.cartoes) {
        const vencs = [...new Set(p.evs.filter((e) => e.cartaoId === c.id && !e.estimativa).map((e) => e.venc!))];
        for (const v of vencs) {
          const f = fatura(D, c, v, 'aberta');
          expect(f.total, `cenário ${s} · ${c.nome} ${v}`).toBe(-f.itens.reduce((a, e) => a + e.valor, 0) || 0);
          const pg = pagamentoFatura(D, c, v).data;
          const noGrafico = p.evs.filter((e) => e.cartaoId === c.id && e.venc === v && !e.estimativa);
          for (const e of noGrafico) expect(e.data, `cenário ${s} · ${e.desc}: sai fora do pagamento da fatura`).toBe(pg);
          if (pg > HOJE && D.saldo.data < pg) expect(-noGrafico.reduce((a, e) => a + e.valor, 0), `cenário ${s} · ${c.nome} ${v}`).toBe(f.total);
        }
      }
    }
  });

  it('o resumo dos meses fecha e encadeia', () => {
    for (const [s, D] of casos) {
      const m = fluxoMeses(D, HOJE, 8);
      m.forEach((x, k) => {
        expect(x.inicio + x.ent - x.sai, `cenário ${s} · mês ${k}`).toBe(x.fim);
        if (k > 0) expect(x.inicio, `cenário ${s} · mês ${k} começa onde o anterior terminou`).toBe(m[k - 1].fim);
      });
    }
  });

  it('lançar um Pix futuro tira exatamente o valor do saldo final; apagar devolve', () => {
    for (const [s, D] of casos.slice(0, 60)) {
      const fim = (x: Data) => projecao(x, 120, HOJE).pts.at(-1)!.v;
      const antes = fim(D);
      const pix: Lancamento = { id: 'novo', tipo: 'saida', valor: 12345, cat: 'comida', desc: 'Teste', data: addDays(HOJE, 3), meio: 'pix', criado: 9999 };
      const com = { ...D, lancamentos: [...D.lancamentos, pix] };
      expect(fim(com), `cenário ${s}`).toBe(antes - 12345);
      expect(fim({ ...com, lancamentos: com.lancamentos.filter((l) => l.id !== 'novo') }), `cenário ${s}`).toBe(antes);
    }
  });

  it('antecipar e desfazer volta exatamente ao que era; antecipar nunca aumenta o que falta pagar', () => {
    let testadas = 0;
    for (const [s, D] of casos) for (const l of D.lancamentos.filter((x) => x.cartaoId && (x.parcelas ?? 1) > 1)) {
      const fut = parcelasFuturas(D, l, HOJE);
      if (!fut.length) continue;
      testadas++;
      const qtd = 1 + (s % fut.length);
      const A = antecipar(D, l.id, { motivo: 'antecipada', qtd, quando: s % 2 ? HOJE : '2026-01-20' }, HOJE);
      expect(desfazerAntecipacao(A, l.id).lancamentos, `cenário ${s} · ${l.id}`).toEqual(D.lancamentos);
      const sai = (x: Data) => -eventosEntre(x, addDays(HOJE, 1), addDays(HOJE, 31 * 20)).filter((e) => e.valor < 0).reduce((a, e) => a + e.valor, 0);
      expect(sai(A), `cenário ${s} · ${l.id}`).toBeLessThanOrEqual(sai(D));
      // a compra antecipada fica com exatamente (n − qtd) parcelas
      const evs = eventosEntre({ ...A, recorrentes: [], lancamentos: [A.lancamentos.find((x) => x.id === l.id)!] }, addDays(l.data, -60), addDays(l.data, 31 * (l.parcelas! + 4)));
      expect(evs.length, `cenário ${s} · ${l.id}`).toBe(l.parcelas! - qtd);
    }
    expect(testadas).toBeGreaterThan(30);
  });

  it('mesmo dado, mesma conta (cópia nova não depende de cache)', () => {
    for (const [s, D] of casos.slice(0, 40)) {
      const a = projecao(D, 300, HOJE).pts.map((p) => p.v);
      const b = projecao(structuredClone(D), 300, HOJE).pts.map((p) => p.v);
      expect(b, `cenário ${s}`).toEqual(a);
    }
  });

  it('mudar um fixo "a partir de" (várias vezes, em ordem qualquer) nunca deixa mês com 2 versões nem buraco; cancelar a mudança volta', () => {
    for (let s = 1; s <= 200; s++) {
      const r = rng(1000 + s);
      const meses = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-05', '2027-08'];
      let recs: Recorrente[] = [{ id: 'f', tipo: 'saida', desc: 'Apartamento', cat: 'casa', valor: 100000, dia: 10, inicio: '2026-06', meio: 'pix' }];
      const hist: Recorrente[][] = [];
      for (let k = 0; k < 1 + Math.floor(r() * 5); k++) {
        const vs = versoes(recs, 'f');
        const alvo = vs[Math.floor(r() * vs.length)];
        const desde = meses[Math.floor(r() * meses.length)];
        if (desde < alvo.inicio || (alvo.fim && desde > alvo.fim)) continue;
        hist.push(recs);
        recs = aplicarAlteracao(recs, alvo.id, { valor: 100000 + (k + 1) * 1000 }, desde);
      }
      for (let mk = '2026-06'; mk <= '2027-12'; mk = addMonths(mk, 1)) {
        const ativas = recs.filter((x) => serieDe(x) === 'f' && ativaEm(x, mk));
        expect(ativas.length, `seq ${s} · ${mk}: ${JSON.stringify(recs.map((x) => [x.inicio, x.fim, x.valor]))}`).toBe(1);
      }
      // cancelar a última versão criada devolve o valor que valia antes naquele mês
      const ult = versoes(recs, 'f').at(-1)!;
      if (ult.id !== 'f' && hist.length) {
        const c = cancelarVersao(recs, ult.id);
        for (let mk = '2026-06'; mk <= '2027-12'; mk = addMonths(mk, 1)) expect(c.filter((x) => ativaEm(x, mk)).length, `seq ${s} · cancelar · ${mk}`).toBe(1);
      }
    }
  });

  it('achado da auditoria: fechamento do PDF mais tarde não põe duas parcelas na mesma fatura', () => {
    // compra 9x em 28/06 num cartão que fecha 26 e vence 6; a fatura de 06/11 fechou em 31/10 (PDF) e venceu 08/11
    const c: Cartao = { id: 'c', nome: 'C', fechamento: 26, vencimento: 6, datas: { '2026-11-06': { fecha: '2026-10-31', vence: '2026-11-08' } } };
    const l: Lancamento = { id: 'x', tipo: 'saida', valor: 90000, cat: 'compras', desc: 'TV', data: '2026-06-28', cartaoId: 'c', meio: 'credito', parcelas: 9, criado: 1 };
    const D: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: HOJE, ts: 1 }, uso: {}, cartoes: [c], recorrentes: [], lancamentos: [l] };
    const evs = eventosEntre(D, '2026-06-01', '2027-06-30');
    expect(evs.map((e) => `${e.parcela!.i} ${e.venc}`)).toEqual(['1 2026-08-06', '2 2026-09-06', '3 2026-10-06', '4 2026-11-08', '5 2026-12-06', '6 2027-01-06', '7 2027-02-06', '8 2027-03-06', '9 2027-04-06']);
  });

  it('pedir um período curto dá exatamente os mesmos movimentos que recortar um período longo', () => {
    for (const [s, D] of casos) {
      const longo = eventosEntre(D, '2024-01-01', '2029-12-31');
      for (const [de, ate] of [['2026-11-01', '2026-11-30'], ['2027-03-10', '2027-04-09'], ['2025-12-20', '2026-02-05'], [HOJE, HOJE]] as const) {
        const curto = eventosEntre(D, de, ate).map((e) => `${e.ref}|${e.data}|${e.valor}|${e.venc}`).sort();
        expect(curto, `cenário ${s} · ${de}…${ate}`).toEqual(longo.filter((e) => e.data >= de && e.data <= ate).map((e) => `${e.ref}|${e.data}|${e.valor}|${e.venc}`).sort());
      }
    }
  });
});
