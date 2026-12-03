import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, caixasColadas, contrasteBaixo, dados, evidencia, novoLancamento, problemasNaTela } from './util';

/**
 * v2.69 · (1) Hora do lançamento: automática (a de quando salvou), discreta, só quando faz sentido; dá pra definir.
 * (2) Destaque do dia no Início: o maior que sai e o maior que entra hoje, com total; sem nada hoje, o próximo.
 * Dados fictícios. "Agora" = 10/12/2026 14:32 (o aluguel fictício de R$ 1.800 cai no dia 10).
 */
const em = async (page: Page, quando: string) => { await page.clock.setFixedTime(new Date(`${quando}-03:00`)); };
const salvar = async (page: Page) => { await page.locator('.sheet [data-primary]').click(); await page.waitForTimeout(600); };
const ultimo = async (page: Page, desc: string) => (await dados(page)).lancamentos.filter((l) => l.desc === desc).sort((a, b) => b.criado - a.criado)[0];
const linha = (page: Page, desc: string) => page.locator('main.on .item:visible', { hasText: desc }).first();
const abrirLanc = async (page: Page, desc: string) => { await aba(page, 'Extrato'); await linha(page, desc).click(); await page.waitForTimeout(500); };

test.describe('Hora do lançamento', () => {
  test('hoje: hora automática e discreta; mais recente em cima; editar valor não mexe na hora', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T09:05:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '1890', 'Café da manhã');
    await expect(page.locator('.sheet .hora-l')).toHaveText(/Hora: agora\s*alterar/);
    await salvar(page);
    const cafe = await ultimo(page, 'Café da manhã');
    expect(cafe.hora).toBeUndefined(); // automática: vem do momento em que salvou, nada gravado à parte
    await em(page, '2026-12-10T14:32:00');
    await novoLancamento(page, '4590', 'Almoço'); await salvar(page);
    await aba(page, 'Extrato');
    await expect(linha(page, 'Almoço')).toContainText('14:32');
    await expect(linha(page, 'Café da manhã')).toContainText('09:05');
    const ordem = await page.locator('main.on .prev-lab ~ * .day').first().locator('xpath=..').locator('.item .t').allInnerTexts();
    expect(ordem.indexOf('Almoço')).toBeLessThan(ordem.indexOf('Café da manhã'));
    await evidencia(page, info, 'extrato-com-hora');
    // editar o valor: a hora continua a de quando foi lançado
    await abrirLanc(page, 'Café da manhã');
    await expect(page.locator('.sheet .hora-l')).toContainText('às 09:05');
    await page.locator('.sheet .amount.tap').click();
    for (let i = 0; i < 6; i++) await page.locator('.sheet .key[aria-label="Apagar"]').click();
    for (const k of '2100') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
    await page.locator('.sheet .tec-ok').click(); await salvar(page);
    await aba(page, 'Extrato');
    await expect(linha(page, 'Café da manhã')).toContainText('09:05');
    expect((await ultimo(page, 'Café da manhã')).valor).toBe(2100);
    expect(erros).toEqual([]);
  });

  test('ontem, outra data passada e futura: sem hora (não inventa), nada quebra; dá pra definir a hora', { tag: '@safari' }, async ({ page }) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T14:32:00'); await page.reload(); await page.waitForTimeout(800);
    // ontem
    await novoLancamento(page, '3000', 'Farmácia ontem');
    await page.locator('.sheet .chip', { hasText: 'Ontem' }).click(); await page.waitForTimeout(200);
    await expect(page.locator('.sheet .hora-l')).toHaveText(/Sem horário\s*definir/);
    await salvar(page);
    // outra data futura (dia 18) e passada (dia 2)
    for (const [d, nome] of [['2026-12-18', 'Presente futuro'], ['2026-12-02', 'Uber passado']] as const) {
      await novoLancamento(page, '5000', nome);
      await page.locator('.sheet input[type=date]').first().fill(d); await page.waitForTimeout(200);
      await expect(page.locator('.sheet .hora-l')).toContainText('Sem horário');
      await salvar(page);
    }
    const D = await dados(page);
    expect(D.lancamentos.filter((l) => ['Farmácia ontem', 'Presente futuro', 'Uber passado'].includes(l.desc)).map((l) => [l.desc, l.data, l.hora ?? null]).sort())
      .toEqual([['Farmácia ontem', '2026-12-09', null], ['Presente futuro', '2026-12-18', null], ['Uber passado', '2026-12-02', null]]);
    await aba(page, 'Extrato');
    for (const n of ['Farmácia ontem', 'Uber passado']) await expect(linha(page, n).locator('.s')).toHaveCount(0); // sem linha de hora
    await expect(page.locator('main.on .prev-list .item', { hasText: 'Presente futuro' })).toBeVisible(); // futuro no Previsto, sem hora
    await expect(page.locator('main.on .prev-list .item', { hasText: 'Presente futuro' }).locator('.s')).toHaveCount(0);
    // definir a hora num lançamento de ontem
    await abrirLanc(page, 'Farmácia ontem');
    await page.locator('.sheet input[aria-label="Horário do lançamento"]').fill('21:15'); await page.waitForTimeout(200);
    await expect(page.locator('.sheet .hora-l')).toContainText('às 21:15');
    await salvar(page);
    expect((await ultimo(page, 'Farmácia ontem')).hora).toBe('21:15');
    await aba(page, 'Extrato');
    await expect(linha(page, 'Farmácia ontem')).toContainText('21:15');
    // tirar
    await abrirLanc(page, 'Farmácia ontem');
    await page.locator('.sheet .hora-l').getByRole('button', { name: 'tirar' }).click(); await salvar(page);
    expect((await ultimo(page, 'Farmácia ontem')).hora).toBeUndefined();
    expect(erros).toEqual([]);
  });

  test('mudar a data de um lançamento de hoje esconde a hora; voltar pra hoje mostra de novo; importado nunca tem hora', async ({ page }) => {
    const D0 = realista();
    // importado hoje (a "hora" dele seria a da importação, não a da compra) — não pode mostrar hora
    D0.lancamentos.push({ id: 'imp', tipo: 'saida', valor: 4321, cat: 'compras', desc: 'COMPRA IMPORTADA', data: '2026-12-10', meio: 'pix', importado: true, criado: Date.parse('2026-12-10T08:00:00-03:00') });
    const erros = await abrir(page, D0);
    await em(page, '2026-12-10T08:40:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '1200', 'Padaria'); await salvar(page);
    await abrirLanc(page, 'Padaria');
    await page.locator('.sheet .chip', { hasText: 'Ontem' }).click(); await page.waitForTimeout(200);
    await expect(page.locator('.sheet .hora-l')).toContainText('Sem horário');
    await page.locator('.sheet .chip', { hasText: 'Hoje' }).click(); await page.waitForTimeout(200);
    await expect(page.locator('.sheet .hora-l')).toContainText('às 08:40');
    await page.locator('.sheet .chip', { hasText: 'Ontem' }).click(); await salvar(page);
    await aba(page, 'Extrato');
    await expect(linha(page, 'Padaria').locator('.s')).toHaveCount(0);
    await expect(linha(page, 'Compra Importada')).toBeVisible();
    await expect(linha(page, 'Compra Importada').locator('.s')).toHaveCount(0);
    const comHora = await page.evaluate(() => [...document.querySelectorAll('main.on .item .s')].filter((s) => /^\d\d:\d\d/.test((s as HTMLElement).innerText)).length);
    expect(comHora).toBe(0); // a Padaria foi pra ontem e o importado não tem hora: ninguém mostra hora
    expect(erros).toEqual([]);
  });

  test('compra no cartão hoje: a hora aparece em "No cartão"; o olho esconde valores mas não a hora', async ({ page }) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T19:48:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '8990', 'Livro');
    await page.locator('.sheet .chip', { hasText: 'Cartão Roxo' }).click(); await salvar(page);
    await aba(page, 'Extrato');
    await expect(page.locator('main.on .nc-list .item', { hasText: 'Livro' })).toContainText('19:48');
    await aba(page, 'Início'); await page.locator('main.on .olho').click(); await page.waitForTimeout(300);
    await aba(page, 'Extrato');
    await expect(page.locator('main.on .nc-list .item', { hasText: 'Livro' })).toContainText('19:48');
    await expect(page.locator('main.on .nc-list .item', { hasText: 'Livro' })).toContainText('R$ •••••');
    expect(erros).toEqual([]);
  });
});

