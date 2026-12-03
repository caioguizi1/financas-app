import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, contrasteBaixo, evidencia } from './util';

/**
 * v2.69.2 · O card do saldo + gráfico segue o tema (antes ficava escuro também no claro) e o conteúdo some suave
 * antes da barra de baixo (antes as bordas dos cartões ficavam rentes a ela). Dados fictícios.
 */
const lum = (rgb: string) => { const [r, g, b] = rgb.match(/[\d.]+/g)!.map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

for (const tema of ['light', 'dark'] as const) {
  test(`card do gráfico no tema ${tema === 'light' ? 'claro' : 'escuro'}: fundo, texto e linha do gráfico do tema; legível`, { tag: tema === 'light' ? '@safari' : [] }, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: tema });
    const erros = await abrir(page, realista());
    await page.waitForTimeout(1300);
    const hero = page.locator('main.on .hero');
    const cores = await hero.evaluate((h) => {
      const cs = getComputedStyle(h);
      const fundo = cs.backgroundImage.match(/rgba?\([^)]+\)\s*$/)?.[0] ?? cs.backgroundColor;
      return { fundo: getComputedStyle(h).backgroundColor === 'rgba(0, 0, 0, 0)' ? fundo : getComputedStyle(h).backgroundColor,
        texto: getComputedStyle(h.querySelector('.big')!).color, linha: getComputedStyle(h.querySelector('.ch-linha')!).stroke, img: cs.backgroundImage };
    });
    const corFundo = cores.img.match(/(rgb\([^)]+\)|#[0-9a-f]{3,6})\s*$/i)?.[0] ?? cores.fundo;
    const base = corFundo.startsWith('#') ? `rgb(${parseInt(corFundo.slice(1, 3), 16)}, ${parseInt(corFundo.slice(3, 5), 16)}, ${parseInt(corFundo.slice(5, 7), 16)})` : corFundo;
    if (tema === 'light') { expect(lum(base), `fundo ${base}`).toBeGreaterThan(0.8); expect(lum(cores.texto)).toBeLessThan(0.1); expect(lum(cores.linha)).toBeLessThan(0.2); }
    else { expect(lum(base), `fundo ${base}`).toBeLessThan(0.05); expect(lum(cores.texto)).toBeGreaterThan(0.8); expect(lum(cores.linha)).toBeGreaterThan(0.4); }
    expect(await contrasteBaixo(page)).toEqual([]);
    await hero.screenshot({ path: info.outputPath('card.png') });
    await evidencia(page, info, `grafico-${tema}`);
    expect(erros).toEqual([]);
  });
}

test('o conteúdo some suave antes da barra de baixo (nada aparece rente a ela)', async ({ page }) => {
  await abrir(page, realista());
  const antes = await page.locator('.tabbar').evaluate((b) => { const s = getComputedStyle(b, '::before'); return { bg: s.backgroundImage, h: parseFloat(s.height), alto: b.getBoundingClientRect().height }; });
  expect(antes.bg).toContain('linear-gradient');
  expect(antes.h).toBeGreaterThan(antes.alto); // cobre a barra e mais um pouco acima dela
});
