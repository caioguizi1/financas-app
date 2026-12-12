import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir } from './util';
import type { Recorrente } from '../src/lib/types';

/**
 * v2.73.2 · Aviso (toast) com mensagem longa: quebra a linha dentro da tela e não passa por cima do "Desfazer".
 * Antes: "45 lançamentos importados · 2 compras marcadas como puladas" ficava numa linha só, saía da tela e o
 * texto corria por baixo do botão. Valores fictícios.
 */
const TERAPIA: Recorrente = { id: 't', tipo: 'saida', desc: 'Terapia', cat: 'saude', valor: 20_000, dia: 1, inicio: '2026-11', freq: 'semanal', semana: 1, meio: 'pix', agrupar: { dia: 30 }, reembolso: { pct: 100, dia: 7 }, criado: 1 };

for (const largura of [320, 390]) {
  test(`aviso longo cabe na tela e não cobre o Desfazer (${largura}px)`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 800 });
    const D = vazio(); D.recorrentes = [TERAPIA]; D.saldo = { valor: 300_000, data: '2026-12-05', ts: 1 };
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-12-05T10:00:00-03:00'));
    await page.reload();
    await page.locator('.tab', { hasText: 'Fixos' }).click(); await page.waitForTimeout(400);
    await page.locator('main.on .item', { hasText: 'Terapia' }).click();
    await page.locator('.sheet .reemb-ag').getByRole('button', { name: 'Já caiu' }).click();
    const t = page.locator('.toast');
    await expect(t).toContainText('Reembolso de novembro somado hoje');
    await page.waitForTimeout(400); // termina de entrar
    const caixa = (await t.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
    const txt = (await t.locator('span').boundingBox())!, btn = (await t.getByRole('button', { name: 'Desfazer' }).boundingBox())!;
    expect(txt.x + txt.width).toBeLessThanOrEqual(btn.x + 1); // o texto termina antes do botão
    expect(btn.x + btn.width).toBeLessThanOrEqual(largura);
    expect(erros).toEqual([]);
  });
}
