/**
 * v2.69.1 · Registro de lançamentos (Ajustes): quando cada lançamento entrou no app (padrão 14h32), do mais novo
 * pro mais antigo. A hora não aparece no extrato — lá ela só põe o dia em ordem.
 */
import { useMemo, useState } from 'react';
import { diaLabel, dm, ymd } from '../lib/dates';
import { catN } from '../lib/categories';
import { horaDeMs, registro } from '../lib/hora';
import { brl } from '../lib/money';
import { openSheet, useData } from '../store';
import { CatTile } from '../ui/CatIco';
import { SheetHeader } from '../ui/Sheet';
import { nomeExib } from '../ui/nome';
import { QuickAdd } from './QuickAdd';

const LOTE = 80;

export function RegistroSheet() {
  const D = useData();
  const dias = useMemo(() => registro(D.lancamentos), [D.lancamentos]);
  const [lim, setLim] = useState(LOTE);
  const total = dias.reduce((s, d) => s + d.itens.length, 0);
  let n = 0;
  return (
    <>
      <SheetHeader title="Registro" />
      <div className="dim hint" style={{ margin: '0 2px 6px' }}>Quando cada um entrou no app. No extrato a hora não aparece: ela só põe o dia em ordem.</div>
      {!total && <div className="card empty" style={{ marginTop: 12 }}>Nada lançado ainda.</div>}
      {dias.map(({ dia, itens }) => {
        if (n >= lim) return null;
        const vis = itens.slice(0, lim - n); n += vis.length;
        return (
          <div key={dia}>
            <div className="day"><span>{diaLabel(dia)}</span><span className="dim" style={{ textTransform: 'none' }}>{itens.length} {itens.length === 1 ? 'lançamento' : 'lançamentos'}</span></div>
            <div className="list">
              {vis.map((l) => {
                const cartao = l.cartaoId ? D.cartoes.find((c) => c.id === l.cartaoId)?.nome : null;
                const sub = [`${l.importado ? 'importado' : 'lançado'} ${horaDeMs(l.criado)}`, l.editado ? `editado ${ymd(new Date(l.editado)) === dia ? '' : `${dm(ymd(new Date(l.editado)))} `}${horaDeMs(l.editado)}` : '', `data ${dm(l.data)}`, cartao ?? (l.tipo === 'saida' ? 'Pix' : '')].filter(Boolean).join(' · ');
                return (
                  <button key={l.id} className="item" onClick={() => openSheet(<QuickAdd lanc={l} />)}>
                    <CatTile cat={l.cat} ico={l.ico} />
                    <div className="m"><div className="t">{nomeExib(l.desc) || catN(l.cat)}</div><div className="s">{sub}</div></div>
                    <div className={`v num ${l.tipo === 'entrada' ? 'pos' : ''}`}>{brl(l.tipo === 'entrada' ? l.valor : -l.valor, true)}</div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {total > lim && <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setLim((x) => x + LOTE)}>Ver mais ({total - lim})</button>}
    </>
  );
}
