import { expect, test } from '@playwright/test';
import { realista } from './dados';
import { aba, abrir, dados, evidencia } from './util';

/**
 * v2.64 — importar a fatura confere as parcelas que o app esperava: as que vieram (✓), as que não vieram
 * (antecipei/quitei · foi cancelada · vem depois) e os créditos. O gasto típico sugere só o à vista e vem
 * desmarcado. Em Ajustes, "Faturas importadas" junta todos os cartões. PDF fictício (texto).
 */
const dadosComParcelas = () => {
  const D = realista();
  D.lancamentos = D.lancamentos.filter((l) => !(l.cartaoId === 'laranja' && (l.parcelas ?? 1) > 1));
  D.lancamentos.push(
    { id: 'mov', tipo: 'saida', valor: 100000, cat: 'casa', data: '2026-10-10', desc: 'Loja de Móveis', cartaoId: 'laranja', meio: 'credito', parcelas: 5, fatura: '2026-11-07', importado: true, criado: 1 },
    { id: 'cur', tipo: 'saida', valor: 48000, cat: 'educacao', data: '2026-10-12', desc: 'Curso Online', cartaoId: 'laranja', meio: 'credito', parcelas: 4, fatura: '2026-11-07', importado: true, criado: 2 },
    { id: 'cel', tipo: 'saida', valor: 250000, cat: 'compras', data: '2026-09-15', desc: 'Celular', cartaoId: 'laranja', meio: 'credito', parcelas: 10, fatura: '2026-10-07', importado: true, criado: 3 },
  );
  delete D.cartoes.find((c) => c.id === 'laranja')!.estimativa;
  return D;
};

