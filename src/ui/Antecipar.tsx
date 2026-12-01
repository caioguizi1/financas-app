/**
 * v2.65 · Quadro "parcelas em andamento" na compra parcelada no cartão: antecipar (quantas, quando, quanto
 * pagou) ou marcar como cancelada — e, se já foi feito, mostrar e permitir desfazer.
 */
import { useState } from 'react';
import { antecipar, desfazerAntecipacao, parcelasFuturas, planoAntecipacao } from '../lib/antecipar';
import { addDays, dm, today } from '../lib/dates';
import { brl, centsToStr } from '../lib/money';
import type { Lancamento } from '../lib/types';
import { closeSheet, getData, withUndo } from '../store';
import { Button, Chip, Stepper } from './Controls';
import { Ico } from './Ico';

const lerReais = (t: string) => { const n = Number(t.replace(/[^\d,]/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };

export function ParcelasEmAndamento({ lanc }: { lanc: Lancamento }) {
  const D = getData();
  const hoje = today();
  const [modo, setModo] = useState<null | 'antecipada' | 'cancelada'>(null);
  const [qtd, setQtd] = useState(1);
  const [quando, setQuando] = useState(hoje);
  const fut = parcelasFuturas(D, lanc, hoje).filter((e) => !lanc.fimParcelas || e.parcela!.i <= lanc.fimParcelas.ate);
  const n = lanc.parcelas ?? 1;
  const plano = modo ? planoAntecipacao(D, lanc, { motivo: modo, qtd, quando }, hoje) : null;
  const [pagoTxt, setPagoTxt] = useState<string | null>(null);
  const pago = pagoTxt == null ? plano?.valorSai ?? 0 : lerReais(pagoTxt);

  if (lanc.fimParcelas) {
    const f = lanc.fimParcelas;
    const saiu = n - f.ate;
    return (
      <div className="ep">
        <div className="ep-h"><Ico n="parcelas" size={18} /><b>{f.motivo === 'antecipada' ? (saiu === 1 ? `Parcela ${n}/${n} antecipada` : `${saiu} parcelas antecipadas (${f.ate + 1}/${n} a ${n}/${n})`) : `Cancelada a partir da ${f.ate + 1}/${n}`}</b></div>
        <div className="ep-s">{f.em ? `Em ${dm(f.em)}/${f.em.slice(2, 4)}` : `Na fatura de ${dm(f.venc)}`}{f.pago ? ` · pagou ${brl(f.pago)}` : ''}. {saiu === 1 && f.motivo === 'antecipada' ? 'Saiu da previsão.' : 'Saíram da previsão.'}
          {fut.length > 0 && <> {fut.length === 1 ? `Falta a ${fut[0].parcela!.i}/${n} (${brl(-fut[0].valor)}, fatura de ${dm(fut[0].venc!)}).` : `Faltam ${fut.length} (${brl(-fut.reduce((a, e) => a + e.valor, 0))}).`}</>}</div>
        <div className="ep-b"><Button kind="ghost" onClick={() => { closeSheet(); withUndo(f.motivo === 'antecipada' ? 'Antecipação desfeita' : 'Cancelamento desfeito', (d) => desfazerAntecipacao(d, lanc.id)); }}>Desfazer</Button></div>
      </div>
    );
  }
  if (!fut.length || !lanc.cartaoId) return null;
  const pagas = n - fut.length;
  const prox = fut[0];
  const resto = -fut.reduce((s, e) => s + e.valor, 0);
  const confirmar = () => {
    if (!modo) return;
    closeSheet();
    const qual = plano!.saem.length === 1 ? `${plano!.saem[0].parcela!.i}/${n}` : `${plano!.saem.length} parcelas`;
    withUndo(modo === 'antecipada' ? `${qual} antecipada${plano!.saem.length > 1 ? 's' : ''}${plano!.lancarCobranca ? ` · cobrança de ${brl(pago)} na fatura de ${dm(plano!.vencQuando!)}` : ''}` : `${qual} saíram da previsão`,
      (d) => antecipar(d, lanc.id, { motivo: modo, qtd, quando, ...(modo === 'antecipada' ? { pago } : {}) }, hoje));
  };
  return (
    <div className="ep">
      <div className="ep-h"><Ico n="parcelas" size={18} /><b>{pagas} de {n} parcelas já passaram</b></div>
      <div className="ep-s">{fut.length === 1 ? `Falta a ${prox.parcela!.i}/${n}` : `Faltam ${fut.length}, a partir da ${prox.parcela!.i}/${n}`} · {brl(resto)}{fut.length === 1 ? ` na fatura de ${dm(prox.venc!)}` : ''}</div>
      {!modo ? (
        <div className="ep-b">
          <Button kind="ghost" onClick={() => setModo('antecipada')}>Antecipei/quitei</Button>
          <Button kind="ghost" onClick={() => setModo('cancelada')}>Foi cancelada</Button>
        </div>
      ) : (
        <div className="ep-conf">
          {modo === 'antecipada' && fut.length > 1 && <div className="ep-q"><span>Quantas você antecipou?</span><Stepper value={qtd} min={1} max={fut.length} onChange={(v) => { setQtd(v); setPagoTxt(null); }} fmt={(v) => `${v}`} /></div>}
          {modo === 'antecipada' && <>
            <div className="ep-q"><span>Quando?</span>
              <div className="chips ep-datas">
                <Chip on={quando === hoje} onClick={() => setQuando(hoje)}>Hoje</Chip>
                <Chip on={quando === addDays(hoje, -1)} onClick={() => setQuando(addDays(hoje, -1))}>Ontem</Chip>
                <label className={`chip ${quando !== hoje && quando !== addDays(hoje, -1) ? 'on' : ''}`} style={{ position: 'relative' }}>
                  <Ico n="data" size={15} />{quando !== hoje && quando !== addDays(hoje, -1) ? `${dm(quando)}/${quando.slice(2, 4)}` : 'Outra data'}
                  <input type="date" value={quando} max={hoje} aria-label="Data da antecipação" onChange={(e) => e.target.value && setQuando(e.target.value)} className="date-overlay" />
                </label>
              </div>
            </div>
            <label className="ep-q"><span>Quanto pagou?</span>
              <span className="ep-valor"><small>R$</small><input inputMode="decimal" aria-label="Valor pago na antecipação" value={pagoTxt ?? centsToStr(plano!.valorSai)} onChange={(e) => setPagoTxt(e.target.value)} /></span>
            </label>
          </>}
          <div>{plano!.saem.length === 1 ? `A parcela ${plano!.saem[0].parcela!.i}/${n} (${brl(plano!.valorSai)}, fatura de ${dm(plano!.saem[0].venc!)}) sai da previsão.` : `As parcelas ${plano!.saem[0].parcela!.i}/${n} a ${n}/${n} (${brl(plano!.valorSai)}) saem da previsão.`}
            {plano!.ficam.length > 0 ? ` ${plano!.ficam.length === 1 ? `A ${plano!.ficam[0].parcela!.i}/${n} continua prevista.` : `Da ${plano!.ficam[0].parcela!.i}/${n} à ${plano!.ficam[plano!.ficam.length - 1].parcela!.i}/${n} continuam previstas.`}` : ''} As {pagas} já pagas ficam no histórico.</div>
          {modo === 'antecipada' && <div className="dim">{plano!.lancarCobranca
            ? `A cobrança de ${brl(pago)} entra na fatura que vence ${dm(plano!.vencQuando!)} (a do dia em que você antecipou).`
            : plano!.jaImportada ? `A cobrança já está na fatura de ${dm(plano!.vencQuando!)}, que você importou.` : `A cobrança já veio na fatura de ${dm(plano!.vencQuando!)}, que já passou — nada a lançar.`}</div>}
          {modo === 'cancelada' && <div className="dim">Se o banco estornou, o crédito entra quando você importar a fatura.</div>}
          <div className="ep-b">
            <Button onClick={confirmar} disabled={modo === 'antecipada' && plano!.lancarCobranca && pago <= 0}>Confirmar</Button>
            <Button kind="ghost" onClick={() => { setModo(null); setPagoTxt(null); setQtd(1); setQuando(hoje); }}>Voltar</Button>
          </div>
        </div>
      )}
    </div>
  );
}
