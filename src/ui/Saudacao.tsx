import { memo, useEffect, useState } from 'react';
import { Moon, Sun, Sunrise, Sunset } from 'lucide-react';
import { DSEM, MESL, saudacao } from '../lib/dates';
import { useUI } from '../store';

/** Momento do dia → ícone discreto ao lado da data (manhã nascendo, tarde, fim de tarde, noite). */
const faixa = (h: number) => (h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 19 ? 2 : 3);
const ICONE = [Sunrise, Sun, Sunset, Moon];

/** Re-renderiza quando a hora muda de faixa (o app pode ficar aberto da manhã pra tarde) e ao voltar pro app. */
function useAgora() {
  const chave = () => { const a = new Date(); return `${a.toDateString()}-${faixa(a.getHours())}-${saudacao(a.getHours())}`; };
  // só a faixa importa: o mesmo texto não re-renderiza (o React ignora o setState igual)
  const [k, setK] = useState(chave);
  useEffect(() => {
    const atualiza = () => setK(chave());
    const id = window.setInterval(atualiza, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') atualiza(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, []);
  return k;
}

/**
 * v2.71: topo do Início. Antes: "Boa tarde," pequeno e apagado em cima de um nome enorme, sozinho na tela.
 * Agora: a data de hoje (com o momento do dia) e "Boa tarde, Caio" numa linha só, com a inicial à direita
 * — que leva pros Ajustes, como nos apps de banco.
 */
export const Saudacao = memo(function Saudacao({ nome }: { nome: string }) {
  useAgora();
  const d = new Date();
  const Icone = ICONE[faixa(d.getHours())];
  const primeiro = nome.trim().split(/\s+/)[0] ?? '';
  const inicial = primeiro.slice(0, 1).toLocaleUpperCase('pt-BR');
  return (
    <header className="ola">
      <div className="ola-txt">
        <div className="ola-data"><Icone size={14} strokeWidth={2.2} aria-hidden /><span>{DSEM[d.getDay()]}, {d.getDate()} de {MESL[d.getMonth()]}</span></div>
        <h1 className="ola-h">{saudacao(d.getHours())}{primeiro ? <>, <b>{primeiro}</b></> : null}</h1>
      </div>
      <button className="ola-av" aria-label="Ajustes" onClick={() => useUI.getState().setTab('ajustes')}>
        {inicial || <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><circle cx="12" cy="8" r="4" fill="currentColor" /><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="currentColor" /></svg>}
      </button>
    </header>
  );
});
