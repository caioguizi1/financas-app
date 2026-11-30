/**
 * v2.62 · Esconder valores (o "olho", como nos bancos). Todo valor exibido com brl() vira "R$ •••••"; o que
 * você digita (teclado de valor) continua visível. O gráfico mantém o formato. Fica só neste aparelho.
 * - "fluxo.oculto": o estado atual (o app lembra como você deixou)
 * - "fluxo.oculto.sempre": abrir sempre com os valores escondidos (Ajustes)
 * Protege de quem olha a tela; não é senha.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'fluxo.oculto';
const KEY_SEMPRE = 'fluxo.oculto.sempre';
const ler = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const gravar = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* sem storage */ } };
const subs = new Set<() => void>();

let sempre = ler(KEY_SEMPRE);
let oculto = sempre || ler(KEY);

export const valoresOcultos = () => oculto;
export const abrirSempreOculto = () => sempre;
export function setValoresOcultos(v: boolean) {
  oculto = v;
  gravar(KEY, v);
  subs.forEach((f) => f());
}
export function setAbrirSempreOculto(v: boolean) {
  sempre = v;
  gravar(KEY_SEMPRE, v);
  if (v && !oculto) setValoresOcultos(true); else subs.forEach((f) => f());
}
const assinar = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useValoresOcultos = () => useSyncExternalStore(assinar, valoresOcultos);
export const useAbrirSempreOculto = () => useSyncExternalStore(assinar, abrirSempreOculto);
