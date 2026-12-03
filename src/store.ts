import { encerrarAbertura } from './lib/abertura';
import { brl } from './lib/money';
import { create } from 'zustand';
import type { Simulacao } from './lib/simulador';
import type { ReactNode } from 'react';
import { today } from './lib/dates';
import { regraFixa } from './lib/smart';
import { inferir as inferirImportacoes } from './lib/importacoes';
import { diaDoCiclo } from './lib/faturas';
import type { Data } from './lib/types';

/* ---------- dados (persistidos no aparelho) ---------- */
// Mesma chave da v1: quem já usa o app não perde nada na migração.
const KEY = 'fluxo.v1';

export const blank = (): Data => ({
  v: 1, onboarded: false, perfil: { nome: '' },
  saldo: { valor: 0, data: today(), ts: Date.now() },
  recorrentes: [], cartoes: [], lancamentos: [], uso: {}, aprendido: {},
});

/** Atualiza dados de versões antigas sem perder nada. */
function migrar(d: Data): Data {
  const lancamentos = d.lancamentos.map((l) => {
    if (l.cartaoId || l.cat !== 'fatura' || !l.desc.endsWith('(já gasto)')) return l;
    const c = d.cartoes.find((x) => l.desc === `Fatura ${x.nome} (já gasto)`);
    return c ? { ...l, cartaoId: c.id, meio: 'credito' as const, data: diaDoCiclo(c, l.data), ico: '💳' } : l;
  });
  return tipicoAVista(faturaDoPulo(marcarImportados(historicoImportacoes(corrigirCategorias({ ...d, lancamentos })))));
}

/** Aviso de uma migração, mostrado uma vez quando o app abre. */
export let avisoMigracao: string | null = null;

/**
 * Uma vez (v2.64): o gasto típico passou a ser só o à vista. Se o típico de um cartão veio da caixinha da
 * importação (era o total daquela fatura, com as parcelas), vira o à vista dela — calculado pelas compras
 * que a importação criou. Um típico digitado à mão continua como era (modo "total").
 */
export function tipicoAVista(d: Data): Data {
  const ID = 'tipico-avista';
  if (d.migracoes?.includes(ID)) return d;
  const avisos: string[] = [];
  const cartoes = d.cartoes.map((c) => {
    if (!c.estimativa || c.estimativaModo) return c;
    const imp = [...(d.importacoes ?? [])].filter((x) => x.cartaoId === c.id && x.tipo === 'fatura' && Math.round(x.total / 1000) * 1000 === c.estimativa)
      .sort((a, b) => b.quando - a.quando)[0];
    if (!imp) return { ...c, estimativaModo: 'total' as const };
    const ids = new Set(imp.ids);
    const avista = d.lancamentos.filter((l) => ids.has(l.id) && l.tipo === 'saida' && (l.parcelas ?? 1) <= 1 && l.cat !== 'fatura').reduce((a, l) => a + l.valor, 0);
    const novo = Math.round(avista / 1000) * 1000;
    avisos.push(`Gasto típico do ${c.nome}: agora ${brl(novo)} à vista (era ${brl(c.estimativa)}, o total da fatura com parcelas)`);
    const { estimativa: _e, ...sem } = c;
    return novo > 0 ? { ...sem, estimativa: novo } : sem;
  });
  if (avisos.length) avisoMigracao = avisos.join(' · ');
  return { ...d, cartoes, migracoes: [...(d.migracoes ?? []), ID] };
}

/**
 * Uma vez (v2.26): compras puladas (FIN) marcadas antes de o app guardar EM QUAL fatura o FIN apareceu.
 * Usa a importação que trouxe a marca (a fatura reimportada). Sem ela, a marca vale em todas as parcelas, como antes.
 */
function faturaDoPulo(d: Data): Data {
  const ID = 'fatura-do-pulo';
  if (d.migracoes?.includes(ID)) return d;
  const vencDe = new Map<string, string>();
  for (const r of d.importacoes ?? []) if (r.venc) for (const id of r.ids) if (!vencDe.has(id) || r.venc > vencDe.get(id)!) vencDe.set(id, r.venc);
  const lancamentos = d.lancamentos.map((l) => (l.adiado && !l.adiadoEm && vencDe.has(l.id) ? { ...l, adiadoEm: vencDe.get(l.id)! } : l));
  return { ...d, lancamentos, migracoes: [...(d.migracoes ?? []), ID] };
}

/**
 * Uma vez (v2.23): marca o que veio de importação, pra só esses terem o nome do banco limpo.
 * Importado = está no histórico de importações, tem a âncora de fatura (só a importação grava)
 * ou nasceu no mesmo instante que outros lançamentos (lote importado de uma vez).
 */
