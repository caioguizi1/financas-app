/**
 * v2.68 · Tela de boas-vindas (antes do cadastro). Uma folha desenhada à mão flutua na correnteza, com riscos de
 * movimento — o dinheiro que flui. Só aparece pra quem ainda não começou; quem já usa pode rever em Ajustes.
 *
 * Desempenho: tudo o que se mexe em loop é transform/opacity em elementos HTML (o iPhone anima na GPU, sem
 * redesenhar o SVG a cada quadro). O único desenho animado (o contorno da folha "sendo desenhado") roda uma vez.
 * Respeita "Reduzir movimento" (fica parada) e o tema claro/escuro (cores pelas variáveis do tema).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from './Controls';

// a correnteza: uma onda que se repete a cada 360 unidades; desenhada em 720 e deslizada metade → laço sem emenda
const ONDA = 'M0,40 C45,10 135,10 180,40 C225,70 315,70 360,40 C405,10 495,10 540,40 C585,70 675,70 720,40';

function Folha() {
  return (
    <svg className="bv-folha-svg" viewBox="-56 -6 176 92" aria-hidden>
      {/* riscos de movimento (cada um anima à parte, em HTML: veja .bv-risco) ficam fora; aqui é a folha */}
      <path className="bv-cabo" d="M12,52 C6,57 1,63 -5,70" />
      <path className="bv-limbo" d="M10,50 C20,16 64,2 114,22 C96,54 54,74 12,52 Z" />
      {/* hachuras de sombra, à mão */}
      <path className="bv-hach" d="M28,56 l6,-7 M38,59 l6,-7 M48,60 l6,-7 M58,59 l6,-7" />
      <path className="bv-contorno" pathLength={1} d="M10,50 C20,16 64,2 114,22 C96,54 54,74 12,52" />
      <path className="bv-contorno2" d="M13,46 C25,17 66,6 109,21" />
      <path className="bv-nervura" d="M12,51 C42,40 76,31 112,23" />
      <path className="bv-veias" d="M34,43 C39,34 44,28 50,24 M54,37 C59,29 64,24 70,20 M74,31 C78,26 82,23 88,21 M40,46 C46,53 52,57 58,59 M60,40 C66,47 72,51 79,52 M80,34 C85,39 90,41 96,42" />
    </svg>
  );
}

export function BoasVindas() {
  return (
    <div className="bv">
      <div className="bv-cena" aria-hidden>
        <div className="bv-brilho" />
        <div className="bv-rio">
          <svg className="bv-onda o1" viewBox="0 0 720 80" preserveAspectRatio="none"><path d={ONDA} /></svg>
          <svg className="bv-onda o2" viewBox="0 0 720 80" preserveAspectRatio="none"><path d={ONDA} /></svg>
          <svg className="bv-onda o3" viewBox="0 0 720 80" preserveAspectRatio="none"><path d={ONDA} /></svg>
        </div>
        <div className="bv-voo">
          <div className="bv-folha">
            <div className="bv-tremor"><Folha /></div>
            {[0, 1, 2].map((i) => (
              <svg key={i} className={`bv-risco r${i}`} viewBox="0 0 48 12" aria-hidden><path d={['M46,6 C34,3 20,3 2,7', 'M46,6 C32,5 18,6 4,9', 'M46,6 C36,5 26,6 10,8'][i]} /></svg>
            ))}
          </div>
        </div>
        {[0, 1, 2, 3].map((i) => <span key={i} className={`bv-brota b${i}`}><svg viewBox="0 0 12 12"><path d="M6,1 V11 M1,6 H11" /></svg></span>)}
      </div>
      <h1 className="bv-t">Bem-vindo ao Fluxo,<br /><span>onde o seu dinheiro flui.</span></h1>
      <p className="bv-p">Nosso objetivo é ajudar você a organizar suas finanças de um jeito simples, objetivo e adaptável à sua necessidade.</p>
      <ul className="bv-pilares">
        <li><span>Simples</span></li>
        <li><span>Objetivo</span></li>
        <li><span>Adaptável</span></li>
      </ul>
      <p className="bv-priv">
        <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
        Seus dados ficam só no seu aparelho.
      </p>
    </div>
  );
}

// --- prévia (Ajustes → "Ver a tela de boas-vindas"): quem já usa o app também consegue ver ---
let aberta = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
export const abrirPreviaBoasVindas = () => { aberta = true; avisar(); };
const fechar = () => { aberta = false; avisar(); };

export function PreviaBoasVindas() {
  const on = useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => aberta);
  useEffect(() => {
    if (!on) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    addEventListener('keydown', esc);
    document.documentElement.classList.add('bv-previa-on');
    return () => { removeEventListener('keydown', esc); document.documentElement.classList.remove('bv-previa-on'); };
  }, [on]);
  if (!on) return null;
  return (
    <div className="bv-previa ob" role="dialog" aria-modal="true" aria-label="Tela de boas-vindas">
      <div className="head"><span className="bv-tag">Prévia · é o que quem baixa o app vê primeiro</span></div>
      <div className="body"><BoasVindas /></div>
      <div className="foot"><Button onClick={fechar}>Fechar a prévia</Button></div>
    </div>
  );
}
