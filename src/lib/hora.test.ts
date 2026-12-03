import { describe, expect, it } from 'vitest';
import { eventosEntre } from './engine';
import { horaDoLanc, porHoraDesc } from './hora';
import type { Data, Lancamento } from './types';

const t = (iso: string) => new Date(iso).getTime(); // horário local do teste (TZ do processo)
const l = (x: Partial<Lancamento>): Lancamento => ({ id: 'a', tipo: 'saida', valor: 100, cat: 'comida', desc: 'Café', data: '2026-12-10', criado: t('2026-12-10T14:32:00'), ...x });
describe('hora do lançamento', () => {
  it('automática só no mesmo dia, lançado à mão; definida vale sempre; inválida é ignorada', () => {
    expect(horaDoLanc(l({}))).toBe('14:32');
    expect(horaDoLanc(l({ data: '2026-12-09' }))).toBeNull(); // "Ontem"
    expect(horaDoLanc(l({ data: '2026-12-18' }))).toBeNull(); // futura
    expect(horaDoLanc(l({ importado: true }))).toBeNull();
    expect(horaDoLanc(l({ criado: 3 }))).toBeNull(); // contador antigo, não é data
    expect(horaDoLanc(l({ data: '2026-12-09', hora: '21:15' }))).toBe('21:15');
    expect(horaDoLanc(l({ hora: '25:99' }))).toBe('14:32');
  });
  it('ordem do dia: com hora (mais recente primeiro), depois sem hora na ordem original', () => {
    expect(porHoraDesc([{ n: 'fixo' }, { n: 'a', h: '09:05' }, { n: 'b', h: '14:32' }, { n: 'fatura' }, { n: 'c', h: '09:05' }], (x) => x.h).map((x) => x.n))
      .toEqual(['b', 'a', 'c', 'fixo', 'fatura']);
  });
  it('no motor: só a saída no dia da compra leva hora (parcela futura e fatura não)', () => {
    const D: Data = { v: 1, onboarded: true, perfil: { nome: '' }, saldo: { valor: 0, data: '2026-12-01', ts: 1 }, uso: {}, recorrentes: [],
      cartoes: [{ id: 'c', nome: 'C', fechamento: 30, vencimento: 7 }],
      lancamentos: [l({ id: 'p', meio: 'pixparc', parcelas: 3 }), l({ id: 'k', cartaoId: 'c', meio: 'credito' })] };
    const evs = eventosEntre(D, '2026-12-01', '2027-03-31');
    expect(evs.filter((e) => e.ref === 'p').map((e) => [e.data, e.hora ?? null])).toEqual([['2026-12-10', '14:32'], ['2027-01-10', null], ['2027-02-10', null]]);
    expect(evs.filter((e) => e.ref === 'k').map((e) => e.hora ?? null)).toEqual([null]);
  });
});
