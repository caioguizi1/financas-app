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
  await aba(page, 'Extrato'); await page.waitForTimeout(600);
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

/**
 * v2.69.4 · Abrir e ir DIRETO pra outra aba (ou abrir um dia) também mostra a lista pronta.
 * Antes: a 1ª visita de cada aba fazia a cascata, e no iPhone (sem requestIdleCallback) as abas só ficavam
 * pré-montadas depois de ~4 s — quem tocava em Ajustes logo ao abrir via a tela montando e as linhas entrando.
 */
test('abrir e ir direto pra Ajustes, Extrato, Fixos ou um dia: listas já prontas', { tag: '@safari' }, async ({ page }) => {
  await page.addInitScript(() => { // como no Safari do iPhone
    delete (window as Partial<Window>).requestIdleCallback;
    delete (window as Partial<Window>).cancelIdleCallback;
    const w = window as unknown as { _entra: number };
    w._entra = 0;
    document.addEventListener('animationstart', (e) => { if (e.animationName === 'entra') w._entra++; }, true);
  });
  const erros = await abrir(page, realista());
  for (const nome of ['Ajustes', 'Extrato', 'Fixos', 'Início']) {
    await page.locator('.tabbar').getByRole('button', { name: nome }).click();
    await expect(page.locator('main.on .card, main.on .list').first()).toBeVisible();
    expect(await page.locator('main.on .anima').count(), nome).toBe(0);
  }
  // todas as abas já ficam montadas logo depois de abrir (não só depois de segundos)
  await expect(page.locator('main.tab-screen')).toHaveCount(4);
  // um dia aberto do Início: a janela sobe com a lista pronta
  await page.locator('main.on .hj, main.on .sub-ver').first().click();
  await expect(page.locator('.sheet')).toBeVisible();
  expect(await page.locator('.sheet .anima').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { _entra: number })._entra)).toBe(0);
  expect(erros).toEqual([]);
});
