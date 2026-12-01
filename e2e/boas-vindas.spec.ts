import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, contrasteBaixo, evidencia, problemasNaTela } from './util';

/**
 * v2.68 · Tela de boas-vindas (antes do cadastro): folha desenhada fluindo na correnteza, frases do Fluxo.
 * Só pra quem ainda não começou; quem já usa vê pela prévia em Ajustes. "Onde ficam seus dados" em Ajustes.
 */
test.describe('Boas-vindas', () => {
  test('quem abre pela 1ª vez vê as frases e a folha; "Começar" segue pro cadastro', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, null);
    const bv = page.locator('.bv');
    await expect(bv.locator('.bv-t')).toHaveText('Bem-vindo ao Fluxo,onde o seu dinheiro flui.');
    await expect(bv.locator('.bv-p')).toHaveText('Nosso objetivo é ajudar você a organizar suas finanças de um jeito simples, objetivo e adaptável à sua necessidade.');
    await expect(bv.locator('.bv-pilares li')).toHaveText(['Simples', 'Objetivo', 'Adaptável']);
    await expect(bv.locator('.bv-folha-svg')).toBeVisible();
    await expect(bv.locator('.bv-risco')).toHaveCount(3);
    await page.waitForTimeout(1600);
    await evidencia(page, info, 'boas-vindas');
    await page.getByRole('button', { name: 'Começar' }).click(); await page.waitForTimeout(500);
    await expect(page.getByText('Como posso te chamar?')).toBeVisible();
    expect(erros).toEqual([]);
  });

  test('a folha se mexe de verdade (a posição muda com o tempo) e só em transform/opacity (GPU)', async ({ page }) => {
    await abrir(page, null);
    await page.waitForTimeout(1500);
    const pos = () => page.locator('.bv-folha').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; });
    const a = await pos(); await page.waitForTimeout(1200); const b = await pos();
    expect(a).not.toEqual(b);
    // todas as animações em laço só mexem em transform/opacity — nada que obrigue a redesenhar a tela a cada quadro
    const props = await page.evaluate(() => document.getAnimations()
      .filter((x) => x.effect && (x.effect as KeyframeEffect).getTiming().iterations === Infinity)
      .flatMap((x) => (x.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)))));
    expect(props.length).toBeGreaterThan(5);
    expect([...new Set(props)].sort()).toEqual(['opacity', 'transform'].filter((p) => props.includes(p)));
  });

  test('com "Reduzir movimento" ligado, fica parada e completa (nada pela metade)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await abrir(page, null);
    const rodando = await page.evaluate(() => document.getAnimations().filter((x) => (x.effect as KeyframeEffect)?.target instanceof Element && ((x.effect as KeyframeEffect).target as Element).closest('.bv')).length);
    expect(rodando).toBe(0);
    await expect(page.locator('.bv-folha-svg .bv-veias')).toHaveCSS('opacity', '1');
    await expect(page.locator('.bv-folha-svg .bv-contorno')).toHaveCSS('stroke-dashoffset', '0px');
  });

  for (const tema of ['light', 'dark'] as const) {
    test(`legível no tema ${tema === 'light' ? 'claro' : 'escuro'} (e no celular pequeno)`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: tema });
      for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(vp);
        await abrir(page, null);
        await page.waitForTimeout(1500);
        expect(await contrasteBaixo(page), `contraste ${vp.width}`).toEqual([]);
        expect(await problemasNaTela(page), `layout ${vp.width}`).toEqual([]);
        await expect(page.getByRole('button', { name: 'Começar' })).toBeInViewport();
        await evidencia(page, info, `boas-vindas-${tema}-${vp.width}`);
      }
    });
  }

  test('quem já usa o app não vê; em Ajustes dá pra rever a tela e fechar', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await expect(page.locator('.bv')).toHaveCount(0);
    await aba(page, 'Ajustes');
    await page.getByText('Ver a tela de boas-vindas').click(); await page.waitForTimeout(500);
    const prev = page.getByRole('dialog', { name: 'Tela de boas-vindas' });
    await expect(prev.locator('.bv-t')).toContainText('onde o seu dinheiro flui');
    await expect(prev).toContainText('Prévia');
    await evidencia(page, info, 'previa-ajustes');
    await prev.getByRole('button', { name: 'Fechar a prévia' }).click(); await page.waitForTimeout(300);
    await expect(prev).toHaveCount(0);
    await page.getByText('Ver a tela de boas-vindas').click(); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await expect(page.locator('.bv-previa')).toHaveCount(0);
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('fluxo'))!) ?? '{}'))).onboarded ?? true).toBe(true);
    expect(erros).toEqual([]);
  });

  test('Ajustes → "Onde ficam seus dados": explica pelo aparelho, sem prometer nuvem automática', async ({ page }, info) => {
    const erros = await abrir(page, realista());
    await aba(page, 'Ajustes');
    await page.getByText('Onde ficam seus dados').click(); await page.waitForTimeout(500);
    const s = page.locator('.sheet');
    await expect(s).toContainText('Não existe servidor nem conta do Fluxo');
    await expect(s).toContainText('Exportar backup');
    await expect(s.getByRole('button', { name: 'Exportar backup agora' })).toBeVisible();
    await evidencia(page, info, 'onde-ficam');
    expect(erros).toEqual([]);
  });
});
