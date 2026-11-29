import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir, dados, evidencia } from './util';

/**
 * v2.61 — lançamento salvo sem nome (aparece com o nome da categoria, ex.: "Transporte"): ao editar e
 * digitar um nome ("Uber"), o nome precisa salvar. Antes ele voltava a ficar vazio sem aviso.
 */
const base = () => ({ ...vazio(), lancamentos: [
  { id: 'u', tipo: 'saida', valor: 2350, cat: 'transporte', data: '2026-11-24', desc: '', meio: 'pix', criado: 1 },
  { id: 'm', tipo: 'saida', valor: 5000, cat: 'mercado', data: '2026-11-23', desc: 'Mercado', meio: 'pix', criado: 2 },
] } as any);

test.describe('Dar nome a um lançamento que ficou sem nome', () => {
  test('lançado sem nome (mostra "Transporte"): editar e digitar "Uber" salva', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, base());
    await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(400);
    const linha = page.locator('main.on .item', { hasText: 'Transporte' }).first();
    await expect(linha).toBeVisible();
    await linha.click(); await page.waitForTimeout(600);
    const nome = page.locator('.sheet input[placeholder^="Com o quê"]');
    await expect(nome).toHaveValue('');
    await nome.click();
    await page.keyboard.type('Uber', { delay: 40 });
    await page.locator('.sheet .sl-foot button', { hasText: 'Salvar' }).click(); await page.waitForTimeout(800);
    expect((await dados(page)).lancamentos.find((l) => l.id === 'u')!.desc).toBe('Uber');
    await expect(page.locator('main.on .item', { hasText: 'Uber' })).toHaveCount(1);
    await evidencia(page, info, 'extrato com o nome Uber');
    // e continua editável depois: trocar de novo
    await page.locator('main.on .item', { hasText: 'Uber' }).click(); await page.waitForTimeout(600);
    await expect(nome).toHaveValue('Uber');
    await nome.fill('Uber pro trabalho');
    await page.locator('.sheet .sl-foot button', { hasText: 'Salvar' }).click(); await page.waitForTimeout(800);
    await expect(page.locator('main.on .item', { hasText: 'Uber pro trabalho' })).toHaveCount(1);
    expect(erros).toEqual([]);
  });

  test('editar outra coisa (a data) num lançamento sem nome não inventa nome', async ({ page }) => {
    const erros = await abrir(page, base());
    await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(400);
    await page.locator('main.on .item', { hasText: 'Transporte' }).first().click(); await page.waitForTimeout(600);
    await page.locator('.sheet .chip', { hasText: 'Hoje' }).click();
    await page.locator('.sheet .sl-foot button', { hasText: 'Salvar' }).click(); await page.waitForTimeout(800);
    const l = (await dados(page)).lancamentos.find((x) => x.id === 'u')!;
    expect([l.desc, l.data]).toEqual(['', '2026-11-25']);
    expect(erros).toEqual([]);
  });
});
