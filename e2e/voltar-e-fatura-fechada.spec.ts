import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, evidencia } from './util';

/** espera a troca de janela terminar (no Safari a que sai ainda fica na tela durante a animação) */
const umaJanela = async (page: import('@playwright/test').Page) => {
  await expect(page.locator('.sheet')).toHaveCount(1);
  await expect.poll(() => page.locator('.sheet .wdet').count()).toBeLessThan(2); // troca de cartão também anima
};

/**
 * v2.70 · (1) Sair de uma janela aberta de dentro de outra volta pra anterior (Carteira › Faturas › Fatura ›
 * compra), em vez de fechar tudo. (2) A fatura que já fechou (a que você vai pagar) e, depois de paga, a que
 * acabou de sair, também têm a leitura "nesta fatura" na Carteira — antes só a atual e as próximas.
 * Cenário do relato: 03/12, Cartão Laranja fecha dia 30 e vence dia 7 → a de dezembro fechou e vence 07/12.
 */
test.describe('Voltar pra janela anterior e leitura da fatura fechada', () => {
  test('Carteira › Faturas › Fatura › compra: cada saída volta um passo', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await page.clock.setFixedTime(new Date('2026-12-03T12:00:00-03:00'));
    await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
    await page.getByText('Carteira e faturas').click();
    const sheet = page.locator('.sheet');
    const titulo = sheet.locator('.sheet-head h3');
    await expect(titulo).toHaveText('Carteira');
    await expect(sheet.locator('.sheet-head .sh-btn').first()).toHaveText('Cancelar'); // a 1ª janela: Cancelar fecha
    await sheet.locator('.wdots button[aria-label="Cartão Laranja"]').click(); await page.waitForTimeout(500); await umaJanela(page);

    await sheet.locator('.qa button', { hasText: 'Faturas' }).click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(titulo).toHaveText('Faturas · Cartão Laranja');
    const voltar = sheet.locator('.sheet-head .sh-volta');
    await expect(voltar).toHaveText('‹ Carteira');

    await sheet.locator('.fat-ver').first().click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(titulo).toHaveText('Fatura de dez/26');
    await expect(voltar).toHaveText('‹ Faturas');

    await sheet.locator('.fat-it:not([disabled])').first().click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(titulo).toHaveText('Editar lançamento');
    await expect(voltar).toHaveText('‹ Fatura');
    await evidencia(page, info, 'compra aberta de dentro da fatura: volta pra fatura');

    // cada "voltar" sobe um nível — e o fundo (tocar fora) também volta, não fecha tudo
    await voltar.click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(titulo).toHaveText('Fatura de dez/26');
    await voltar.click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(titulo).toHaveText('Faturas · Cartão Laranja');
    await page.mouse.click(195, 30); await page.waitForTimeout(600); await umaJanela(page); // fora da janela
    await expect(titulo).toHaveText('Carteira');
    await expect(sheet.locator('.wslot.on')).toHaveAttribute('aria-label', 'Cartão Laranja'); // no mesmo cartão
    // e na 1ª janela, Cancelar fecha de vez
    await sheet.locator('.sheet-head .sh-btn', { hasText: 'Cancelar' }).click(); await page.waitForTimeout(500);
    await expect(sheet).toHaveCount(0);
    expect(erros).toEqual([]);
  });

  test('a fatura fechada (a pagar) tem a leitura; depois de paga continua lá', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await page.clock.setFixedTime(new Date('2026-12-03T12:00:00-03:00'));
    await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
    await page.getByText('Carteira e faturas').click();
    const sheet = page.locator('.sheet');
    await sheet.locator('.wdots button[aria-label="Cartão Laranja"]').click(); await page.waitForTimeout(500); await umaJanela(page);

    const chips = sheet.locator('.fat-meses button');
    await expect(chips.first()).toContainText('dez/26 · fechada');
    await expect(chips.nth(1)).toContainText('Atual · jan/27');
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true'); // abre na atual, como antes
    const valorChip = await chips.first().locator('b').innerText();
    await chips.first().click(); await page.waitForTimeout(400); await umaJanela(page);
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'false'); // só uma marcada
    const foco = sheet.locator('.fat-foco');
    await expect(foco).toContainText('Fatura de dez/26 · fechada');
    await expect(foco).toContainText(valorChip); // o total da leitura é o da fatura
    await expect(sheet.locator('.wcat').first()).toBeVisible(); // categorias da fatura fechada
    await evidencia(page, info, 'leitura da fatura fechada (vence 07/12)');
    await foco.getByRole('button', { name: '← atual' }).click();
    await expect(foco).toContainText('Nesta fatura');

    // paga hoje: continua na Carteira como "paga"
    await sheet.locator('.qa button', { hasText: 'Faturas' }).click(); await page.waitForTimeout(500); await umaJanela(page);
    await sheet.locator('.fat-box').first().getByRole('button', { name: 'Paguei hoje' }).click(); await page.waitForTimeout(500); await umaJanela(page);
    await sheet.locator('.sheet-head .sh-volta').click(); await page.waitForTimeout(600); await umaJanela(page);
    await expect(sheet.locator('.wslot.on')).toHaveAttribute('aria-label', 'Cartão Laranja'); // volta no mesmo cartão
    await expect(chips.first()).toContainText('dez/26 · paga');

    // depois do vencimento (até a próxima fechar) ela segue lá
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00-03:00'));
    await sheet.locator('.sheet-head .sh-btn', { hasText: 'Cancelar' }).click(); await page.waitForTimeout(400);
    await expect(sheet).toHaveCount(0);
    await page.getByText('Carteira e faturas').click(); await page.waitForTimeout(400); await umaJanela(page);
    await sheet.locator('.wdots button[aria-label="Cartão Laranja"]').click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(chips.first()).toContainText('dez/26 · paga');
    await chips.first().click(); await page.waitForTimeout(300);
    await expect(sheet.locator('.fat-foco')).toContainText('Fatura de dez/26 · paga');
    expect(erros).toEqual([]);
  });

  test('ver no gráfico / apagar fecham tudo (não voltam pra uma janela que não faz mais sentido)', async ({ page }) => {
    const erros = await abrir(page, realista());
    await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
    await page.getByText('Carteira e faturas').click();
    const sheet = page.locator('.sheet');
    await sheet.locator('.qa button', { hasText: 'Editar' }).click(); await page.waitForTimeout(500); await umaJanela(page);
    await expect(sheet.locator('.sheet-head .sh-volta')).toHaveText('‹ Carteira');
    await sheet.locator('.sheet-head .del').click(); await page.waitForTimeout(600);
    await expect(sheet).toHaveCount(0);
    expect(erros).toEqual([]);
  });
});