function marcarImportados(d: Data): Data {
  const ID = 'marcar-importados';
  if (d.migracoes?.includes(ID)) return d;
  const ids = new Set((d.importacoes ?? []).flatMap((x) => x.ids));
  const lote = new Map<number, number>();
  for (const l of d.lancamentos) lote.set(l.criado, (lote.get(l.criado) ?? 0) + 1);
  const lancamentos = d.lancamentos.map((l) =>
    l.importado || ids.has(l.id) || (l.fatura && l.cat !== 'fatura') || (lote.get(l.criado) ?? 0) >= 3 ? { ...l, importado: true } : l);
  return { ...d, lancamentos, migracoes: [...(d.migracoes ?? []), ID] };
}

/** Uma vez (v2.17): reconstrói o histórico das faturas importadas antes de ele existir. */
function historicoImportacoes(d: Data): Data {
  const ID = 'historico-importacoes';
  if (d.migracoes?.includes(ID)) return d;
  return { ...d, importacoes: [...(d.importacoes ?? []), ...inferirImportacoes(d)], migracoes: [...(d.migracoes ?? []), ID] };
}

/** Correção única de categorias (v2.13.2): 99Pay → Outros; Love Suites/motel → Lazer; hospital veterinário → Pets — nos lançamentos e no que foi aprendido. */
function corrigirCategorias(d: Data): Data {
  const ID = 'cat-99pay-motel-vet';
  if (d.migracoes?.includes(ID)) return d;
  const lancamentos = d.lancamentos.map((l) => {
    const r = regraFixa(l.desc, l.tipo);
    return r && l.cat !== r.cat ? { ...l, cat: r.cat, ico: r.ico } : l;
  });
  const aprendido = Object.fromEntries(Object.entries(d.aprendido ?? {}).filter(([k]) => !regraFixa(k.split('|')[1] ?? '', 'saida') || k.startsWith('entrada|')));
  return { ...d, lancamentos, aprendido, migracoes: [...(d.migracoes ?? []), ID] };
}

function load(): Data {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && s.v) return migrar({ ...blank(), ...s });
  } catch { /* sem dados ou corrompido */ }
  return blank();
}

interface DataStore { d: Data; set: (fn: (d: Data) => Data) => void; replace: (d: Data) => void }
export const useDataStore = create<DataStore>((set) => ({
  d: load(),
  set: (fn) => set((s) => ({ d: fn(s.d) })),
  replace: (d) => set({ d }),
}));
const salvar = (d: Data) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* armazenamento cheio/indisponível */ } };
useDataStore.subscribe((s) => salvar(s.d));
salvar(useDataStore.getState().d); // grava já as correções feitas ao abrir (migrações)

export const useData = () => useDataStore((s) => s.d);
export const getData = () => useDataStore.getState().d;
/** Recalcula as telas sem mudar os dados (ex.: virou o dia com o app aberto). */
export const recalcular = () => useDataStore.setState((s) => ({ d: { ...s.d } }));
export const mutate = (fn: (d: Data) => Data) => useDataStore.getState().set(fn);
export const restore = (d: Data) => useDataStore.getState().replace(d);
export const resetData = () => {
  try { localStorage.removeItem(KEY); } catch { /* ok */ }
  restore(blank());
};

/* ---------- interface (não persistida) ---------- */
export type Tab = 'home' | 'extrato' | 'fixos' | 'ajustes';
export interface Toast { id: number; msg: string; undo?: () => void }

interface UIStore {
  tab: Tab;
  setTab: (t: Tab) => void;
  sheet: { key: number; node: ReactNode; titulo?: string; rolagem?: number; voltou?: boolean } | null;
  /** v2.70: janelas abertas por baixo da atual (abrir uma de dentro da outra empilha; fechar volta pra anterior,
   * no mesmo ponto da rolagem) */
  pilha: { node: ReactNode; titulo?: string; rolagem?: number }[];
  /** abre por cima: a atual fica guardada e volta quando esta fechar */
  openSheet: (node: ReactNode) => void;
  /** troca a atual sem empilhar (passos do mesmo fluxo: rascunho → recebimento extra, simular → lançar) */
  trocarSheet: (node: ReactNode) => void;
  /** fecha a atual e volta pra anterior (se houver) */
  closeSheet: () => void;
  /** fecha todas (ir pra uma aba, ver no gráfico, apagar o item que as de baixo mostravam) */
  fecharTudo: () => void;
  /** o cabeçalho registra o título da janela: vira o "‹ Voltar" da próxima */
  setTitulo: (key: number, titulo: string) => void;
  /** partes da janela aberta com coisa digitada e não salva ("key:parte") */
  sujos: ReadonlySet<string>;
  setSujo: (key: number, parte: string, sujo: boolean) => void;
  /** a janela aberta tem coisa digitada e não salva? */
  temRascunho: () => boolean;
  /** pediu pra sair de uma janela com coisa digitada: mostra "Sair sem salvar?" */
  confirmarSaida: boolean;
  /** fechar por gesto, fundo ou Cancelar: se tiver coisa digitada, pergunta antes */
  pedirFechar: () => void;
  /** compra simulada mostrada no gráfico do Início (só na tela, nunca salva) */
  sim: Simulacao | null;
  setSim: (s: Simulacao | null) => void;
  /** Início: "Visão futura" (gráfico de saldo) ou "Para onde foi" (gastos por categoria) */
  visao: 'futuro' | 'mes';
  setVisao: (v: 'futuro' | 'mes') => void;
  /** dias marcados no gráfico do Início ("Ver no gráfico" do "Pra não ficar negativo") */
  marcas: Destaque | null;
  setMarcas: (m: Destaque | null) => void;
  /** abrir o Extrato já filtrado (vindo de "Para onde foi") */
  extratoPedido: { cat: string; mk: string } | null;
  pedirExtrato: (p: { cat: string; mk: string } | null) => void;
  toasts: Toast[];
  toast: (msg: string, undo?: () => void) => void;
  dismissToast: (id: number) => void;
}

