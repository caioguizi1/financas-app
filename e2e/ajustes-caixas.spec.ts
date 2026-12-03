import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, caixasColadas, evidencia } from './util';

/**
 * v2.68.1 · Ajustes: cada assunto numa seção com o mesmo título, linhas do mesmo assunto num grupo só,
 * nenhuma caixa encostada na outra, e o "Apagar tudo" por último, afastado e do tamanho de uma linha.
 */
for (const tema of ['light', 'dark'] as const) {
  test(`Ajustes organizados e sem caixas coladas · tema ${tema === 'light' ? 'claro' : 'escuro'}`, { tag: tema === 'light' ? '@safari' : [] }, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: tema });
    const erros = await abrir(page, realista());
    await aba(page, 'Ajustes');
    expect(await page.locator('main.on h2').allInnerTexts()).toEqual(['Você', 'Cartões', 'Aparência', 'Privacidade', 'Seus dados', 'Sobre']);
    // "Onde ficam", "Exportar" e "Restaurar" no mesmo grupo
    const grupo = page.locator('main.on .list', { hasText: 'Onde ficam seus dados' });
    await expect(grupo.locator('.item')).toHaveText([/Onde ficam seus dados/, /Exportar backup/, /Restaurar backup/, /Registro de lançamentos/]);
    // o interruptor é uma linha de lista, com ícone, como as outras
    await expect(page.locator('main.on .list .item.aj-sw .ico')).toBeVisible();
    const zerar = page.locator('main.on .aj-zerar');
    const sobre = page.locator('main.on .list', { hasText: 'Ver a tela de boas-vindas' });
    const [bz, bs, bl] = await Promise.all([zerar.boundingBox(), sobre.boundingBox(), page.locator('main.on .list .item').first().boundingBox()]);
    expect(bz!.y - (bs!.y + bs!.height)).toBeGreaterThanOrEqual(24); // afastado
    expect(Math.abs(bz!.height - bl!.height)).toBeLessThanOrEqual(16); // da altura de uma linha (só sem a 2ª linha de texto)
    expect(await caixasColadas(page)).toEqual([]);
    await zerar.scrollIntoViewIfNeeded();
    await evidencia(page, info, `ajustes-${tema}`);
    expect(erros).toEqual([]);
  });
}
