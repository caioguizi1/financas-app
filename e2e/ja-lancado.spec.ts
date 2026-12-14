import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir, contrasteBaixo, dados, evidencia, novoLancamento, problemasNaTela } from './util';

/**
 * v2.74 · "Parece que já foi lançado": lançar de novo algo igual (nome, valor, dia e forma de pagamento) pergunta
 * antes. O padrão é não lançar; dá pra lançar mesmo assim ou voltar e editar. Outra forma de pagamento não pergunta.
 */
test('lançar duas vezes a mesma coisa pergunta antes', { tag: '@safari' }, async ({ page }, info) => {
  const D = vazio(); D.saldo = { valor: 300_000, data: '2026-11-25', ts: 1 };
  D.cartoes = [{ id: 'roxo', nome: 'Cartão Roxo', fechamento: 8, vencimento: 15 }];
  const erros = await abrir(page, D);
  const lancar = () => page.locator('.sheet .sl-foot').getByRole('button', { name: 'Lançar' }).click();
  const qtd = async () => (await dados(page)).lancamentos.length;

  await novoLancamento(page, '2390', 'Uber'); await lancar(); await page.waitForTimeout(500);
  expect(await qtd()).toBe(1);

  // de novo, igual → pergunta
  await novoLancamento(page, '2390', 'Uber'); await lancar();
  const dlg = page.locator('.sair.ja');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.sair-t')).toHaveText('Parece que já foi lançado');
  await expect(dlg.locator('.ja-it')).toContainText('Uber');
  await expect(dlg.locator('.ja-l2')).toContainText('Pix/débito');
  await expect(dlg.locator('.ja-l2')).toContainText(/lançado (agora há pouco|há \d+ min)/);
  await page.waitForTimeout(300);
  expect(await problemasNaTela(page)).toEqual([]);
  expect(await contrasteBaixo(page)).toEqual([]);
  await evidencia(page, info, 'parece que já foi lançado');

  // "Voltar e editar": continua na janela, nada salvo
  await dlg.getByRole('button', { name: 'Voltar e editar' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.sheet')).toBeVisible();
  // "Não lançar": fecha sem salvar
  await lancar(); await dlg.getByRole('button', { name: /Não lançar/ }).click(); await page.waitForTimeout(500);
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Nada foi lançado');
  expect(await qtd()).toBe(1);

  // "Lançar mesmo assim": salva o segundo
  await novoLancamento(page, '2390', 'Uber'); await lancar();
  await dlg.getByRole('button', { name: 'Lançar mesmo assim' }).click(); await page.waitForTimeout(500);
  expect(await qtd()).toBe(2);

  // no cartão (outra forma de pagamento) → não pergunta
  await novoLancamento(page, '2390', 'Uber');
  await page.locator('.sheet .chip', { hasText: 'Cartão Roxo' }).click();
  await lancar(); await page.waitForTimeout(500);
  await expect(dlg).toHaveCount(0);
  expect(await qtd()).toBe(3);
  expect(erros).toEqual([]);
});
