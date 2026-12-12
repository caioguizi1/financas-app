import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { abrir, caixasColadas, contrasteBaixo, iconesForaDoCentro, problemasNaTela } from './util';
import type { Data } from '../src/lib/types';

/**
 * v2.73.2 · Varredura da importação (a varredura geral não importa nada): cada fatura fictícia, em tela estreita e
 * normal, tema claro e escuro — a tela de conferência rolada de cima a baixo (texto cortado/sobreposto, vazamento,
 * caixas coladas, ícone fora do centro, contraste) e, depois de importar, o aviso: dentro da tela e sem cobrir o
 * "Desfazer". Pegou o aviso "45 lançamentos importados · 2 compras marcadas…" correndo por baixo do botão.
 */
type Caso = { arquivo: string; cartao?: string; quando: string; largura: number; tema: 'light' | 'dark'; dados?: () => Data };

const comLancados = () => {
  const D = realista();
  let n = 0; // instantes diferentes: lançados à mão um a um
  const meu = (desc: string, valor: number, data: string, cat: string) => ({ id: `m${++n}`, tipo: 'saida' as const, valor, cat, desc, data, cartaoId: 'roxo', meio: 'credito' as const, criado: 5_000 + n });
  D.lancamentos.push(meu('Café', 1250, '2026-12-03', 'comida'), meu('Uber', 2390, '2026-12-04', 'transporte'), meu('Mercado', 15000, '2026-12-01', 'mercado'), meu('Farmácia', 3000, '2026-12-07', 'saude'));
  return D;
};

const CASOS: Caso[] = [
  { arquivo: 'fatura-ficticia-laranja.txt', cartao: 'Cartão Laranja', quando: '2026-11-29T12:00:00-03:00', largura: 320, tema: 'dark' },
  { arquivo: 'fatura-ficticia-laranja-dez.txt', cartao: 'Cartão Laranja', quando: '2026-11-30T14:00:00-03:00', largura: 390, tema: 'light' },
  { arquivo: 'fatura-ficticia-laranja-proximas.txt', cartao: 'Cartão Laranja', quando: '2026-11-30T14:00:00-03:00', largura: 320, tema: 'light' },
  { arquivo: 'fatura-ficticia-laranja-repetida.txt', cartao: 'Cartão Laranja', quando: '2026-11-30T14:00:00-03:00', largura: 390, tema: 'dark' },
  { arquivo: 'fatura-ficticia-laranja-parcela.txt', cartao: 'Cartão Laranja', quando: '2026-11-30T14:00:00-03:00', largura: 320, tema: 'dark' },
  { arquivo: 'fatura-ficticia-picpay-juntas.txt', cartao: 'Cartão Roxo', quando: '2026-12-12T09:30:00-03:00', largura: 320, tema: 'light' },
  { arquivo: 'fatura-ficticia-roxo-repetidos.txt', cartao: 'Cartão Roxo', quando: '2026-12-12T15:10:00-03:00', largura: 320, tema: 'dark', dados: comLancados },
  { arquivo: 'fatura-ficticia-nov.csv', quando: '2026-11-25T12:00:00-03:00', largura: 390, tema: 'light' },
];

async function checar(page: Page, onde: string, achados: string[]) {
  const r = [...(await problemasNaTela(page)), ...(await caixasColadas(page, '.sheet')).map((x) => `caixas coladas: ${x}`), ...(await iconesForaDoCentro(page)).map((x) => `ícone fora do centro: ${x}`), ...(await contrasteBaixo(page)).map((x) => `contraste baixo: ${x}`)];
  for (const x of r) achados.push(`${onde}: ${x}`);
}

for (const c of CASOS) {
  test(`varredura da importação · ${c.arquivo} · ${c.largura}px · ${c.tema === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: c.largura, height: 780 });
    await page.emulateMedia({ colorScheme: c.tema });
    const erros = await abrir(page, (c.dados ?? realista)());
    await page.clock.setFixedTime(new Date(c.quando));
    await page.locator('.tab', { hasText: 'Ajustes' }).click(); await page.waitForTimeout(400);
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    if (c.cartao) await sheet.locator('.chip', { hasText: c.cartao }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles(`e2e/fixtures/${c.arquivo}`);
    await expect(sheet.locator('.imp-it').first()).toBeVisible();
    await page.waitForTimeout(500);

    const achados: string[] = [];
    // rola a conferência de cima a baixo, conferindo cada pedaço
    const sc = sheet.locator('[data-scroll]');
    const alturas = await sc.evaluate((el) => [el.scrollHeight, el.clientHeight]);
    for (let y = 0, i = 0; y < alturas[0] && i < 12; y += alturas[1] * 0.8, i++) {
      await sc.evaluate((el, y) => { el.scrollTop = y; }, y); await page.waitForTimeout(150);
      await checar(page, `conferência (rolagem ${i})`, achados);
    }
    expect(await sc.evaluate((el) => el.scrollWidth - el.clientWidth), 'a janela não pode rolar pro lado').toBeLessThanOrEqual(1);

    // importar e conferir o aviso
    const bt = sheet.locator('.sl-foot button', { hasText: /Importar|Salvar/ });
    if (await bt.isEnabled()) {
      await bt.click();
      const t = page.locator('.toast').first();
      await expect(t).toBeVisible(); await page.waitForTimeout(450);
      const cx = (await t.boundingBox())!;
      if (cx.x < 0 || cx.x + cx.width > c.largura) achados.push(`aviso fora da tela: ${Math.round(cx.x)}–${Math.round(cx.x + cx.width)} de ${c.largura}`);
      const des = t.getByRole('button', { name: 'Desfazer' });
      if (await des.count()) {
        const tx = (await t.locator('span').first().boundingBox())!, b = (await des.boundingBox())!;
        if (tx.x + tx.width > b.x + 1) achados.push(`aviso: o texto passa por baixo do Desfazer`);
      }
      await checar(page, 'depois de importar', achados);
    }
    expect([...new Set(achados)]).toEqual([]);
    expect(erros).toEqual([]);
  });
}
