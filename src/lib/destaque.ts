/**
 * v2.69 · Destaque do dia (Início, fora do gráfico): o MAIOR valor que sai hoje e o maior que entra — seja fatura,
 * apartamento ou o que for — com o total do dia quando há mais de um. Se hoje não tem nada, o próximo grande.
 * Fatura conta como um item só (a soma das compras dela), igual ao extrato.
 */
import { addDays } from './dates';
import { agruparFaturas } from './faturas';
import type { Cartao, Evento, ISODate } from './types';

export interface LadoDoDia { maior: Evento; total: number; n: number }
export interface Destaque { sai?: LadoDoDia; entra?: LadoDoDia; proximo?: { e: Evento; dias: number } }

const lado = (evs: Evento[]): LadoDoDia | undefined => {
  if (!evs.length) return undefined;
  const maior = evs.reduce((a, e) => (Math.abs(e.valor) > Math.abs(a.valor) ? e : a));
  return { maior, total: evs.reduce((s, e) => s + e.valor, 0), n: evs.length };
};

export function destaqueDoDia(evs: Evento[], cartoes: Cartao[], hoje: ISODate, janela = 31): Destaque {
  const doDia = agruparFaturas(evs.filter((e) => e.data === hoje && e.valor !== 0), cartoes);
  const sai = lado(doDia.filter((e) => e.valor < 0));
  const entra = lado(doDia.filter((e) => e.valor > 0));
  if (sai || entra) return { sai, entra };
  const ate = addDays(hoje, janela);
  const prox = evs.filter((e) => e.data > hoje && e.data <= ate && e.valor !== 0).map((e) => e.data).sort()[0];
  if (!prox) return {};
  const dia = agruparFaturas(evs.filter((e) => e.data === prox && e.valor !== 0), cartoes);
  const e = dia.reduce((a, x) => (Math.abs(x.valor) > Math.abs(a.valor) ? x : a));
  const dias = Math.round((Date.parse(prox + 'T12:00:00') - Date.parse(hoje + 'T12:00:00')) / 86_400_000);
  return { proximo: { e, dias } };
}
