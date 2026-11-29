import { expect, test } from '@playwright/test';
import { vazio } from './dados';
import { abrir, dados, evidencia } from './util';

/**
 * v2.60 — renomear um fixo pelo Extrato muda o nome em todos os meses, inclusive num fixo com mudança
 * agendada (ex.: apartamento que passa pro cartão PicPay em dezembro). Antes só a versão aberta mudava.
 */
const base = () => ({ ...vazio(), cartoes: [{ id: 'pp', nome: 'PicPay', fechamento: 1, vencimento: 10 }], recorrentes: [
  { id: 'apA', serie: 'ap', tipo: 'saida', desc: 'Apartamento', cat: 'casa', valor: 150000, dia: 20, inicio: '2026-01', fim: '2026-11', meio: 'boleto' },
  { id: 'apB', serie: 'ap', tipo: 'saida', desc: 'Apartamento', cat: 'casa', valor: 150000, dia: 20, inicio: '2026-12', cartaoId: 'pp', meio: 'credito' },
] } as any);

test.describe('Renomear fixo pelo Extrato', () => {
  for (const [onde, avancar] of [['no mês atual', 0], ['no mês da mudança (dezembro)', 1]] as const) {
    test(`renomeado ${onde}: nome novo em outubro, novembro e janeiro`, { tag: '@safari' }, async ({ page }, info) => {
      const erros = await abrir(page, base());
      await page.locator('.tab', { hasText: 'Extrato' }).click(); await page.waitForTimeout(400);
      const prox = page.locator('main.on [aria-label="Próximo mês"]');
      const ant = page.locator('main.on [aria-label="Mês anterior"]');
      for (let i = 0; i < avancar; i++) { await prox.click(); await page.waitForTimeout(400); }
      // em dezembro o apartamento está dentro da fatura PicPay (vence 10/01) — no extrato de dezembro ele aparece em "No cartão"
      const linha = page.locator('main.on .item', { hasText: 'Apartamento' }).first();
      await linha.click(); await page.waitForTimeout(600);
      const nome = page.locator('.sheet .sl-mid input[type=text], .sheet .sl-mid input:not([type])').first();
      await expect(nome).toHaveValue('Apartamento');
      await nome.fill('Financiamento apê');
      await page.locator('.sheet .sl-foot button', { hasText: /Salvar/ }).click(); await page.waitForTimeout(800);
      expect((await dados(page)).recorrentes.map((r) => r.desc)).toEqual(['Financiamento apê', 'Financiamento apê']);
      // o nome antigo não aparece em mês nenhum
      for (let i = 0; i < avancar; i++) { await ant.click(); await page.waitForTimeout(300); }
      await ant.click(); await page.waitForTimeout(400); // outubro
      await expect(page.locator('main.on .item', { hasText: 'Financiamento apê' })).toHaveCount(1);
      await expect(page.locator('main.on .item', { hasText: /^Apartamento/ })).toHaveCount(0);
      await prox.click(); await page.waitForTimeout(400); // novembro
      await expect(page.locator('main.on .item', { hasText: 'Financiamento apê' })).toHaveCount(1);
      await prox.click(); await page.waitForTimeout(400); // dezembro
      await expect(page.locator('main.on .item', { hasText: 'Apartamento' })).toHaveCount(0);
      await expect(page.locator('main.on .item', { hasText: 'Financiamento apê' })).toHaveCount(1);
      await evidencia(page, info, `dezembro depois de renomear ${onde}`);
      expect(erros).toEqual([]);
    });
  }
});
