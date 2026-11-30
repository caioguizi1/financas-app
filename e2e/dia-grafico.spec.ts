import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { abrir, evidencia } from './util';

/**
 * v2.62 — ver tudo do dia pelo gráfico: escolher um dia (tocar/arrastar) e soltar deixa o dia marcado;
 * "Ver tudo" abre a lista inteira do dia com o saldo antes e depois; "Hoje" volta.
 */
const tocarDia = (page: Page, k: number) => page.evaluate((k) => {
  const el = document.querySelector('main.on .chart')!;
  const r = el.querySelector('svg')!.getBoundingClientRect();
  const x = r.left + (k / 90) * r.width;
  for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: r.top + 30, buttons: t === 'pointerdown' ? 1 : 0, pointerId: 9, pointerType: 'touch', bubbles: true }));
}, k);

test.describe('Ver tudo do dia pelo gráfico', () => {
  test('dia com 6 movimentações: soltar mantém o dia, "Ver tudo" lista todas, setas andam entre dias', { tag: '@safari' }, async ({ page }, info) => {
    const D = realista();
    D.lancamentos.push(
      { id: 'x1', tipo: 'saida', valor: 18_990, cat: 'mercado', data: '2026-12-10', desc: 'Mercado do mês', meio: 'pix', criado: 1 },
      { id: 'x2', tipo: 'saida', valor: 4_590, cat: 'saude', data: '2026-12-10', desc: 'Farmácia', meio: 'pix', criado: 2 },
      { id: 'x3', tipo: 'saida', valor: 12_000, cat: 'outros', data: '2026-12-10', desc: 'Presente da mãe', meio: 'pix', criado: 3 },
      { id: 'x4', tipo: 'entrada', valor: 35_000, cat: 'extra', data: '2026-12-10', desc: 'Freela', meio: 'pix', criado: 4 },
      { id: 'x5', tipo: 'saida', valor: 2_350, cat: 'transporte', data: '2026-12-10', desc: 'Uber', meio: 'pix', criado: 5 },
    );
    const erros = await abrir(page, D);
    await page.waitForTimeout(800);
    await tocarDia(page, 15); // 25/11 + 15 = 10/12
    await page.waitForTimeout(400);
    await expect(page.locator('main.on .hero .lbl')).toContainText(/10 dez/i);
    const ver = page.locator('main.on .sub-ver');
    await expect(ver).toContainText('Ver tudo'); // continua depois de soltar
    await evidencia(page, info, 'dia marcado no gráfico');
    await ver.click(); await page.waitForTimeout(700);
    const sh = page.locator('.sheet');
    await expect(sh.locator('.item')).toHaveCount(6); // Freela, Aluguel (fixo), Mercado, Presente, Farmácia, Uber
    await expect(sh.locator('.item').first()).toContainText('Freela');
    await expect(sh.locator('.dia-resumo')).toContainText('Entra');
    // começa + entra + sai = termina
    const num = async (n: number) => Number((await sh.locator('.dia-resumo b').nth(n).innerText()).replace(/[^\d,−-]/g, '').replace('−', '-').replace(/\./g, '').replace(',', '.'));
    expect(Math.round((await num(0)) * 100 + (await num(1)) * 100 + (await num(2)) * 100)).toBe(Math.round((await num(3)) * 100));
    await evidencia(page, info, 'tudo do dia');
    await sh.getByRole('button', { name: /Próximo dia com movimentação/ }).click(); await page.waitForTimeout(400);
    await expect(sh.locator('.dia-nav-d')).not.toHaveText('10/12/26');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // "Hoje" volta pro saldo de hoje
    await page.locator('main.on .lbl-hoje').click(); await page.waitForTimeout(300);
    await expect(page.locator('main.on .hero .lbl')).toContainText('Saldo hoje');
    expect(erros).toEqual([]);
  });
});
