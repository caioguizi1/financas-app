import { addDays } from './dates';
import { reembolsosDoFixo } from './recorrencia';
import { serieDe } from './versions';
import type { Data, ISODate, MonthKey, Recorrente } from './types';

/** Um reembolso de fixo (sessões de um mês, pago no mês seguinte). */
export interface Reemb { rec: string; mk: MonthKey; data: ISODate; valor: number; n: number; caiuEm?: number }

/**
 * v2.72 · O reembolso que está pra cair (o próximo, ainda não marcado) e o que foi marcado "já caiu" há pouco
 * (pra mostrar e poder desfazer). Olha a série inteira do fixo: o reembolso de novembro pode ser de outra versão.
 */
export function reembolsosDoMomento(D: Data, r: Pick<Recorrente, 'id' | 'serie'>, hoje: ISODate): { proximo?: Reemb; recente?: Reemb } {
  const serie = serieDe(r as Recorrente);
  const todos: Reemb[] = [];
  for (const v of D.recorrentes) {
    if (serieDe(v) !== serie || !v.reembolso) continue;
    for (const x of reembolsosDoFixo(v, addDays(hoje, -20), addDays(hoje, 60))) {
      todos.push({ rec: v.id, mk: x.mk, data: x.data, valor: x.valor, n: x.n, caiuEm: v.reembolso.caiu?.[x.mk]?.em });
    }
  }
  todos.sort((a, b) => a.data.localeCompare(b.data));
  return {
    // o próximo: de hoje até 15 dias (a época em que pode cair); um que já passou da data e não caiu fica com o
    // "saldo real agora" (que pergunta se caiu)
    proximo: todos.find((x) => !x.caiuEm && x.data >= hoje && x.data <= addDays(hoje, 15)),
    recente: [...todos].reverse().find((x) => x.caiuEm && x.data >= addDays(hoje, -10)),
  };
}

/** Marca "já caiu" hoje: passa a valer hoje (soma no saldo agora, e não mais na data prevista). */
export function marcarReembolsoCaiu(D: Data, rec: string, mk: MonthKey, hoje: ISODate, em: number): Data {
  return {
    ...D,
    recorrentes: D.recorrentes.map((r) => {
      if (r.id !== rec || !r.reembolso) return r;
      const antes = r.reembolso.datas?.[mk];
      return { ...r, reembolso: { ...r.reembolso, datas: { ...(r.reembolso.datas ?? {}), [mk]: hoje }, caiu: { ...(r.reembolso.caiu ?? {}), [mk]: { em, ...(antes ? { antes } : {}) } } } };
    }),
  };
}

/** Desfaz o "já caiu": volta pra data que estava (a do padrão, ou a previsão ajustada antes). */
export function desfazerReembolsoCaiu(D: Data, rec: string, mk: MonthKey): Data {
  return {
    ...D,
    recorrentes: D.recorrentes.map((r) => {
      const c = r.reembolso?.caiu?.[mk];
      if (r.id !== rec || !r.reembolso || !c) return r;
      const { [mk]: _d, ...datas } = r.reembolso.datas ?? {};
      const { [mk]: _c, ...caiu } = r.reembolso.caiu ?? {};
      const novasDatas = c.antes ? { ...datas, [mk]: c.antes } : datas;
      const { datas: _x, caiu: _y, ...resto } = r.reembolso;
      return { ...r, reembolso: { ...resto, ...(Object.keys(novasDatas).length ? { datas: novasDatas } : {}), ...(Object.keys(caiu).length ? { caiu } : {}) } };
    }),
  };
}
