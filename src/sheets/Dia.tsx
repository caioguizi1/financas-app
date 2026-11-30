/**
 * v2.62 · "Ver tudo do dia": o dia escolhido no gráfico, com tudo o que entra e sai nele.
 * No gráfico, a linha de baixo do saldo só cabe um resumo (e corta); aqui aparece a lista inteira,
 * com o saldo antes e depois, e dá pra andar pros dias com movimentação vizinhos.
 */
import { useMemo, useState } from 'react';
import { addDays, diaLabel, dm, today } from '../lib/dates';
import { projecao } from '../lib/engine';
import { agruparFaturas } from '../lib/faturas';
import { brl } from '../lib/money';
import type { ISODate } from '../lib/types';
import { useData } from '../store';
import { Ico } from '../ui/Ico';
import { EvItem } from '../ui/Items';
import { Lista } from '../ui/Lista';
import { SheetHeader } from '../ui/Sheet';

export function DiaSheet({ d: inicial }: { d: ISODate }) {
  const D = useData();
  const t = today();
  const [d, setD] = useState(inicial);
  const p = useMemo(() => projecao(D, 90, t), [D, t]);
  const fim = addDays(t, 90);
  const dias = useMemo(() => [...new Set(p.evs.filter((e) => e.data >= t && e.data <= fim).map((e) => e.data))].sort(), [p, t, fim]);
  const doDia = p.evs.filter((e) => e.data === d);
  const evs = agruparFaturas(doDia, D.cartoes).sort((a, b) => (a.valor > 0) === (b.valor > 0) ? Math.abs(b.valor) - Math.abs(a.valor) : a.valor > 0 ? -1 : 1);
  const entra = doDia.filter((e) => e.valor > 0).reduce((s, e) => s + e.valor, 0);
  const sai = doDia.filter((e) => e.valor < 0).reduce((s, e) => s + e.valor, 0);
  const termina = p.saldoEm(d) ?? D.saldo.valor;
  const comeca = termina - entra - sai;
  const ant = [...dias].reverse().find((x) => x < d);
  const prox = dias.find((x) => x > d);

  return (
    <div className="sl">
      <SheetHeader title={d === t ? 'Hoje' : diaLabel(d)} />
      <div className="sl-mid" data-scroll>
        <div className="dia-nav">
          <button disabled={!ant} onClick={() => ant && setD(ant)} aria-label={ant ? `Dia anterior com movimentação: ${dm(ant)}` : 'Sem dia anterior com movimentação'}>
            <Ico n="voltar" size={16} />{ant ? dm(ant) : ''}
          </button>
          <span className="dia-nav-d">{dm(d)}/{d.slice(2, 4)}</span>
          <button disabled={!prox} onClick={() => prox && setD(prox)} aria-label={prox ? `Próximo dia com movimentação: ${dm(prox)}` : 'Sem próximo dia com movimentação'}>
            {prox ? dm(prox) : ''}<Ico n="avancar" size={16} />
          </button>
        </div>
        <div className="dia-resumo">
          <div><span>{d === t ? 'Agora' : 'Começa o dia'}</span><b className={`num ${comeca < 0 ? 'neg' : ''}`}>{brl(comeca)}</b></div>
          <div><span>Entra</span><b className="num pos">{brl(entra, true)}</b></div>
          <div><span>Sai</span><b className="num">{brl(sai)}</b></div>
          <div><span>Termina</span><b className={`num ${termina < 0 ? 'neg' : ''}`}>{brl(termina)}</b></div>
        </div>
        {evs.length ? (
          <Lista key={d} className="list">
            {evs.map((e) => <EvItem key={`${e.ref}-${e.desc}`} e={e} showDate={false} />)}
          </Lista>
        ) : <div className="empty">Sem movimentação neste dia.</div>}
        {evs.length > 0 && <div className="footnote">Toque num item pra ver ou editar. Fatura abre com as compras dela.</div>}
      </div>
    </div>
  );
}
