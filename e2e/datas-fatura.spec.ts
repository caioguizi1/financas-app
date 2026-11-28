import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, dados, evidencia } from './util';

/**
 * v2.59 — o banco muda as datas de uma fatura pelo calendário (vence 05/12 em vez de 07/12). Ao importar
 * o PDF, essas datas valem só pra ela: o cartão continua "fecha 30 · vence 7" e as próximas seguem o normal.
 * PDF fictício (texto) do Cartão Laranja: fecha 28/11/2026, vence 05/12/2026.
 */
test.describe('Datas reais da fatura vindas do PDF', () => {
  test('importa: a fatura sai em 05/12, o cartão não muda e janeiro continua no dia 7', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await page.clock.setFixedTime(new Date('2026-11-29T12:00:00-03:00'));
    await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
    await page.getByText(/Importar/).first().click(); await page.waitForTimeout(600);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja.txt');
    await page.waitForTimeout(1200);
    const box = sheet.locator('.imp-datas');
    await expect(box).toContainText('Fecha 28/11 (normal: dia 30)');
    await expect(box).toContainText('Vence 05/12 (normal: dia 7)');
    await expect(box).toContainText('Vale só pra esta fatura: sai da conta em 05/12. As próximas continuam no dia 7.');
    await expect(box.locator('input[type=checkbox]')).not.toBeChecked();
    await evidencia(page, info, 'datas desta fatura');
    // marcar muda o texto (e desmarcar volta)
    await box.locator('input[type=checkbox]').check();
    await expect(box).toContainText('Daqui pra frente o Cartão Laranja fecha dia 28 e vence dia 5.');
    await box.locator('input[type=checkbox]').uncheck();
    await sheet.getByRole('button', { name: /Importar \d+ lan/ }).click();
    await page.waitForTimeout(800);
    const c = (await dados(page)).cartoes.find((x) => x.id === 'laranja')!;
    expect([c.fechamento, c.vencimento]).toEqual([30, 7]);
    expect(c.datas).toEqual({ '2026-12-07': { fecha: '2026-11-28', vence: '2026-12-05' } });
    // extrato de dezembro: a fatura Laranja sai em 05/12; abrindo, a data do PDF aparece
    await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(400);
    await page.locator('main.on [aria-label="Próximo mês"]').click(); await page.waitForTimeout(500);
    const fat = page.locator('main.on .item', { hasText: 'Fatura Cartão Laranja' }).first();
    await expect(fat).toBeVisible();
    await fat.click(); await page.waitForTimeout(600);
    await expect(sheet.locator('.fat-box').first()).toContainText('vence 05/12/26 · datas do PDF');
    await expect(sheet.locator('.fat-box').nth(1)).toContainText('vence 07/01/27');
    await evidencia(page, info, 'faturas com a data do PDF');
    expect(erros).toEqual([]);
  });
});
