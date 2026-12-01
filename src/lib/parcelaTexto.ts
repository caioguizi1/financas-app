/**
 * v2.66 · Texto de parcela sem parecer data. "11/12" se lê como 11 de dezembro — ainda mais ao lado de
 * "fatura de 07/12". Por isso o app escreve "parcela 11 de 12" nas frases e "11ª de 12" onde o espaço é curto.
 */
export const parcCurta = (i: number, n: number) => `${i}ª de ${n}`;
export const parcLonga = (i: number, n: number) => `parcela ${i} de ${n}`;
/** "parcela 12 de 12", "parcelas 11 e 12 de 12", "parcelas 9 a 12 de 12" */
export function faixaParc(a: number, b: number, n: number) {
  if (a === b) return parcLonga(a, n);
  return `parcelas ${a} ${b === a + 1 ? 'e' : 'a'} ${b} de ${n}`;
}
/** Tira o sufixo " i/n" que o motor põe no nome de cada parcela. */
export const semSufixoParc = (desc: string, i: number, n: number) => (desc.endsWith(` ${i}/${n}`) ? desc.slice(0, -` ${i}/${n}`.length) : desc);
