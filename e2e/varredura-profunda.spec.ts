import { expect, test, type Page } from '@playwright/test';
import { realista } from './dados';
import { abrir, caixasColadas, contrasteBaixo, iconesForaDoCentro, problemasNaTela } from './util';

/**
 * v2.66 · Varredura profunda: abre as telas de DENTRO das telas (até 2 níveis: Carteira → Faturas → fatura,
 * Ajustes → cada item → o que abre dele, compra parcelada → antecipar…) nos temas claro e escuro, e confere em cada
 * uma: texto quebrado/NaN, vazamento, ícone fora do centro, contraste e erro no console. Dados fictícios.
 * Não toca em nada que apague, zere, importe, exporte ou saia.
 */
const PROIBIDO = /boas-vindas|apagar|excluir|zerar|limpar|sair|importar|exportar|restaurar|backup|desfazer|cancelar mudan|confirmar|salvar|apagar tudo|começar do zero|tema|ícones|emoji|claro|escuro|sistema|abrir sempre/i;

const dadosRicos = () => {
  const D = realista();
  D.lancamentos.push({ id: 'shp', tipo: 'saida', valor: 360000, cat: 'compras', data: '2026-01-21', desc: 'Loja Fictícia', cartaoId: 'laranja', meio: 'credito', parcelas: 12, fatura: '2026-02-07', importado: true, criado: 9 });
  return D;
};

async function marcar(page: Page, escopo: string) {
  return page.evaluate(([escopo, proib]) => {
    document.querySelectorAll('[data-vp]').forEach((e) => e.removeAttribute('data-vp'));
    const raiz = escopo === 'sheet' ? [...document.querySelectorAll('.sheet')].at(-1) : document.querySelector('main.on');
    if (!raiz) return [];
    const re = new RegExp(proib, 'i');
    const vistos = new Set<string>();
    const s = [...raiz.querySelectorAll<HTMLElement>('.item, .row-item, .row, button, [role=button], .wparc, .fat-card, .wmini-b')].filter((e) => {
      if (e.closest('.sheet-head, .keypad, .tec, .sa, .sair, .seg, .chips, .stepper, .cp-chips, .rep-chips')) return false;
      if (e.matches('[disabled], input, [role=switch], .switch, .chip') || e.querySelector('input[type=checkbox], [role=switch]')) return false;
      if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
      const txt = (e.innerText || e.getAttribute('aria-label') || '').trim();
      if (re.test(txt)) return false;
      const k = txt.slice(0, 24); if (vistos.has(k)) return false; vistos.add(k);
      return true;
    }).slice(0, escopo === 'sheet' ? 6 : 10);
    s.forEach((e, i) => e.setAttribute('data-vp', String(i)));
    return s.map((e) => (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 28).replace(/\n/g, ' '));
  }, [escopo, PROIBIDO.source] as const);
}

for (const tema of ['light', 'dark'] as const) for (const aba of ['Início', 'Extrato', 'Fixos', 'Ajustes']) {
  test(`varredura profunda · ${aba} · tema ${tema === 'light' ? 'claro' : 'escuro'}`, { tag: [] } /* v2.66.2: fora do Safari no CI (12 min só nela); o Safari já tem a varredura de cadastro-e-telas */, async ({ page }, info) => {
    test.setTimeout(720_000); // abre e reabre cada caminho; numa máquina carregada passa de 8 min
    await page.emulateMedia({ colorScheme: tema });
    const erros = await abrir(page, dadosRicos());
    const achados: Record<string, string[]> = {};
    const checar = async (onde: string) => {
      const r = [...(await problemasNaTela(page)), ...(await caixasColadas(page)).map((x) => `caixas coladas: ${x}`), ...(await iconesForaDoCentro(page)).map((x) => `ícone fora do centro: ${x}`), ...(await contrasteBaixo(page)).map((x) => `contraste baixo: ${x}`)];
      if (r.length) { achados[onde] = r; info.annotations.push({ type: 'achado', description: `${onde}: ${r.join(' | ')}` }); }
    };
    const nSheets = () => page.locator('.sheet').count();
    const fecharTopo = async (alvo: number) => {
      for (let i = 0; i < 4 && (await nSheets()) > alvo; i++) {
        const sair = page.locator('.sair').getByRole('button', { name: 'Sair sem salvar' });
        // com tempo curto: o "Sair sem salvar" pode estar saindo da tela; aí tenta de novo pelo Esc
        if (await sair.count()) await sair.click({ timeout: 2000 }).catch(() => page.keyboard.press('Escape')); else await page.keyboard.press('Escape');
        await page.waitForTimeout(450);
      }
    };
    let telas = 0;
    const caminhos: string[] = [];
    // só existe uma janela por vez (abrir outra troca a de cima): a tela nova é reconhecida pelo título
    const titulo = () => page.locator('.sheet .sheet-head').last().innerText().catch(() => '');
    const clicar = async (i: number) => {
      const el = page.locator(`[data-vp="${i}"]`);
      if (!(await el.count())) return false;
      try { await el.scrollIntoViewIfNeeded({ timeout: 1500 }); await el.click({ timeout: 1500 }); } catch { return false; }
      await page.waitForTimeout(550);
      return true;
    };
    {
      const irAba = async () => { await fecharTopo(0); await page.locator('.tab', { hasText: aba }).first().click(); await page.waitForTimeout(500); };
      await irAba();
      await checar(aba);
      const nivel1 = await marcar(page, 'main');
      for (let i = 0; i < nivel1.length; i++) {
        await irAba(); await marcar(page, 'main');
        if (!(await clicar(i)) || !(await nSheets())) continue;
        const t1 = await titulo();
        const nome1 = `${aba} → ${nivel1[i]}`;
        telas++; caminhos.push(nome1); await checar(nome1);
        const nivel2 = await marcar(page, 'sheet');
        for (let j = 0; j < nivel2.length; j++) {
          if (j > 0) { await irAba(); await marcar(page, 'main'); if (!(await clicar(i)) || !(await nSheets())) break; await marcar(page, 'sheet'); }
          if (!(await clicar(j))) continue;
          if (!(await nSheets())) continue;
          const t2 = await titulo();
          const nome2 = `${nome1} → ${nivel2[j]}`;
          if (t2 !== t1) { telas++; caminhos.push(nome2); }
          await checar(nome2); // mesmo título: algo abriu/expandiu dentro da mesma janela — confere também
        }
      }
      await fecharTopo(0);
    }
    info.annotations.push({ type: 'cobertura', description: `${telas} telas abertas: ${caminhos.join(' · ')}` });
    expect(telas).toBeGreaterThan(aba === 'Início' ? 3 : 6);
    expect(achados).toEqual({});
    expect(erros).toEqual([]);
  });
}
