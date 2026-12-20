import { expect, test, type Page } from '@playwright/test';
import { vazio } from './dados';
import { abrir, caixasColadas, contrasteBaixo, dados, evidencia, problemasNaTela } from './util';
import type { Data, Lancamento } from '../src/lib/types';

/**
 * v2.75 — autocompletar do nome no ＋ (pedido do Caio: "só uma ajuda na hora de digitar", sem valor).
 * Até 3 nomes que você já usou, a parte digitada em negrito; tocar preenche só o nome (a categoria vem
 * como já vinha, pelo nome). Dados fictícios; hoje = 25/11/2026.
 */
const D = (): Data => {
  const d = vazio();
  d.cartoes = [{ id: 'roxo', nome: 'Cartão Roxo', fechamento: 30, vencimento: 7 }];
  let n = 0;
  const g = (desc: string, cat: string, data: string, o: Partial<Lancamento> = {}): Lancamento =>
    ({ id: `a${n++}`, tipo: 'saida', valor: 2000 + n * 137, cat, data, desc, cartaoId: null, parcelas: 1, criado: 1_760_000_000_000 + n * 60_000, meio: 'pix', ...o });
  d.lancamentos = [
    g('Uber', 'transporte', '2026-11-24'), g('Uber', 'transporte', '2026-11-20'), g('Uber', 'transporte', '2026-11-12'),
    g('Uber Eats', 'comida', '2026-11-18', { cartaoId: 'roxo', meio: 'credito' }), g('iFood', 'comida', '2026-11-22'),
    g('Farmácia São João', 'saude', '2026-11-03'), g('Salário', 'salario', '2026-11-05', { tipo: 'entrada' }),
  ];
  return d;
};
const chips = (page: Page) => page.locator('.sheet .nome-sug');
const campo = (page: Page) => page.locator('.sheet .smart-desc input');

async function semProblemas(page: Page) {
  const r = [...(await problemasNaTela(page)), ...(await caixasColadas(page, '.sheet')), ...(await contrasteBaixo(page))];
  expect([...new Set(r)]).toEqual([]);
}

test.describe('Autocompletar do nome no ＋', () => {
  test('sugere enquanto digita, preenche só o nome e some', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, D());
    await page.locator('.fab').click(); await page.waitForTimeout(500);
    await expect(chips(page)).toHaveCount(0); // campo vazio: nada

    await campo(page).pressSequentially('U', { delay: 40 });
    await expect(chips(page)).toHaveText(['Uber', 'Uber Eats']);
    await expect(chips(page).first().locator('.dig')).toHaveText('U'); // a parte digitada mais discreta; o resto em destaque
    await expect(page.locator('.sheet .nomes-sug')).not.toContainText('R$'); // sem valor, só o nome
    await campo(page).pressSequentially('b', { delay: 40 });
    await expect(chips(page)).toHaveText(['Uber', 'Uber Eats']);
    await evidencia(page, info, '1. digitou "Ub"');

    await chips(page).filter({ hasText: /^Uber$/ }).click();
    await expect(campo(page)).toHaveValue('Uber');
    await expect(chips(page)).toHaveCount(0);
    await expect(page.locator('.sheet .chip.on', { hasText: 'Transporte' })).toBeVisible(); // a categoria vem pelo nome, como antes
    await expect(page.locator('.sheet .amount')).toHaveClass(/zero/); // valor não é preenchido
    await evidencia(page, info, '2. tocou em Uber');

    // continuou digitando: volta a sugerir
    await campo(page).focus(); await campo(page).press('End');
    await campo(page).pressSequentially(' e', { delay: 40 });
    await expect(chips(page)).toHaveText(['Uber Eats']);
    await chips(page).click();
    await expect(campo(page)).toHaveValue('Uber Eats');

    // pelo meio do nome, sem acento
    await campo(page).fill(''); await campo(page).pressSequentially('sao', { delay: 40 });
    await expect(chips(page)).toHaveText(['Farmácia São João']);

    // entrada: só nomes de entradas
    await page.locator('.sheet .seg button', { hasText: 'Entrada' }).click();
    await campo(page).fill(''); await campo(page).pressSequentially('sa', { delay: 40 });
    await expect(chips(page)).toHaveText(['Salário']);
    expect(erros).toEqual([]);
  });

  test('editar um lançamento não sugere; lançar com a sugestão salva o nome certo', async ({ page }) => {
    const erros = await abrir(page, D());
    await page.locator('.fab').click(); await page.waitForTimeout(500);
    await campo(page).pressSequentially('if', { delay: 40 });
    await chips(page).filter({ hasText: 'iFood' }).click();
    await page.locator('.sheet [data-amount]').click();
    for (const k of '3500') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
    await page.locator('.sheet .tec-ok').click();
    await page.locator('.sheet .sl-foot button', { hasText: 'Lançar' }).click();
    await expect(page.locator('.sheet')).toHaveCount(0);
    const l = (await dados(page)).lancamentos.find((x) => x.valor === 3500)!;
    expect([l.desc, l.cat]).toEqual(['iFood', 'comida']);

    await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(500);
    await page.locator('main.on .item', { hasText: 'Uber Eats' }).first().click(); await page.waitForTimeout(500);
    await campo(page).fill('U');
    await page.waitForTimeout(200);
    await expect(chips(page)).toHaveCount(0);
    expect(erros).toEqual([]);
  });

  for (const [largura, tema] of [[320, 'light'], [320, 'dark'], [390, 'dark']] as const) {
    test(`layout · ${largura}px · ${tema === 'light' ? 'claro' : 'escuro'}`, async ({ page }, info) => {
      await page.setViewportSize({ width: largura, height: 780 });
      await page.emulateMedia({ colorScheme: tema });
      await abrir(page, D());
      await page.locator('.fab').click(); await page.waitForTimeout(500);
      await campo(page).pressSequentially('u', { delay: 40 });
      await expect(chips(page)).toHaveCount(2);
      await page.waitForTimeout(300);
      // v2.75.1: respiro entre o campo e as sugestões (antes 0 px — a margem era anulada por .chips.scroll)
      const campoBox = (await page.locator('.sheet .smart-desc').boundingBox())!;
      const linhaBox = (await page.locator('.sheet .nomes-sug').boundingBox())!;
      expect(Math.round(linhaBox.y - (campoBox.y + campoBox.height))).toBeGreaterThanOrEqual(10);
      // pílula com borda visível e diferente das categorias
      const [borda, bordaCat] = await page.evaluate(() => [getComputedStyle(document.querySelector('.nome-sug')!).borderTopColor, getComputedStyle(document.querySelector('.sheet .chip:not(.on)')!).borderTopColor]);
      expect(borda).not.toBe(bordaCat);
      expect(borda).not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
      await semProblemas(page);
      await evidencia(page, info, `sugestões · ${largura}px ${tema}`);
    });
  }
});
