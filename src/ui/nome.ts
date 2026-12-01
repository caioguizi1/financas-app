import { nomeVisivel } from '../lib/nomes';
import { getData } from '../store';
import { parcCurta, semSufixoParc } from '../lib/parcelaTexto';
import type { Evento } from '../lib/types';

/** Nome pra exibir: como você digitou; só o que veio do banco é limpo (ver lib/nomes). */
export const nomeExib = (desc: string) => nomeVisivel(getData(), desc);
/** Nome de um evento (linha do extrato/fatura): parcela como "Loja · 11ª de 12", nunca "Loja 11/12" (parece data). */
export const nomeEv = (e: Pick<Evento, 'desc' | 'parcela'>) => e.parcela && e.parcela.n > 1
  ? `${nomeExib(semSufixoParc(e.desc, e.parcela.i, e.parcela.n))} · ${parcCurta(e.parcela.i, e.parcela.n)}`
  : nomeExib(e.desc);
