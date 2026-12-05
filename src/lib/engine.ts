import { addDays, dateOf, daysInMonth, monthKey, parse, today } from './dates';
import { horaDoLanc } from './hora';
import { catN } from './categories';
import { agrupado, ocorrencias, pagamentosAgrupados, pausado, reembolsosDoFixo } from './recorrencia';

/** sufixo da referência dos reembolsos de um fixo (o reembolso não é o fixo em si: chave própria) */
export const SUF_REEMBOLSO = '~reembolso';
import type { Cartao, Data, Evento, ISODate, Recorrente } from './types';

/*
 * Ciclos do cartão. Cada fatura tem uma IDENTIDADE: o vencimento "normal", pelos dias do cadastro.
 * v2.59: o banco às vezes muda as datas de uma fatura pelo calendário (fecha 28 em vez de 30, vence 5 em vez
 * de 7). Essas datas reais ficam em `c.datas[identidade]` e valem só pra aquela fatura.
 */
const somaMes = (c: Cartao, vN: ISODate, k: number) => { const v = parse(vN); return dateOf(v.getFullYear(), v.getMonth() + k, c.vencimento); };
/** Ciclo `k` meses depois (ou antes) de outro, pela identidade. */
export const outroCiclo = somaMes;
/** Fechamento normal (dia do cadastro) da fatura de identidade `vN`. */
export function fechaNormal(c: Cartao, vN: ISODate): ISODate {
  const v = parse(vN);
  return dateOf(v.getFullYear(), v.getMonth() - (c.vencimento <= c.fechamento ? 1 : 0), c.fechamento);
}
/** Vencimento real da fatura (o do PDF, se foi diferente; senão o normal). */
export const vencReal = (c: Cartao, vN: ISODate): ISODate => c.datas?.[vN]?.vence ?? vN;
/** Fechamento real da fatura: compras a partir dele vão pra próxima. */
export const fechaReal = (c: Cartao, vN: ISODate): ISODate => c.datas?.[vN]?.fecha ?? fechaNormal(c, vN);
/** Identidade da fatura a partir de um vencimento (real ou normal). */
export function cicloDoVenc(c: Cartao, venc: ISODate): ISODate {
  for (const [vN, d] of Object.entries(c.datas ?? {})) if (d.vence === venc) return vN;
  const v = parse(venc);
  return dateOf(v.getFullYear(), v.getMonth(), c.vencimento);
}
/** Em qual fatura (identidade) cai uma compra: antes do fechamento real, na do ciclo; no dia ou depois, na próxima. */
export function cicloCartao(c: Cartao, compra: ISODate): ISODate {
  const d = parse(compra);
  let m = d.getMonth();
  // no dia do fechamento ou depois → próxima fatura. v2.66.3: "fecha dia 31" num mês de 30 dias fecha no dia 30
  // (e em fevereiro no 28/29) — antes, a compra do dia 30/11 num cartão que fecha 31 ficava na fatura que já tinha fechado
  if (d.getDate() >= Math.min(c.fechamento, daysInMonth(d.getFullYear(), m))) m++;
  if (c.vencimento <= c.fechamento) m++; // vencimento cai no mês seguinte ao fechamento
  const vN = dateOf(d.getFullYear(), m, c.vencimento);
  if (!c.datas) return vN;
  const ant = somaMes(c, vN, -1);
  if (compra < fechaReal(c, ant)) return ant; // a anterior fechou mais tarde que o normal
  if (compra >= fechaReal(c, vN)) return somaMes(c, vN, 1); // esta fechou mais cedo que o normal
  return vN;
}

/** Data em que uma compra no cartão sai da conta: o vencimento (real) da fatura em que ela cai. */
export function pagamentoCartao(c: Cartao, compra: ISODate): ISODate {
  return vencReal(c, cicloCartao(c, compra));
}

/** Data em que a fatura sai da conta: o vencimento, ou a data em que o usuário pagou/agendou. */
export function pagamentoFatura(D: Data, c: Cartao, venc: ISODate) {
  const p = D.pagFaturas?.[`${c.id}|${venc}`];
  return { data: p?.data ?? venc, ts: p?.ts };
}

/**
 * Cache por versão dos dados: o estado é imutável (toda mudança cria um novo objeto), então o mesmo
 * cálculo pedido por várias telas (Início, sugestões, carteira…) é feito uma vez só por versão.
 */
