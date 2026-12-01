import { describe, expect, it } from 'vitest';
import { faixaParc, parcCurta, parcLonga, semSufixoParc } from './parcelaTexto';
describe('texto de parcela (sem parecer data)', () => {
  it('formas', () => {
    expect(parcCurta(11, 12)).toBe('11ª de 12');
    expect(parcLonga(12, 12)).toBe('parcela 12 de 12');
    expect([faixaParc(12, 12, 12), faixaParc(11, 12, 12), faixaParc(9, 12, 12)]).toEqual(['parcela 12 de 12', 'parcelas 11 e 12 de 12', 'parcelas 9 a 12 de 12']);
    expect(semSufixoParc('Loja 11/12', 11, 12)).toBe('Loja');
    expect(semSufixoParc('Festa 10/12', 3, 12)).toBe('Festa 10/12'); // só tira o sufixo que é da própria parcela
  });
});

import { mascarar, semOcultar, setValoresOcultos, valoresOcultos } from './oculto';
import { brl } from './money';
describe('olho: calcular uma vez e só mascarar', () => {
  it('mascarar esconde todo valor em R$ (com sinal), sem tocar em porcentagem nem datas', () => {
    expect(mascarar('Fatura de R$ 1.234,56 vence 07/12 · −R$ 3,00 · +R$ 90,10 · 45% do típico')).toBe('Fatura de R$ ••••• vence 07/12 · −R$ ••••• · +R$ ••••• · 45% do típico');
  });
  it('semOcultar calcula com os valores à mostra e volta a esconder depois', () => {
    setValoresOcultos(true);
    expect(brl(1000)).toBe('R$ •••••');
    expect(semOcultar(() => brl(1000))).toBe('R$ 10,00');
    expect(valoresOcultos()).toBe(true);
    expect(mascarar(semOcultar(() => `Sobra ${brl(-123456)}`))).toBe(`Sobra ${brl(-123456)}`);
    setValoresOcultos(false);
  });
});
