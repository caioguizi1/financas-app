/**
 * Importação de fatura de cartão e extrato bancário (OPCIONAL — o app funciona 100% sem isso).
 * Formatos: CSV (Nubank e similares), OFX (padrão de extrato) e texto extraído de PDF.
 * Tudo roda no aparelho.
 */
import { catE } from './categories';
import { addDays, addMonths, dateOf, monthKey, parse, pad } from './dates';
import { cicloDoVenc, eventosEntre, fechaNormal, outroCiclo, pagamentoCartao, vencReal } from './engine';
import { uid } from './money';
import { normalizar, sugerir } from './smart';
import { ativaEm } from './versions';
import { bateComFixo } from './recorrencia';
import type { Cartao, Data, Evento, ISODate, Lancamento } from './types';

export type TipoImport = 'fatura' | 'extrato';

/** Linha lida do arquivo. `valor` em centavos: > 0 = saída (gasto), < 0 = entrada/estorno. */
export interface Linha {
  data: ISODate; desc: string; valor: number; parcela?: { i: number; n: number };
  /** PicPay marca com "FIN" a compra pulada (Pula Compra): paga depois, às vezes parcelada no app. */
  adiado?: boolean;
  /**
   * v2.72.2 · Outras parcelas da MESMA compra cobradas juntas nesta fatura (ex.: 1/3, 2/3 e 3/3 no mesmo dia —
   * compra cancelada/antecipada). A linha fica com a parcela "natural" (a menor); `ate` é a maior que veio e
   * `valor` a soma das outras. Antes a 3/3 era descartada como se fosse da lista "próximas faturas".
   */
  juntas?: { ate: number; valor: number };
}

// ---------------- leitura de valores e datas ----------------
export function lerValor(s: string): number | null {
  let t = s.replace(/R\$|\s| /g, '').trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.startsWith('-') || t.startsWith('−')) { neg = true; t = t.slice(1); }
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else t = t.replace(/,/g, ''); // 1,234.56
  const n = Number(t);
  if (!isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100);
}

