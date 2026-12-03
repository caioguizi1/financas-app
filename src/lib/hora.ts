/**
 * v2.69 · Hora do lançamento. Automática: é a hora em que você salvou (o app já guardava em `criado`).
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

/** Ordem dentro do dia: com hora primeiro, da mais recente pra mais antiga; sem hora depois, na ordem de sempre. */
export function porHoraDesc<T>(xs: T[], hora: (x: T) => string | null | undefined): T[] {
  return xs.map((x, i) => ({ x, i, h: hora(x) ?? '' })).sort((a, b) => (a.h && b.h ? (a.h < b.h ? 1 : a.h > b.h ? -1 : a.i - b.i) : a.h ? -1 : b.h ? 1 : a.i - b.i)).map((y) => y.x);
}
