/**
 * v2.75 · Autocompletar do nome no ＋: enquanto você digita, até 3 nomes que você já usou.
 * Só o nome (sem valor, forma de pagamento ou data). Vem dos seus lançamentos dos últimos ~8 meses:
 * lançou, entra; apagou, sai. Importados entram com o nome limpo (o que aparece no extrato).
 */
import { normalizar } from './smart';
import type { Data, ISODate, Lancamento } from './types';

export interface NomeUsado { nome: string; k: string; vezes: number; ultima: ISODate; score: number }

const JANELA_DIAS = 240;

/** Índice dos nomes usados (montado uma vez quando você começa a digitar). */
export function indiceNomes(D: Pick<Data, 'lancamentos'>, tipo: Lancamento['tipo'], hoje: ISODate, nomeVis: (desc: string) => string): NomeUsado[] {
  const desde = new Date(Date.parse(`${hoje}T12:00:00`) - JANELA_DIAS * 864e5).toISOString().slice(0, 10);
  const g = new Map<string, { nome: string; vezes: number; ultima: ISODate }>();
  for (const l of D.lancamentos) {
    if (l.tipo !== tipo || !l.desc || l.cat === 'fatura' || l.data < desde) continue;
    const nome = nomeVis(l.desc).trim();
    const k = normalizar(nome);
    if (!k) continue;
    const x = g.get(k);
    if (!x) g.set(k, { nome, vezes: 1, ultima: l.data });
    else { x.vezes++; if (l.data > x.ultima) { x.ultima = l.data; x.nome = nome; } }
  }
  const h = Date.parse(`${hoje}T12:00:00`);
  return [...g].map(([k, x]) => {
    const dias = Math.max(0, (h - Date.parse(`${x.ultima}T12:00:00`)) / 864e5);
    return { ...x, k, score: x.vezes * 2 + Math.max(0, 30 - dias) / 3 };
  });
}

/** Os nomes que combinam com o que foi digitado: começo do nome primeiro, depois começo de outra palavra. */
export function filtrarNomes(ind: NomeUsado[], texto: string, max = 3): NomeUsado[] {
  const t = normalizar(texto);
  if (!t) return [];
  return ind
    .filter((x) => x.k !== t && (x.k.startsWith(t) || x.k.split(' ').some((w) => w.startsWith(t))))
    .sort((a, b) => Number(b.k.startsWith(t)) - Number(a.k.startsWith(t)) || b.score - a.score || b.ultima.localeCompare(a.ultima) || a.nome.localeCompare(b.nome))
    .slice(0, max);
}

/** Quantas letras do começo do nome destacar (o que você já digitou), ou 0 se combinou no meio. */
export function prefixoDigitado(nome: string, texto: string): number {
  const t = texto.trim();
  return t && normalizar(nome).startsWith(normalizar(t)) && normalizar(nome.slice(0, t.length)) === normalizar(t) ? t.length : 0;
}
