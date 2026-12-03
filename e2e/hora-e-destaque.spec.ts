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
const linha = (page: Page, desc: string) => page.locator('main.on .item:visible', { hasText: desc }).first();
const abrirLanc = async (page: Page, desc: string) => { await aba(page, 'Extrato'); await linha(page, desc).click(); await page.waitForTimeout(500); };

test.describe('Hora do lançamento (v2.69.1: não aparece; ordena o extrato e fica no registro)', () => {
  const semHoraNaTela = (page: Page) => page.evaluate(() => [...document.querySelectorAll('main.on .item .s, .sheet .hora-l')].filter((s) => /\b\d\dh?:?\d\d\b/.test((s as HTMLElement).innerText) && /^\d\d[:h]\d\d/.test((s as HTMLElement).innerText.trim())).length);

  test('o extrato fica em ordem (mais recente em cima) sem mostrar a hora; o registro mostra no padrão 14h32', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T09:05:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '1890', 'Café da manhã');
    await expect(page.locator('.sheet .hora-l')).toHaveCount(0); // nada de hora na edição
    await salvar(page);
    await em(page, '2026-12-10T14:32:00');
    await novoLancamento(page, '4590', 'Almoço'); await salvar(page);
    await aba(page, 'Extrato');
    const ordem = await page.locator('main.on .prev-lab ~ * .day').first().locator('xpath=..').locator('.item .t').allInnerTexts();
    expect(ordem.indexOf('Almoço')).toBeLessThan(ordem.indexOf('Café da manhã'));
    await expect(linha(page, 'Almoço')).not.toContainText('14');
    expect(await semHoraNaTela(page)).toBe(0);
    await evidencia(page, info, 'extrato-em-ordem-sem-hora');
    // o registro (Ajustes) guarda e mostra: "lançado 14h32"
    await aba(page, 'Ajustes');
    await page.getByText('Registro de lançamentos').click(); await page.waitForTimeout(500);
    const reg = page.locator('.sheet');
    await expect(reg.locator('.item').nth(0)).toContainText('Almoço');
    await expect(reg.locator('.item').nth(0)).toContainText('lançado 14h32');
    await expect(reg.locator('.item').nth(1)).toContainText('lançado 09h05');
    await evidencia(page, info, 'registro');
    // editar marca no registro ("editado 16h10"), sem mudar a ordem do extrato
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await em(page, '2026-12-10T16:10:00');
    await abrirLanc(page, 'Café da manhã');
    await page.locator('.sheet .smart-desc input').fill('Café da manhã e pão'); await salvar(page);
    await aba(page, 'Ajustes'); await page.getByText('Registro de lançamentos').click(); await page.waitForTimeout(500);
    await expect(page.locator('.sheet .item', { hasText: 'Café da manhã e pão' })).toContainText('lançado 09h05 · editado 16h10');
    expect(erros).toEqual([]);
  });

  test('ontem, outra data passada e futura: nada quebra, nada de hora na tela; tudo no registro', { tag: '@safari' }, async ({ page }) => {
    const erros = await abrir(page, realista());
    await em(page, '2026-12-10T14:32:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '3000', 'Farmácia ontem');
    await page.locator('.sheet .chip', { hasText: 'Ontem' }).click(); await page.waitForTimeout(200);
    await salvar(page);
    for (const [d, nome] of [['2026-12-18', 'Presente futuro'], ['2026-12-02', 'Uber passado']] as const) {
      await novoLancamento(page, '5000', nome);
      await page.locator('.sheet input[type=date]').first().fill(d); await page.waitForTimeout(200);
      await salvar(page);
    }
    const D = await dados(page);
    expect(D.lancamentos.filter((l) => ['Farmácia ontem', 'Presente futuro', 'Uber passado'].includes(l.desc)).map((l) => [l.desc, l.data]).sort())
      .toEqual([['Farmácia ontem', '2026-12-09'], ['Presente futuro', '2026-12-18'], ['Uber passado', '2026-12-02']]);
    await aba(page, 'Extrato');
    for (const n of ['Farmácia ontem', 'Uber passado']) await expect(linha(page, n)).toBeVisible();
    await expect(page.locator('main.on .prev-list .item', { hasText: 'Presente futuro' })).toBeVisible();
    expect(await semHoraNaTela(page)).toBe(0);
    await aba(page, 'Ajustes'); await page.getByText('Registro de lançamentos').click(); await page.waitForTimeout(500);
    for (const [n, d] of [['Farmácia ontem', '09/12'], ['Presente futuro', '18/12'], ['Uber passado', '02/12']]) await expect(page.locator('.sheet .item', { hasText: n })).toContainText(`lançado 14h32 · data ${d}`);
    expect(erros).toEqual([]);
  });

  test('compra no cartão hoje: sem hora em "No cartão"; importado aparece no registro como importado', async ({ page }) => {
    const D0 = realista();
    D0.lancamentos.push({ id: 'imp', tipo: 'saida', valor: 4321, cat: 'compras', desc: 'COMPRA IMPORTADA', data: '2026-12-08', meio: 'pix', importado: true, criado: Date.parse('2026-12-10T08:00:00-03:00') });
    const erros = await abrir(page, D0);
    await em(page, '2026-12-10T19:48:00'); await page.reload(); await page.waitForTimeout(800);
    await novoLancamento(page, '8990', 'Livro');
    await page.locator('.sheet .chip', { hasText: 'Cartão Roxo' }).click(); await salvar(page);
    await aba(page, 'Extrato');
    await expect(page.locator('main.on .nc-list .item', { hasText: 'Livro' })).not.toContainText('19');
    await aba(page, 'Ajustes'); await page.getByText('Registro de lançamentos').click(); await page.waitForTimeout(500);
    await expect(page.locator('.sheet .item', { hasText: 'Livro' })).toContainText('lançado 19h48');
    await expect(page.locator('.sheet .item', { hasText: 'Compra Importada' })).toContainText('importado 08h00');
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
