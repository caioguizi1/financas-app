import { expect, test, type Page } from '@playwright/test';
import { fluxoMeses } from '../src/lib/engine';
import type { Data } from '../src/lib/types';
import { HOJE, realista } from './dados';
import { aba, abrir, dados, novoLancamento } from './util';

/**
 * v2.66 · Uso intenso: lança, edita, apaga, desfaz e muda fixo em sequência — e, depois de CADA passo, confere
 * se os 6 meses do Início ("Termina com") batem com a conta feita de novo, do zero, pelo motor com os dados salvos.
 * Pega tela desatualizada, cache velho e passo que salva diferente do que mostra. Dados fictícios.
 */
const nf = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reais = (c: number) => (c < 0 ? '−' : '') + 'R$ ' + nf.format(Math.abs(c) / 100);
const normal = (s: string) => s.replace(/\s/g, ' ').trim();

async function conferir(page: Page, passo: string) {
  await aba(page, 'Início');
  await page.waitForTimeout(300);
  const D: Data = await dados(page);
  const esperado = fluxoMeses(D, HOJE, 6).map((m) => reais(m.fim));
  const naTela = (await page.locator('main.on .month .fim').allInnerTexts()).map(normal);
  expect(naTela, `${passo}: meses na tela × motor`).toEqual(esperado);
}

test('lançar, editar, apagar, desfazer e mudar fixo: a tela sempre bate com a conta', { tag: '@safari' }, async ({ page }) => {
  test.setTimeout(420_000); // Safari no CI é ~4× mais lento
  const erros = await abrir(page, realista());
  await conferir(page, 'início');

  // 1) três Pix seguidos
  for (const [v, d] of [['4590', 'Padaria'], ['12000', 'Farmácia'], ['890', 'Café']] as const) {
    await novoLancamento(page, v, d);
    await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(500);
  }
  await conferir(page, 'três Pix');

  // 2) compra parcelada em 6x no cartão
  await novoLancamento(page, '180000', 'Notebook');
  await page.locator('.sheet .chip', { hasText: 'Cartão Roxo' }).click();
  await page.locator('.sheet .seg button', { hasText: 'Parcelado' }).click();
  const mais = page.locator('.sheet .stepper button').last();
  for (let i = 0; i < 12 && !(await page.locator('.sheet .stepper').innerText()).includes('6x'); i++) await mais.click();
  await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(600);
  expect((await dados(page)).lancamentos.find((l) => l.desc === 'Notebook')).toMatchObject({ parcelas: 6, valor: 180000, cartaoId: 'roxo' });
  await conferir(page, 'parcelado 6x');

  // 3) editar o valor da Farmácia (120 → 95)
  await aba(page, 'Extrato');
  await page.locator('.item:visible', { hasText: 'Farmácia' }).first().click(); await page.waitForTimeout(400);
  await page.locator('.sheet .amount.tap').click();
  for (let i = 0; i < 6; i++) await page.locator('.sheet .key[aria-label="Apagar"]').click();
  for (const k of '9500') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
  await page.locator('.sheet .tec-ok').click();
  await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(600);
  expect((await dados(page)).lancamentos.find((l) => l.desc === 'Farmácia')!.valor).toBe(9500);
  await conferir(page, 'editou a Farmácia');

  // 4) apagar o Café e desfazer; apagar a Padaria de vez
  for (const [nome, desfaz] of [['Café', true], ['Padaria', false]] as const) {
    await aba(page, 'Extrato');
    await page.locator('.item:visible', { hasText: nome }).first().click(); await page.waitForTimeout(400);
    await page.locator('.sheet').getByRole('button', { name: /apagar/i }).first().click();
    // Desfazer logo que o aviso aparece (no Safari do CI o aviso entra animando e podia sumir antes de "parar")
    // Desfazer assim que o aviso aparece. O clique vai direto no botão (dispatchEvent): enquanto o aviso sobe animando,
    // um toque por posição podia cair fora dele (no Safari do CI esperar ele "parar" estourava o tempo)
    if (desfaz) { const b = page.locator('.toast').getByText(/desfazer/i); await b.waitFor({ timeout: 8000 }); await b.dispatchEvent('click'); }
    await page.waitForTimeout(500);
    expect((await dados(page)).lancamentos.some((l) => l.desc === nome), nome).toBe(desfaz);
    await conferir(page, `apagou ${nome}${desfaz ? ' e desfez' : ''}`);
  }

  // 5) mudar o valor de um fixo a partir do mês que vem
  await aba(page, 'Fixos');
  await page.locator('main.on .item', { hasText: 'Internet' }).first().click(); await page.waitForTimeout(500);
  await page.locator('.sheet .amount.tap').click();
  for (let i = 0; i < 6; i++) await page.locator('.sheet .key[aria-label="Apagar"]').click();
  for (const k of '15000') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
  await page.locator('.sheet .tec-ok').click(); await page.waitForTimeout(300);
  await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(700);
  const internet = (await dados(page)).recorrentes.filter((r) => r.desc === 'Internet');
  expect(internet.map((r) => r.valor)).toContain(15000);
  await conferir(page, 'mudou a Internet');

  // 6) recarregar: o que foi salvo é o que aparece
  await page.reload(); await page.waitForTimeout(800);
  await conferir(page, 'depois de recarregar');
  expect(erros).toEqual([]);
});
