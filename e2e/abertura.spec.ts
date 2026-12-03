import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir } from './util';

/**
 * v2.69.3 · Abrir o app (partida a frio) mostra a tela PRONTA: sem cascata nas listas, sem gráfico se desenhando,
 * sem o card subindo — antes parecia que as listas estavam carregando. Depois, as animações de uso continuam.
 */
test('na abertura a tela já nasce pronta (sem cascata, sem fade); depois, trocar de mês ainda anima', { tag: '@safari' }, async ({ page }) => {
  const erros = await abrir(page, realista());
  // logo depois de abrir: nenhuma lista com a classe de cascata e nada "entrando"
  expect(await page.locator('main .anima').count()).toBe(0);
  await expect(page.locator('main.on')).toHaveCSS('animation-name', 'none'); // sem o "fade" da aba
  const hero = page.locator('main.on .hero');
  await expect(hero).toHaveCSS('opacity', '1');
  const entrando = await page.evaluate(() => document.getAnimations().filter((a) => {
    const t = (a.effect as KeyframeEffect | null)?.target as Element | null;
    return t?.closest('main') && (a as CSSAnimation).animationName === 'entra';
  }).length);
  expect(entrando).toBe(0);
  // o gráfico já está inteiro (a máscara que "desenha" a linha já tem a largura toda)
  const larg = await page.locator('main.on .chart clipPath[id^="r"] rect').evaluate((r) => [(r as SVGRectElement).getBBox().width, ((r as SVGRectElement).ownerSVGElement as SVGSVGElement).viewBox.baseVal.width]);
  expect(larg[0]).toBe(larg[1]);
  // passada a abertura, o uso normal continua animado: trocar de mês no extrato monta a lista com a cascata
  await page.waitForTimeout(2000);
  // e a tela parada não "pisca" depois da janela (a entrada da aba não é religada sozinha)
  await expect(page.locator('main.on')).toHaveCSS('animation-name', 'none');
  await aba(page, 'Extrato');
  await page.locator('main.on .mnav button[aria-label="Mês anterior"]').click(); await page.waitForTimeout(100);
  expect(await page.locator('main.on .anima').count()).toBeGreaterThan(0);
  expect(erros).toEqual([]);
});

test('fundo do tema desde o primeiro instante (sem clarão branco no tema escuro)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route('**/*.css', async (r) => { await new Promise((ok) => setTimeout(ok, 800)); await r.continue(); }); // CSS atrasado
  await page.goto('./', { waitUntil: 'commit' });
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(7, 6, 12)');
});
