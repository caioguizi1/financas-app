import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { abrir, evidencia } from './util';

/**
 * v2.74.3 — "aperto o ＋, a tela sobe com um delay, não tá suave". A subida era uma mola em JS (motion): o trabalho de
 * montar a janela no toque comia os primeiros quadros e ela já aparecia no meio do caminho, subindo rápido demais.
 * Agora a subida é animação CSS (compositor): começa no 1º quadro em que a janela existe, sempre do pé da tela,
 * na curva das janelas do iOS. A descida continua no motion.
 */
type Gravacao = { ts: number[]; ys: number[]; anim: string[]; terminou: boolean; estado: string; quadros: string[] };
/**
 * Grava a posição da janela a cada quadro, do toque no ＋ até a animação de subida TERMINAR (+5 quadros).
 * v2.75.3: antes era uma janela fixa de 800 ms; no Safari do CI (máquina lenta e variável) a última amostra às vezes
 * não era a janela parada e a conta dos quadros intermediários dava 0. Agora o fim é o fim da animação, e a gravação
 * guarda o estado da janela no fim (quantas existem, transform, animações) para a falha dizer o que viu.
 */
const gravarAbertura = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise<Gravacao>((res) => {
  const ts: number[] = [], ys: number[] = [], quadros: string[] = []; const t0 = performance.now(); let anim: string[] = [];
  const alturaTela = window.innerHeight; let terminou = false, depois = 0, esperando = false;
  const estado = () => {
    const ps = [...document.querySelectorAll<HTMLElement>('.sheet-pos')];
    return JSON.stringify({ janelas: ps.length, sheets: document.querySelectorAll('.sheet').length,
      transform: ps.map((p) => [p.style.transform, getComputedStyle(p).transform]), anims: ps.map((p) => p.getAnimations().map((a) => `${(a as CSSAnimation).animationName ?? '?'}:${a.playState}`)) });
  };
  const loop = () => {
    const now = performance.now(), s = [...document.querySelectorAll<HTMLElement>('.sheet-pos')].pop();
    if (s) {
      ts.push(now - t0); ys.push(Math.min(Math.round(s.getBoundingClientRect().top), alturaTela));
      // diagnóstico por quadro: tempo · altura da janela · altura do .sheet · topo da camada · altura da tela · max-height do .sheet
      const sh = s.querySelector<HTMLElement>('.sheet'), ly = s.closest<HTMLElement>('.sheet-layer');
      quadros.push(`${Math.round(now - t0)}ms h${Math.round(s.getBoundingClientRect().height)} sh${sh ? Math.round(sh.getBoundingClientRect().height) : '-'} ly${ly ? Math.round(ly.getBoundingClientRect().top) : '-'} vh${window.innerHeight} mx${sh ? getComputedStyle(sh).maxHeight : '-'}`);
      const a = s.getAnimations().find((x) => (x as CSSAnimation).animationName === 'sheet-sobe');
      if (!anim.length) anim = s.getAnimations().map((x) => (x as CSSAnimation).animationName ?? x.constructor.name);
      if (a && !esperando) { esperando = true; a.finished.then(() => { terminou = true; }, () => { terminou = true; }); }
      if (!a && esperando) terminou = true;
    }
    if (terminou) depois++;
    if (depois > 5 || now - t0 > 3000) res({ ts, ys, anim, terminou, estado: estado(), quadros });
    else requestAnimationFrame(loop);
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
    expect(r.terminou, `a subida terminou em até 3 s · ${r.estado}`).toBe(true);
    const webkit = browserName !== 'chromium';
    // 1º quadro com a janela: ainda lá embaixo. Antes da v2.74.3, com o celular ocupado, aparecia no meio do caminho (307 px de 844).
    // No Chromium (CPU 4×) medimos o 1º quadro de verdade; o WebKit do CI amostra 1–2 quadros depois (702 de 844).
    expect(r.ys[0], `1º quadro em ${r.ys[0]}px de ${alto}`).toBeGreaterThan(alto * (webkit ? 0.6 : 0.85));
    // onde a janela fica parada (lido depois, com calma) — e a gravação termina nela
    await page.waitForTimeout(250);
    const parada = await page.locator('.sheet-pos').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const diag = `posições: ${JSON.stringify(r.ys)} · parada em ${parada} · ${r.estado} · quadros: ${r.quadros.join(' | ')}`;
    console.log(`DIAG ${browserName} ${diag}`);
    expect(parada, `a janela subiu e ficou em cima · ${diag}`).toBeLessThan(alto * 0.5);
    expect(Math.abs(r.ys[r.ys.length - 1] - parada), `a gravação termina na janela parada · ${diag}`).toBeLessThanOrEqual(2);
    // sobe sem voltar pra trás (nenhum quadro mais baixo que o anterior)
    const voltou = r.ys.findIndex((y, k) => k > 0 && y > r.ys[k - 1] + 2);
    expect(voltou, `subida contínua · ${diag}`).toBe(-1);
    // passa por posições intermediárias (não "pula"): Chromium amostra todos os quadros; o WebKit do CI, menos
    const meio = r.ys.filter((y) => y < alto * 0.85 && y > parada + 4);
    expect(meio.length, diag).toBeGreaterThanOrEqual(webkit ? 3 : 6);
    await evidencia(page, info, '1. janela aberta');

    // fechar: desce (motion) e some. v2.75.3: medido dentro da página, quadro a quadro, só enquanto a janela está no
    // documento. Antes o teste achava a janela e lia a posição em dois passos; com a máquina lenta ela já tinha sido
    // removida no meio, e a posição de um elemento fora da página é 0 (a falha "Received: 0" do Safari, reproduzida
    // aqui no Chromium com a CPU ocupada).
    const f = await page.evaluate(() => new Promise<{ ys: number[]; sumiu: boolean }>((res) => {
      const ys: number[] = []; const t0 = performance.now();
      const loop = () => {
        const p = [...document.querySelectorAll<HTMLElement>('.sheet-pos')].pop();
        if (p?.isConnected) ys.push(Math.round(p.getBoundingClientRect().top));
        if (!document.querySelector('.sheet-pos')) res({ ys, sumiu: true });
        else if (performance.now() - t0 > 3000) res({ ys, sumiu: false });
        else requestAnimationFrame(loop);
      };
      [...document.querySelectorAll<HTMLElement>('.sheet .sh-btn')].find((b) => b.textContent?.includes('Cancelar'))!.click();
      requestAnimationFrame(loop);
    }));
    expect(f.sumiu, `a janela sumiu em até 3 s · descida: ${JSON.stringify(f.ys)}`).toBe(true);
    // enquanto existiu, só desceu (nunca subiu de volta)
    expect(f.ys.findIndex((y, k) => k > 0 && y < f.ys[k - 1] - 2), `descida contínua: ${JSON.stringify(f.ys)}`).toBe(-1);
    // no Chromium, sem a CPU limitada, dá pra ver ao menos um quadro dela descendo
    if (!webkit && f.ys.length > 1) expect(Math.max(...f.ys), `descida: ${JSON.stringify(f.ys)}`).toBeGreaterThan(parada + 20);
    await expect(page.locator('.sheet')).toHaveCount(0);
    await expect(page.locator('.sheet-layer'), 'nenhuma camada invisível sobrando por cima do app').toHaveCount(0);
    await page.locator('.tab', { hasText: 'Extrato' }).click(); // o app responde ao toque depois de fechar
    await expect(page.locator('.tab.on')).toContainText('Extrato');
    await page.locator('.tab', { hasText: 'Início' }).click(); await page.waitForTimeout(400);
    // abre de novo: sobe de novo do pé
    const r2 = await gravarAbertura(page);
    expect(r2.terminou, r2.estado).toBe(true);
    expect(r2.ys[0]).toBeGreaterThan(alto * (browserName === 'chromium' ? 0.85 : 0.6));
    expect(erros).toEqual([]);
  });
});