test.describe('Conferência das parcelas na importação', () => {
  test('mostra o que veio e o que não veio; "antecipei" encerra o parcelado; aparece em Faturas importadas', { tag: '@safari' }, async ({ page }, info) => {
    const erros = await abrir(page, dadosComParcelas());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-dez.txt');
    await page.waitForTimeout(1200);
    const cp = sheet.locator('.cp');
    await expect(cp).toContainText('2 parcelas vieram como o app esperava');
    await expect(cp).toContainText('1 parcela que o app esperava não veio');
    await expect(cp.locator('.cp-row')).toContainText('Celular');
    await expect(cp.locator('.cp-row .chip.on')).toHaveText('Antecipei/quitei'); // o crédito de R$ 2.000 bate com as 8 que faltavam
    await expect(cp).toContainText('A partir desta fatura, as 8 parcelas que faltavam (R$ 2.000,00) saem do app');
    await expect(cp).toContainText('antecipação');
    await expect(cp).toContainText('estorno');
    // gasto típico: só o à vista, desmarcado
    const tip = sheet.locator('.tip-box');
    await expect(tip.locator('input[type=checkbox]')).not.toBeChecked();
    await expect(tip).toContainText('como gasto típico à vista');
    await cp.scrollIntoViewIfNeeded();
    await evidencia(page, info, 'conferência das parcelas');
    await sheet.getByRole('button', { name: /Importar \d+ lan/ }).click();
    await page.waitForTimeout(900);
    const d = await dados(page);
    expect(d.lancamentos.find((l) => l.id === 'cel')!.fimParcelas).toEqual({ ate: 2, motivo: 'antecipada', venc: '2026-12-07' });
    expect(d.lancamentos.find((l) => l.id === 'mov')!.fimParcelas).toBeUndefined();
    expect(d.cartoes.find((c) => c.id === 'laranja')!.estimativa).toBeUndefined(); // caixinha desmarcada
    const imp = d.importacoes!.find((x) => x.venc === '2026-12-07')!;
    expect(imp.parcelas).toMatchObject({ vieram: 2, naoVieram: [{ id: 'cel', i: 3, n: 10, escolha: 'antecipada' }] });
    // Ajustes › Faturas importadas
    await page.locator('.sheet').count().then(async (n) => { if (n) await page.keyboard.press('Escape'); });
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Faturas importadas/ }).click(); await page.waitForTimeout(700);
    await expect(sheet.locator('.cob-d[aria-label="Cartão Laranja, dez/26: importada"]')).toHaveText('✓');
    await expect(sheet.locator('.imp-todas').first()).toContainText('Fatura de dez/26');
    await expect(sheet.locator('.imp-todas').first()).toContainText('2 parcelas conferidas · 1 antecipada');
    await evidencia(page, info, 'faturas importadas');
    expect(erros).toEqual([]);
  });

  test('escolher "vem depois" mantém o parcelado; marcar o típico grava o à vista', async ({ page }) => {
    const erros = await abrir(page, dadosComParcelas());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-dez.txt');
    await page.waitForTimeout(1200);
    await sheet.locator('.cp-row .chip', { hasText: 'Vem depois' }).click();
    await expect(sheet.locator('.cp-row')).toContainText('Continua prevista');
    await sheet.locator('.tip-box input[type=checkbox]').check();
    await sheet.getByRole('button', { name: /Importar \d+ lan/ }).click();
    await page.waitForTimeout(900);
    const d = await dados(page);
    expect(d.lancamentos.find((l) => l.id === 'cel')!.fimParcelas).toBeUndefined();
    const c = d.cartoes.find((x) => x.id === 'laranja')!;
    expect(c.estimativa).toBe(45_000); // 182,30 + 150 + 24,20 + 49,90 + 41,80 = 448,20 → 450
    expect(c.estimativaModo).toBeUndefined();
    expect(erros).toEqual([]);
  });

  test('v2.64.1: reimportar a mesma fatura (nada novo) salva a conferência e não duplica nada', async ({ page }) => {
    const erros = await abrir(page, dadosComParcelas());
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    const importarPDF = async () => {
      await aba(page, 'Ajustes');
      await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
      const sheet = page.locator('.sheet');
      await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
      const fc = page.waitForEvent('filechooser');
      await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
      await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-dez.txt');
      await page.waitForTimeout(1200);
      return sheet;
    };
    // 1ª vez: importa, mas diz que o Celular "vem depois"
    let sheet = await importarPDF();
    await sheet.locator('.cp-row .chip', { hasText: 'Vem depois' }).click();
    await sheet.getByRole('button', { name: /Importar \d+ lan/ }).click(); await page.waitForTimeout(900);
    const n1 = (await dados(page)).lancamentos.length;
    // 2ª vez (mesmo PDF): nada novo — o botão vira "Salvar conferência" e grava a antecipação
    sheet = await importarPDF();
    const salvar = sheet.getByRole('button', { name: 'Salvar conferência' });
    await expect(salvar).toBeEnabled();
    await expect(sheet.locator('.cp-row .chip.on')).toHaveText('Antecipei/quitei');
    await salvar.click(); await page.waitForTimeout(900);
    await expect(page.locator('.toast')).toContainText('Conferência salva · 1 parcelado encerrado');
    const d = await dados(page);
    expect(d.lancamentos.length).toBe(n1); // nada duplicou
    expect(d.lancamentos.find((l) => l.id === 'cel')!.fimParcelas).toMatchObject({ ate: 2, motivo: 'antecipada' });
    expect(d.importacoes!.filter((x) => x.cartaoId === 'laranja' && x.venc === '2026-12-07')).toHaveLength(1);
    expect(erros).toEqual([]);
  });

  test('v2.64.2: a mesma compra 2× no app (à mão + importada) — acusa a repetida e apaga ao salvar', { tag: '@safari' }, async ({ page }, info) => {
    const D = dadosComParcelas();
    D.lancamentos.push(
      { id: 'man', tipo: 'saida', valor: 40400, cat: 'lazer', data: '2026-09-19', desc: 'Cinema Central', cartaoId: 'laranja', meio: 'credito', parcelas: 3, criado: 4 },
      { id: 'imp', tipo: 'saida', valor: 40398, cat: 'lazer', data: '2026-09-19', desc: 'CINEMACENTRAL SHOP', cartaoId: 'laranja', meio: 'credito', parcelas: 3, fatura: '2026-10-07', importado: true, criado: 5 },
    );
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-repetida.txt');
    await page.waitForTimeout(1200);
    const row = sheet.locator('.cp-row', { hasText: 'Cinema Central' });
    await expect(row.locator('.cp-dup')).toContainText('mesma compra registrada 2×');
    await expect(row.locator('.cp-dup')).toContainText('lançada à mão');
    await expect(row.locator('.cp-dup')).toContainText('tem a mesma data');
    await expect(row.locator('.chip.on')).toHaveText('É repetida, apagar');
    await expect(row).toContainText('A repetida sai do app (as 3 parcelas dela');
    await row.scrollIntoViewIfNeeded();
    await evidencia(page, info, 'compra repetida');
    // as outras (Celular etc.) — "vem depois" pra não mexer
    for (const r of await sheet.locator('.cp-row').filter({ hasNotText: 'Cinema Central' }).all()) await r.locator('.chip', { hasText: 'Vem depois' }).click();
    await sheet.getByRole('button', { name: /Importar \d+ lan|Salvar conferência/ }).click(); await page.waitForTimeout(900);
    await expect(page.locator('.toast')).toContainText('1 compra repetida apagada');
    const d = await dados(page);
    expect(d.lancamentos.some((l) => l.id === 'man')).toBe(false);
    expect(d.lancamentos.some((l) => l.id === 'imp')).toBe(true);
    expect(d.importacoes!.find((x) => x.venc === '2026-12-07')!.removidos!.map((l) => l.id)).toEqual(['man']);
    expect(erros).toEqual([]);
  });

  test('v2.64.3: duas compras da mesma loja + uma cópia — casa pela parcela (2/3, 3/3) e acusa só a cópia', async ({ page }) => {
    const D = dadosComParcelas();
    const C = (id: string, data: string, valor: number, fatura: string) => ({ id, tipo: 'saida' as const, valor, cat: 'lazer', data, desc: 'CINEMA CENTRAL', cartaoId: 'laranja', meio: 'credito' as const, parcelas: 3, fatura, importado: true, criado: 6 });
    D.lancamentos.push(C('out', '2026-10-28', 41202, '2026-11-07'), C('set', '2026-09-20', 40398, '2026-10-07'), C('copia', '2026-09-20', 40398, '2026-10-07'));
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-parcela.txt');
    await page.waitForTimeout(1200);
    const rows = sheet.locator('.cp-row', { hasText: 'Cinema Central' });
    await expect(rows).toHaveCount(1); // só a cópia; as duas compras de verdade vieram
    await expect(rows.locator('.cp-dup')).toContainText('mesma compra registrada 2×');
    await expect(rows.locator('.chip.on')).toHaveText('É repetida, apagar');
    for (const r of await sheet.locator('.cp-row').filter({ hasNotText: 'Cinema Central' }).all()) await r.locator('.chip', { hasText: 'Vem depois' }).click();
    await sheet.getByRole('button', { name: /Importar \d+ lan|Salvar conferência/ }).click(); await page.waitForTimeout(900);
    const ids = (await dados(page)).lancamentos.map((l) => l.id);
    expect(ids).toContain('out'); expect(ids).toContain('set'); expect(ids).not.toContain('copia');
    expect(erros).toEqual([]);
  });

  test('v2.64.4: mesma loja e valor, mas outra data — avisa sem escolher "apagar" sozinho', async ({ page }) => {
    const D = dadosComParcelas();
    const C = (id: string, data: string) => ({ id, tipo: 'saida' as const, valor: 40398, cat: 'lazer', data, desc: 'CINEMA CENTRAL', cartaoId: 'laranja', meio: 'credito' as const, parcelas: 3, fatura: '2026-10-07', importado: true, criado: 7 });
    D.lancamentos.push(C('set20', '2026-09-20'), C('set08', '2026-09-08'));
    const erros = await abrir(page, D);
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00-03:00'));
    await aba(page, 'Ajustes');
    await page.getByText(/Importar fatura/).first().click(); await page.waitForTimeout(500);
    const sheet = page.locator('.sheet');
    await sheet.locator('.chip', { hasText: 'Cartão Laranja' }).click();
    const fc = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: /arquivo|Escolher/i }).first().click();
    await (await fc).setFiles('e2e/fixtures/fatura-ficticia-laranja-parcela.txt');
    await page.waitForTimeout(1200);
    const row = sheet.locator('.cp-row', { hasText: 'Cinema Central' });
    await expect(row.locator('.cp-dup')).toContainText('outra data');
    await expect(row.locator('.chip.on')).toHaveCount(0);
    await expect(row.locator('.chip')).toHaveText(['É repetida, apagar', 'Antecipei/quitei', 'Foi cancelada', 'Vem depois']);
    expect(erros).toEqual([]);
  });
});
