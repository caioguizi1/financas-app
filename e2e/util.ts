import { expect, type Page, type TestInfo } from '@playwright/test';
import type { Data } from '../src/lib/types';
import { HOJE } from './dados';

const CHAVE = 'fluxo.v1';

/** Abre o app com estes dados (só na 1ª carga: recarregar a página mantém o que o teste fez). */
export async function abrir(page: Page, D: Data | null) {
  await page.clock.setFixedTime(new Date(`${HOJE}T12:00:00-03:00`));
  await page.addInitScript(([k, json]) => {
    if (sessionStorage.getItem('e2e-semeado')) return;
    sessionStorage.setItem('e2e-semeado', '1');
    localStorage.clear();
    if (json) localStorage.setItem(k, json);
  }, [CHAVE, D ? JSON.stringify(D) : ''] as const);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await page.goto('./');
  await page.waitForTimeout(600);
  return erros;
}

export const dados = (page: Page): Promise<Data> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), CHAVE);

/** Print anexado ao relatório (evidência da etapa). */
export async function evidencia(page: Page, info: TestInfo, nome: string) {
  await page.waitForTimeout(250);
  await info.attach(nome, { body: await page.screenshot(), contentType: 'image/png' });
}

export async function aba(page: Page, nome: string) {
  await page.locator('.tab', { hasText: nome }).first().click();
  await page.waitForTimeout(500);
}

/** Abre o ＋ e digita o valor pelo teclado do app (que só aparece ao tocar no valor). */
/**
 * Abre o teclado do valor. Com a máquina carregada, o toque às vezes chega com a janela ainda subindo (o toque cai
 * fora do valor e o teclado não abre — o teste ficava 1 min esperando a tecla). Confere e, se não abriu, toca de novo.
 */
export async function abrirTeclado(page: Page, modo: 'click' | 'tap' = 'click') {
  const v = page.locator('.sheet .amount.tap').first();
  const tecla = page.locator('.sheet .tec .key').first();
  // v2.73: até 3 toques, esperando a tecla aparecer de verdade (sob carga o 1º toque pode cair no meio da subida)
  for (let n = 0; n < 3; n++) {
    await (modo === 'tap' ? v.tap() : v.click());
    if (await tecla.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)) break;
  }
  await tecla.waitFor();
  await page.waitForTimeout(150); // o teclado termina de subir (tecla estável)
}

export async function novoLancamento(page: Page, centavos: string, desc?: string) {
  await page.locator('.fab').click();
  await expect(page.locator('.sheet')).toBeVisible();
  await page.waitForTimeout(400);
  await abrirTeclado(page);
  for (const k of centavos) await page.locator(`.sheet .key[aria-label="${k}"]`).click();
  await page.locator('.sheet .tec-ok').click();
  if (desc) await page.locator('.sheet .smart-desc input').fill(desc);
  await page.waitForTimeout(250);
}

export async function fecharSheet(page: Page) {
  for (let i = 0; i < 4 && (await page.locator('.sheet').count()); i++) {
    // janela com coisa digitada pergunta "Sair sem salvar?" — nos testes, sai
    const sair = page.locator('.sair').getByRole('button', { name: 'Sair sem salvar' });
    if (await sair.count()) await sair.click();
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
  }
}

