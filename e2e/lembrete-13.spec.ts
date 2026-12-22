import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { abrir, evidencia } from './util';
import type { Data, Lancamento } from '../src/lib/types';

/**
 * v2.75.2 — print do Caio em 22/12: "O 13º está chegando" aparecendo com as duas parcelas já lançadas.
 * Depois de 20/12 o app passava a cobrar o 13º do ANO QUE VEM. Agora o aviso só aparece em nov/dez, até 20/12,
 * e só se o 13º daquele ano não estiver lançado. Dados fictícios.
 */
const com13 = (): Data => {
  const d = realista();
  const e = (desc: string, data: string, valor: number): Lancamento => ({ id: `d13-${data}`, tipo: 'entrada', valor, cat: 'salario', data, desc, cartaoId: null, parcelas: 1, criado: Date.parse(`${data}T12:00:00`) });
  d.lancamentos = [...d.lancamentos, e('13º salário · 1ª parcela', '2026-11-30', 325_000), e('13º salário · 2ª parcela', '2026-12-18', 250_000)];
  return d;
};
const aviso = (page: Page) => page.locator('main.on .nudge', { hasText: 'O 13º está chegando' });
async function abrirEm(page: Page, d: Data, quando: string) {
  const erros = await abrir(page, d);
  await page.clock.setFixedTime(new Date(`${quando}T14:30:00-03:00`));
  await page.reload(); await page.waitForTimeout(900);
  return erros;
}

test.describe('Lembrete do 13º', () => {
  test('22/12 com as duas parcelas lançadas: não aparece (o caso do print)', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrirEm(page, com13(), '2026-12-22');
    await expect(page.locator('main.on .stats')).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
    await evidencia(page, info, '1. Início em 22/12 sem o aviso');
    expect(erros).toEqual([]);
  });
  test('21/12 sem 13º lançado: também não cobra o do ano que vem', async ({ page }) => {
    await abrirEm(page, realista(), '2026-12-21');
    await expect(page.locator('main.on .stats')).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
  });
  test('10/11 sem 13º lançado: aparece', async ({ page }, info) => {
    await abrirEm(page, realista(), '2026-11-10');
    await expect(aviso(page)).toBeVisible();
    await evidencia(page, info, '2. Início em 10/11 sem 13º: aviso aparece');
  });
  test('10/11 com o 13º já lançado (parcelas futuras): não aparece', async ({ page }) => {
    await abrirEm(page, com13(), '2026-11-10');
    await expect(page.locator('main.on .stats')).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
  });
});
