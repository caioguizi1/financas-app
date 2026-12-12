import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, dados, evidencia } from './util';

/**
 * v2.72.2 · Importar fatura com parcelas da mesma compra cobradas juntas (1/3, 2/3 e 3/3 no mesmo dia, depois
 * estornada — como na fatura de dez do PicPay). Antes: a 3/3 sumia ("Li R$ 224,85, o banco diz R$ 259,27"), o total
 * em destaque eram só as compras (sem os estornos) e a compra ficava prevista em jan e fev. PDF fictício (texto).
 */
test('parcelas cobradas juntas: soma bate com o banco, total como no PDF e nada pras próximas', { tag: '@safari' }, async ({ page }, info) => {
  const erros = await abrir(page, realista());
  await page.clock.setFixedTime(new Date('2026-12-12T09:30:00-03:00'));
  await aba(page, 'Ajustes');
  await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
  const sheet = page.locator('.sheet');
  await sheet.locator('.chip', { hasText: 'Cartão Roxo' }).click();
  const fc = page.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
  await (await fc).setFiles('e2e/fixtures/fatura-ficticia-picpay-juntas.txt');
  await page.waitForTimeout(1200);

  await expect(sheet).toContainText('Soma das compras confere com o banco (R$ 259,27)');
  await expect(sheet.locator('.imp-tot')).toContainText('Total da fatura');
  await expect(sheet.locator('.imp-tot')).toContainText('R$ 156,00');
  await expect(sheet.locator('.imp-banco')).toHaveText('✓ Igual ao total do PDF');
  const decor = sheet.locator('.imp-it', { hasText: 'Parcelas cobradas juntas' });
  await expect(decor).toContainText('1ª a 3ª de 3');
  await expect(decor).toContainText('nada fica pras próximas');
  await expect(decor.locator('.v')).toHaveText('−R$ 103,27');
  await evidencia(page, info, 'importação: parcelas juntas e total como no PDF');

  await sheet.locator('.sl-foot button', { hasText: /Importar/ }).click(); await page.waitForTimeout(800);
  const D = await dados(page);
  const compra = D.lancamentos.find((l) => l.desc === 'LOJA DECOR' && l.tipo === 'saida')!;
  expect([compra.parcelas, compra.valor, compra.fimParcelas]).toEqual([3, 10329, { ate: 1, motivo: 'antecipada', venc: '2026-12-15', pago: 6884 }]);
  expect(D.lancamentos.filter((l) => l.antecipacaoDe === compra.id).map((l) => [l.desc, l.valor])).toEqual([['Antecipação · LOJA DECOR', 6884]]);
  expect(erros).toEqual([]);
});
