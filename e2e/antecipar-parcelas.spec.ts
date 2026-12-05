import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, contrasteBaixo, dados, evidencia, problemasNaTela } from './util';

/**
 * v2.65 — na compra parcelada: "N de M parcelas já passaram", Antecipei/quitei (quantas, quando, quanto pagou)
 * ou Foi cancelada; depois mostra "antecipada em …" com Desfazer. Na Carteira, "Parcelas em aberto" abre a compra.
 * Dados fictícios: Loja Fictícia 12x de R$ 300,00 no Cartão Laranja (fecha 30, vence 7), comprada em 21/01/2026.
 */
const dadosShop = () => {
  const D = realista();
  D.lancamentos = D.lancamentos.filter((l) => !(l.cartaoId === 'laranja' && (l.parcelas ?? 1) > 1));
  D.lancamentos.push({ id: 'shp', tipo: 'saida', valor: 360000, cat: 'compras', data: '2026-01-21', desc: 'Loja Fictícia', cartaoId: 'laranja', meio: 'credito', parcelas: 12, fatura: '2026-02-07', importado: true, criado: 9 });
  return D;
};
const abrirCompra = async (page: import('@playwright/test').Page) => {
  // v2.70: depois de confirmar, a compra fecha e volta pra Carteira — já dá pra abrir de novo dali
  await expect(page.locator('.sheet')).toHaveCount(await page.locator('.sheet').count() ? 1 : 0);
  if (!(await page.locator('.sheet .sheet-head h3', { hasText: 'Carteira' }).count())) {
    await page.locator('.wmini-b', { hasText: 'Cartão Laranja' }).click(); await page.waitForTimeout(600);
  }
  // v2.72.1: a lista mostra as parcelas da fatura escolhida — se a da atual saiu (antecipada), a 11ª está na fechada
  const w = page.locator('.sheet .wparc', { hasText: 'Loja Fictícia' });
  if (!(await w.count())) { await page.locator('.sheet .fat-meses button').first().click(); await page.waitForTimeout(400); }
  await w.scrollIntoViewIfNeeded(); await w.click(); await page.waitForTimeout(500);
  return page.locator('.sheet .ep');
};

