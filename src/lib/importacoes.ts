/** Histórico de faturas importadas: o que foi enviado pra cada cartão, conferência e desfazer. */
import { cicloDoVenc } from './engine';
import { uid } from './money';
import type { Data, ISODate, Importacao, Lancamento } from './types';

/** Valor que a compra põe NESTA fatura (parcela, quando parcelada). */
const naFatura = (l: Lancamento) => (l.parcelas && l.parcelas > 1 ? Math.round(l.valor / l.parcelas) : l.valor) * (l.tipo === 'saida' ? 1 : -1);

export function registrar(d: Data, r: Omit<Importacao, 'id' | 'quando'>): Data {
  const nova: Importacao = { ...r, id: uid(), quando: Date.now() };
  // reimportar a mesma fatura do mesmo cartão substitui o registro anterior (os lançamentos já são deduplicados)
  const resto = (d.importacoes ?? []).filter((x) => !(x.tipo === nova.tipo && x.cartaoId === nova.cartaoId && x.venc && x.venc === nova.venc));
  const anterior = (d.importacoes ?? []).find((x) => !resto.includes(x));
  if (anterior) nova.ids = [...new Set([...anterior.ids, ...nova.ids])];
  if (anterior?.removidos?.length) nova.removidos = [...anterior.removidos, ...(nova.removidos ?? [])];
  if (anterior?.ajustados?.length) nova.ajustados = [...anterior.ajustados, ...(nova.ajustados ?? []).filter((b) => !anterior.ajustados!.some((a) => a.id === b.id))]; // vale a cópia mais antiga
  return { ...d, importacoes: [...resto, nova] };
}

/** Desfaz uma importação: remove os lançamentos que ela criou e o registro. */
export function remover(d: Data, id: string): Data {
  const r = d.importacoes?.find((x) => x.id === id);
  if (!r) return d;
  const ids = new Set(r.ids);
  // v2.59: as datas reais que vieram com essa fatura saem junto
  const cartoes = d.cartoes.map((c) => {
    if (c.id !== r.cartaoId || !r.venc || !c.datas) return c;
    const datas = { ...c.datas };
    delete datas[cicloDoVenc(c, r.venc)];
    const { datas: _x, ...sem } = c;
    return Object.keys(datas).length ? { ...sem, datas } : sem;
  });
  // v2.64: parcelas encerradas (antecipada/cancelada) nesta importação voltam a valer
  const existe = new Set(d.lancamentos.map((l) => l.id));
  const voltam = (r.removidos ?? []).filter((l) => !existe.has(l.id)); // repetidas apagadas nesta importação voltam
  const antes = new Map((r.ajustados ?? []).map((l) => [l.id, l])); // v2.73: valor/data de antes de "é o mesmo"
  const lancamentos = [...d.lancamentos.filter((l) => !ids.has(l.id)), ...voltam].map((l) => antes.get(l.id) ?? l).map((l) => {
    if (!l.fimParcelas || l.fimParcelas.venc !== r.venc || l.cartaoId !== r.cartaoId) return l;
    const { fimParcelas: _f, ...sem } = l;
    return sem;
  });
  return { ...d, cartoes, lancamentos, importacoes: d.importacoes!.filter((x) => x.id !== id) };
}

/** Importações de um cartão, da fatura mais recente pra mais antiga. */
export function doCartao(d: Data, cartaoId: string): Importacao[] {
  return (d.importacoes ?? []).filter((x) => x.cartaoId === cartaoId).sort((a, b) => (b.venc ?? '').localeCompare(a.venc ?? '') || b.quando - a.quando);
}

/**
 * Reconstrói o histórico das importações feitas antes de ele existir: os lançamentos importados de uma vez
 * têm o mesmo instante de criação e a âncora `fatura`. O vencimento é o mais comum entre as compras à vista
 * (nas parceladas a âncora é a fatura da 1ª parcela).
 */
export function inferir(d: Data): Importacao[] {
  const lotes = new Map<string, Lancamento[]>();
  for (const l of d.lancamentos) {
    if (!l.cartaoId || !l.fatura || l.cat === 'fatura') continue;
    const k = `${l.cartaoId}|${l.criado}`;
    lotes.set(k, [...(lotes.get(k) ?? []), l]);
  }
  const out: Importacao[] = [];
  for (const [k, ls] of lotes) {
    if (ls.length < 3) continue;
    const conta = new Map<ISODate, number>();
    for (const l of ls) if (!l.parcelas || l.parcelas < 2) conta.set(l.fatura!, (conta.get(l.fatura!) ?? 0) + 1);
    const venc = [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!venc) continue;
    const total = ls.reduce((a, l) => a + Math.max(0, naFatura(l)), 0);
    out.push({ id: uid(), tipo: 'fatura', cartaoId: k.split('|')[0], venc, total, ids: ls.map((l) => l.id), quando: ls[0].criado, inferida: true });
  }
  return out;
}


/** Valores de uma importação a partir dos lançamentos que ela criou: compras, créditos (estornos,
 *  Pula Compra) e o líquido — o mesmo valor que a fatura mostra no extrato. */
export function valores(d: Data, r: Importacao) {
  const ids = new Set(r.ids);
  let compras = 0, creditos = 0;
  for (const l of d.lancamentos) if (ids.has(l.id)) { const v = naFatura(l); if (v > 0) compras += v; else creditos -= v; }
  return { compras, creditos, liquido: compras - creditos };
}

/** v2.64 · "3 parcelas conferidas · 1 antecipada" — o que a conferência das parcelas decidiu nesta importação. */
export function resumoParcelas(x: Importacao): string {
  const p = x.parcelas;
  if (!p) return '';
  const fim = p.naoVieram.filter((n) => n.escolha !== 'depois');
  const ant = fim.filter((n) => n.escolha === 'antecipada').length, dup = fim.filter((n) => n.escolha === 'duplicada').length, can = fim.length - ant - dup;
  const espera = p.naoVieram.length - fim.length;
  return [p.vieram ? `${p.vieram} ${p.vieram === 1 ? 'parcela conferida' : 'parcelas conferidas'}` : '', ant ? `${ant} antecipada${ant > 1 ? 's' : ''}` : '', can ? `${can} cancelada${can > 1 ? 's' : ''}` : '', dup ? `${dup} repetida${dup > 1 ? 's' : ''} apagada${dup > 1 ? 's' : ''}` : '', espera ? `${espera} não veio${espera > 1 ? 'ram' : ''}` : ''].filter(Boolean).join(' · ');
}