function memo<T>(cache: WeakMap<Data, Map<string, T>>, D: Data, chave: string, calc: () => T): T {
  let m = cache.get(D);
  if (!m) cache.set(D, (m = new Map()));
  const hit = m.get(chave);
  if (hit !== undefined) return hit;
  const r = calc();
  if (m.size > 48) m.clear();
  m.set(chave, r);
  return r;
}
const cacheEventos = new WeakMap<Data, Map<string, Evento[]>>();
const cacheProjecao = new WeakMap<Data, Map<string, Projecao>>();

/** Todos os movimentos de caixa com data em [de, ate], ordenados. (Resultado compartilhado: não altere a lista.) */
export function eventosEntre(D: Data, de: ISODate, ate: ISODate): Evento[] {
  return memo(cacheEventos, D, `${de}|${ate}`, () => calcularEventos(D, de, ate));
}

function calcularEventos(D: Data, de: ISODate, ate: ISODate): Evento[] {
  const out: Evento[] = [];
  const cartao = (id?: string | null) => (id ? D.cartoes.find((c) => c.id === id) : undefined);
  const d0 = parse(de);
  const d1 = parse(ate);
  const end = d1.getFullYear() * 12 + d1.getMonth();

  const pushRec = (r: Recorrente, occ: ISODate) => {
    const c = cartao(r.cartaoId);
    const venc = c ? pagamentoCartao(c, occ) : undefined;
    const pg = c ? pagamentoFatura(D, c, venc!) : undefined;
    const cash = pg ? pg.data : occ;
    if (cash >= de && cash <= ate) {
      out.push({ venc, ...(pg?.ts ? { lanc: true, criado: pg.ts } : {}), data: cash, valor: r.tipo === 'entrada' ? r.valor : -r.valor, desc: r.desc, cat: r.cat, ico: r.ico, fixo: true, ref: r.id, cartao: c?.nome ?? null, cartaoId: c?.id, criado: pg?.ts ?? (c ? 0 : r.criado ?? 0) });
    }
  };
  for (const r of D.recorrentes) {
    // semanal/anual: regras próprias (o caminho mensal abaixo fica como sempre foi)
    if (r.freq) {
      if (agrupado(r)) {
        // v2.54: sessões do mês pagas juntas, num dia só (fora do cartão)
        for (const p of pagamentosAgrupados(r, de, ate)) {
          out.push({ data: p.data, valor: r.tipo === 'entrada' ? p.valor : -p.valor, desc: r.desc, cat: r.cat, ico: r.ico, fixo: true, ref: r.id, cartao: null, sessoes: p.n, criado: r.criado ?? 0 });
        }
      } else for (const occ of ocorrencias(r, addDays(de, -62), ate)) pushRec(r, occ);
      // v2.54: reembolso no mês seguinte (entra na conta: Pix do convênio)
      for (const x of reembolsosDoFixo(r, de, ate)) {
        out.push({ data: x.data, valor: x.valor, desc: `Reembolso · ${r.desc}`, cat: 'reembolso', fixo: true, ref: `${r.id}${SUF_REEMBOLSO}`, cartao: null, sessoes: x.n, reembolso: { rec: r.id, mk: x.mk }, criado: r.reembolso?.caiu?.[x.mk]?.em ?? r.criado ?? 0 });
      }
      continue;
    }
    // começa 2 meses antes: compras recorrentes no cartão pagam no mês seguinte
    let y = d0.getFullYear();
    let m = d0.getMonth() - 2;
    while (y * 12 + m <= end) {
      const occ = dateOf(y, m, r.dia);
      const mk = monthKey(occ);
      if (mk >= r.inicio && (!r.fim || mk <= r.fim) && !pausado(r, occ)) {
        const c = cartao(r.cartaoId);
        const venc = c ? pagamentoCartao(c, occ) : undefined;
        const pg = c ? pagamentoFatura(D, c, venc!) : undefined;
        const cash = pg ? pg.data : occ;
        if (cash >= de && cash <= ate) {
          out.push({ venc, ...(pg?.ts ? { lanc: true, criado: pg.ts } : {}), data: cash, valor: r.tipo === 'entrada' ? r.valor : -r.valor, desc: r.desc, cat: r.cat, ico: r.ico, fixo: true, ref: r.id, cartao: c?.nome ?? null, cartaoId: c?.id, criado: pg?.ts ?? (c ? 0 : r.criado ?? 0) });
        }
      }
      m++;
      if (m > 11) { m = 0; y++; }
    }
  }

  // v2.66: compra que não tem como cair no período nem é olhada (com 3.000 lançamentos, salvar levava 1 s
  // num iPhone; cada tela pede vários períodos). Margem larga: fatura, adiamento e pagamento antecipado.
  const deMenos = addDays(de, -(31 * 2)), ateMais = addDays(ate, 31 * 2);
  for (const l of D.lancamentos) {
    if (l.data > ateMais && (!l.fatura || l.fatura > ateMais)) continue;
    const nParc = Math.max(1, l.parcelas ?? 1) + (l.adiar ?? 0) + 2;
    const ultimo = l.fatura && l.fatura > l.data ? l.fatura : l.data;
    if (ultimo < deMenos && addDays(ultimo, 31 * nParc) < deMenos) continue;
    const c = cartao(l.cartaoId);
    // parcelado no cartão (cai em cada fatura) ou fora dele: boleto/carnê/Pix parcelado (mês a mês, mesmo dia)
    const n = Math.max(1, l.parcelas ?? 1);
    const base = Math.floor(l.valor / n);
    const resto = l.valor - base * n;
    const pd = parse(l.data);
    const qtd = Math.min(n, l.fimParcelas?.ate ?? n); // v2.64: antecipada/cancelada — as seguintes não acontecem
    const ciclo0 = c && !l.fatura ? cicloCartao(c, l.data) : undefined;
    let hl: string | undefined; // v2.69: hora do lançamento (calculada só se alguma saída cair no dia da compra)
    for (let i = 0; i < qtd; i++) {
      const adiar = c ? 0 : l.adiar ?? 0;
      const compra = dateOf(pd.getFullYear(), pd.getMonth() + i + adiar, pd.getDate());
      // presa a uma fatura (importada/ajuste): a parcela i cai i ciclos depois dela.
      // v2.66: sem fatura, também conta por ciclo a partir da fatura da compra (como o banco faz) — contar pela
      // data (compra + i meses) punha duas parcelas na mesma fatura quando o fechamento real (do PDF) mudava
      const venc = c ? vencReal(c, somaMes(c, l.fatura ? cicloDoVenc(c, l.fatura) : ciclo0!, i)) : undefined;
      const pg = c ? pagamentoFatura(D, c, venc!) : undefined;
      const cash = pg ? pg.data : compra;
      if (cash >= de && cash <= ate) {
        const v = base + (i === 0 ? resto : 0);
        out.push({
          data: cash, valor: l.tipo === 'entrada' ? v : -v,
          desc: (l.desc || catN(l.cat)) + (n > 1 ? ` ${i + 1}/${n}` : ''),
          cat: l.cat, ico: l.ico, ref: l.id, lanc: true, venc, ...(cash === l.data && (hl ??= horaDoLanc(l) ?? '') ? { hora: hl } : {}), ...(n > 1 ? { parcela: { i: i + 1, n } } : {}), ...(l.adiado && (!l.adiadoEm || venc === l.adiadoEm) ? { adiado: true } : {}), cartao: c?.nome ?? null, cartaoId: c?.id, criado: Math.max(l.criado || 0, pg?.ts ?? 0),
        });
      }
    }
  }
  return out.sort(ordem);
}

