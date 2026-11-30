import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, evidencia } from './util';

/**
 * v2.62 — o "olho": esconde todos os valores do app (R$ •••••), mantém o gráfico, lembra a escolha e
 * deixa visível o que você digita. Em Ajustes: "Abrir sempre com valores escondidos".
 */
const valorAberto = /R\$\s?\d/;
const textoDaTela = (page: Page) => page.locator('main.on').innerText();

test.describe('Esconder valores (olho)', () => {
  test('esconde no app todo, mantém o gráfico, lembra ao reabrir e mostra de volta', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    const olho = page.locator('main.on .olho');
    await expect(olho).toHaveAttribute('aria-label', 'Esconder valores');
    expect(await textoDaTela(page)).toMatch(valorAberto);
    await olho.click(); await page.waitForTimeout(700);
    await expect(page.locator('main.on .hero .big')).toHaveText('R$ •••••');
    await expect(page.locator('main.on .olho')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('main.on .chart svg path').first()).toBeVisible(); // o gráfico continua
    for (const t of ['Início', 'Extrato', 'Fixos']) {
      await aba(page, t);
      expect(await textoDaTela(page), `valor aparecendo em ${t}`).not.toMatch(valorAberto);
    }
    await evidencia(page, info, 'fixos com valores escondidos');
    // abrir uma fatura (janela) também esconde
    await aba(page, 'Extrato');
    await page.locator('main.on .item', { hasText: /Fatura/ }).first().click(); await page.waitForTimeout(600);
    expect(await page.locator('.sheet').innerText()).not.toMatch(valorAberto);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // lembra ao reabrir o app
    await page.reload(); await page.waitForTimeout(800);
    await expect(page.locator('main.on .hero .big')).toHaveText('R$ •••••');
    // mostra de volta
    await page.locator('main.on .olho').click(); await page.waitForTimeout(700);
    await expect(page.locator('main.on .hero .big')).toHaveText(valorAberto);
    expect(erros).toEqual([]);
  });

  test('v2.63: tocar no olho não recarrega nem pisca (mesmos elementos, opacidade 1, gráfico não redesenha)', { tag: '@safari' }, async ({ page }) => {
    const erros = await abrir(page, realista());
    await page.waitForTimeout(1500); // gráfico já desenhado
    for (const t of ['Extrato', 'Fixos', 'Início']) await aba(page, t);
    await page.evaluate(() => {
      document.querySelectorAll('main .hero, main .chart svg, main .item, .tabbar').forEach((el) => el.setAttribute('data-antes', '1'));
      (window as any).__menorOpacidade = 1;
      const raiz = document.querySelector('#app > div') as HTMLElement;
      const medir = () => { (window as any).__menorOpacidade = Math.min((window as any).__menorOpacidade, Number(getComputedStyle(raiz).opacity)); };
      (window as any).__timer = setInterval(medir, 10);
    });
    const antes = await page.locator('[data-antes]').count();
    await page.locator('main.on .olho').click();
    await page.waitForTimeout(500);
    await expect(page.locator('main.on .hero .big')).toHaveText('R$ •••••');
    const r = await page.evaluate(() => { clearInterval((window as any).__timer); return { ficaram: document.querySelectorAll('[data-antes]').length, op: (window as any).__menorOpacidade }; });
    expect(r.ficaram).toBe(antes); // nenhum elemento foi recriado
    expect(r.op).toBe(1); // a tela não apagou
    // as outras abas também trocaram, sem recriar
    await aba(page, 'Extrato');
    expect(await page.locator('main.on').innerText()).not.toMatch(valorAberto);
    await page.locator('main.on .olho').count(); // (olho só existe no Início)
    await aba(page, 'Início');
    await page.locator('main.on .olho').click(); await page.waitForTimeout(400);
    await expect(page.locator('main.on .hero .big')).toHaveText(valorAberto);
    expect(await page.locator('[data-antes]').count()).toBe(antes);
    expect(erros).toEqual([]);
  });

  test('com valores escondidos, o valor que você digita aparece', async ({ page }) => {
    const erros = await abrir(page, realista());
    await page.locator('main.on .olho').click(); await page.waitForTimeout(700);
    await page.locator('.fab').click(); await page.waitForTimeout(500);
    await page.locator('.sheet .amount.tap').click();
    for (const k of '4590') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
    await expect(page.locator('.sheet .amount .v')).toHaveText('R$45,90'); // digitando: aparece
    await page.locator('.sheet .tec-ok').click(); await page.waitForTimeout(300);
    await expect(page.locator('.sheet .amount .v')).toHaveText('R$•••••'); // terminou: esconde de novo
    await page.locator('.sheet .amount.tap').click();
    await expect(page.locator('.sheet .amount .v')).toHaveText('R$45,90'); // tocou pra editar: aparece
    expect(erros).toEqual([]);
  });

  test('Ajustes: "abrir sempre com valores escondidos" vence o que ficou da última vez', async ({ page }) => {
    const erros = await abrir(page, realista());
    await aba(page, 'Ajustes');
    const sw = page.getByRole('switch', { name: 'Abrir sempre com valores escondidos' });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await aba(page, 'Início');
    await expect(page.locator('main.on .hero .big')).toHaveText('R$ •••••');
    await page.locator('main.on .olho').click(); await page.waitForTimeout(600); // mostra agora…
    await expect(page.locator('main.on .hero .big')).toHaveText(valorAberto);
    await page.reload(); await page.waitForTimeout(800); // …mas reabre escondido
    await expect(page.locator('main.on .hero .big')).toHaveText('R$ •••••');
    expect(erros).toEqual([]);
  });
});