test.describe('Destaque do dia', () => {
  test('mostra o maior que sai hoje (o aluguel) e, lançando algo maior, troca; total e quantos; toque abre o dia', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T14:32:00'); await page.reload(); await page.waitForTimeout(800);
    const hj = page.locator('main.on .hj');
    await expect(hj.locator('.hj-h')).toContainText('Hoje');
    await expect(hj.locator('.hj-it').first()).toContainText('Aluguel');
    await expect(hj.locator('.hj-it').first()).toContainText('Sai hoje');
    await expect(hj.locator('.hj-it').first()).toContainText('R$ 1.800,00');
    // algo maior hoje (apartamento): vira o destaque, com "o maior de 2 · total"
    await novoLancamento(page, '290000', 'Parcela do apartamento'); await salvar(page);
    await aba(page, 'Início');
    await expect(hj.locator('.hj-it').first()).toContainText('Parcela do apartamento');
    await expect(hj.locator('.hj-it').first()).toContainText('maior de 2 · total R$ 4.700,00');
    // e uma entrada hoje aparece na 2ª linha
    await page.locator('.fab').click(); await page.waitForTimeout(300);
    await page.locator('.sheet .seg button', { hasText: 'Entrada' }).click();
    await page.locator('.sheet .amount.tap').click();
    for (const k of '50000') await page.locator(`.sheet .key[aria-label="${k}"]`).click();
    await page.locator('.sheet .tec-ok').click(); await page.locator('.sheet .smart-desc input').fill('Freela'); await salvar(page);
    await aba(page, 'Início');
    await expect(hj.locator('.hj-it')).toHaveCount(2);
    await expect(hj.locator('.hj-it').nth(1)).toContainText('Freela');
    await expect(hj.locator('.hj-it').nth(1)).toContainText('Entra hoje');
    await evidencia(page, info, 'destaque-hoje');
    await hj.locator('.hj-h').click(); await page.waitForTimeout(500);
    await expect(page.locator('.sheet .sheet-head')).toContainText('Hoje');
    expect(erros).toEqual([]);
  });

  test('dia sem nada: mostra o próximo grande e em quantos dias', async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-11T10:00:00'); await page.reload(); await page.waitForTimeout(800);
    const hj = page.locator('main.on .hj');
    await expect(hj.locator('.hj-h')).toContainText('Próximo');
    await expect(hj.locator('.hj-s')).toContainText(/em \d+ dias · nada hoje|amanhã · nada hoje/);
    await evidencia(page, info, 'destaque-proximo');
    expect(erros).toEqual([]);
  });

  for (const tema of ['light', 'dark'] as const) {
    test(`legível no tema ${tema === 'light' ? 'claro' : 'escuro'}, sem caixa colada; o olho esconde o valor`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: tema });
      await abrir(page, realista());
      await em(page, '2026-12-10T14:32:00'); await page.reload(); await page.waitForTimeout(800);
      expect(await contrasteBaixo(page)).toEqual([]);
      expect(await problemasNaTela(page)).toEqual([]);
      expect(await caixasColadas(page)).toEqual([]);
      await evidencia(page, info, `destaque-${tema}`);
      await page.locator('main.on .olho').click(); await page.waitForTimeout(300);
      await expect(page.locator('main.on .hj-v').first()).toHaveText(/R\$ •••••/);
    });
  }
});
