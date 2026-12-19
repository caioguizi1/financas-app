import { expect, test, type Page } from '@playwright/test';
import { vazio } from './dados';
import { abrir, evidencia } from './util';

/**
 * v2.74.2 — "sinto o app devagar quando vou digitar o valor". O app processa cada tecla em ~1–2 ms; o atraso
 * vinha do toque: a tecla só valia ao tirar o dedo (click) e, digitando rápido com os dois polegares, o Safari
 * às vezes nem disparava o click. Agora a tecla vale no toque (pointerdown), como no teclado do iPhone.
 */
const toque = (page: Page, rotulo: string, tipo: 'pointerdown' | 'pointerup', id: number) =>
  page.evaluate(([r, t, id]) => {
    const el = document.querySelector<HTMLElement>(`.sheet .key[aria-label="${r}"]`)!;
    el.dispatchEvent(new PointerEvent(t as string, { bubbles: true, cancelable: true, pointerId: id as number, pointerType: 'touch', isPrimary: id === 1, button: 0 }));
  }, [rotulo, tipo, id] as const);
const valor = (page: Page) => page.locator('.sheet .amount .v');

test.describe('Teclado do valor responde no toque', () => {
  test('abre no toque, cada dígito vale ao encostar e dois dedos juntos não perdem tecla', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, vazio());
    await page.locator('.fab').click(); await page.waitForTimeout(500);
    // o valor abre o teclado já no toque (sem esperar tirar o dedo)
    await page.locator('.sheet [data-amount]').dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true });
    await expect(page.locator('.sheet .keys')).toBeVisible();
    await page.waitForTimeout(350);

    // dedo encostou no 4: já aparece, antes de soltar
    await toque(page, '4', 'pointerdown', 1);
    await expect(valor(page)).toContainText('0,04');
    // segundo polegar no 5 com o primeiro ainda encostado; soltam sem click (o caso que perdia dígito)
    await toque(page, '5', 'pointerdown', 2);
    await toque(page, '4', 'pointerup', 1);
    await toque(page, '5', 'pointerup', 2);
    await expect(valor(page)).toContainText('0,45');

    // toque normal (encosta, solta e o click vem depois): conta uma vez só
    await page.locator('.sheet .key[aria-label="9"]').click();
    await page.locator('.sheet .key[aria-label="0"]').click();
    await expect(valor(page)).toContainText('45,90');
    await evidencia(page, info, '1. R$ 45,90 digitado no toque');

    // ⌫: um toque apaga um dígito; segurar limpa tudo
    await page.locator('.sheet .key[aria-label="Apagar"]').click();
    await expect(valor(page)).toContainText('4,59');
    await toque(page, 'Apagar', 'pointerdown', 3);
    await page.waitForTimeout(800);
    await toque(page, 'Apagar', 'pointerup', 3);
    await expect(page.locator('.sheet .amount')).toHaveClass(/zero/);

    // teclado físico e acessibilidade continuam: dígitos do teclado e espaço numa tecla focada (click sem ponteiro; o Enter é o "Lançar")
    await page.keyboard.type('12');
    await expect(valor(page)).toContainText('0,12');
    await page.locator('.sheet .key[aria-label="3"]').focus();
    await page.keyboard.press(' ');
    await expect(valor(page)).toContainText('1,23');
    expect(erros).toEqual([]);
  });
});
