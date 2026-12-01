import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, contrasteBaixo, evidencia, problemasNaTela } from './util';

/**
 * v2.67 · Extrato do mês atual: "Previsto" no topo (o que ainda vai acontecer, o mais próximo primeiro),
 * recolhível — começa aberto e fica como a pessoa deixou; abaixo, "Até hoje" com as recentes primeiro.
 * Acompanha o calendário: o que vira passado sai do Previsto; virando o mês, o extrato vai pro mês novo.
 * Dados fictícios; hoje = 09/12/2026.
 */
const irPara = async (page: import('@playwright/test').Page, iso: string) => {
  await page.clock.setFixedTime(new Date(`${iso}T10:00:00-03:00`)); await page.reload(); await page.waitForTimeout(800);
  await aba(page, 'Extrato'); await page.waitForTimeout(500);
};
const datasPrev = (page: import('@playwright/test').Page) => page.locator('main.on .prev-list .day > span:first-child').allInnerTexts();

test.describe('Extrato · Previsto do mês', () => {
  test('aberto na 1ª vez, em ordem de data; fechar fica fechado; as recentes vêm logo abaixo', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await irPara(page, '2026-12-09');
    const prev = page.locator('main.on .prev');
    await expect(prev.locator('.prev-h')).toHaveAttribute('aria-expanded', 'true');
    await expect(prev).toContainText('Previsto até 31/12');
    await expect(prev).toContainText('3 itens');
    await expect(prev).toContainText('sai R$ 3.064,13');
    expect(await datasPrev(page)).toEqual(['Amanhã', 'Sábado, 12 Dez', 'Terça, 15 Dez']);
    await expect(prev.locator('.item').first()).toContainText('Aluguel');
    await expect(page.locator('main.on .prev-lab')).toHaveText('Até hoje');
    await evidencia(page, info, 'previsto-aberto');
    // fecha: some a lista, fica o resumo; continua fechado depois de recarregar
    await prev.locator('.prev-h').click(); await page.waitForTimeout(500);
    await expect(prev.locator('.prev-corpo')).toHaveAttribute('aria-hidden', 'true');
    await expect(prev.locator('.prev-list .item').first()).toBeHidden();
    await expect(prev).toContainText('sai R$ 3.064,13');
    const primeiraRecente = page.locator('main.on .prev-lab + * .day').first();
    await expect(primeiraRecente).toContainText(/7 dez/i);
    await page.reload(); await page.waitForTimeout(800); await aba(page, 'Extrato'); await page.waitForTimeout(400);
    await expect(page.locator('main.on .prev-h')).toHaveAttribute('aria-expanded', 'false');
    await evidencia(page, info, 'previsto-fechado');
    await page.locator('main.on .prev-h').click(); await page.waitForTimeout(400);
    await expect(page.locator('main.on .prev-h')).toHaveAttribute('aria-expanded', 'true');
    expect(erros).toEqual([]);
  });

  test('acompanha o calendário: o dia que passou sai do Previsto; no fim do mês, "nada mais previsto"', async ({ page }) => {
    const erros = await abrir(page, realista());
    await irPara(page, '2026-12-10'); // o aluguel é hoje: vai pra "Até hoje"
    expect(await datasPrev(page)).toEqual(['Sábado, 12 Dez', 'Terça, 15 Dez']);
    await expect(page.locator('main.on .prev-lab + * .day').first()).toContainText(/hoje/i);
    await irPara(page, '2026-12-31');
    await expect(page.locator('main.on .prev.vazio')).toHaveText('Nada mais previsto em dezembro.');
    expect(erros).toEqual([]);
  });

  test('virando o mês com o app aberto, o extrato passa pro mês novo; outros meses ficam como eram', async ({ page }) => {
    const erros = await abrir(page, realista());
    await page.clock.install({ time: new Date('2026-12-31T23:58:30-03:00') });
    await page.reload(); await page.waitForTimeout(800); await aba(page, 'Extrato'); await page.waitForTimeout(400);
    await expect(page.locator('main.on .mnav b')).toHaveText(/dezembro 2026/i);
    await page.clock.runFor(3 * 60_000); await page.waitForTimeout(600);
    await expect(page.locator('main.on .mnav b').last()).toHaveText(/janeiro 2027/i); // (o relógio de teste segura a animação de saída do mês anterior)
    await expect(page.locator('main.on .prev')).toContainText('Previsto até 31/01');
    await page.locator('main.on .mnav button[aria-label="Próximo mês"]').click(); await page.waitForTimeout(500);
    await expect(page.locator('main.on .prev')).toHaveCount(0); // mês futuro: tudo é previsto, sem bloco
    expect(erros).toEqual([]);
  });

  test('filtro de categoria vale pro Previsto (e sem nada previsto na categoria, avisa)', async ({ page }) => {
    const erros = await abrir(page, realista());
    await irPara(page, '2026-12-09');
    await page.locator('main.on .catf .chip', { hasText: 'Casa' }).click(); await page.waitForTimeout(400);
    await expect(page.locator('main.on .prev')).toContainText('1 item');
    expect(await datasPrev(page)).toEqual(['Amanhã']);
    await page.locator('main.on .catf .chip', { hasText: 'Mercado' }).click(); await page.waitForTimeout(400);
    // compras de Mercado no cartão saem na fatura de 15/12: aparecem uma a uma no Previsto, nesse dia
    await expect(page.locator('main.on .prev')).toContainText('2 itens');
    expect(await datasPrev(page)).toEqual(['Terça, 15 Dez']);
    await irPara(page, '2026-12-20');
    await page.locator('main.on .catf .chip', { hasText: 'Casa' }).click(); await page.waitForTimeout(400);
    await expect(page.locator('main.on .prev.vazio')).toHaveText('Nada previsto em Casa até 31/12.');
    expect(erros).toEqual([]);
  });

  test('abrir/fechar não remonta a lista nem redesenha o resto do extrato (era o que deixava lento no iPhone)', { tag: '@safari' }, async ({ page }) => {
    const D = realista();
    for (let k = 0; k < 16; k++) D.recorrentes.push({ id: 'px' + k, tipo: 'saida', desc: 'Conta ' + k, cat: 'contas', valor: 5000 + k * 100, dia: 2 + k, inicio: '2026-01', meio: 'pix' });
    const erros = await abrir(page, D);
    await irPara(page, '2026-12-01');
    const n = await page.locator('main.on .prev-list .item').count();
    expect(n).toBeGreaterThan(15);
    // marca os elementos atuais; depois de fechar e abrir, têm que ser os MESMOS nós (nada desmontado/remontado)
    await page.evaluate(() => { document.querySelectorAll('main.on .prev-list .item, main.on .prev-lab ~ * .item, main.on .tot').forEach((e) => ((e as HTMLElement).dataset.marca = '1')); });
    const antes = await page.locator('main.on [data-marca]').count();
    for (let i = 0; i < 4; i++) { await page.locator('main.on .prev-h').click(); await page.waitForTimeout(350); }
    expect(await page.locator('main.on [data-marca]').count()).toBe(antes);
    expect(await page.locator('main.on .prev-list .item:not([data-marca])').count()).toBe(0);
    await expect(page.locator('main.on .prev-list .item').first()).toBeVisible();
    expect(erros).toEqual([]);
  });

  for (const tema of ['light', 'dark'] as const) {
    test(`legível no tema ${tema === 'light' ? 'claro' : 'escuro'}`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: tema });
      await abrir(page, realista());
      await irPara(page, '2026-12-09');
      expect(await contrasteBaixo(page)).toEqual([]);
      expect(await problemasNaTela(page)).toEqual([]);
      await evidencia(page, info, `previsto-${tema}`);
    });
  }
});
