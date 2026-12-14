import { parse } from './dates';
import { nomesParecidos } from './importar';
import type { Data, Lancamento } from './types';

/** Um lançamento seu que parece ser o mesmo que você está lançando agora. */
export interface Parecido { l: Lancamento; dv: number; dd: number; minutos?: number }

const pagamento = (l: Pick<Lancamento, 'tipo' | 'meio' | 'cartaoId'>) =>
  l.tipo === 'entrada' ? 'entrada' : l.cartaoId ? `cartao:${l.cartaoId}` : l.meio === 'boleto' ? 'boleto' : 'pix';

/**
 * v2.74 · Antes de lançar: já existe um lançamento muito parecido? Mesmo tipo e forma de pagamento (Pix/débito, o
 * mesmo cartão, boleto), mesmo nº de parcelas, valor igual ou quase (até R$ 1 ou 3%), nome parecido (ou, sem nome, a
 * mesma categoria) e data até 2 dias de distância — ou lançado nas últimas 2 horas (o "lancei duas vezes sem querer"),
 * aí até 7 dias. Lançado há pouco com o mesmo valor também conta mesmo com outro nome (digitou diferente).
 * O mais provável primeiro; no máximo 3.
 */
export function lancamentosParecidos(D: Data, n: Lancamento, agora = Date.now()): Parecido[] {
  if (!n.valor) return [];
  const out: (Parecido & { nota: number })[] = [];
  for (const x of D.lancamentos) {
    if (x.id === n.id || x.tipo !== n.tipo || x.cat === 'fatura' || x.antecipacaoDe) continue;
    if (pagamento(x) !== pagamento(n) || (x.parcelas ?? 1) !== (n.parcelas ?? 1)) continue;
    const dv = Math.abs(x.valor - n.valor);
    if (dv > Math.max(100, Math.round(n.valor * 0.03))) continue;
    const dd = Math.round(Math.abs(parse(x.data).getTime() - parse(n.data).getTime()) / 86400000);
    const minutos = x.criado && x.criado > 946684800000 && !x.importado ? Math.max(0, Math.round((agora - x.criado) / 60000)) : undefined;
    const recente = minutos !== undefined && minutos <= 120;
    if (dd > (recente ? 7 : 2)) continue;
    const nome = n.desc && x.desc ? nomesParecidos(x.desc, n.desc) : x.cat === n.cat;
    if (!nome && !(recente && dv <= 1)) continue;
    out.push({ l: x, dv, dd, ...(minutos !== undefined ? { minutos } : {}), nota: dv / Math.max(n.valor, 1) + dd * 0.1 + (recente ? 0 : 0.5) + (nome ? 0 : 0.3) });
  }
  return out.sort((a, b) => a.nota - b.nota).slice(0, 3).map(({ nota: _n, ...p }) => p);
}
