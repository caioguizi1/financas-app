/**
 * v2.69 · Destaque do dia, logo abaixo do gráfico: o maior que sai e o maior que entra hoje (qualquer coisa —
 * fatura, apartamento…), com o total do dia quando tem mais de um. Sem nada hoje, o próximo grande.
 * Toque abre o dia inteiro (a mesma lista que o gráfico abre).
 */
import { useMemo } from 'react';
import { destaqueDoDia, type LadoDoDia } from '../lib/destaque';
import { DSEM, MES, parse } from '../lib/dates';
import { brl } from '../lib/money';
import { catN } from '../lib/categories';
import type { Cartao, Evento, ISODate } from '../lib/types';
import { openSheet } from '../store';
import { DiaSheet } from '../sheets/Dia';
import { CatTile } from './CatIco';
import { CartaoMini, Ico } from './Ico';
import { nomeEv } from './nome';

const curto = (d: ISODate) => { const x = parse(d); return `${DSEM[x.getDay()].slice(0, 3)}, ${x.getDate()} ${MES[x.getMonth()]}`; };

function Linha({ e, cartoes, sub, onClick }: { e: Evento; cartoes: Cartao[]; sub: string; onClick: () => void }) {
  const c = e.cat === 'fatura' && e.cartaoId ? cartoes.find((x) => x.id === e.cartaoId) : undefined;
  return (
    <button className="hj-it" onClick={onClick}>
      {c ? <CatTile cat="fatura"><CartaoMini c={c} /></CatTile> : <CatTile cat={e.cat} ico={e.ico} />}
      <span className="hj-m"><span className="hj-t">{nomeEv(e) || catN(e.cat)}</span><span className="hj-s">{sub}</span></span>
      <b className={`hj-v num ${e.valor > 0 ? 'pos' : ''}`}>{brl(e.valor, true)}</b>
    </button>
  );
}

const resumo = (verbo: string, l: LadoDoDia) => (l.n > 1 ? `${verbo} hoje · maior de ${l.n} · total ${brl(Math.abs(l.total))}` : `${verbo} hoje`);

export function DestaqueHoje({ evs, cartoes, hoje }: { evs: Evento[]; cartoes: Cartao[]; hoje: ISODate }) {
  const d = useMemo(() => destaqueDoDia(evs, cartoes, hoje), [evs, cartoes, hoje]);
  if (!d.sai && !d.entra && !d.proximo) return null;
  const dia = d.proximo ? d.proximo.e.data : hoje;
  const abrir = () => openSheet(<DiaSheet d={dia} />);
  return (
    <section className="hj" aria-label={d.proximo ? 'Próximo movimento' : 'Destaque de hoje'}>
      <button className="hj-h" onClick={abrir}>
        <span>{d.proximo ? 'Próximo' : 'Hoje'} <span className="hj-dia">· {curto(dia)}</span></span>
        <span className="hj-ver">Ver o dia<Ico n="avancar" size={14} /></span>
      </button>
      {d.sai && <Linha e={d.sai.maior} cartoes={cartoes} sub={resumo('Sai', d.sai)} onClick={abrir} />}
      {d.entra && <Linha e={d.entra.maior} cartoes={cartoes} sub={resumo('Entra', d.entra)} onClick={abrir} />}
      {d.proximo && <Linha e={d.proximo.e} cartoes={cartoes} sub={`${d.proximo.e.valor < 0 ? 'Sai' : 'Entra'} ${d.proximo.dias === 1 ? 'amanhã' : `em ${d.proximo.dias} dias`} · nada hoje`} onClick={abrir} />}
    </section>
  );
}
