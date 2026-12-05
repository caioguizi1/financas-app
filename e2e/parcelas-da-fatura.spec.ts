import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir, evidencia } from './util';

/**
 * v2.72.1 · Na Carteira, a lista de parcelas segue a fatura escolhida. Antes: "Parcelas em aberto" (todas) ficava logo
 * abaixo da fatura escolhida — na de julho aparecia "0 de 3 pagas" de uma compra em 3× que termina em fevereiro, como
 * se ela pegasse julho. Cenário fictício: PicPay fecha dia 8 e vence 15; hoje 05/12.
 */
const dadosPicPay = () => {
  const D = vazio();
  D.saldo = { valor: 300_000, data: '2026-12-05', ts: 1 };
  D.cartoes = [{ id: 'pp', nome: 'PicPay', fechamento: 8, vencimento: 15 }];
  D.recorrentes = [{ id: 'st', tipo: 'saida', desc: 'Streaming', cat: 'assinaturas', valor: 5_500, dia: 10, inicio: '2026-01', cartaoId: 'pp', criado: 1 }];
  D.lancamentos = [
    { id: 'tn', tipo: 'saida', valor: 30_000, cat: 'compras', data: '2026-12-03', desc: 'Tênis', cartaoId: 'pp', parcelas: 3, criado: 2 },
    { id: 'sf', tipo: 'saida', valor: 100_000, cat: 'casa', data: '2026-11-20', desc: 'Sofá', cartaoId: 'pp', parcelas: 5, criado: 2 },
  ];
  return D;
};

test('a lista de parcelas mostra só as que caem na fatura escolhida', { tag: '@safari' }, async ({ page }, info) => {
  const erros = await abrir(page, dadosPicPay());
  await page.clock.setFixedTime(new Date('2026-12-05T11:50:00-03:00'));
  await page.reload();
  await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
  await page.getByText('Carteira e faturas').click(); await page.waitForTimeout(500);
  const sheet = page.locator('.sheet');
  const lab = sheet.locator('.lab', { hasText: /^Parcelas/ });
  const linhas = sheet.locator('.wparc');
  const chip = (t: string) => sheet.locator('.fat-meses button', { hasText: t });

  // atual (vence 15/12): 1ª do tênis e 1ª do sofá
  await expect(lab).toHaveText('Parcelas nesta fatura');
  await expect(linhas).toHaveText([/Tênisparcela 1 de 3 · última em fev\/27R\$ 100,00mais 2 depois/, /Sofáparcela 1 de 5 · última em abr\/27R\$ 200,00mais 4 depois/]);

  // fevereiro: a última do tênis
  await chip('fev/27').click(); await page.waitForTimeout(300);
  await expect(lab).toHaveText('Parcelas na fatura de fev/27');
  await expect(linhas.filter({ hasText: 'Tênis' })).toContainText('parcela 3 de 3 · a última');

  // junho (a mais longe): o tênis (3×) não aparece — nem o sofá (5×)
  await chip('jun/27').click(); await page.waitForTimeout(300);
  await expect(lab).toHaveText('Parcelas na fatura de jun/27');
  await expect(linhas).toHaveCount(0);
  await expect(sheet).toContainText('Nenhuma parcela cai nesta fatura.');
  await expect(sheet).not.toContainText('0 de 3 pagas');
  await evidencia(page, info, 'fatura de junho: sem parcelas');

  // e a visão geral continua a um toque
  await sheet.locator('.parc-todas').click(); await page.waitForTimeout(500);
  await expect(sheet).toHaveCount(1);
  await expect(sheet.locator('.sheet-head .sh-volta')).toHaveText('‹ Carteira');
  await expect(sheet).toContainText('Tênis');
  await expect(sheet).toContainText('Sofá');
  expect(erros).toEqual([]);
});