export function lerData(s: string, anoRef?: number): ISODate | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{4})(\d{2})(\d{2})/); // OFX 20261123...
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : anoRef;
    if (!y) return null;
    return `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  const MES: Record<string, number> = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
  m = normalizar(t).match(/^(\d{1,2}) (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?: (\d{4}))?$/);
  if (m && (m[3] || anoRef)) return `${m[3] ?? anoRef}-${pad(MES[m[2]])}-${pad(+m[1])}`;
  return null;
}

/** "PARC 03/10", "Parcela 3 de 10", "3/10" no fim da descrição. Retorna a descrição limpa. */
export function detectarParcela(desc: string): { desc: string; parcela?: { i: number; n: number } } {
  const re = [/\s*-?\s*parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i, /\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/];
  for (const r of re) {
    const m = desc.match(r);
    if (m) {
      const i = +m[1], n = +m[2];
      if (n >= 2 && n <= 48 && i >= 1 && i <= n) return { desc: desc.replace(r, '').trim(), parcela: { i, n } };
    }
  }
  return { desc };
}

// ---------------- formatos ----------------
function separar(linha: string, sep: string) {
  const out: string[] = []; let cur = ''; let q = false;
  for (const ch of linha) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** CSV com cabeçalho (data / descrição / valor), separador , ou ; */
export function lerCSV(texto: string): Linha[] {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) return [];
  const sep = (linhas[0].match(/;/g)?.length ?? 0) > (linhas[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const cab = separar(linhas[0], sep).map(normalizar);
  const idx = (...nomes: string[]) => cab.findIndex((c) => nomes.some((n) => c === n || c.startsWith(n)));
  const iData = idx('data', 'date', 'dt');
  const iDesc = idx('descricao', 'title', 'titulo', 'historico', 'estabelecimento', 'lancamento', 'description', 'memo', 'nome');
  const iValor = idx('valor', 'amount', 'value', 'quantia');
  if (iData < 0 || iValor < 0) return [];
  const out: Linha[] = [];
  for (const l of linhas.slice(1)) {
    const c = separar(l, sep);
    const data = lerData(c[iData] ?? '');
    const valor = lerValor(c[iValor] ?? '');
    if (!data || valor == null) continue;
    const p = detectarParcela(c[iDesc] ?? '');
    out.push({ data, desc: p.desc || 'Sem descrição', valor, parcela: p.parcela });
  }
  return out;
}

/** OFX (SGML ou XML): blocos <STMTTRN> com DTPOSTED, TRNAMT, MEMO/NAME. */
export function lerOFX(texto: string): Linha[] {
  const out: Linha[] = [];
  const blocos = texto.split(/<STMTTRN>/i).slice(1);
  const tag = (b: string, t: string) => b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? '';
  for (const b of blocos) {
    const data = lerData(tag(b, 'DTPOSTED'));
    const v = Number(tag(b, 'TRNAMT').replace(',', '.'));
    if (!data || !isFinite(v)) continue;
    const p = detectarParcela(tag(b, 'MEMO') || tag(b, 'NAME'));
    // OFX: negativo = débito. Convertemos pra convenção interna (positivo = saída).
    out.push({ data, desc: p.desc || 'Sem descrição', valor: -Math.round(v * 100), parcela: p.parcela });
  }
  return out;
}

/** O que a própria fatura informa (quando é PDF de banco). */
export interface MetaFatura {
  banco?: string;
  vencimento?: ISODate;
  fechamento?: ISODate;
  proxFechamento?: ISODate;
  /** Soma das compras/despesas do período, como o banco imprime. */
  totalCompras?: number;
  totalFatura?: number;
  /** Parcelas já agendadas: na próxima fatura e no total das próximas. */
  proximaFatura?: number;
  totalProximas?: number;
  /** v2.65 · A lista "Compras parceladas — próximas faturas" do PDF, linha por linha. */
  proximas?: Linha[];
}

const DATA_CHEIA = '(\\d{2}\\/\\d{2}\\/\\d{4})';
const DINHEIRO = '(-?\\s?[\\d.]+,\\d{2})';
const achar = (t: string, re: RegExp) => t.match(re)?.[1];
const dataBR = (s?: string) => (s ? lerData(s) ?? undefined : undefined);

export function lerMeta(texto: string): MetaFatura {
  const t = texto.replace(/\s+/g, ' ');
  const v = (re: RegExp) => { const x = achar(t, re); return x ? lerValor(x) ?? undefined : undefined; };
  const banco = /picpay/i.test(t) ? 'PicPay' : /ita[uú]/i.test(t) ? 'Itaú' : /nubank|nu pagamentos/i.test(t) ? 'Nubank' : /banco inter\b/i.test(t) ? 'Inter' : /bradesco/i.test(t) ? 'Bradesco' : /santander/i.test(t) ? 'Santander' : /caixa econ/i.test(t) ? 'Caixa' : /mercado ?pago/i.test(t) ? 'Mercado Pago' : /\bC6\b/.test(t) ? 'C6' : undefined;
  return {
    banco,
    vencimento: dataBR(achar(t, new RegExp(`vencimento:?\\s*(?:em\\s*)?${DATA_CHEIA}`, 'i'))),
    // "Fechamento: 09/11/2026" — mas não "Previsão próx. Fechamento" (esse é o próximo)
    fechamento: dataBR([...t.matchAll(new RegExp(`(.{0,8})fechamento(?: da fatura)?:?\\s*${DATA_CHEIA}`, 'gi'))].find((m) => !/pr[óo]x/i.test(m[1]))?.[2] ?? achar(t, new RegExp(`(?:postagem|emiss[ãa]o|data do corte|corte):?\\s*${DATA_CHEIA}`, 'i'))),
    proxFechamento: dataBR(achar(t, new RegExp(`pr[óo]x(?:imo|\\.)?\\s*fechamento:?\\s*${DATA_CHEIA}`, 'i'))),
    totalCompras: v(new RegExp(`(?:lan[çc]amentos atuais|total geral dos lan[çc]amentos|despesas do m[êe]s)\\s*${DINHEIRO}`, 'i')),
    totalFatura: v(new RegExp(`total (?:desta|da) fatura(?! anterior)\\s*(?:R\\$)?\\s*${DINHEIRO}`, 'i')),
    proximaFatura: v(new RegExp(`pr[óo]xima fatura\\s*(?:R\\$)?\\s*${DINHEIRO}`, 'i')),
    totalProximas: v(new RegExp(`total (?:para )?pr[óo]ximas faturas\\s*(?:R\\$)?\\s*${DINHEIRO}`, 'i')),
  };
}

const LINHA_PDF = /^(\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?|\d{1,2} (?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*)\s+(?:(.*?)\s+)?(-?\s?R?\$?\s?-?[\d.]+,\d{2}-?)(?=\s|$)/i;
/** Seções que listam o FUTURO (parcelas das próximas faturas): o app já projeta isso sozinho. */
const SECAO_FUTURA = /compras parceladas\s*-?\s*pr[óo]ximas faturas|parcelas futuras|lan[çc]amentos futuros/i;
const SECAO_ATUAL = /lan[çc]amentos:? compras|transa[çc][õo]es (nacionais|internacionais)|lan[çc]amentos nacionais|lan[çc]amentos internacionais/i;

function limparDesc(d: string) {
  return d.replace(/^FIN\s+/i, '').replace(/\s+\.$/, '').replace(/\s{2,}/g, ' ').trim();
}

/** Texto de PDF de fatura/extrato: "dd/mm descrição valor" (até 2 por linha, em faturas de duas colunas). */
export function lerTextoPDF(texto: string, ref: ISODate, faturaDeBanco = false): Linha[] {
  const out: Linha[] = [];
  const r = parse(ref);
  let futura = false;
  let anterior = '';
  for (const bruta of texto.split(/\r?\n/)) {
    let l = bruta.replace(/\s+/g, ' ').trim();
    if (SECAO_FUTURA.test(l)) futura = true;
    else if (SECAO_ATUAL.test(l)) futura = false;
    let achou = false;
    while (!futura && l) {
      const m = l.match(LINHA_PDF);
      if (!m) break;
      achou = true;
      l = l.slice(m[0].length).trim();
      let desc = limparDesc(m[2] ?? '');
      let fin = /^FIN\s/i.test((m[2] ?? '').trim());
      // descrição que quebrou pra linha de cima ("FIN MARINKOVIC COQUETELARI" / "18/09 . 313,01")
      if (!desc || desc === '.') { desc = limparDesc(anterior); fin = /^FIN\s/i.test(anterior.trim()); }
      const valor = lerValor(m[3]);
      let data = lerData(m[1].replace(/(\d+ \w{3})\w*/, '$1'), r.getFullYear());
      if (!data || valor == null || !desc) continue;
      const temAno = /^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}$/.test(m[1]);
      if (temAno && faturaDeBanco) continue; // em fatura, lançamento é "dd/mm"; data com ano é cabeçalho/boleto
      if (!temAno && data > addDays(ref, 5)) data = `${+data.slice(0, 4) - 1}${data.slice(4)}`; // compra de dez numa fatura de jan
      const p = detectarParcela(desc);
      out.push({ data, desc: p.desc || desc, valor, parcela: p.parcela, ...(fin ? { adiado: true } : {}) });
      if (!/^\d{1,2}[/.]\d{1,2}\s/.test(l)) break; // o resto da linha não é outro lançamento
    }
    if (!achou) anterior = l;
  }
  return out;
}

/** v2.65 · As linhas da seção "Compras parceladas — próximas faturas" (que a leitura normal pula). */
export function lerProximasPDF(texto: string, ref: ISODate): Linha[] {
  const out: Linha[] = [];
  const r = parse(ref);
  let futura = false;
  for (const bruta of texto.split(/\r?\n/)) {
    let l = bruta.replace(/\s+/g, ' ').trim();
    if (SECAO_FUTURA.test(l)) { futura = true; continue; }
    if (SECAO_ATUAL.test(l)) futura = false;
    while (futura && l) {
      const m = l.match(LINHA_PDF);
      if (!m) break;
      l = l.slice(m[0].length).trim();
      const desc = limparDesc(m[2] ?? '');
      const valor = lerValor(m[3]);
      let data = lerData(m[1], r.getFullYear());
      if (!data || valor == null || !desc || /^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}$/.test(m[1])) continue;
      if (data > addDays(ref, 5)) data = `${+data.slice(0, 4) - 1}${data.slice(4)}`;
      const p = detectarParcela(desc);
      if (p.parcela) out.push({ data, desc: p.desc || desc, valor, parcela: p.parcela });
      if (!/^\d{1,2}[/.]\d{1,2}\s/.test(l)) break;
    }
  }
  return out;
}

/**
 * A mesma compra aparecendo como 1/2 e 2/2 no mesmo arquivo: a de número maior é da lista
 * "próximas faturas" (às vezes em outra coluna/página). Fica a menor.
 */
/** Soma das compras (positivas, sem o pagamento da fatura anterior) — o "Total geral dos lançamentos" do banco. */
const somaCompras = (ls: Linha[]) => ls.filter((l) => l.valor > 0 && !PAGAMENTO.test(normalizar(l.desc))).reduce((a, l) => a + l.valor, 0);

/**
 * v2.72.2 · A mesma compra com várias parcelas (i diferentes, mesma data, nome e nº de parcelas) na fatura: foram
 * cobradas juntas. Viram uma linha só, com a parcela menor e `juntas` (a maior que veio + a soma das outras).
 */
export function juntarParcelas(linhas: Linha[]): Linha[] {
  const chave = (l: Linha) => `${l.data}|${normalizar(l.desc)}|${l.parcela!.n}`;
  const grupos = new Map<string, Linha[]>();
  for (const l of linhas) if (l.parcela && l.valor > 0) grupos.set(chave(l), [...(grupos.get(chave(l)) ?? []), l]);
  const fora = new Set<Linha>();
  const nova = new Map<Linha, Linha>();
  for (const g of grupos.values()) {
    const is = new Set(g.map((l) => l.parcela!.i));
    if (g.length < 2 || is.size !== g.length) continue; // parcelas repetidas (mesmo i) são compras diferentes
    const [base, ...resto] = [...g].sort((a, b) => a.parcela!.i - b.parcela!.i);
    resto.forEach((l) => fora.add(l));
    nova.set(base, { ...base, juntas: { ate: resto[resto.length - 1].parcela!.i, valor: resto.reduce((a, l) => a + l.valor, 0) } });
  }
  return linhas.filter((l) => !fora.has(l)).map((l) => nova.get(l) ?? l);
}

/** Parcela mais adiantada desta compra que veio nesta fatura (com as cobradas juntas). */
export const ultimaQueVeio = (i: Linha) => i.juntas?.ate ?? i.parcela?.i ?? 0;
/** Valor desta linha na fatura, com as parcelas cobradas juntas. */
export const valorNaFatura = (i: Linha) => i.valor + (i.juntas?.valor ?? 0);

export function semParcelaFutura(linhas: Linha[]): Linha[] {
  const chave = (l: Linha) => `${l.data}|${normalizar(l.desc)}|${l.parcela!.n}|${Math.abs(l.valor)}`;
  const menor = new Map<string, number>();
  for (const l of linhas) if (l.parcela) menor.set(chave(l), Math.min(menor.get(chave(l)) ?? 99, l.parcela.i));
  return linhas.filter((l) => !l.parcela || l.parcela.i === menor.get(chave(l)));
}

export function lerArquivo(nome: string, texto: string, hoje: ISODate): { linhas: Linha[]; meta: MetaFatura } {
  const n = nome.toLowerCase();
  if (n.endsWith('.ofx') || /<OFX>/i.test(texto)) return { linhas: lerOFX(texto), meta: {} };
  if (n.endsWith('.csv')) return { linhas: lerCSV(texto), meta: {} };
  const csv = lerCSV(texto);
  if (csv.length) return { linhas: csv, meta: {} };
  const meta = lerMeta(texto);
  // o ano das compras "dd/mm" sai do fechamento da própria fatura (não de hoje)
  const ref = meta.fechamento ?? meta.vencimento ?? hoje;
  const linhas = lerTextoPDF(texto, ref, !!meta.vencimento);
  const proximas = meta.vencimento ? lerProximasPDF(texto, ref) : [];
  // v2.72.2: "1/3 e 2/3 da mesma compra" pode ser a lista de próximas faturas (descarta a maior) OU parcelas cobradas
  // juntas (ficam todas). O total do banco decide: ficam todas só se ASSIM a soma bate com ele (até R$ 1) e sem elas
  // não bate; em qualquer outro caso (ou sem total no PDF), o jeito de antes.
  const sem = semParcelaFutura(linhas);
  const t = meta.totalCompras;
  const bate = (ls: Linha[]) => t != null && Math.abs(somaCompras(ls) - t) <= 100;
  const escolhidas = sem.length < linhas.length && bate(linhas) && !bate(sem) ? linhas : sem;
  // juntar só com a soma confirmada pelo banco: sem isso, "1/3 e 2/3" pode ser uma linha das próximas faturas que
  // escapou (outra coluna) — e aí juntar inventaria uma cobrança
  return { linhas: bate(escolhidas) ? juntarParcelas(escolhidas) : escolhidas, meta: proximas.length ? { ...meta, proximas } : meta };
}

// ---------------- revisão ----------------
export type Motivo = 'duplicado' | 'provavel' | 'parcela' | 'fixo' | 'pagamento' | 'entrada';
export interface Item extends Linha {
  id: string; cat: string; ico: string; incluir: boolean; motivo?: Motivo;
  /** lançamento já existente que é esta mesma compra */
  jaLancado?: string;
  /** v2.73 · `provavel`: quanto difere do lançamento parecido (centavos e dias) — pra confirmar antes de importar */
  parecido?: { dv: number; dd: number };
}

/** v2.73 · Mesmo nome (ou o começo dele) — "UBER *TRIP" × "Uber", "PADARIA BOA" × "padaria". */
export function nomesParecidos(a0: string, b0: string): boolean {
  const a = normalizar(a0).replace(/[^a-z0-9 ]/g, ' ').trim(), b = normalizar(b0).replace(/[^a-z0-9 ]/g, ' ').trim();
  if (!a || !b) return false;
  if (a === b || a.replace(/\s/g, '') === b.replace(/\s/g, '')) return true;
  const pa = a.split(/\s+/).filter((w) => w.length >= 4), pb = b.split(/\s+/).filter((w) => w.length >= 4);
  return pa.some((w) => pb.some((v) => v.startsWith(w) || w.startsWith(v)));
}

/**
 * v2.73 · Lançamentos do app que são a mesma compra de uma linha da fatura. Casamento global: cada lançamento do app
 * com UMA linha só, a mais parecida primeiro (antes era a 1ª que aparecesse — dois cafés iguais podiam virar um).
 * - `exato`: mesmo valor (±1 centavo) e até 3 dias → já lançado, não entra;
 * - `provavel`: valor perto (até R$ 1 ou 5%) e até 5 dias, ou mesmo valor até 7 dias, ou nome parecido com até
 *   R$ 2/10% e 7 dias → "parece já lançado": fica de fora, mas pra você confirmar antes de importar.
 */
export function parearRepetidos(D: Data, linhas: Linha[], tipo: TipoImport, cartao?: Cartao): Map<number, { x: Lancamento; certeza: 'exato' | 'provavel'; dv: number; dd: number }> {
  const pares: { k: number; x: Lancamento; certeza: 'exato' | 'provavel'; dv: number; dd: number; nota: number }[] = [];
  linhas.forEach((l, k) => {
    if (!l.valor || PAGAMENTO.test(normalizar(l.desc)) || (l.parcela && cartao)) return; // parcelas têm regra própria
    const ehSaida = l.valor > 0, v0 = Math.abs(l.valor);
    for (const x of D.lancamentos) {
      if ((tipo === 'fatura') !== !!x.cartaoId || (cartao && x.cartaoId && x.cartaoId !== cartao.id)) continue;
      if (x.tipo !== (ehSaida ? 'saida' : 'entrada') || x.cat === 'fatura' || x.antecipacaoDe) continue;
      const parc = x.parcelas && x.parcelas > 1;
      const v = parc ? Math.round(x.valor / x.parcelas!) : x.valor;
      const dv = Math.abs(v - v0);
      const dd = Math.abs(parse(x.data).getTime() - parse(l.data).getTime()) / 86400000;
      const exato = (dv <= (x.parcelas ?? 1) || x.valor === v0) && dd <= 3;
      const nome = nomesParecidos(x.desc, l.desc);
      // v2.73.1: compra pulada (FIN, Pula Compra) volta numa fatura seguinte com o valor corrigido (juros/tarifa) e,
      // às vezes, outra data — mesmo nome, até 15% a mais (ou 2% a menos) e até 45 dias
      const pulada = !!l.adiado && nome && v0 >= v * 0.98 && v0 <= v * 1.15 + 100 && dd <= 45;
      const provavel = !parc && (pulada || (dv <= Math.max(100, Math.round(v0 * 0.05)) && dd <= 5) || (dv <= 1 && dd <= 7) || (nome && dv <= Math.max(200, Math.round(v0 * 0.1)) && dd <= 7));
      if (!exato && !provavel) continue;
      const nota = (exato ? 0 : 1) + dv / Math.max(v0, 1) + dd * 0.05 + (nome ? 0 : 0.2) + (x.importado ? 0.3 : 0);
      pares.push({ k, x, certeza: exato ? 'exato' : 'provavel', dv, dd: Math.round(dd), nota });
    }
  });
  const out = new Map<number, { x: Lancamento; certeza: 'exato' | 'provavel'; dv: number; dd: number }>();
  const usados = new Set<string>();
  for (const p of pares.sort((a, b) => a.nota - b.nota)) {
    if (out.has(p.k) || usados.has(p.x.id)) continue;
    usados.add(p.x.id);
    out.set(p.k, { x: p.x, certeza: p.certeza, dv: p.dv, dd: p.dd });
  }
  return out;
}

const PAGAMENTO = /pagamento (de )?fatura|pagamento recebido|pagamento via|pagamento em conta|pgto fatura|pag fatura|pagto fatura|pagamento efetuado|credito de pagamento|pagamento debito automatico/;

export function preparar(D: Data, linhas: Linha[], tipo: TipoImport, cartao?: Cartao, venc?: ISODate): Item[] {
  // fatura: o sinal predominante é o de compra (alguns bancos exportam compras negativas)
  const sinal = tipo === 'fatura' && linhas.filter((l) => l.valor < 0).length > linhas.length / 2 ? -1 : 1;
  const mk = monthKey(linhas[0]?.data ?? dateOf(2000, 0, 1));
  const usados = new Set<string>(); // v2.64.2: cada compra do app casa com uma linha só do PDF
  const repetidos = parearRepetidos(D, linhas.map((l0) => ({ ...l0, valor: l0.valor * sinal })), tipo, cartao);
  return linhas.map((l0, k) => {
    const l = { ...l0, valor: l0.valor * sinal };
    const ehSaida = l.valor > 0;
    let sug = sugerir(l.desc, ehSaida ? 'saida' : 'entrada', D.aprendido);
    // compra parcelada é um bem/serviço comprado, não conta mensal nem assinatura
    if (l.parcela && (!sug || sug.cat === 'contas' || sug.cat === 'assinaturas')) sug = { cat: 'compras', ico: sug?.ico ?? catE('compras') } as typeof sug;
    const it: Item = { ...l, id: uid(), cat: sug?.cat ?? (ehSaida ? 'outros' : 'outros_in'), ico: sug?.ico || catE(sug?.cat ?? 'outros'), incluir: true };
    const n = normalizar(l.desc);
    if (PAGAMENTO.test(n)) return { ...it, cat: 'fatura', ico: '💳', incluir: false, motivo: 'pagamento' };
    // parcela de uma compra já importada antes (fatura do mês passado traz a mesma compra como 2/10, 3/10…)
    // v2.64.2: casa também a compra lançada à mão com outro nome/data (mesmo nº de parcelas e valor da parcela,
    // até 5 dias de diferença ou o mesmo começo de nome) — antes ela virava uma 2ª compra igual. Entre várias,
    // fica a de mesma data e mesmo nome, e uma compra do app não é usada por duas linhas.
    if (l.parcela && cartao) {
      const nl = normalizar(l.desc);
      const dias = (x: Lancamento) => Math.abs(parse(x.data).getTime() - parse(l.data).getTime()) / 86400000;
      const nomeParecido = (x: Lancamento) => { const a = normalizar(x.desc); return a === nl || a.replace(/\s/g, '') === nl.replace(/\s/g, '') || (a.split(' ')[0].length >= 4 && (nl.startsWith(a.split(' ')[0]) || nl.replace(/\s/g, '').startsWith(a.replace(/\s/g, '').slice(0, 6)))); };
      // v2.64.3: com o vencimento da fatura, sabe qual parcela (i/n) cada compra do app tem NESTA fatura. A linha
      // "2/3" casa primeiro com a compra cuja 2ª parcela cai aqui — e aceita mais diferença de valor (o banco põe
      // os centavos que sobram na 1ª parcela: 137,34 + 134,66 + 134,66). Antes casava pelo valor e podia pegar a 3/3
      // de outra compra igual, e a certa ficava "não veio".
      const iAqui = (x: Lancamento) => (venc ? eventosEntre({ ...D, recorrentes: [], lancamentos: [x] }, addDays(venc, -45), addDays(venc, 45)).find((e) => e.venc === venc)?.parcela?.i : undefined);
      const dif = (x: Lancamento) => Math.abs(Math.round(x.valor / x.parcelas!) - Math.abs(l.valor));
      const cand = D.lancamentos.filter((x) => x.cartaoId === cartao.id && x.parcelas === l.parcela!.n
        && (dif(x) <= 2 * x.parcelas! || (iAqui(x) === l.parcela!.i && dif(x) <= Math.max(500, Math.round(Math.abs(l.valor) * 0.03))))
        && (x.data === l.data || nomeParecido(x) || dias(x) <= 5));
      const idx0 = new Map(cand.map((x) => [x.id, iAqui(x)]));
      // parcela diferente (ex.: o app espera a 3/3 e a linha é 2/3) e datas longe: é outra compra, não casa
      for (let k = cand.length - 1; k >= 0; k--) { const x = cand[k]; const ix = idx0.get(x.id); if (venc && ix !== undefined && ix !== l.parcela!.i && dias(x) > 5) cand.splice(k, 1); }
      const idx = idx0;
      const nota = (x: Lancamento) => (usados.has(x.id) ? 100 : 0) + (venc && idx.get(x.id) !== l.parcela!.i ? 20 : 0) + Math.min(8, dias(x)) + (normalizar(x.desc) === nl ? 0 : 2) + (x.importado ? 0 : 1);
      const mesma = cand.sort((a, b) => nota(a) - nota(b))[0];
      if (mesma) { usados.add(mesma.id); return { ...it, incluir: false, motivo: 'parcela', jaLancado: mesma.id }; }
    }
    // v2.73: à vista (e parcela sem par acima) → casamento global com o que já está no app (exato ou provável)
    const par = repetidos.get(k);
    if (par?.certeza === 'exato') return { ...it, incluir: false, motivo: 'duplicado', jaLancado: par.x.id };
    if (par) return { ...it, incluir: false, motivo: 'provavel', jaLancado: par.x.id, parecido: { dv: par.dv, dd: par.dd } };
    // parcela sem compra parecida: duplicado pelo jeito de antes (mesmo valor, ±3 dias, mesmo meio)
    const dup = l.parcela && D.lancamentos.find((x) => {
      if ((tipo === 'fatura') !== !!x.cartaoId || (cartao && x.cartaoId && x.cartaoId !== cartao.id)) return false;
      if (x.tipo !== (ehSaida ? 'saida' : 'entrada')) return false; // crédito só bate com crédito; compra com compra
      const v = x.parcelas && x.parcelas > 1 ? Math.round(x.valor / x.parcelas) : x.valor;
      const dd = Math.abs(parse(x.data).getTime() - parse(l.data).getTime()) / 86400000;
      return (Math.abs(v - Math.abs(l.valor)) <= (x.parcelas ?? 1) || x.valor === Math.abs(l.valor)) && dd <= 3 && x.cat !== 'fatura';
    });
    if (dup) return { ...it, incluir: false, motivo: 'duplicado', jaLancado: dup.id };
    if (tipo === 'fatura' && !ehSaida) return { ...it, motivo: 'entrada' }; // estorno: entra como crédito na fatura
    // extrato: o que já é fixo (mesmo valor ±1%, dia ±3) não entra de novo
    const fixo = D.recorrentes.some((r) => ativaEm(r, mk) && Math.abs(r.valor - Math.abs(l.valor)) <= r.valor * 0.01 && bateComFixo(r, l.data) && (tipo === 'extrato' ? !r.cartaoId : r.cartaoId === cartao?.id));
    if (fixo) return { ...it, incluir: false, motivo: 'fixo' };
    return it;
  });
}

/**
 * v2.73 · O que você lançou à mão neste cartão, cai NESTA fatura e não achou par em nenhuma linha do PDF. Se a compra
 * estiver no PDF com outro valor/data, importar deixaria as duas — por isso aparece pra você decidir (manter ou apagar).
 */
export function seusSemPar(D: Data, itens: Item[], cartao: Cartao, venc: ISODate): Lancamento[] {
  const casados = new Set(itens.map((i) => i.jaLancado).filter(Boolean) as string[]);
  const meus = D.lancamentos.filter((x) => x.cartaoId === cartao.id && !x.importado && !(x.parcelas && x.parcelas > 1) && x.cat !== 'fatura' && !x.antecipacaoDe && !casados.has(x.id));
  if (!meus.length) return [];
  const nesta = new Set(eventosEntre({ ...D, recorrentes: [], lancamentos: meus }, addDays(venc, -70), addDays(venc, 40)).filter((e) => e.venc === venc).map((e) => e.ref));
  return meus.filter((x) => nesta.has(x.id)).sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * v2.73.1 · Ao confirmar a importação: os seus lançamentos que casaram com uma linha passam a ficar NESTA fatura (o
 * banco diz que é aqui — ex.: a compra pulada que você tinha lançado em outubro, ou a do dia do fechamento) e, se
 * pedido, com o valor e a data do banco. Os seus sem par vão pra próxima fatura (esta já fechou) ou saem.
 * Devolve os lançamentos atualizados e as cópias de antes (pra desfazer).
 */
export function acertarSeus(lancamentos: Lancamento[], itens: Item[], cartao: Cartao, venc: ISODate, usarBanco: boolean, semPar: Record<string, 'proxima' | 'apagar'>): { lancamentos: Lancamento[]; antes: Lancamento[]; apagados: Lancamento[] } {
  const ciclo = cicloDoVenc(cartao, venc);
  const proxima = outroCiclo(cartao, ciclo, 1);
  const casou = new Map<string, Item>();
  for (const i of itens) if (i.jaLancado && (i.motivo === 'duplicado' || (i.motivo === 'provavel' && !i.incluir))) casou.set(i.jaLancado, i);
  const antes: Lancamento[] = [], apagados: Lancamento[] = [];
  const out: Lancamento[] = [];
  for (const l of lancamentos) {
    if (semPar[l.id] === 'apagar') { apagados.push(l); continue; }
    const i = casou.get(l.id);
    let n = l;
    if (i && l.cartaoId === cartao.id && !(l.parcelas && l.parcelas > 1)) {
      n = { ...l, fatura: ciclo, ...(i.motivo === 'provavel' && usarBanco ? { valor: Math.abs(i.valor), data: i.data } : {}), ...(i.adiado ? { adiado: true, adiadoEm: venc } : {}) };
    } else if (semPar[l.id] === 'proxima') n = { ...l, fatura: proxima };
    const mudou = n.fatura !== l.fatura || n.valor !== l.valor || n.data !== l.data || n.adiado !== l.adiado;
    if (mudou) antes.push(l);
    out.push(mudou ? n : l);
  }
  return { lancamentos: out, antes, apagados };
}

/**
 * Converte os itens aprovados em lançamentos.
 * Com o vencimento da fatura (`venc`, lido do PDF): tudo fica preso a ESSA fatura, e a parcela i/n
 * vira a compra inteira de n vezes cuja 1ª parcela caiu i−1 meses antes — as restantes caem nas seguintes.
 * Sem vencimento (CSV/OFX): usa a data e a regra de fechamento do cartão.
 */
export function paraLancamentos(itens: Item[], tipo: TipoImport, cartao?: Cartao, venc?: ISODate, fim?: Map<string, EscolhaParcela>): Lancamento[] {
  const agora = Date.now();
  return itens.filter((i) => i.incluir).flatMap((i): Lancamento[] => {
    const saida = i.valor > 0;
    const base: Lancamento = { id: uid(), tipo: saida ? 'saida' : 'entrada', valor: Math.abs(i.valor), cat: i.cat, ico: i.ico !== catE(i.cat) ? i.ico : undefined, desc: i.desc, data: i.data, importado: true, ...(i.adiado ? { adiado: true, ...(venc ? { adiadoEm: venc } : {}) } : {}), criado: agora };
    if (tipo !== 'fatura' || !cartao) return [{ ...base, meio: 'pix' }];
    base.cartaoId = cartao.id; base.meio = 'credito';
    if (i.parcela) {
      base.parcelas = i.parcela.n;
      base.valor = Math.abs(i.valor) * i.parcela.n;
      // v2.65: o banco não lista as próximas desta compra (antecipada/cancelada): para nesta parcela
      const e = fim?.get(i.id);
      if (e && e !== 'depois' && e !== 'duplicada' && venc) base.fimParcelas = { ate: i.parcela.i, motivo: e, venc };
    }
    if (venc) {
      // presa à fatura do PDF (pela identidade dela): a parcela i/n começou i−1 faturas antes
      base.fatura = outroCiclo(cartao, cicloDoVenc(cartao, venc), -((i.parcela?.i ?? 1) - 1));
    } else if (i.parcela) {
      const d = parse(i.data);
      base.data = dateOf(d.getFullYear(), d.getMonth() - (i.parcela.i - 1), d.getDate());
    }
    // v2.72.2 · parcelas cobradas juntas: a natural fica na compra; as outras viram a cobrança da antecipação nesta
    // fatura (como o "Antecipei/quitei" do app). Vieram todas até a última → nada mais pra frente.
    if (i.parcela && i.juntas && venc) {
      if (i.juntas.ate >= i.parcela.n) base.fimParcelas = { ate: i.parcela.i, motivo: 'antecipada', venc, pago: i.juntas.valor };
      else base.fatura = outroCiclo(cartao, cicloDoVenc(cartao, venc), -(i.juntas.ate - 1)); // as que faltam seguem dali
      return [base, cobrancaJuntas(base, i.juntas.valor, cartao, venc, agora)];
    }
    return [base];
  });
}

/** A cobrança das parcelas que vieram juntas (lançamento ligado à compra, como na antecipação feita no app). */
function cobrancaJuntas(l: Pick<Lancamento, 'id' | 'cat' | 'ico' | 'desc' | 'data'>, valor: number, cartao: Cartao, venc: ISODate, agora: number): Lancamento {
  return {
    id: uid(), tipo: 'saida', valor, cat: l.cat, ...(l.ico ? { ico: l.ico } : {}), desc: `Antecipação · ${l.desc || 'parcelas'}`, data: l.data,
    cartaoId: cartao.id, meio: 'credito', fatura: cicloDoVenc(cartao, venc), antecipacaoDe: l.id, importado: true, criado: agora,
  };
}

/**
 * v2.72.2 · Parcelas cobradas juntas de uma compra que JÁ estava no app (a linha casou com ela): a cobrança das outras
 * entra nesta fatura e, se veio até a última, as próximas param (antecipada).
 */
export function juntasDeCompraExistente(D: Data, itens: Item[], cartao: Cartao, venc: ISODate): { escolhas: { id: string; i: number; escolha: EscolhaParcela }[]; cobrancas: Lancamento[] } {
  const escolhas: { id: string; i: number; escolha: EscolhaParcela }[] = [];
  const cobrancas: Lancamento[] = [];
  const agora = Date.now();
  for (const it of itens) {
    if (!it.juntas || !it.parcela || !it.jaLancado || it.motivo !== 'parcela') continue;
    const l = D.lancamentos.find((x) => x.id === it.jaLancado);
    if (!l || D.lancamentos.some((x) => x.antecipacaoDe === l.id)) continue;
    cobrancas.push(cobrancaJuntas(l, it.juntas.valor, cartao, venc, agora));
    if (it.juntas.ate >= it.parcela.n) escolhas.push({ id: l.id, i: it.parcela.i + 1, escolha: 'antecipada' });
  }
  return { escolhas, cobrancas };
}

/**
 * v2.59 · Datas que o PDF informa, só pra ESSA fatura: o cartão continua com os dias do cadastro e ganha
 * `datas[identidade] = { fecha, vence }` quando o banco mudou pelo calendário. A identidade é o vencimento
 * normal mais perto do que o PDF diz. Datas iguais às normais não são guardadas.
 */
export function comDatasDoPDF(c: Cartao, venc?: ISODate, fecha?: ISODate): Cartao {
  if (!venc) return c;
  const v = parse(venc);
  const perto = [-1, 0, 1].map((k) => dateOf(v.getFullYear(), v.getMonth() + k, c.vencimento))
    .sort((a, b) => Math.abs(parse(a).getTime() - v.getTime()) - Math.abs(parse(b).getTime() - v.getTime()))[0];
  const datas = { ...(c.datas ?? {}) };
  const d: { fecha?: ISODate; vence?: ISODate } = {};
  if (venc !== perto) d.vence = venc;
  if (fecha && fecha !== fechaNormal(c, perto)) d.fecha = fecha;
  if (d.vence || d.fecha) datas[perto] = d; else delete datas[perto];
  const { datas: _x, ...sem } = c;
  return Object.keys(datas).length ? { ...sem, datas } : sem;
}

export interface Reajuste { venc: ISODate; antes: number; depois: number }

/**
 * Encaixa a importação no que já existia:
 * - a fatura importada substitui o valor informado à mão nela (ajuste);
 * - nas faturas SEGUINTES, o valor informado à mão já incluía as parcelas que agora vêm da importação:
 *   o ajuste é reduzido por elas, pra não contar em dobro (o total que você informou continua valendo).
 */
export function encaixar(D: Data, novos: Lancamento[], cartao: Cartao, venc: ISODate): { lancamentos: Lancamento[]; reajustes: Reajuste[] } {
  const ehAjuste = (l: Lancamento) => l.cartaoId === cartao.id && l.cat === 'fatura' && l.desc.startsWith('Ajuste fatura');
  const vencDe = (l: Lancamento) => (l.fatura ? vencReal(cartao, cicloDoVenc(cartao, l.fatura)) : pagamentoCartao(cartao, l.data));
  // quanto a importação põe em cada fatura futura
  const porVenc = new Map<ISODate, number>();
  for (const e of eventosEntre({ ...D, lancamentos: novos, recorrentes: [] }, addDays(venc, 1), addDays(venc, 31 * 50)))
    if (e.venc && e.venc > venc) porVenc.set(e.venc, (porVenc.get(e.venc) ?? 0) - e.valor);
  const reajustes: Reajuste[] = [];
  const lancamentos: Lancamento[] = [];
  for (const l of D.lancamentos) {
    if (!ehAjuste(l)) { lancamentos.push(l); continue; }
    const v = vencDe(l);
    if (v === venc) continue; // fatura importada: o PDF manda
    const add = porVenc.get(v) ?? 0;
    if (v < venc || !add) { lancamentos.push(l); continue; }
    const antes = l.tipo === 'saida' ? l.valor : -l.valor;
    const depois = antes - add;
    porVenc.set(v, 0); // um ajuste por fatura absorve
    reajustes.push({ venc: v, antes, depois });
    if (depois) lancamentos.push({ ...l, tipo: depois > 0 ? 'saida' : 'entrada', valor: Math.abs(depois), fatura: v });
  }
  return { lancamentos: [...lancamentos, ...novos], reajustes };
}

// ---------------- análise ----------------
export interface Analise {
  total: number;
  porCategoria: { cat: string; valor: number; pct: number }[];
  maiores: Item[];
  parcelados: { item: Item; faltam: number; valorMes: number; ultima: ISODate }[];
  /** Compromisso já assumido nos próximos meses (parcelas que continuam). */
  proximosMeses: { mes: string; valor: number }[];
  assinaturas: Item[];
  avista: number;
  /** Estornos/créditos (abatem a fatura). */
  creditos: number;
  /** Soma das parcelas que ainda vão cair. */
  restante: number;
  /** v2.64 · Compras à vista desta fatura (sem parcela, sem pagamento, sem o que já é fixo). */
  avistaTipico: number;
  /** Sugestão de gasto típico: o à vista, arredondado (antes era o total, com as parcelas). */
  tipicoSugerido: number;
  /** Conferências com o que o próprio banco imprimiu. */
  conferencia?: { banco: number; lido: number };
  confProxima?: { banco: number; calc: number };
  confRestante?: { banco: number; calc: number };
}

export function analisar(itens: Item[], ref: ISODate, cartao?: Cartao, meta: MetaFatura = {}): Analise {
  const ok = itens.filter((i) => i.motivo !== 'pagamento' && i.valor > 0);
  const total = ok.reduce((a, i) => a + valorNaFatura(i), 0);
  const cats = new Map<string, number>();
  ok.forEach((i) => cats.set(i.cat, (cats.get(i.cat) ?? 0) + valorNaFatura(i)));
  const porCategoria = [...cats.entries()].map(([cat, valor]) => ({ cat, valor, pct: total ? valor / total : 0 })).sort((a, b) => b.valor - a.valor);
  const parcelados = ok.filter((i) => i.parcela && ultimaQueVeio(i) < i.parcela.n).map((i) => {
    const faltam = i.parcela!.n - ultimaQueVeio(i);
    const d = parse(meta.vencimento ?? i.data);
    const ultimaCompra = dateOf(d.getFullYear(), d.getMonth() + faltam, d.getDate());
    return { item: i, faltam, valorMes: i.valor, ultima: meta.vencimento || !cartao ? ultimaCompra : pagamentoCartao(cartao, ultimaCompra) };
  });
  const mk0 = monthKey(meta.vencimento ?? ref);
  const proximosMeses = Array.from({ length: 6 }, (_, k) => {
    const mes = addMonths(mk0, k + 1);
    const valor = parcelados.filter((p) => p.faltam > k).reduce((a, p) => a + p.valorMes, 0);
    return { mes, valor };
  });
  const assinaturas = ok.filter((i) => i.cat === 'assinaturas');
  const avista = ok.filter((i) => !i.parcela).reduce((a, i) => a + i.valor, 0);
  const creditos = -itens.filter((i) => i.valor < 0 && i.motivo !== 'pagamento').reduce((a, i) => a + i.valor, 0);
  const restante = parcelados.reduce((a, p) => a + p.faltam * p.valorMes, 0);
  const avistaTipico = ok.filter((i) => !i.parcela && i.motivo !== 'fixo').reduce((a, i) => a + i.valor, 0);
  return {
    total, porCategoria, maiores: [...ok].sort((a, b) => valorNaFatura(b) - valorNaFatura(a)).slice(0, 5), parcelados, proximosMeses, assinaturas, avista, creditos, restante,
    avistaTipico, tipicoSugerido: Math.round(avistaTipico / 1000) * 1000,
    conferencia: meta.totalCompras != null ? { banco: meta.totalCompras, lido: total } : undefined,
    confProxima: meta.proximaFatura != null ? { banco: meta.proximaFatura, calc: proximosMeses[0]?.valor ?? 0 } : undefined,
    confRestante: meta.totalProximas != null ? { banco: meta.totalProximas, calc: restante } : undefined,
  };
}

/**
 * Reimportar a mesma fatura não duplica nada, mas recupera a marca "FIN" (compra pulada) das compras
 * que já estavam no app — importadas antes de o app guardar essa marca — e em qual fatura ela apareceu.
 */
export function marcarAdiados(lancamentos: Lancamento[], itens: Item[], venc?: ISODate): Lancamento[] {
  const ids = new Set(itens.filter((i) => i.adiado && i.jaLancado).map((i) => i.jaLancado!));
  if (!ids.size) return lancamentos;
  return lancamentos.map((l) => (ids.has(l.id) && (!l.adiado || (venc && !l.adiadoEm)) ? { ...l, adiado: true, ...(venc ? { adiadoEm: l.adiadoEm ?? venc } : {}) } : l));
}

// ---------------- conferência das parcelas (v2.64) ----------------
export type EscolhaParcela = 'antecipada' | 'cancelada' | 'depois' | 'duplicada';
export interface ParcelaFaltando {
  lanc: Lancamento; i: number; n: number; valor: number; faltam: number; restante: number; sugestao?: EscolhaParcela;
  /** v2.64.2: a mesma compra está 2× no app — esta é a repetida; `gemea` veio nesta fatura. */
  gemea?: Lancamento;
  /** A gêmea tem a mesma data (até 3 dias): quase certo que é cópia. Datas diferentes: pode ser outra compra no mesmo lugar. */
  mesmaData?: boolean;
  /** Há alguma linha do PDF com esse valor? (se não, o app não leu essa linha) */
  temLinha: boolean;
}
export interface ConferenciaParcelas { vieram: Evento[]; naoVieram: ParcelaFaltando[]; creditos: Item[] }

/**
 * Compara as parcelas que o app esperava nesta fatura (compras parceladas que já estavam no app) com o que
 * veio no PDF. A que não veio pode ter sido antecipada/quitada, cancelada — ou só vem depois.
 * Crédito do mesmo valor do que faltava pagar da compra (ou com "antecipação" no nome) sugere "antecipada".
 */
export function conferirParcelas(D: Data, cartao: Cartao, venc: ISODate, itens: Item[]): ConferenciaParcelas {
  const vieramIds = new Set(itens.filter((i) => (i.motivo === 'parcela' || i.motivo === 'duplicado') && i.jaLancado).map((i) => i.jaLancado!));
  const lanc = new Map(D.lancamentos.map((l) => [l.id, l]));
  const esperadas = eventosEntre(D, addDays(venc, -45), addDays(venc, 45))
    .filter((e) => e.cartaoId === cartao.id && e.venc === venc && e.lanc && e.parcela && lanc.has(e.ref));
  const creditos = itens.filter((i) => i.valor < 0 && i.motivo !== 'pagamento');
  const vieram = esperadas.filter((e) => vieramIds.has(e.ref));
  const naoVieram = esperadas.filter((e) => !vieramIds.has(e.ref)).map((e): ParcelaFaltando => {
    const l = lanc.get(e.ref)!;
    const faltam = e.parcela!.n - e.parcela!.i + 1;
    const valor = -e.valor;
    const restante = valor * faltam;
    const perto = (v: number) => Math.abs(v - valor) <= Math.max(2 * e.parcela!.n, Math.round(valor * 0.01));
    // a mesma compra 2× no app: outra compra do cartão, mesma parcela (i/n) e valor, que veio nesta fatura
    // v2.64.4: a data da compra decide — cópia tem a mesma data (até 3 dias); duas compras no mesmo lugar, datas diferentes
    const dd = (id: string) => Math.abs(parse(lanc.get(id)!.data).getTime() - parse(l.data).getTime()) / 86400000;
    const gem = vieram.filter((v) => v.ref !== e.ref && v.parcela!.n === e.parcela!.n && v.parcela!.i === e.parcela!.i && perto(-v.valor)).sort((a, b) => dd(a.ref) - dd(b.ref))[0];
    const temLinha = itens.some((i) => i.valor > 0 && perto(i.valor));
    if (gem) {
      const mesmaData = dd(gem.ref) <= 3;
      return { lanc: l, i: e.parcela!.i, n: e.parcela!.n, valor, faltam, restante, gemea: lanc.get(gem.ref), mesmaData, temLinha, ...(mesmaData ? { sugestao: 'duplicada' as const } : {}) };
    }
    const nome = normalizar(l.desc).split(' ')[0];
    const bate = creditos.some((c) => Math.abs(-c.valor - restante) <= 100 * faltam || (!!nome && /antecip|adiant/i.test(c.desc) && normalizar(c.desc).includes(nome)));
    return { lanc: l, i: e.parcela!.i, n: e.parcela!.n, valor, faltam, restante, temLinha, ...(bate ? { sugestao: 'antecipada' as const } : {}) };
  });
  return { vieram, naoVieram, creditos };
}

/**
 * Aplica o que se decidiu: antecipada/cancelada → só as parcelas antes desta fatura acontecem;
 * duplicada → a compra repetida sai do app (a importação guarda uma cópia, pra desfazer).
 */
export function aplicarFimParcelas(lancamentos: Lancamento[], escolhas: { id: string; i: number; escolha: EscolhaParcela }[], venc: ISODate): Lancamento[] {
  const fim = new Map(escolhas.filter((e) => e.escolha !== 'depois').map((e) => [e.id, e]));
  if (!fim.size) return lancamentos;
  return lancamentos.flatMap((l) => {
    const e = fim.get(l.id);
    if (!e) return [l];
    if (e.escolha === 'duplicada') return [];
    return [{ ...l, fimParcelas: { ate: e.i - 1, motivo: e.escolha as 'antecipada' | 'cancelada', venc } }];
  });
}

// ---------------- próximas faturas do banco × o que o app prevê (v2.65) ----------------
/**
 * Parcelas desta fatura que continuam (i < n) mas cuja próxima (i+1) NÃO está na lista "próximas faturas"
 * do PDF — normalmente porque foi antecipada (ou a compra foi cancelada). Só quando o PDF traz a lista.
 */
export function proximasFaltando(itens: Item[], proximas?: Linha[]): Item[] {
  if (!proximas?.length) return [];
  return itens.filter((i) => i.valor > 0 && i.parcela && ultimaQueVeio(i) < i.parcela.n && (i.incluir || i.motivo === 'parcela' || i.motivo === 'duplicado')
    && !proximas.some((f) => f.parcela!.n === i.parcela!.n && f.parcela!.i === ultimaQueVeio(i) + 1
      && Math.abs(Math.abs(f.valor) - i.valor) <= Math.max(2 * i.parcela!.n, Math.round(i.valor * 0.01))
      && (f.data === i.data || normalizar(f.desc) === normalizar(i.desc))));
}
