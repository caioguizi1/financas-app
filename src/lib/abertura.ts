/**
 * v2.69.3 · Abertura do app (partida a frio). Nos primeiros instantes depois de abrir, a tela aparece PRONTA:
 * sem cascata nas listas, sem gráfico "se desenhando", sem barras crescendo, sem o card subindo. Antes, abrir o
 * app parecia "carregando" (os itens entravam um a um). Depois disso, as animações voltam ao normal — trocar de
 * mês, de aba ou lançar algo continua animado.
 */
const JANELA_MS = 1800;
let fim = typeof performance !== 'undefined' ? performance.now() + JANELA_MS : 0;
// CSS também sabe: html.abrindo desliga a entrada da aba (tabIn) na 1ª pintura.
// A classe só sai na 1ª troca de aba — tirá-la com a tela parada religaria a animação e a tela "piscaria".
if (typeof document !== 'undefined') {
  document.documentElement.classList.add('abrindo');
}
export const naAbertura = () => typeof performance !== 'undefined' && performance.now() < fim;
/** Para testes: encerra a janela da abertura. */
export const encerrarAbertura = () => { fim = 0; if (typeof document !== 'undefined') document.documentElement.classList.remove('abrindo'); };