export const chaveEvento = (e: Evento) => `${e.ref}|${e.data}`;

/** O saldo informado já inclui tudo até a data dele; só conta o que vem depois. */
export function entraNaConta(D: Data, ev: Evento) {
  const b = D.saldo;
  if (ev.data > b.data) return true;
  if (ev.data < b.data) return false;
  // no próprio dia: entra o que foi lançado depois de informar o saldo, ou o que o usuário disse que ainda não caiu
  // (um fixo fora do cartão criado depois do saldo também entra: ele não podia estar no saldo do banco)
  return ((!!ev.lanc || (!!ev.fixo && !ev.cartaoId)) && ev.criado > b.ts) || !!b.pendentes?.includes(chaveEvento(ev));
}

export interface Ponto { d: ISODate; v: number }
export interface Projecao { pts: Ponto[]; evs: Evento[]; saldoEm: (d: ISODate) => number | undefined }

const ordem = (a: Evento, b: Evento) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor);

/**
 * Faturas que ainda não fecharam (a aberta e as futuras): se o cartão tem "gasto típico",
 * completa com a diferença entre o típico e o que já foi lançado — pra projeção não ficar otimista.
 */
export function estimativas(D: Data, reais: Evento[], hoje: ISODate, fim: ISODate): Evento[] {
  const out: Evento[] = [];
  for (const c of D.cartoes) {
    if (!c.estimativa) continue;
    let vN = cicloCartao(c, hoje); // fatura aberta
    for (let k = 0, venc = vencReal(c, vN); k < 24 && venc <= fim; k++, vN = somaMes(c, vN, 1), venc = vencReal(c, vN)) {
      // v2.64: o típico é à vista — compara só com compras sem parcela (as parcelas e os fixos já estão na fatura)
      const conta = (e: Evento) => e.cartaoId === c.id && e.venc === venc && (c.estimativaModo === 'total' || (!!e.lanc && !e.parcela));
      const lancado = -reais.filter(conta).reduce((a, e) => a + e.valor, 0);
      const falta = c.estimativa - lancado;
      const pg = pagamentoFatura(D, c, venc);
      if (falta > 0 && pg.data >= hoje) {
        out.push({ data: pg.data, venc, valor: -falta, desc: `Estimativa · ${c.nome}`, cat: 'fatura', ico: '📊', ref: `est:${c.id}:${venc}`, cartao: c.nome, cartaoId: c.id, estimativa: true, criado: 0 });
      }
    }
  }
  return out;
}