test.describe('Antecipar parcelas no lançamento', () => {
  test('antecipei 1 em janeiro (fatura já paga): só a 12/12 sai; mostra quando; desfazer volta', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, dadosShop());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    const ep = await abrirCompra(page);
    await expect(ep).toContainText('10 de 12 parcelas já passaram');
    await expect(ep).toContainText('Faltam 2, a partir da parcela 11 de 12');
    await ep.getByRole('button', { name: 'Antecipei/quitei' }).click();
    await expect(ep).toContainText('Quantas você antecipou?');
    await ep.getByLabel('Data da antecipação').fill('2026-01-25');
    await expect(ep).toContainText('A parcela 12 de 12 (R$ 300,00, fatura de 07/01) sai da previsão');
    await expect(ep).toContainText('A parcela 11 de 12 continua prevista');
    await expect(ep).toContainText('já veio na fatura de 07/02, que já passou — nada a lançar');
    await evidencia(page, info, 'antecipar-confirmar');
    await ep.getByRole('button', { name: 'Confirmar' }).click(); await page.waitForTimeout(600);
    await expect(page.locator('.toast')).toContainText('Parcela 12 de 12 antecipada');
    await expect(page.locator('.sheet')).toHaveCount(1); // a compra terminou de sair (no Safari leva um pouco mais)
    await expect(page.locator('.sheet .sheet-head h3')).toHaveText('Carteira'); // v2.70: volta pra onde estava
    let D = await dados(page);
    expect(D.lancamentos.find((l) => l.id === 'shp')!.fimParcelas).toEqual({ ate: 11, motivo: 'antecipada', venc: '2027-01-07', em: '2026-01-25', pago: 30000 });
    expect(D.lancamentos.filter((l) => l.antecipacaoDe)).toEqual([]);
    // reabrindo: mostra o que foi feito e quando
    await abrirCompra(page);
    await expect(page.locator('.sheet .ep')).toContainText('Parcela 12 de 12 antecipada');
    await expect(page.locator('.sheet .ep')).toContainText('Em 25/01/26 · pagou R$ 300,00. Saiu da previsão. Falta a parcela 11 de 12 (R$ 300,00, fatura de 07/12).');
    await evidencia(page, info, 'antecipar-feito');
    await page.locator('.sheet .ep').getByRole('button', { name: 'Desfazer' }).click(); await page.waitForTimeout(600);
    D = await dados(page);
    expect(D.lancamentos.find((l) => l.id === 'shp')!.fimParcelas).toBeUndefined();
    expect(erros).toEqual([]);
  });

  test('antecipei hoje as 2 com desconto: cobrança entra na fatura aberta', async ({ page }) => {
    const erros = await abrir(page, dadosShop());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    const ep = await abrirCompra(page);
    await ep.getByRole('button', { name: 'Antecipei/quitei' }).click();
    await ep.getByRole('button', { name: 'Mais' }).click();
    await expect(ep).toContainText('As parcelas 11 e 12 de 12 (R$ 600,00) saem da previsão');
    await ep.getByLabel('Valor pago na antecipação').fill('550,00');
    await expect(ep).toContainText('A cobrança de R$ 550,00 entra na fatura que vence 07/01');
    await ep.getByRole('button', { name: 'Confirmar' }).click(); await page.waitForTimeout(600);
    const D = await dados(page);
    const cob = D.lancamentos.filter((l) => l.antecipacaoDe === 'shp');
    expect(cob.map((l) => [l.desc, l.valor, l.data, l.cartaoId])).toEqual([['Antecipação · Loja Fictícia', 55000, '2026-11-30', 'laranja']]);
    expect(D.lancamentos.find((l) => l.id === 'shp')!.fimParcelas!.ate).toBe(10);
    expect(erros).toEqual([]);
  });

  test('foi cancelada: as que faltam saem', async ({ page }) => {
    const erros = await abrir(page, dadosShop());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    const ep = await abrirCompra(page);
    await ep.getByRole('button', { name: 'Foi cancelada' }).click();
    await expect(ep).toContainText('As parcelas 11 e 12 de 12 (R$ 600,00) saem da previsão');
    await ep.getByRole('button', { name: 'Confirmar' }).click(); await page.waitForTimeout(600);
    expect((await dados(page)).lancamentos.find((l) => l.id === 'shp')!.fimParcelas).toMatchObject({ ate: 10, motivo: 'cancelada' });
    expect(erros).toEqual([]);
  });

  test('importar: o banco não lista a 3/4 do curso nas próximas faturas → "Antecipei/quitei" para na 2/4', { tag: '@safari' }, async ({ page }, info) => {
    const D = realista();
    D.lancamentos = D.lancamentos.filter((l) => !(l.cartaoId === 'laranja' && (l.parcelas ?? 1) > 1));
    D.lancamentos.push(
      { id: 'mov', tipo: 'saida', valor: 100000, cat: 'casa', data: '2026-10-10', desc: 'Loja de Móveis', cartaoId: 'laranja', meio: 'credito', parcelas: 5, fatura: '2026-11-07', importado: true, criado: 1 },
      { id: 'cur', tipo: 'saida', valor: 48000, cat: 'educacao', data: '2026-10-12', desc: 'Curso Online', cartaoId: 'laranja', meio: 'credito', parcelas: 4, fatura: '2026-11-07', importado: true, criado: 2 },
    );
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-proximas.txt');
    await page.waitForTimeout(1200);
    const cp = sheet.locator('.cp');
    await expect(cp).toContainText('Próximas faturas');
    await expect(cp).toContainText('O banco não lista 1 parcela que o app prevê');
    const row = cp.locator('.cp-prox');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Curso Online');
    await expect(row).toContainText('3ª de 4');
    await expect(row.locator('.chip.on')).toHaveText('Antecipei/quitei');
    await expect(row).toContainText('O app ainda prevê 2 (R$ 240,00), mas a parcela 3 de 4 não está em "próximas faturas" do PDF');
    await expect(row).toContainText('As parcelas 3 e 4 de 4 saem da previsão');
    await row.scrollIntoViewIfNeeded(); await evidencia(page, info, 'importar-proximas');
    await sheet.getByRole('button', { name: /Importar 1 lançamento$/ }).click(); await page.waitForTimeout(800);
    const S = await dados(page);
    expect(S.lancamentos.find((l) => l.id === 'cur')!.fimParcelas).toMatchObject({ ate: 2, motivo: 'antecipada' });
    expect(S.lancamentos.find((l) => l.id === 'mov')!.fimParcelas).toBeUndefined();
    expect(S.importacoes!.at(-1)!.parcelas!.naoVieram.map((p) => `${p.desc} ${p.i}/${p.n} ${p.escolha}`)).toEqual(['Curso Online 3/4 antecipada']);
    expect(erros).toEqual([]);
  });

  for (const tema of ['light', 'dark'] as const) {
    test(`legível no tema ${tema === 'light' ? 'claro' : 'escuro'}`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: tema });
      await abrir(page, dadosShop());
      await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
      const ep = await abrirCompra(page);
      await ep.scrollIntoViewIfNeeded();
      expect(await contrasteBaixo(page), 'contraste').toEqual([]);
      await ep.getByRole('button', { name: 'Antecipei/quitei' }).click(); await page.waitForTimeout(300);
      await ep.scrollIntoViewIfNeeded();
      expect(await contrasteBaixo(page), 'contraste · confirmar').toEqual([]);
      expect(await problemasNaTela(page), 'layout').toEqual([]);
      await evidencia(page, info, `antecipar-${tema}`);
    });
  }
});
