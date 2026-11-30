/**
 * v2.64 · Faturas importadas de todos os cartões num lugar só: quais meses já vieram do banco (grade por
 * cartão) e a lista de cada importação — se bateu com o banco e a conferência das parcelas.
 * Tocar abre as faturas do cartão (onde dá pra ver as compras ou desfazer a importação).
 */
import { addMonths, dm, mesCurto, monthKey, today } from '../lib/dates';
import { brl } from '../lib/money';
import { resumoParcelas } from '../lib/importacoes';
import { openSheet, useData } from '../store';
import { CartaoMini } from '../ui/Ico';
import { SheetHeader } from '../ui/Sheet';
import { FaturasSheet } from './Faturas';

export function ImportacoesTodasSheet() {
  const D = useData();
  const imps = [...(D.importacoes ?? [])].filter((x) => x.tipo === 'fatura').sort((a, b) => ((b.venc ?? '') > (a.venc ?? '') ? 1 : (b.venc ?? '') < (a.venc ?? '') ? -1 : b.quando - a.quando));
  const mk = monthKey(today());
  const meses = Array.from({ length: 6 }, (_, k) => addMonths(mk, k - 4));
  const cartoes = D.cartoes.filter((c) => imps.some((x) => x.cartaoId === c.id) || true);
  return (
    <div className="sl">
      <SheetHeader title="Faturas importadas" />
      <div className="sl-mid" data-scroll>
        <div className="lab">Quais meses já vieram do banco</div>
        <div className="cob" role="table" aria-label="Faturas importadas por mês">
          <div className="cob-r cob-h" role="row"><span />{meses.map((m) => <span key={m} role="columnheader">{mesCurto(m).slice(0, 3)}</span>)}</div>
          {cartoes.map((c) => (
            <div key={c.id} className="cob-r" role="row">
              <span className="cob-c"><CartaoMini c={c} />{c.nome.replace(/^Cartão /, '')}</span>
              {meses.map((m) => {
                const x = imps.find((i) => i.cartaoId === c.id && i.venc && monthKey(i.venc) === m);
                const fut = m > mk;
                const est = x ? (x.conferida === false ? 'warn' : 'ok') : fut ? 'fut' : 'nao';
                return <span key={m} role="cell" className={`cob-d ${est}`} aria-label={`${c.nome}, ${mesCurto(m)}: ${x ? (x.conferida === false ? 'importada, total não bateu' : 'importada') : fut ? 'ainda não chegou' : 'não importada'}`}>{x ? (x.conferida === false ? '!' : '✓') : fut ? '' : '–'}</span>;
              })}
            </div>
          ))}
          <div className="dim hint">✓ importada · ! importada, mas o total não bateu com o banco · – ainda não importada</div>
        </div>
        <div className="lab">Todas as importações</div>
        {imps.length ? (
          <div className="list">
            {imps.map((x) => {
              const c = D.cartoes.find((k) => k.id === x.cartaoId);
              const parc = resumoParcelas(x);
              return (
                <button key={x.id} className="item imp-todas" onClick={() => c && openSheet(<FaturasSheet cartaoId={c.id} />)} disabled={!c}>
                  <div className="ico">{c ? <CartaoMini c={c} /> : null}</div>
                  <div className="m">
                    <div className="t">{x.venc ? `Fatura de ${mesCurto(monthKey(x.venc))}` : 'Fatura'}</div>
                    <div className="s">{c?.nome ?? 'Cartão removido'}{x.venc ? ` · venc. ${dm(x.venc)}` : ''} · {x.ids.length} {x.ids.length === 1 ? 'item' : 'itens'}
                      {x.conferida === true ? ' · ✓ bate com o banco' : x.conferida === false && x.totalBanco != null ? ` · ! banco diz ${brl(x.totalBanco)}` : ''}
                      {x.inferida ? ' · importada antes do histórico' : ` · enviada ${new Date(x.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`}</div>
                    {parc && <div className="s imp-parc">{parc}</div>}
                  </div>
                  <b className="v num">{brl(x.total)}</b>
                  <span className="chev" aria-hidden>›</span>
                </button>
              );
            })}
          </div>
        ) : <div className="empty">Nenhuma fatura importada ainda.</div>}
      </div>
    </div>
  );
}
