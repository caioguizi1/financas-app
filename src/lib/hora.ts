/**
 * v2.69 · Hora do lançamento. Automática: é a hora em que você salvou (o app já guardava em `criado`).
 * v2.69.1: a pedido, NÃO aparece na tela — fica guardada e serve pra pôr o extrato em ordem.
 * Só aparece quando faz sentido:
 *  - lançado no mesmo dia da data dele (escolheu "Ontem" ou outra data → a hora do registro não é a da compra);
 *  - lançado à mão (importação não traz hora; `criado` de importado é a hora da importação);
 *  - ou quando você mesmo definiu a hora (`hora`), aí vale sempre, qualquer que seja a data.
 */
import { pad, ymd } from './dates';
import type { Lancamento } from './types';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const horaValida = (h: unknown): h is string => typeof h === 'string' && HHMM.test(h);

export function horaDoLanc(l: Pick<Lancamento, 'hora' | 'criado' | 'importado' | 'data'>): string | null {
  if (horaValida(l.hora)) return l.hora;
  if (l.importado || !l.criado || l.criado < 946684800000) return null; // antes de 2000 = contador de teste, não data
  const d = new Date(l.criado);
  if (ymd(d) !== l.data) return null;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Ordem dentro do dia (extrato): com hora primeiro, da mais recente pra mais antiga (no mesmo minuto, o salvo por
 * último); sem hora depois, na ordem de sempre. v2.69.1: a hora não aparece na tela — só ordena.
 */
export function porHoraDesc<T>(xs: T[], hora: (x: T) => string | null | undefined, criado?: (x: T) => number | undefined): T[] {
  return xs.map((x, i) => ({ x, i, h: hora(x) ?? '', c: criado?.(x) ?? 0 }))
    .sort((a, b) => (a.h && b.h ? (a.h < b.h ? 1 : a.h > b.h ? -1 : b.c - a.c || a.i - b.i) : a.h ? -1 : b.h ? 1 : a.i - b.i)).map((y) => y.x);
}

/** v2.69.1 · Padrão de hora do app: "14h32" (e "09h05"). */
export const fmtHora = (hhmm: string) => hhmm.replace(':', 'h');
export const horaDeMs = (ms: number) => { const d = new Date(ms); return fmtHora(`${pad(d.getHours())}:${pad(d.getMinutes())}`); };
export const ehData = (ms?: number): ms is number => !!ms && ms >= 946684800000;

/**
 * v2.69.1 · Registro (o "backlog"): todo lançamento com o momento em que entrou no app, do mais novo pro mais
 * antigo, agrupado pelo dia em que foi lançado. Não aparece no extrato — fica em Ajustes → Registro de lançamentos.
 */
export function registro(lancamentos: Lancamento[]) {
  const xs = lancamentos.filter((l) => ehData(l.criado)).sort((a, b) => b.criado - a.criado);
  const dias = new Map<string, Lancamento[]>();
  for (const l of xs) { const d = ymd(new Date(l.criado)); (dias.get(d) ?? dias.set(d, []).get(d)!).push(l); }
  return [...dias.entries()].map(([dia, itens]) => ({ dia, itens }));
}