let seq = 0;
/** onde a janela estava rolada (pra voltar no mesmo ponto) */
const rolagemDa = (key: number) => (typeof document === 'undefined' ? 0 : document.querySelector(`[data-sheet="${key}"] [data-scroll]`)?.scrollTop ?? 0);
export const useUI = create<UIStore>((set, get) => ({
  tab: 'home',
  setTab: (tab) => { encerrarAbertura(); set({ tab }); },
  sheet: null,
  pilha: [],
  openSheet: (node) => set((s) => ({
    pilha: s.sheet ? [...s.pilha, { node: s.sheet.node, titulo: s.sheet.titulo, rolagem: rolagemDa(s.sheet.key) }].slice(-8) : [],
    sheet: { key: ++seq, node }, sujos: new Set(), confirmarSaida: false,
  })),
  trocarSheet: (node) => set({ sheet: { key: ++seq, node }, sujos: new Set(), confirmarSaida: false }),
  closeSheet: () => set((s) => {
    const ant = s.pilha[s.pilha.length - 1];
    return { sheet: ant ? { key: ++seq, node: ant.node, titulo: ant.titulo, rolagem: ant.rolagem, voltou: true } : null, pilha: s.pilha.slice(0, -1), sujos: new Set(), confirmarSaida: false };
  }),
  fecharTudo: () => set({ sheet: null, pilha: [], sujos: new Set(), confirmarSaida: false }),
  setTitulo: (key, titulo) => set((s) => (s.sheet?.key === key && s.sheet.titulo !== titulo ? { sheet: { ...s.sheet, titulo } } : {})),
  sujos: new Set(),
  setSujo: (key, parte, sujo) => set((s) => {
    const id = `${key}:${parte}`;
    if (sujo === s.sujos.has(id) || (sujo && s.sheet?.key !== key)) return {};
    const n = new Set(s.sujos); if (sujo) n.add(id); else n.delete(id);
    return { sujos: n };
  }),
  temRascunho: () => { const s = get(); return !!s.sheet && [...s.sujos].some((id) => id.startsWith(`${s.sheet!.key}:`)); },
  confirmarSaida: false,
  pedirFechar: () => { const s = get(); if (s.temRascunho()) set({ confirmarSaida: true }); else s.closeSheet(); },
  sim: null,
  setSim: (sim) => set({ sim }),
  marcas: null,
  setMarcas: (marcas) => set({ marcas }),
  visao: 'futuro',
  setVisao: (visao) => set(visao === 'mes' ? { visao, marcas: null } : { visao }), // sair da Visão futura encerra o modo do gráfico
  extratoPedido: null,
  pedirExtrato: (extratoPedido) => set({ extratoPedido }),
  toasts: [],
  toast: (msg, undo) => {
    const id = ++seq;
    set({ toasts: [{ id, msg, undo }] });
    setTimeout(() => get().dismissToast(id), 3400);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const openSheet = (n: ReactNode) => useUI.getState().openSheet(n);
export const trocarSheet = (n: ReactNode) => useUI.getState().trocarSheet(n);
export const fecharTudo = () => useUI.getState().fecharTudo();
/** destaque no gráfico do Início: pontos marcados e trechos sombreados */
export interface Destaque {
  /** de qual cartão veio: dá o título do modo e o "Detalhes" reabre o detalhe certo */
  modo: 'negativo' | 'folga';
  /** o que aparece na faixa do modo (ex.: "Dias no negativo · 3 vezes") */
  titulo: string;
  pontos: { d: string; rot: string; nota?: string; tipo: 'trecho' | 'pior' | 'aperto'; n?: number }[];
  faixas: { de: string; ate: string }[];
}

export const closeSheet = () => useUI.getState().closeSheet();
export const pedirFechar = () => useUI.getState().pedirFechar();
export const toast = (m: string, undo?: () => void) => useUI.getState().toast(m, undo);

/** Executa uma mudança e oferece "Desfazer" no toast. */
export function withUndo(msg: string, fn: (d: Data) => Data) {
  const before = getData();
  mutate(fn);
  toast(msg, () => restore(before));
}
