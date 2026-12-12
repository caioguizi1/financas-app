import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { aba, abrir, dados, evidencia } from './util';
import type { Lancamento } from '../src/lib/types';

/**
 * v2.73 · Importar sem duplicar o que você lançou na hora. Igual (valor e data) → não entra; parecido (R$ 0,20 a mais,
 * 1 dia depois) → fica de fora e pede confirmação ("É a mesma" usa o valor e a data do banco); o seu que não achou par
 * aparece pra manter ou apagar. PDF fictício (texto).
 */
let seq = 0; // instantes diferentes: lançados um a um, à mão (3+ no mesmo instante contariam como um lote importado)
const meu = (id: string, desc: string, valor: number, data: string, cat = 'comida'): Lancamento => ({ id, tipo: 'saida', valor, cat, desc, data, cartaoId: 'roxo', meio: 'credito', criado: 1_000 + ++seq });

test('conferência com o que você lançou: iguais, parecidas e sem par', { tag: '@safari' }, async ({ page }, info) => {
  const D = vazio();
  D.cartoes = [{ id: 'roxo', nome: 'Cartão Roxo', fechamento: 8, vencimento: 15 }];
  D.saldo = { valor: 300_000, data: '2026-12-12', ts: 1 };
  D.lancamentos = [meu('cafe', 'Café', 1250, '2026-12-03'), meu('uber', 'Uber', 2390, '2026-12-04', 'transporte'), meu('merc', 'Mercado', 15000, '2026-12-01', 'mercado'), meu('farm', 'Farmácia', 3000, '2026-12-07', 'saude')];
  const erros = await abrir(page, D);
  await page.clock.setFixedTime(new Date('2026-12-12T15:10:00-03:00'));
  await aba(page, 'Ajustes');
  await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
  const sheet = page.locator('.sheet');
  const fc = page.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
  await (await fc).setFiles('e2e/fixtures/fatura-ficticia-roxo-repetidos.txt');
  await page.waitForTimeout(1200);

  const box = sheet.locator('.rep');
  await expect(box).toContainText('1 compra já estava lançada (mesmo valor e data) — não entra de novo');
  await expect(box).toContainText('1 parece já lançada — confira');
  const uber = box.locator('.rep-row', { hasText: 'UBER' });
  await expect(uber.locator('.rep-voce')).toHaveText('Você lançou: Uber · 04/12 · −R$ 23,90 (R$ 0,20 de diferença · 1 dia)');
  await expect(uber.getByRole('button', { name: 'É a mesma' })).toHaveAttribute('aria-pressed', 'true'); // padrão: não duplica
  await expect(box).toContainText('2 lançamentos seus não vieram nesta fatura');
  await expect(box.locator('.rep-row', { hasText: 'Farmácia' }).getByRole('button', { name: 'Vai pra próxima fatura' })).toHaveAttribute('aria-pressed', 'true'); // esta já fechou
  await box.locator('.rep-row', { hasText: 'Mercado' }).getByRole('button', { name: 'Apagar (é repetida)' }).click();
  await evidencia(page, info, 'conferência com o que você lançou');
  await expect(sheet.locator('.sl-foot button')).toHaveText('Importar 1 lançamento'); // só o mercado do banco

  await sheet.locator('.sl-foot button', { hasText: /Importar/ }).click(); await page.waitForTimeout(800);
  const ls = (await dados(page)).lancamentos;
  expect(ls.map((l) => [l.desc, l.valor, l.data, l.fatura]).sort()).toEqual([
    ['Café', 1250, '2026-12-03', '2026-12-15'], // a sua, presa a esta fatura (o banco diz que é aqui)
    ['Farmácia', 3000, '2026-12-07', '2027-01-15'], // não veio nesta (já fechada): vai pra próxima
    ['MERCADO FICTICIO', 18990, '2026-12-01', '2026-12-15'], // a do banco; a sua (R$ 150) foi apagada
    ['Uber', 2410, '2026-12-05', '2026-12-15'], // a sua, com o valor e a data do banco
  ]);
  expect(erros).toEqual([]);
});
