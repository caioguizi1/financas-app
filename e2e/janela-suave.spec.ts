import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, evidencia } from './util';

/**
 * v2.74.3 — "aperto o ＋, a tela sobe com um delay, não tá suave". A subida era uma mola em JS (motion): o trabalho de
 * montar a janela no toque comia os primeiros quadros e ela já aparecia no meio do caminho, subindo rápido demais.
 * Agora a subida é animação CSS (compositor): começa no 1º quadro em que a janela existe, sempre do pé da tela,
 * na curva das janelas do iOS. A descida continua no motion.
 */
const gravarAbertura = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise<{ ts: number[]; ys: number[]; anim: string[] }>((res) => {
  const ts: number[] = [], ys: number[] = []; const t0 = performance.now(); let anim: string[] = [];
  const alturaTela = window.innerHeight;
  const loop = () => {
    const now = performance.now(), s = document.querySelector<HTMLElement>('.sheet-pos');
    if (s) { ts.push(now - t0); ys.push(Math.round(s.getBoundingClientRect().top)); if (!anim.length) anim = s.getAnimations().map((a) => (a as CSSAnimation).animationName ?? a.constructor.name); }
    if (now - t0 < 800) requestAnimationFrame(loop); else res({ ts, ys: ys.map((y) => Math.min(y, alturaTela)), anim });
  };
  requestAnimationFrame(loop);
  document.querySelector<HTMLElement>('.fab')!.click();
}));

test.describe('Janela do ＋ sobe suave', () => {
  test('sobe do pé da tela, passando por vários quadros, mesmo com o celular ocupado; e desce ao fechar', { tag: '@safari' }, async ({ page, browserName }, info) => {
    const erros = await abrir(page, realista());
    await page.waitForTimeout(1500);
    const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const r = await gravarAbertura(page);
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 }); // o resto do teste em velocidade normal (máquina carregada no CI)
    const alto = await page.evaluate(() => window.innerHeight);
    expect(r.anim, 'a subida é a animação CSS (compositor)').toContain('sheet-sobe');
    // 1º quadro com a janela: ainda lá embaixo. Antes, com o celular ocupado, aparecia no meio do caminho (307 px de 844).
    // No Chromium (CPU 4×) medimos o 1º quadro de verdade; o WebKit do CI amostra 1–2 quadros depois (v2.75.0: 702 de 844),
    // então lá o limite é mais folgado — continua bem longe do "meio do caminho".
    expect(r.ys[0], `1º quadro em ${r.ys[0]}px de ${alto}`).toBeGreaterThan(alto * (browserName === 'chromium' ? 0.85 : 0.6));
    // sobe passando por posições intermediárias (não "pula"): pelo menos 6 quadros entre o pé e o lugar final
    const final = r.ys[r.ys.length - 1];
    const meio = r.ys.filter((y) => y < alto * 0.85 && y > final + 4);
    expect(meio.length, `posições: ${JSON.stringify(r.ys.slice(0, 20))}`).toBeGreaterThanOrEqual(6);
    // termina parada no lugar
    expect(r.ys.slice(-5).every((y) => y === final)).toBe(true);
    await evidencia(page, info, '1. janela aberta');

    // fechar: desce (motion) e some
    await page.locator('.sheet .sh-btn', { hasText: 'Cancelar' }).click();
    // no Chromium dá pra ver a janela descendo; no Safari (CI) a medida no meio da saída às vezes vem zerada
    // (v2.75.0: falhou ali com 0), então lá conferimos o que importa: a janela e o fundo somem de verdade
    if (browserName === 'chromium') await expect.poll(() => page.locator('.sheet-pos').evaluate((e) => e.getBoundingClientRect().top).catch(() => alto), { timeout: 2000, intervals: [30] }).toBeGreaterThan(final + 20);
    await expect(page.locator('.sheet')).toHaveCount(0);
    await expect(page.locator('.sheet-layer'), 'nenhuma camada invisível sobrando por cima do app').toHaveCount(0);
    await page.locator('.tab', { hasText: 'Extrato' }).click(); // o app responde ao toque depois de fechar
    await expect(page.locator('.tab.on')).toContainText('Extrato');
    await page.locator('.tab', { hasText: 'Início' }).click(); await page.waitForTimeout(400);
    // abre de novo: sobe de novo do pé
    const r2 = await gravarAbertura(page);
    expect(r2.ys[0]).toBeGreaterThan(alto * (browserName === 'chromium' ? 0.85 : 0.6));
    expect(erros).toEqual([]);
  });
});