/** Saldo dia a dia desde o último saldo informado até `dias` à frente de hoje. */
export function projecao(D: Data, dias: number, hoje: ISODate = today()): Projecao {
  return memo(cacheProjecao, D, `${dias}|${hoje}`, () => calcularProjecao(D, dias, hoje));
}

function calcularProjecao(D: Data, dias: number, hoje: ISODate): Projecao {
  const ini = D.saldo.data < hoje ? D.saldo.data : hoje;
  const fim = addDays(hoje, dias);
  const reais = eventosEntre(D, ini, fim);
  const evs = [...reais, ...estimativas(D, reais, hoje, fim)].sort(ordem).filter((e) => entraNaConta(D, e));
  const pts: Ponto[] = [];
  let saldo = D.saldo.valor;
  let i = 0;
  for (let d = ini; d <= fim; d = addDays(d, 1)) {
    while (i < evs.length && evs[i].data === d) saldo += evs[i++].valor;
    pts.push({ d, v: saldo });
  }
  const map = new Map(pts.map((p) => [p.d, p.v]));
  return { pts, evs, saldoEm: (d) => map.get(d) };
}

export interface ResumoMes { de: ISODate; ate: ISODate; ent: number; sai: number; evs: Evento[] }
export function resumoMes(D: Data, y: number, m: number, hoje?: ISODate): ResumoMes {
  const de = dateOf(y, m, 1);
  const ate = dateOf(y, m, 31);
  const reais = eventosEntre(D, de, ate);
  const evs = hoje ? [...reais, ...estimativas(D, eventosEntre(D, addDays(de, -62), ate), hoje, ate).filter((e) => e.data >= de)].sort(ordem) : reais;
  let ent = 0;
  let sai = 0;
  for (const e of evs) (e.valor > 0 ? (ent += e.valor) : (sai -= e.valor));
  return { de, ate, ent, sai, evs };
}

/** Movimentos de hoje que o usuário disse que ainda não caíram (contam como "ainda entra/sai", não como saldo atual). */
export function pendentesHoje(D: Data, evs: Evento[], hoje: ISODate) {
  if (D.saldo.data !== hoje || !D.saldo.pendentes?.length) return [];
  return evs.filter((e) => e.data === hoje && D.saldo.pendentes!.includes(chaveEvento(e)));
}

export interface MesFluxo { de: ISODate; ate: ISODate; atual: boolean; inicio: number; ent: number; sai: number; fim: number }
/**
 * Resumo de caixa por mês que FECHA a conta: começa com + entra − sai = termina com.
 * Mês atual: começa no saldo de hoje e conta só o que ainda vai acontecer (o passado já está no saldo).
 * Usa os mesmos eventos da projeção (inclui estimativas de cartão).
 */
export function fluxoMeses(D: Data, hoje: ISODate, n: number): MesFluxo[] {
  const h = parse(hoje);
  const fimHorizonte = dateOf(h.getFullYear(), h.getMonth() + n - 1, 31);
  const dias = Math.round((parse(fimHorizonte).getTime() - h.getTime()) / 86400000);
  const p = projecao(D, dias, hoje);
  return Array.from({ length: n }, (_, k) => {
    const de = dateOf(h.getFullYear(), h.getMonth() + k, 1);
    const ate = dateOf(h.getFullYear(), h.getMonth() + k, 31);
    const atual = k === 0;
    const desde = atual ? hoje : addDays(de, -1); // eventos estritamente depois deste dia
    const pend = atual ? pendentesHoje(D, p.evs, hoje) : [];
    const inicio = (p.saldoEm(desde) ?? D.saldo.valor) - pend.reduce((a, e) => a + e.valor, 0);
    let ent = 0, sai = 0;
    for (const e of [...pend, ...p.evs.filter((x) => x.data > desde && x.data <= ate)]) (e.valor > 0 ? (ent += e.valor) : (sai -= e.valor));
    return { de, ate, atual, inicio, ent, sai, fim: p.saldoEm(ate) ?? inicio + ent - sai };
  });
}
