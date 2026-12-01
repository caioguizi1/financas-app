/**
 * v2.65 · Antecipar ou cancelar as parcelas que faltam de uma compra no cartão, direto no lançamento.
 *
 * Antecipar: as ÚLTIMAS `qtd` parcelas saem da previsão. O banco cobra o valor antecipado de uma vez na
 * fatura do dia em que você antecipou — se essa fatura ainda não foi paga nem importada, o app lança
 * "Antecipação · <compra>" nela (pra o dinheiro não sumir da previsão). Se já passou (ou já foi importada),
 * a cobrança já está lá: só tira as parcelas.
 * Cancelar: todas as parcelas que ainda não passaram saem; as pagas ficam no histórico (o estorno, se houver,
 * vem pela importação da fatura).
 */
import { eventosEntre, pagamentoCartao } from './engine';
import { addDays } from './dates';
import { uid } from './money';
import type { Data, Evento, ISODate, Lancamento } from './types';

/** As parcelas desta compra que ainda não passaram (vencimento depois de hoje), em ordem. */
export function parcelasFuturas(D: Data, l: Lancamento, hoje: ISODate): Evento[] {
  if ((l.parcelas ?? 1) <= 1) return [];
  const sem = { ...l, fimParcelas: undefined };
  return eventosEntre({ ...D, recorrentes: [], lancamentos: [sem] }, addDays(l.data, -40), addDays(l.data, 31 * (l.parcelas ?? 1) + 60))
    .filter((e) => e.parcela && (e.venc ?? e.data) > hoje);
}

export interface Antecipacao { motivo: 'antecipada' | 'cancelada'; qtd: number; quando: ISODate; pago?: number }

/** O que vai acontecer — pra mostrar antes de confirmar. */
export function planoAntecipacao(D: Data, l: Lancamento, a: Antecipacao, hoje: ISODate) {
  const fut = parcelasFuturas(D, l, hoje);
  const n = l.parcelas ?? 1;
  const qtd = a.motivo === 'cancelada' ? fut.length : Math.max(1, Math.min(a.qtd, fut.length));
  const saem = fut.slice(fut.length - qtd);
  const valorSai = -saem.reduce((s, e) => s + e.valor, 0);
  const c = D.cartoes.find((x) => x.id === l.cartaoId);
  const vencQuando = c ? pagamentoCartao(c, a.quando) : undefined;
  const jaImportada = !!vencQuando && (D.importacoes ?? []).some((x) => x.cartaoId === l.cartaoId && x.venc === vencQuando);
  // a cobrança da antecipação ainda vai vir: fatura do dia da antecipação ainda não venceu e não foi importada
  const lancarCobranca = a.motivo === 'antecipada' && !!vencQuando && vencQuando > hoje && !jaImportada;
  return { fut, saem, ficam: fut.slice(0, fut.length - qtd), valorSai, ate: n - qtd, vencQuando, jaImportada, lancarCobranca, pago: a.pago ?? valorSai };
}

export function antecipar(D: Data, id: string, a: Antecipacao, hoje: ISODate): Data {
  const l = D.lancamentos.find((x) => x.id === id);
  if (!l) return D;
  const p = planoAntecipacao(D, l, a, hoje);
  if (!p.saem.length) return D;
  const atualizado: Lancamento = { ...l, fimParcelas: { ate: p.ate, motivo: a.motivo, venc: p.saem[0].venc ?? p.saem[0].data, em: a.quando, ...(a.motivo === 'antecipada' ? { pago: p.pago } : {}) } };
  const cobranca: Lancamento[] = p.lancarCobranca && p.pago > 0 ? [{
    id: uid(), tipo: 'saida', valor: p.pago, cat: l.cat, ...(l.ico ? { ico: l.ico } : {}), desc: `Antecipação · ${l.desc || 'parcelas'}`,
    data: a.quando, cartaoId: l.cartaoId, meio: 'credito', antecipacaoDe: l.id, criado: Date.now(),
  }] : [];
  return { ...D, lancamentos: [...D.lancamentos.filter((x) => x.antecipacaoDe !== id).map((x) => (x.id === id ? atualizado : x)), ...cobranca] };
}

/** Desfaz: as parcelas voltam a ser previstas e a cobrança lançada pela antecipação some. */
export function desfazerAntecipacao(D: Data, id: string): Data {
  return {
    ...D,
    lancamentos: D.lancamentos.filter((x) => x.antecipacaoDe !== id).map((x) => {
      if (x.id !== id || !x.fimParcelas) return x;
      const { fimParcelas: _f, ...sem } = x;
      return sem;
    }),
  };
}