/** Texto “quebrado” na tela, vazamento horizontal e texto cortado sem reticências. */
export const problemasNaTela = (page: Page) => page.evaluate(async () => {
  // v2.73.2: espera a janela/tela parar de se mexer (subindo, crescendo) — no meio da animação, um pedaço encosta no outro
  await new Promise<void>((ok) => {
    let ultimo = '', iguais = 0, n = 0;
    const passo = () => {
      const r = [...document.querySelectorAll('.sheet, main.on')].map((e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.top)}|${Math.round(b.height)}`; }).join(',');
      iguais = r === ultimo ? iguais + 1 : 0; ultimo = r;
      if (iguais >= 3 || ++n > 90) ok(); else requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
  const out: string[] = [];
  const W = innerWidth;
  const txt = document.body.innerText;
  for (const bad of ['NaN', 'undefined', 'Invalid Date', '[object', 'Infinity']) if (txt.includes(bad)) {
    const i = txt.indexOf(bad); out.push(`texto "${bad}": …${txt.slice(Math.max(0, i - 40), i + 30).replace(/\n/g, ' ')}…`);
  }
  for (const el of document.querySelectorAll<HTMLElement>('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (r.right > W + 2) {
      let a = el.parentElement, clip = false;
      while (a && a !== document.body) { if (getComputedStyle(a).overflowX !== 'visible') { clip = true; break; } a = a.parentElement; }
      if (!clip) out.push(`vaza à direita: ${typeof el.className === 'string' ? el.className : el.tagName} "${(el.innerText || '').slice(0, 30)}"`);
    }
    if (!el.children.length && el.textContent?.trim() && el.scrollWidth > el.clientWidth + 1 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis')
      out.push(`texto cortado: "${el.textContent.trim().slice(0, 40)}"`);
  }
  // v2.73.2 · texto por cima de texto: dois irmãos (fluxo normal, sem animação rodando) cujas LINHAS DE TEXTO se cruzam
  // — pegou o aviso "45 lançamentos importados · 2 compras…" correndo por baixo do "Desfazer". Compara as caixas do
  // texto em si (não as dos elementos: margem negativa encostando caixa vazia não é problema).
  // só o pedaço VISÍVEL de cada linha: corta pelo que os ancestores escondem (overflow — ex.: o "…" do título)
  const linhas = (el: HTMLElement) => {
    const rs: { left: number; right: number; top: number; bottom: number }[] = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent?.trim()) continue;
      // conteúdo de <details> fechado, invisível ou transparente não conta (ainda tem caixa, mas ninguém vê)
      const pe = n.parentElement;
      if (!pe || !pe.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true }) || (pe.closest('details:not([open])') && !pe.closest('summary'))) continue;
      let cx = { left: -1e9, right: 1e9, top: -1e9, bottom: 1e9 };
      for (let a = n.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX === 'visible' && getComputedStyle(a).overflowY === 'visible') continue;
        const b = a.getBoundingClientRect();
        cx = { left: Math.max(cx.left, b.left), right: Math.min(cx.right, b.right), top: Math.max(cx.top, b.top), bottom: Math.min(cx.bottom, b.bottom) };
      }
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) {
        const v = { left: Math.max(r.left, cx.left), right: Math.min(r.right, cx.right), top: Math.max(r.top, cx.top), bottom: Math.min(r.bottom, cx.bottom) };
        if (v.right - v.left > 1 && v.bottom - v.top > 1) rs.push(v);
      }
    }
    return rs;
  };
  const anima = (el: Element) => el.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
  for (const pai of document.querySelectorAll<HTMLElement>('body *')) {
    const filhos = [...pai.children].filter((c): c is HTMLElement => {
      if (!(c instanceof HTMLElement) || !c.innerText?.trim()) return false;
      const cs = getComputedStyle(c);
      if (cs.position === 'absolute' || cs.position === 'fixed' || cs.position === 'sticky' || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.99) return false;
      if (/auto|scroll/.test(cs.overflowY)) return false; // área que rola por baixo do rodapé fixo da janela: é de propósito
      const r = c.getBoundingClientRect(); return r.width > 2 && r.height > 2;
    });
    if (filhos.length < 2 || filhos.length > 30 || anima(pai)) continue;
    const ls = filhos.map(linhas);
    for (let a = 0; a < filhos.length; a++) for (let b = a + 1; b < filhos.length; b++) {
      const cruza = ls[a].some((r1) => ls[b].some((r2) => Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left) > 2 && Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top) > 2));
      if (cruza) out.push(`texto sobreposto: "${filhos[a].innerText.trim().slice(0, 25)}" × "${filhos[b].innerText.trim().slice(0, 25)}" (em .${String(pai.className).split(" ").slice(0, 2).join(".")})`);
    }
  }
  // botão principal (roxo): texto branco em qualquer tema (no claro herdava a cor escura do tema — v2.40)
  for (const b of document.querySelectorAll<HTMLElement>('[data-primary]')) {
    if (b.checkVisibility() && getComputedStyle(b).color !== 'rgb(255, 255, 255)') out.push(`botão principal sem texto branco: "${b.innerText.trim().slice(0, 30)}" (${getComputedStyle(b).color})`);
  }
  return [...new Set(out)].slice(0, 12);
});

/** Ícone sozinho numa caixa (quadradinho, botão redondo…) tem que estar no centro dela (tolerância 1 px). */
export const iconesForaDoCentro = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const icones = document.querySelectorAll<Element>('svg, .emo, .smart-ico > span, .ico > span, .in-ico > span');
  for (const ic of icones) {
    const pai = ic.parentElement;
    if (!pai || ic.closest('.chart') || pai.closest('svg')) continue;
    // sozinho: a caixa não tem outro elemento nem texto além do ícone
    const outros = [...pai.childNodes].filter((n) => n !== ic && (n.nodeType === 1 ? (n as HTMLElement).getBoundingClientRect().width > 0 : (n.textContent ?? '').trim()));
    if (outros.length) continue;
    const r = ic.getBoundingClientRect(), b = pai.getBoundingClientRect();
    if (!r.width || !b.width || b.width > 90 || b.height > 90 || r.width >= b.width - 1) continue; // só caixas pequenas com folga
    const cs = getComputedStyle(pai);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const bl = parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), br = parseFloat(cs.borderRightWidth) + parseFloat(cs.paddingRight);
    const bt = parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), bb = parseFloat(cs.borderBottomWidth) + parseFloat(cs.paddingBottom);
    const dx = (r.left + r.width / 2) - (b.left + bl + (b.width - bl - br) / 2);
    const dy = (r.top + r.height / 2) - (b.top + bt + (b.height - bt - bb) / 2);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1.5) {
      const nome = (e: Element) => e.tagName.toLowerCase() + (typeof (e as HTMLElement).className === 'string' && (e as HTMLElement).className ? '.' + (e as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join('.') : '');
      out.push(`${nome(pai)} > ${ic.tagName.toLowerCase()} (${ic.getAttribute('class')?.split(' ').slice(0, 2).join('.') ?? ''}): ${dx.toFixed(1)} px ${dx < 0 ? '←' : '→'}, ${dy.toFixed(1)} px ${dy < 0 ? '↑' : '↓'}`);
    }
  }
  return [...new Set(out)];
});

/**
 * Contraste de texto (WCAG AA): 4,5:1 no texto normal, 3:1 no grande (≥ 24 px, ou ≥ 18,66 px em negrito).
 * Fundo efetivo: compõe as cores de fundo dos ancestrais (degradê = média das cores dele sobre a cor de fundo).
 */
export const contrasteBaixo = (page: Page) => page.evaluate(() => {
  type C = [number, number, number, number];
  const parse = (s: string): C[] => [...s.matchAll(/rgba?\(([^)]+)\)/g)].map((m) => { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; });
  const over = (top: C, base: C): C => { const a = top[3]; return [top[0] * a + base[0] * (1 - a), top[1] * a + base[1] * (1 - a), top[2] * a + base[2] * (1 - a), 1]; };
  const lum = (c: C) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const fundo = (el: Element): C => {
    const camadas: C[] = [];
    for (let a: Element | null = el; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const img = cs.backgroundImage;
      if (img && img !== 'none' && img.includes('gradient')) {
        const cores = parse(img);
        if (cores.length) { const m = cores.reduce((x, c) => [x[0] + c[0] / cores.length, x[1] + c[1] / cores.length, x[2] + c[2] / cores.length, x[3] + c[3] / cores.length], [0, 0, 0, 0] as C); camadas.push(m); }
      }
      const bc = parse(cs.backgroundColor)[0];
      if (bc && bc[3] > 0) { camadas.push(bc); if (bc[3] >= 1 && !(img && img.includes('gradient'))) break; }
    }
    let base: C = parse(getComputedStyle(document.body).backgroundColor)[0] ?? [255, 255, 255, 1];
    if (base[3] < 1) base = over(base, [255, 255, 255, 1]);
    for (const c of camadas.reverse()) base = over(c, base);
    return base;
  };
  const out: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('body *')) {
    const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim();
    if (!txt || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight * 3) continue;
    if (el.closest('[disabled], [aria-disabled="true"], .chart, svg')) continue; // desabilitado não entra na regra
    // o fundo real está noutra camada (pílula do seletor, ações do deslize) ou é a arte do cartão (texto com sombra)
    if (el.closest('.seg-label, .sa, .cface')) continue;
    const cs = getComputedStyle(el);
    let op = 1; for (let a: Element | null = el; a; a = a.parentElement) op *= Number(getComputedStyle(a).opacity);
    if (op < 0.99) continue; // em animação
    const fg0 = parse(cs.color)[0]; if (!fg0) continue;
    // v2.68: texto em degradê (background-clip: text, cor transparente) → vale a PIOR cor do degradê sobre o fundo de trás
    const clip = cs.backgroundClip === 'text' || (cs as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip === 'text';
    const stops = clip && fg0[3] === 0 ? parse(cs.backgroundImage) : [];
    const bg = stops.length ? fundo(el.parentElement ?? el) : fundo(el);
    const contra = (c: C) => { const f = over(c, bg); const L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
    const ratio = stops.length ? Math.min(...stops.map(contra)) : contra(fg0);
    const px = parseFloat(cs.fontSize), grande = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
    if (ratio < (grande ? 3 : 4.5)) out.push(`${ratio.toFixed(2)}:1 · ${px}px · "${txt.slice(0, 28)}" · ${typeof el.className === 'string' ? el.className.split(' ')[0] : el.tagName} · cor ${cs.color}`);
  }
  return [...new Set(out)];
});

/**
 * v2.68.1 · Caixas coladas: dois blocos com fundo/borda arredondados um embaixo do outro com menos de 6 px de folga
 * (ou sobrepostos) — ex.: o "Apagar tudo" encostado na lista de baixo. Não conta itens de uma mesma lista
 * (as linhas de um grupo são de propósito coladas) nem um bloco dentro do outro.
 */
export const caixasColadas = (page: Page, escopo = 'main.on, .sheet') => page.evaluate((escopo) => {
  const raizes = [...document.querySelectorAll<HTMLElement>(escopo)];
  const caixa = (e: HTMLElement) => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const cs = getComputedStyle(e);
    if (cs.position === 'fixed' || cs.position === 'absolute' || cs.display === 'inline' || cs.display === 'contents') return false;
    const raio = parseFloat(cs.borderTopLeftRadius) || 0;
    const fundo = !/rgba?\([^)]*,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== 'none';
    const borda = parseFloat(cs.borderTopWidth) > 0 && !/rgba?\([^)]*,\s*0\)/.test(cs.borderTopColor);
    const r = e.getBoundingClientRect();
    return raio >= 10 && (fundo || borda) && r.width > 160 && r.height > 28;
  };
  // caixas em áreas de rolagem diferentes (ex.: o conteúdo passando por baixo do botão fixo da janela) não contam
  const rolagem = (e: HTMLElement) => { for (let x = e.parentElement; x; x = x.parentElement) { const o = getComputedStyle(x).overflowY; if (o === 'auto' || o === 'scroll') return x; } return null; };
  const out: string[] = [];
  for (const raiz of raizes) {
    const cx = [...raiz.querySelectorAll<HTMLElement>('*')].filter(caixa);
    for (const a of cx) for (const b of cx) {
      if (a === b || a.contains(b) || b.contains(a)) continue;
      if (a.parentElement && a.parentElement === b.parentElement && a.parentElement.matches('.list, .list *')) continue;
      if (a.closest('.list') && a.closest('.list') === b.closest('.list')) continue;
      if (rolagem(a) !== rolagem(b)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const sobrepX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      if (sobrepX < Math.min(ra.width, rb.width) * 0.5) continue;
      const folga = rb.top - ra.bottom;
      if (folga >= -1 && folga < 6) {
        const nome = (e: HTMLElement) => `${(typeof e.className === 'string' ? e.className.split(' ')[0] : e.tagName) || e.tagName}"${(e.innerText || '').trim().slice(0, 22).replace(/\n/g, ' ')}"`;
        out.push(`${nome(a)} ↕ ${nome(b)} (${folga.toFixed(0)}px)`);
      }
    }
  }
  return [...new Set(out)];
}, escopo);
