import { expect, test, type Page } from '@playwright/test';
import { vazio } from './dados';
import { abrir, caixasColadas, fecharSheet, contrasteBaixo, evidencia, problemasNaTela } from './util';
import type { Data, Lancamento } from '../src/lib/types';

/**
 * v2.74.1 — o print do Caio em 14/12: "Pets ↑ R$ 685" com Pets em R$ 1.436 em dezembro, e novembro mostrando R$ 2.065.
 * A conta estava certa (1–14/dez contra 1–14/nov), mas a seta e a frase não diziam contra o quê.
 * Agora: legenda da seta, frase com "mesmo período", a categoria aberta mostra 1–14 e novembro inteiro,
 * e a seta e a frase arredondam igual. Dados fictícios.
 */
const D = (): Data => {
  const d = vazio();
  let n = 0;
  const g = (cat: string, desc: string, data: string, valor: number): Lancamento =>
    ({ id: `c${n++}`, tipo: 'saida', valor, cat, data, desc, cartaoId: null, parcelas: 1, criado: 1000 + n, meio: 'pix' });
  d.lancamentos = [
    g('pets', 'Ração', '2026-12-03', 63_618), g('pets', 'Veterinário', '2026-12-10', 80_000), // dez até 14: 1.436,18
    g('pets', 'Ração', '2026-11-04', 75_000),                                                  // nov até 14: 750,00
    g('pets', 'Banho e tosa', '2026-11-22', 131_504),                                          // nov inteiro: 2.065,04
    g('compras', 'Loja', '2026-12-06', 40_000), g('compras', 'Loja', '2026-11-08', 30_000), g('transporte', 'Posto', '2026-12-09', 22_000),
  ];
  return d;
};

async function semProblemas(page: Page, onde: string) {
  const r = [...(await problemasNaTela(page)), ...(await caixasColadas(page, onde === 'sheet' ? '.sheet' : 'main.on')), ...(await contrasteBaixo(page))];
  expect([...new Set(r)], onde).toEqual([]);
}

for (const [largura, tema] of [[390, 'dark'], [320, 'light'], [320, 'dark'], [390, 'light']] as const) {
  test(`Para onde foi diz contra o quê comparou · ${largura}px · ${tema === 'light' ? 'claro' : 'escuro'}`, { tag: largura === 390 && tema === 'dark' ? '@safari' : undefined }, async ({ page }, info) => {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.emulateMedia({ colorScheme: tema });
    const erros = await abrir(page, D());
    await page.clock.setFixedTime(new Date('2026-12-14T22:30:00-03:00'));
    await page.reload(); await page.waitForTimeout(600);
    await page.getByRole('tab', { name: 'Para onde foi' }).click();
    await expect(page.locator('.pf-nome')).toContainText('dezembro');
    await expect(page.locator('.pf-cmp')).toHaveText('comparado a 1\u2060–\u206014 de novembro');
    await expect(page.locator('.pf-resumo')).toHaveText(/^Pets é a maior fatia \(\d+%\) e subiu R\$\s686 em relação a 1⁠–⁠14 de novembro\.$/);
    await expect(page.locator('.pf-leg')).toHaveText('↑ quanto subiu em relação a 1\u2060–\u206014 de novembro');
    const pets = page.locator('.pf-linha', { hasText: 'Pets' });
    await expect(pets.locator('.pf-sobe')).toHaveText(/↑ R\$\s686$/); // mesmo número da frase (antes: 685 na seta, 686 na frase)
    await expect(pets).toContainText('R$ 1.436,18');
    await semProblemas(page, 'início');
    await evidencia(page, info, `1. Dezembro até hoje · ${largura}px ${tema}`);

    await pets.click();
    const sh = page.locator('.sheet');
    await expect(sh).toContainText('Pets · dezembro');
    await expect(sh.locator('.pf-var')).toHaveText('+91% que 1\u2060–\u206014 de novembro');
    const caixas = sh.locator('.pf-cmpbox > span');
    await expect(caixas.nth(0)).toContainText('De 1 a 14 de novembro'); await expect(caixas.nth(0)).toContainText('R$ 750,00');
    await expect(caixas.nth(1)).toContainText('Novembro inteiro'); await expect(caixas.nth(1)).toContainText('R$ 2.065,04');
    await page.waitForTimeout(400);
    await semProblemas(page, 'sheet');
    await evidencia(page, info, `2. Pets aberto: 1–14 e novembro inteiro · ${largura}px ${tema}`);

    // mês fechado: compara com o mês anterior inteiro, sem "mesmo período" e sem as caixas
    await fecharSheet(page);
    await page.getByRole('button', { name: 'Mês anterior' }).click();
    await expect(page.locator('.pf-nome')).toContainText('novembro');
    await expect(page.locator('.pf-cmp')).toHaveCount(0);
    await page.locator('.pf-linha', { hasText: 'Pets' }).click();
    await expect(page.locator('.sheet .pf-cmpbox')).toHaveCount(0);
    expect(erros).toEqual([]);
  });
}
