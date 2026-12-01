import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, dados, evidencia, novoLancamento } from './util';

/**
 * v2.66.3 · Cartão que fecha dia 31: em novembro (30 dias) fecha no dia 30, e a compra do dia 30 já é da fatura
 * seguinte. Caso do usuário, com dados fictícios: Uber lançado em 01/12 com data de ontem (30/11).
 */
test('compra no dia em que a fatura fechou vai pra próxima — e a edição diz por quê', { tag: '@safari' }, async ({ page }, info) => {
  const D = realista();
  D.cartoes.push({ id: 'fim', nome: 'Cartão Fim', fechamento: 31, vencimento: 7 });
  const erros = await abrir(page, D);
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00-03:00'));
  await page.reload(); await page.waitForTimeout(700);
  await novoLancamento(page, '2390', 'Uber');
  await page.locator('.sheet .chip', { hasText: 'Cartão Fim' }).click();
  await page.locator('.sheet .chip', { hasText: 'Ontem' }).click(); await page.waitForTimeout(300);
  const dica = page.locator('.sheet').getByText(/Compra em/);
  await expect(dica).toContainText('fechou em 30/11');
  await expect(dica).toContainText('entra na seguinte');
  await expect(dica).toContainText('07/01');
  await evidencia(page, info, 'uber-30-11');
  await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(600);
  const uber = (await dados(page)).lancamentos.filter((l) => l.desc === 'Uber').sort((a, b) => b.criado - a.criado)[0];
  expect([uber.data, uber.cartaoId]).toEqual(['2026-11-30', 'fim']);
  // na tela do cartão: aparece na fatura aberta (07/01), com a de 07/12 fechada
  await page.locator('.wmini-b', { hasText: 'Cartão Fim' }).click(); await page.waitForTimeout(700);
  await expect(page.locator('.sheet .wstatus')).toContainText('fechada · vence 07/12');
  await expect(page.locator('.sheet .wbill').last()).toContainText('vence 07/01');
  await expect(page.locator('.sheet .wbill').last()).toContainText('R$ 23,90');
  await page.locator('.sheet .imp-cat', { hasText: 'Transporte' }).click(); await page.waitForTimeout(400);
  await expect(page.locator('.sheet .wcat-it', { hasText: 'Uber' })).toBeVisible();
  await evidencia(page, info, 'uber-na-fatura-aberta');
  expect(erros).toEqual([]);
});
