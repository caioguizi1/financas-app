import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, contrasteBaixo, evidencia } from './util';

/**
 * v2.71 · Topo do Início: a data de hoje com o momento do dia, "Boa tarde, Ana" numa linha e a inicial à
 * direita (leva pros Ajustes). Antes: "Boa tarde," pequeno e apagado em cima do nome enorme.
 */
test.describe('Saudação do Início', () => {
  test('data, saudação com o primeiro nome e a inicial que leva pros Ajustes', { tag: '@safari' }, async ({ page }, info) => {
    const D = realista(); D.perfil.nome = 'ana maria';
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-12-04T17:05:00-03:00'));
    await page.reload(); await page.locator('main.on .hero').waitFor();
    const ola = page.locator('main.on .ola');
    await expect(ola.locator('.ola-data')).toHaveText('sexta, 4 de dezembro'); // a 1ª letra vira maiúscula no CSS
    await expect(ola.locator('.ola-h')).toHaveText('Boa tarde, ana');
    await expect(ola.locator('.ola-av')).toHaveText('A');
    await evidencia(page, info, 'topo do início');
    await ola.locator('.ola-av').click();
    await expect(page.locator('main.on')).toContainText('Carteira e faturas');
    expect(erros).toEqual([]);
  });

  test('muda com a hora (o app aberto da tarde pra noite) e sem nome não fica "você"', async ({ page }) => {
    const D = realista(); D.perfil.nome = '';
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-12-04T17:59:00-03:00'));
    await page.reload(); await page.locator('main.on .hero').waitFor();
    const h = page.locator('main.on .ola-h');
    await expect(h).toHaveText('Boa tarde');
    await page.clock.setFixedTime(new Date('2026-12-04T18:01:00-03:00'));
    // voltando pro app (ou no minuto seguinte, pelo relógio interno) a saudação acompanha
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(h).toHaveText('Boa noite');
    await expect(page.locator('main.on .ola-av svg')).toHaveCount(1); // sem inicial: o bonequinho
    expect(erros).toEqual([]);
  });

  for (const tema of ['light', 'dark'] as const) {
    test(`legível no tema ${tema === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: tema });
      const erros = await abrir(page, realista());
      expect(await contrasteBaixo(page)).toEqual([]);
      expect(erros).toEqual([]);
    });
  }
});
