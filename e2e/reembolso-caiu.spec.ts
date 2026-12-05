import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir, dados, evidencia } from './util';
import type { Recorrente } from '../src/lib/types';

/**
 * v2.72 · "Já caiu" no reembolso: as sessões de novembro (5 × R$ 200, 100%) são reembolsadas até 07/12. Em 05/12 o
 * dinheiro entrou — um toque no fixo faz o reembolso valer hoje e somar no saldo, sem mudar o dia padrão (7).
 * Antes: só dava pra mudar o dia do reembolso, e isso vira uma mudança pro mês que vem. Valores fictícios.
 */
const TERAPIA: Recorrente = { id: 't', tipo: 'saida', desc: 'Terapia', cat: 'saude', valor: 20_000, dia: 1, inicio: '2026-11', freq: 'semanal', semana: 1, meio: 'pix', agrupar: { dia: 30 }, reembolso: { pct: 100, dia: 7 }, criado: 1 };

test('reembolso "já caiu": soma hoje, sai do dia 7, e dá pra desfazer', { tag: '@safari' }, async ({ page }, info) => {
  const D = vazio(); D.recorrentes = [TERAPIA]; D.saldo = { valor: 300_000, data: '2026-12-05', ts: 1 };
  const erros = await abrir(page, D);
  await page.clock.setFixedTime(new Date('2026-12-05T00:29:00-03:00'));
  await page.reload();
  const big = page.locator('main.on .hero .big');
  await expect(big).toHaveText('R$ 3.000,00');

  await page.locator('.tab', { hasText: 'Fixos' }).click(); await page.waitForTimeout(400);
  await page.locator('main.on .item', { hasText: 'Terapia' }).click();
  const card = page.locator('.sheet .reemb-ag');
  await expect(card).toContainText('Reembolso de novembro · R$ 1.000,00');
  await expect(card).toContainText('Previsto até 07/12 · 5 sessões');
  await evidencia(page, info, 'reembolso previsto: botão Já caiu');
  await card.getByRole('button', { name: 'Já caiu' }).click();
  await expect(page.locator('.toast')).toContainText('Reembolso de novembro somado hoje');
  await expect(card).toContainText('Reembolso de novembro caiu hoje');
  await evidencia(page, info, 'marcado: caiu hoje, com desfazer');
  const r = (await dados(page)).recorrentes[0];
  expect(r.reembolso).toEqual({ pct: 100, dia: 7, datas: { '2026-11': '2026-12-05' }, caiu: { '2026-11': { em: expect.any(Number) } } });

  // salvar o fixo com a janela aberta não apaga a marca
  await page.locator('.sheet .sl-foot button', { hasText: 'Salvar' }).click(); await page.waitForTimeout(500);
  expect((await dados(page)).recorrentes[0].reembolso?.caiu?.['2026-11']).toBeTruthy();

  await page.locator('.tab', { hasText: 'Início' }).click();
  await expect(big).toHaveText('R$ 4.000,00'); // somou hoje

  // no Extrato: o reembolso está hoje (e não mais em 07/12); tocar nele abre o fixo, com o desfazer
  await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(400);
  const linha = page.locator('main.on .item', { hasText: 'Reembolso · Terapia' }).first();
  await linha.click();
  await page.locator('.sheet .reemb-ag').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('.sheet .reemb-ag')).toContainText('Previsto até 07/12');
  expect((await dados(page)).recorrentes[0].reembolso).toEqual({ pct: 100, dia: 7 });
  await page.locator('.sheet .sheet-head .sh-btn').first().click(); await page.waitForTimeout(400);
  await page.locator('.tab', { hasText: 'Início' }).click();
  await expect(big).toHaveText('R$ 3.000,00');
  expect(erros).toEqual([]);
});
