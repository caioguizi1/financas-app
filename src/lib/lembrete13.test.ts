import { describe, expect, it } from 'vitest';
import { eh13, mostrarLembrete13 } from './extras';

const L = (desc: string, data: string) => ({ desc, data });
const os2 = [L('13º salário · 1ª parcela', '2026-11-30'), L('13º salário · 2ª parcela', '2026-12-18')];

describe('lembrete do 13º (v2.75.2)', () => {
  it('o caso do print: 22/12 com as duas parcelas deste ano lançadas → não mostra', () => {
    expect(mostrarLembrete13(os2, '2026-12-22', true)).toBe(false);
  });
  it('21 a 31/12 não cobra o 13º do ano que vem, nem sem lançamento nenhum', () => {
    expect(mostrarLembrete13([], '2026-12-21', true)).toBe(false);
    expect(mostrarLembrete13([], '2026-12-31', true)).toBe(false);
  });
  it('nov/dez até 20/12 sem 13º lançado → mostra; com 13º → não', () => {
    expect(mostrarLembrete13([], '2026-11-05', true)).toBe(true);
    expect(mostrarLembrete13([], '2026-12-20', true)).toBe(true);
    expect(mostrarLembrete13([os2[0]], '2026-11-05', true)).toBe(false);
    expect(mostrarLembrete13([os2[1]], '2026-12-10', true)).toBe(false);
  });
  it('fora de nov/dez, sem renda ou depois de "Agora não" → não mostra', () => {
    expect(mostrarLembrete13([], '2027-01-05', true)).toBe(false);
    expect(mostrarLembrete13([], '2027-10-31', true)).toBe(false);
    expect(mostrarLembrete13([], '2026-11-05', false)).toBe(false);
    expect(mostrarLembrete13([], '2026-11-05', true, ['13-2026'])).toBe(false);
    expect(mostrarLembrete13([], '2027-11-05', true, ['13-2026'])).toBe(true); // o "Agora não" vale só pro ano
  });
  it('13º de outro ano não conta', () => {
    expect(mostrarLembrete13([L('13º salário · 2ª parcela', '2025-12-19')], '2026-11-10', true)).toBe(true);
  });
  it('reconhece o 13º escrito de outros jeitos', () => {
    for (const d of ['13º salário', '13o salario', '13 salário', 'Décimo terceiro', 'decimo terceiro - 2a parcela', '13º']) expect(eh13(d), d).toBe(true);
    for (const d of ['130 reais', 'Aluguel 13', 'PLR', '1300']) expect(eh13(d), d).toBe(false);
  });
});
