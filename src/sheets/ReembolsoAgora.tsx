import { dm, MESL, today } from '../lib/dates';
import { brl } from '../lib/money';
import { desfazerReembolsoCaiu, marcarReembolsoCaiu, reembolsosDoMomento } from '../lib/reembolso';
import type { Recorrente } from '../lib/types';
import { useData, withUndo } from '../store';
import { Button } from '../ui/Controls';
import { ICheckCircle } from '../ui/Icons';

/**
 * v2.72 · No fixo com reembolso: "Já caiu" — o reembolso que está pra cair (até ~15 dias) passa a valer hoje e soma
 * no saldo agora, sem mexer no dia padrão (que segue sendo o último provável). Marcado há pouco: mostra e deixa desfazer.
 */
export function ReembolsoAgora({ rec }: { rec: Pick<Recorrente, 'id' | 'serie'> }) {
  const D = useData();
  const hoje = today();
  const { proximo, recente } = reembolsosDoMomento(D, rec, hoje);
  if (!proximo && !recente) return null;
  const mes = (mk: string) => MESL[+mk.slice(5) - 1];
  if (recente && !proximo) {
    return (
      <div className="agend reemb-ag ok">
        <div className="agend-t"><ICheckCircle size={16} /> Reembolso de {mes(recente.mk)} caiu {recente.data === hoje ? 'hoje' : `em ${dm(recente.data)}`}</div>
        <div className="agend-s">{brl(recente.valor)} · {recente.n} {recente.n === 1 ? 'sessão' : 'sessões'} — já está no saldo.</div>
        <div className="btn-row agend-b">
          <Button kind="ghost" onClick={() => withUndo('Voltou pra data prevista', (d) => desfazerReembolsoCaiu(d, recente.rec, recente.mk))}>Desfazer</Button>
        </div>
      </div>
    );
  }
  const p = proximo!;
  return (
    <div className="agend reemb-ag">
      <div className="agend-t">Reembolso de {mes(p.mk)} · {brl(p.valor)}</div>
      <div className="agend-s">Previsto até {p.data === hoje ? 'hoje' : dm(p.data)} · {p.n} {p.n === 1 ? 'sessão' : 'sessões'}. Se já caiu, ele passa a valer hoje e soma no saldo agora; o dia padrão continua o mesmo.</div>
      <div className="btn-row agend-b">
        <Button onClick={() => withUndo(`Reembolso de ${mes(p.mk)} somado hoje (${brl(p.valor, true)})`, (d) => marcarReembolsoCaiu(d, p.rec, p.mk, hoje, Date.now()))}>Já caiu</Button>
      </div>
    </div>
  );
}
