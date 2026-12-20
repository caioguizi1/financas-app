import { AnimatePresence, m } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CAT_IN, CAT_OUT, catE, catN } from '../lib/categories';
import { aprender, sugerir } from '../lib/smart';
import { SmartDesc, SmartHint } from '../ui/Smart';
import { addDays, dateOf, diaLabel, dm, mesCurto, monthKey, parse, today } from '../lib/dates';
import { cicloCartao, cicloDoVenc, fechaReal, outroCiclo, vencReal } from '../lib/engine';
import { brl, uid } from '../lib/money';
import type { Lancamento, Meio, Recorrente } from '../lib/types';
import { closeSheet, getData, mutate, restore, toast, withUndo, trocarSheet } from '../store';
import { Button, Chip, Segmented, Stepper } from '../ui/Controls';
import { AmountDisplay, Keypad, TecladoRecolhivel, useTeclado } from '../ui/Money';
import { useRascunho } from '../ui/Sheet';
import { SheetHeader } from '../ui/Sheet';
import { Expande } from '../ui/Expande';
import { ExtraSheet } from './Extras';
import { CartaoMini, Ico } from '../ui/Ico';
import { nomeExib } from '../ui/nome';
import { ehBruto } from '../lib/lojas';
import { CatGlyph } from '../ui/CatIco';
import { normalizar } from '../lib/smart';
import { DIAS_SEMANA, MES_CURTO, quando, type Freq } from '../lib/recorrencia';
import { Aviso } from '../ui/Aviso';
import { ParcelasEmAndamento } from '../ui/Antecipar';
import { lancamentosParecidos, type Parecido } from '../lib/repetido';
import { horaDeMs } from '../lib/hora';
import { filtrarNomes, indiceNomes, prefixoDigitado } from '../lib/sugestaoNome';

/** `inicial`: um lançamento NOVO já preenchido (ex.: vindo do simulador). */
export function QuickAdd({ lanc, inicial }: { lanc?: Lancamento; inicial?: Partial<Lancamento> }) {
  const novo = !lanc;
  const pre = lanc ?? inicial;
  const tec = useTeclado(false); // teclado só aparece ao tocar no valor (novo e edição)
  const D = getData();
  // compra importada: o campo mostra o nome legível; se não mexer, o texto original do banco fica salvo
  const nomeInicial = lanc?.desc ? nomeExib(lanc.desc) : '';
  const [l, setL] = useState<Lancamento>(() => (lanc ? { ...lanc, desc: nomeInicial } : { id: '', tipo: 'saida', valor: 0, cat: '', data: today(), cartaoId: null, parcelas: 1, desc: '', criado: 0, ...inicial }));
  const set = (p: Partial<Lancamento>) => setL((x) => ({ ...x, ...p }));
  // categoria escolhida à mão nesta tela? então a sugestão não sobrescreve.
  // Editando: mantém a categoria salva até você trocar o nome — aí a sugestão do nome novo vale.
  const [manual, setManual] = useState(false);
  const [parecidos, setParecidos] = useState<Parecido[] | null>(null); // v2.74: "parece que já foi lançado"

  const sug = useMemo(() => sugerir(l.desc, l.tipo, D.aprendido), [l.desc, l.tipo, D.aprendido]);
  // v2.75: autocompletar do nome (só em lançamento novo). O índice é montado quando você começa a digitar,
  // não na abertura da janela; depois, cada letra só filtra.
  const digitando = novo && !!l.desc.trim();
  const indice = useMemo(() => (digitando ? indiceNomes(D, l.tipo, today(), nomeExib) : null), [digitando, l.tipo, D.lancamentos]); // eslint-disable-line react-hooks/exhaustive-deps
  const [nomeEscolhido, setNomeEscolhido] = useState<string | null>(null);
  const nomesSug = indice && nomeEscolhido !== l.desc ? filtrarNomes(indice, l.desc) : [];

  const cats = useMemo(() => {
    const list = l.tipo === 'saida' ? CAT_OUT : CAT_IN;
    return [...list].sort((a, b) => (D.uso[b[0]] ?? 0) - (D.uso[a[0]] ?? 0));
  }, [l.tipo, D.uso]);
  const catEscolhida = l.cat && (l.cat === 'fatura' || cats.some((c) => c[0] === l.cat)) ? l.cat : '';
  const mudouNome = novo || normalizar(l.desc) !== normalizar(nomeInicial);
  const usaSug = !manual && !!sug && mudouNome;
  const cat = usaSug ? sug!.cat : catEscolhida || cats[0][0];
  const ico = sug && sug.cat === cat ? sug.ico || catE(cat) : manual && lanc?.ico && lanc.cat === cat ? lanc.ico : catE(cat);
  const chipsRef = useRef<HTMLDivElement>(null);
  // fileira de datas: o chip escolhido fica sempre à vista (centralizado), sem animação na abertura
  const datasRef = useRef<HTMLDivElement>(null);
  const datasPrimeira = useRef(true);
  const primeiraVez = useRef(true);
  useEffect(() => {
    // centraliza o chip escolhido só na faixa de chips. Na abertura, só se ele não estiver entre os primeiros
    // (que já aparecem), sem animação e logo no 1º quadro — não dá pra ver o movimento.
    const idx = cats.findIndex((c) => c[0] === cat);
    const centralizar = () => {
      const box = chipsRef.current, chip = box?.querySelector<HTMLElement>('.chip.on');
      if (box && chip) box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: primeiraVez.current ? 'auto' : 'smooth' });
      primeiraVez.current = false;
    };
    if (primeiraVez.current) {
      if (idx < 3) { primeiraVez.current = false; return; }
      // posiciona no 1º quadro, enquanto a janela ainda está subindo (antes: 380 ms depois, e a fileira "pulava")
      const r = requestAnimationFrame(centralizar);
      return () => cancelAnimationFrame(r);
    }
    centralizar();
  }, [cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const cartao = l.cartaoId ? D.cartoes.find((c) => c.id === l.cartaoId) : undefined;
  // forma de pagamento: Pix/débito sai na hora (sem parcelar); boleto e crédito podem parcelar; Pix parcelado sempre parcela
  const [meio, setMeio] = useState<Meio>(() => (pre?.cartaoId ? 'credito' : pre?.meio ?? 'pix'));
  const [parcEscolha, setParcEscolha] = useState((pre?.parcelas ?? 1) > 1);
  const [nParc, setNParc] = useState(Math.max(2, pre?.parcelas ?? 2));
  const [adiar, setAdiar] = useState(lanc?.adiar ?? 1);
  const [modoValor, setModoValor] = useState<'total' | 'parcela'>('total');
  // "Repete todo mês": vira um fixo no dia da data escolhida (só lançamentos seus, não os importados da fatura)
  const podeFixo = novo || !lanc?.importado;
  const [fixo, setFixo] = useState(false);
  const [freqFixo, setFreqFixo] = useState<Freq>('mensal');
  const podeParcelar = !fixo && (meio === 'boleto' || meio === 'credito');
  const parcelado = !fixo && (meio === 'pixparc' || (podeParcelar && parcEscolha));
  const parcelas = l.tipo === 'saida' && parcelado ? nParc : 1;
  const escolherMeio = (m: Meio, cartaoId: string | null = null) => { setMeio(m); set({ cartaoId }); };
  const total = parcelas > 1 && modoValor === 'parcela' ? l.valor * parcelas : l.valor;
  // coisa digitada e não salva? (novo: qualquer valor ou nome; edição: qualquer mudança) — fechar sem querer pergunta antes
  const assinatura = JSON.stringify([l, fixo, freqFixo, meio, parcEscolha, nParc, adiar, modoValor]);
  const assinatura0 = useRef(assinatura);
  useRascunho(novo ? l.valor > 0 || !!l.desc.trim() : assinatura !== assinatura0.current);
  const valorParcela = Math.floor(total / parcelas);

  // cronograma: quando cada parcela sai da conta (cartão = vencimento da fatura; boleto/Pix = mês a mês)
  const pd = parse(l.data);
  const desloc = !cartao && parcelado ? adiar : 0;
  const compraN = (i: number) => dateOf(pd.getFullYear(), pd.getMonth() + i + (cartao ? 0 : desloc), pd.getDate());
  // v2.66: no cartão, a parcela i cai i faturas depois da 1ª (igual ao motor) — não pela data + i meses
  const ciclo0 = cartao ? (l.fatura && l.cartaoId === cartao.id ? cicloDoVenc(cartao, l.fatura) : cicloCartao(cartao, l.data)) : null;
  const saida = (i: number) => (cartao ? vencReal(cartao, outroCiclo(cartao, ciclo0!, i)) : compraN(i));
  const fmtData = (iso: string) => `${dm(iso)}/${iso.slice(2, 4)}`;

  const t = today();
  // v2.53: em ordem de calendário (anteontem · ontem · hoje · amanhã), com hoje centralizado na fileira
  const datas: [string, string][] = [[addDays(t, -2), diaLabel(addDays(t, -2))], [addDays(t, -1), 'Ontem'], [t, 'Hoje'], [addDays(t, 1), 'Amanhã']];
  const outraData = !datas.some(([d]) => d === l.data);
  // não mexe no saldo: data antes do saldo informado e o valor sai/entra na conta nessa data (não cartão, não parcelado, não fixo)
  const antesDoSaldo = l.data < D.saldo.data && !fixo && !cartao && !(meio === 'pixparc');
  useLayoutEffect(() => {
    const box = datasRef.current, chip = box?.querySelector<HTMLElement>('.chip.on');
    if (box && chip) box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: datasPrimeira.current ? 'auto' : 'smooth' });
    datasPrimeira.current = false;
  }, [l.data]);

  const dFixo = parse(l.data);
  const diaFixo = dFixo.getDate();
  const recQuando = { freq: freqFixo === 'mensal' ? undefined : freqFixo, dia: diaFixo, semana: dFixo.getDay(), mes: dFixo.getMonth() + 1 } as const;
  const rotuloFixo = quando(recQuando);
  // já existe um fixo com esse nome? (evita contar duas vezes)
  const dupFixo = fixo && l.desc.trim() ? getData().recorrentes.find((x) => x.tipo === l.tipo && normalizar(x.desc) === normalizar(l.desc) && (!x.fim || x.fim >= monthKey(today()))) : undefined;
  const salvarFixo = () => {
    const meioRec: Meio = l.tipo !== 'saida' ? 'pix' : meio === 'credito' && l.cartaoId ? 'credito' : meio === 'boleto' ? 'boleto' : 'pix';
    const desc = l.desc.trim();
    // criado: novo = agora; transformando um lançamento seu = o momento dele (se veio antes do ajuste de saldo, já está no saldo)
    const rec: Recorrente = { id: uid(), criado: novo ? Date.now() : l.criado || Date.now(), tipo: l.tipo, desc: desc || catN(cat), cat, ico: ico !== catE(cat) ? ico : undefined, valor: l.valor, dia: diaFixo,
      ...(freqFixo === 'semanal' ? { freq: 'semanal', semana: recQuando.semana } : freqFixo === 'anual' ? { freq: 'anual', mes: recQuando.mes } : {}),
      inicio: monthKey(l.data), ...(l.tipo === 'saida' ? { meio: meioRec, cartaoId: meioRec === 'credito' ? l.cartaoId : null } : {}) };
    const before = getData();
    closeSheet();
    mutate((d) => ({ ...d,
      // editando um lançamento seu: ele vira o fixo (a ocorrência deste mês já é a do fixo, sem contar duas vezes)
      lancamentos: novo ? d.lancamentos : d.lancamentos.filter((x) => x.id !== l.id),
      recorrentes: [...d.recorrentes, rec],
      uso: { ...d.uso, [cat]: (d.uso[cat] ?? 0) + 1 },
      aprendido: desc ? aprender(d.aprendido ?? {}, desc, l.tipo, cat, rec.ico) : d.aprendido }));
    toast(`Fixo criado · ${rotuloFixo.toLowerCase()}`, () => restore(before));
  };
  const salvar = (mesmoAssim = false) => {
    if (!l.valor) return;
    if (fixo) return salvarFixo();
    const final: Lancamento = { ...l, valor: total, cat, ico: ico !== catE(cat) ? ico : undefined, desc: l.desc.trim(), cartaoId: l.tipo === 'saida' && meio === 'credito' ? l.cartaoId : null, parcelas,
      meio: l.tipo === 'saida' ? meio : undefined, adiar: !cartao && parcelas > 1 ? desloc : undefined };
    if (!final.hora) delete final.hora;
    // v2.74: lançamento novo muito parecido com um que já existe → pergunta antes ("lancei duas vezes?")
    if (novo && !mesmoAssim) {
      const ps = lancamentosParecidos(getData(), final);
      if (ps.length) { setParecidos(ps); return; }
    }
    closeSheet();
    if (novo) {
      const before = getData();
      final.id = uid();
      final.criado = Date.now();
      mutate((d) => ({ ...d, lancamentos: [...d.lancamentos, final], uso: { ...d.uso, [cat]: (d.uso[cat] ?? 0) + 1 }, aprendido: final.desc ? aprender(d.aprendido ?? {}, final.desc, final.tipo, cat, final.ico) : d.aprendido }));
      toast(parcelas > 1 ? `${parcelas}x de ${brl(valorParcela)} lançadas` : `${final.tipo === 'saida' ? 'Saída' : 'Entrada'} de ${brl(final.valor)} lançada`, () => restore(before));
    } else {
      const orig = lanc?.desc ?? '';
      // v2.61: um lançamento sem nome (aparecia como "Transporte") também pode ganhar nome — antes o
      // `!!orig` fazia o nome digitado ser descartado sem aviso
      const renomeou = final.desc !== nomeInicial;
      final.editado = Date.now(); // v2.69.1: só pro registro de lançamentos
      if (!renomeou) final.desc = orig; // não mexeu no nome: mantém o original do banco
      else delete final.importado; // o nome agora é seu: aparece exatamente como você digitou
      mutate((d) => ({
        ...d,
        lancamentos: d.lancamentos.map((x) => (x.id === final.id ? final : x)),
        aprendido: final.desc ? aprender(d.aprendido ?? {}, final.desc, final.tipo, cat, final.ico) : d.aprendido,
        // corrigiu o nome de uma compra do banco: vale pras próximas com o mesmo descritor
        nomes: renomeou && !!orig && lanc?.importado && ehBruto(orig) && final.desc ? { ...(d.nomes ?? {}), [normalizar(orig)]: final.desc } : d.nomes,
      }));
      toast('Atualizado');
    }
  };
  const apagar = () => {
    closeSheet();
    withUndo('Lançamento apagado', (d) => ({ ...d, lancamentos: d.lancamentos.filter((x) => x.id !== l.id) }));
  };

  return (
    <div className="sl">
      <SheetHeader title={novo ? 'Novo lançamento' : 'Editar lançamento'} onDelete={novo ? undefined : apagar} />
      <div className="sl-top">
      <Segmented
        value={l.tipo}
        onChange={(tipo) => { setManual(false); set({ tipo, cat: '', ...(tipo === 'entrada' ? { cartaoId: null, parcelas: 1 } : {}) }); }}
        options={[{ v: 'saida', label: 'Saída', tone: 'out' }, { v: 'entrada', label: 'Entrada', tone: 'in' }]}
      />
      <AmountDisplay value={l.valor} compact onClick={tec.abrir} ativo={tec.aberto} />
      </div>
      <div className="sl-mid" data-scroll>

      <SmartDesc value={l.desc} onChange={(desc) => set({ desc })} ico={ico} cat={cat} placeholder={l.tipo === 'saida' ? 'Com o quê? (ex: ração, uber, ifood)' : 'De onde veio? (ex: freela)'} />
      {nomesSug.length > 0 && (
        <div className="chips scroll nomes-sug" role="group" aria-label="Nomes que você já usou">
          <span className="nomes-sug-ico" aria-hidden><Ico n="historico" size={15} /></span>
          {nomesSug.map((x) => {
            const p = prefixoDigitado(x.nome, l.desc);
            // v2.75.1: o que falta completar em destaque; o que você já digitou mais discreto
            return (
              <button key={x.k} type="button" className="nome-sug" onClick={() => { setNomeEscolhido(x.nome); set({ desc: x.nome }); }}>
                {p ? <><span className="dig">{x.nome.slice(0, p)}</span>{x.nome.slice(p)}</> : x.nome}
              </button>
            );
          })}
        </div>
      )}
      <SmartHint sug={sug} aplicada={usaSug} atual={cat} onUsar={() => { setManual(true); set({ cat: sug!.cat }); }} />

      <div className="chips scroll" ref={chipsRef} style={{ marginTop: 10 }}>
        {cats.map(([k, e, n]) => <Chip key={k} on={cat === k} onClick={() => { setManual(true); set({ cat: k }); }}><CatGlyph cat={k} ico={e} />{n}</Chip>)}
      </div>

      {l.tipo === 'saida' && (
        <>
          <div className="lab">Como pagou</div>
          <div className="chips scroll">
            <Chip on={meio === 'pix'} onClick={() => escolherMeio('pix')}><Ico n="pix" size={16} />Pix / débito</Chip>
            {D.cartoes.map((c) => <Chip key={c.id} on={meio === 'credito' && l.cartaoId === c.id} onClick={() => escolherMeio('credito', c.id)}><CartaoMini c={c} />{c.nome}</Chip>)}
            <Chip on={meio === 'boleto'} onClick={() => escolherMeio('boleto')}><Ico n="boleto" size={16} />Boleto</Chip>
            <Chip on={meio === 'pixparc'} onClick={() => { setFixo(false); escolherMeio('pixparc'); }}><Ico n="pixparc" size={16} />Pix parcelado</Chip>
          </div>
          {/* linha de altura fixa: troca de forma de pagamento não faz a janela pular */}
          <div className="pay-row">
            {podeParcelar ? (
              <Segmented value={parcEscolha ? 'p' : 'v'} onChange={(v) => setParcEscolha(v === 'p')} options={[{ v: 'v', label: 'À vista' }, { v: 'p', label: 'Parcelado' }]} />
            ) : (
              <div className="pay-info">{fixo ? <><Ico n="fixo" size={16} />{meio === 'credito' && cartao ? `${rotuloFixo} na fatura do ${cartao.nome}` : meio === 'boleto' ? `Boleto · ${rotuloFixo.toLowerCase()}` : `Sai da sua conta · ${rotuloFixo.toLowerCase()}`}</> : meio === 'pix' ? <><Ico n="pix" size={16} />Sai na hora da sua conta · sem parcelas</> : <><Ico n="pixparc" size={16} />Cobrado mês a mês, fora do cartão</>}</div>
            )}
          </div>
          <AnimatePresence presenceAffectsLayout={false} initial={false}>
            {parcelado && (
              <Expande>
                <div className="row" style={{ marginTop: 12 }}>
                  <span className="mut small">Quantas vezes</span><span className="sp" />
                  <Stepper value={nParc} min={2} max={48} onChange={setNParc} fmt={(v) => `${v}x`} />
                </div>
                <div style={{ marginTop: 10 }}>
                  <Segmented value={modoValor} onChange={setModoValor} options={[{ v: 'total', label: 'Digitei o total' }, { v: 'parcela', label: 'Digitei a parcela' }]} />
                </div>
                {!cartao && (
                  <div style={{ marginTop: 10 }}>
                    <Segmented value={adiar} onChange={setAdiar} options={[{ v: 0, label: '1ª na data da compra' }, { v: 1, label: '1ª daqui 1 mês' }]} />
                  </div>
                )}
              </Expande>
            )}
          </AnimatePresence>
          <AnimatePresence presenceAffectsLayout={false} initial={false}>
            {(cartao || parcelas > 1) && l.valor > 0 && (
              <Expande className="cronograma">
                {cartao && (
                  <div className="cr-l">
                    {(() => { // v2.66.3: pela data real de fechamento (a do PDF, ou o dia do cadastro ajustado ao tamanho do mês)
                      const ant = outroCiclo(cartao, ciclo0!, -1), fechouAnt = fechaReal(cartao, ant);
                      const seguinte = !(l.fatura && l.cartaoId === cartao.id) && monthKey(fechouAnt) === monthKey(l.data) && fechouAnt <= l.data;
                      return seguinte
                        ? <><Ico n="cronograma" size={16} />Compra em {fmtData(l.data)} · a fatura do {cartao.nome} que vence {fmtData(vencReal(cartao, ant))} fechou em {dm(fechouAnt)}{' → '}<b>entra na seguinte</b>, que vence {fmtData(saida(0))}</>
                        : <><Ico n="cronograma" size={16} />Compra em {fmtData(l.data)} · {cartao.nome} fecha em {dm(fechaReal(cartao, ciclo0!))}{' → '}<b>entra na fatura que vence {fmtData(saida(0))}</b></>;
                    })()}
                  </div>
                )}
                {parcelas > 1 ? (
                  <div className="cr-l">
                    <b className="num">{parcelas}x de {brl(valorParcela)}</b> (total {brl(total)}) · 1ª em {fmtData(saida(0))}, {(() => { // v2.66: antecipada/cancelada → a última que fica e o que saiu
                      const f = l.fimParcelas && l.fimParcelas.ate < parcelas ? l.fimParcelas : null;
                      if (!f) return <>última em {fmtData(saida(parcelas - 1))}</>;
                      const saiu = parcelas - f.ate;
                      return <>{f.ate > 0 ? <>última em {fmtData(saida(f.ate - 1))} </> : null}({saiu === 1 ? `${parcelas}ª` : `${saiu} últimas`} {f.motivo === 'antecipada' ? (saiu === 1 ? 'antecipada' : 'antecipadas') : (saiu === 1 ? 'cancelada' : 'canceladas')})</>;
                    })()}
                  </div>
                ) : cartao ? <div className="cr-l">Sai da conta em <b>{fmtData(saida(0))}</b></div> : null}
              </Expande>
            )}
          </AnimatePresence>
        </>
      )}

      {/* v2.65: antecipar/cancelar as parcelas que faltam */}
      {lanc && lanc.id && (lanc.parcelas ?? 1) > 1 && lanc.cartaoId && <ParcelasEmAndamento lanc={lanc} />}

      <div className="chips scroll" ref={datasRef} style={{ marginTop: 12 }}>
        {datas.map(([d, n]) => <Chip key={d} on={l.data === d} onClick={() => set({ data: d })}>{n}</Chip>)}
        <label className={`chip ${outraData ? 'on' : ''}`} style={{ position: 'relative' }}>
          <Ico n="data" size={16} />{outraData ? dm(l.data) : 'Outra data'}
          <input type="date" value={l.data} onChange={(e) => e.target.value && set({ data: e.target.value })} className="date-overlay" />
        </label>
      </div>

      {/* v2.53: data antes do saldo conferido com o banco — não mexe no saldo (já está nele); avisar em vez de calar */}
      <AnimatePresence presenceAffectsLayout={false} initial={false}>
        {antesDoSaldo && (
          <Expande>
            <div className="data-aviso" role="note"><Ico n="info" size={16} /><span>Antes do saldo que você conferiu em <b>{dm(D.saldo.data)}</b>: esse valor já deve estar no saldo do banco, então entra só no histórico e <b>não muda o saldo</b>. Se ainda não caiu na conta, use <b>Hoje</b>.</span></div>
          </Expande>
        )}
      </AnimatePresence>

      {podeFixo && (
        <div className="ent-extra">
          <div className="lab">Isso se repete?</div>
          <div className="chips">
            <Chip on={fixo} onClick={() => { if (!fixo && meio === 'pixparc') setMeio('pix'); setFixo((v) => !v); }}><Ico n="fixo" size={16} />{fixo ? rotuloFixo : 'Repete (fixo)'}</Chip>
            {novo && l.tipo === 'entrada' && <Chip onClick={() => trocarSheet(<ExtraSheet rascunho={{ valor: l.valor, desc: l.desc, data: l.data }} />)}><CatGlyph cat="extra" ico="🎁" />13º, PLR, férias…</Chip>}
          </div>
          {fixo && (
            <>
              <div style={{ marginTop: 10 }}>
                <Segmented<Freq> value={freqFixo} onChange={setFreqFixo} options={[{ v: 'mensal', label: 'Todo mês' }, { v: 'semanal', label: 'Toda semana' }, { v: 'anual', label: 'Todo ano' }]} />
              </div>
              <div className="dim hint">
                Vira {l.tipo === 'saida' ? 'gasto' : 'recebimento'} fixo: {freqFixo === 'semanal' ? <>toda <b>{DIAS_SEMANA[recQuando.semana]}</b></> : freqFixo === 'anual' ? <>todo ano em <b>{diaFixo}/{MES_CURTO[recQuando.mes - 1]}</b></> : <>todo dia <b>{diaFixo}</b></>} (pela data acima), a partir de {mesCurto(monthKey(l.data))}
                {l.tipo === 'saida' && (meio === 'credito' && cartao ? `, na fatura do ${cartao.nome}` : meio === 'boleto' ? ', por boleto' : ', saindo da conta')}.
                {freqFixo !== 'semanal' && diaFixo > 28 && ' Nos meses mais curtos, cai no último dia.'} Você edita ou encerra em Fixos.
              </div>
              {dupFixo && <Aviso nivel="atencao" style={{ marginTop: 10 }}>Você já tem <b>{dupFixo.desc}</b> em Fixos ({brl(dupFixo.valor)}, {quando(dupFixo).toLowerCase()}). Se for o mesmo, não precisa criar outro: ele já conta todo período.</Aviso>}
            </>
          )}
        </div>
      )}
      </div>
      <div className="sl-foot">
      <TecladoRecolhivel aberto={tec.aberto} onOk={tec.fechar}><Keypad small value={l.valor} onChange={(valor) => set({ valor })} /></TecladoRecolhivel>
      <div className="actions tight">
        <Button disabled={!l.valor} onClick={() => salvar()}>{fixo ? (dupFixo ? 'Salvar outro fixo mesmo assim' : 'Salvar como fixo') : novo ? 'Lançar' : 'Salvar'}</Button>
      </div>
      </div>
      <AnimatePresence>
        {parecidos && <JaLancado ps={parecidos} onVoltar={() => setParecidos(null)} onNao={() => { setParecidos(null); closeSheet(); toast('Nada foi lançado'); }} onSim={() => { setParecidos(null); salvar(true); }} />}
      </AnimatePresence>
    </div>
  );
}

const quandoFoi = (p: Parecido) =>
  p.l.importado ? 'veio da importação da fatura'
    : p.minutos === undefined ? ''
      : p.minutos < 1 ? 'lançado agora há pouco'
        : p.minutos < 60 ? `lançado há ${p.minutos} min (às ${horaDeMs(p.l.criado!)})`
          : p.minutos < 24 * 60 && new Date(p.l.criado!).toDateString() === new Date().toDateString() ? `lançado hoje às ${horaDeMs(p.l.criado!)}`
            : `lançado em ${new Date(p.l.criado!).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${horaDeMs(p.l.criado!)}`;

/** v2.74 · "Parece que já foi lançado" — mostra o(s) parecido(s) e deixa escolher. O padrão (botão principal) é não lançar. */
function JaLancado({ ps, onVoltar, onNao, onSim }: { ps: Parecido[]; onVoltar: () => void; onNao: () => void; onSim: () => void }) {
  const D = getData();
  const pag = (x: Lancamento) => (x.tipo === 'entrada' ? 'entrada' : x.cartaoId ? D.cartoes.find((c) => c.id === x.cartaoId)?.nome ?? 'cartão' : x.meio === 'boleto' ? 'boleto' : 'Pix/débito');
  return (
    <m.div className="sair-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <m.div className="sair ja" role="alertdialog" aria-labelledby="ja-t" initial={{ y: 24 }} animate={{ y: 0 }} exit={{ y: 24 }} transition={{ type: 'spring', stiffness: 520, damping: 40 }}>
        <div id="ja-t" className="sair-t">Parece que já foi lançado</div>
        <div className="sair-s">{ps.length === 1 ? 'Achei um lançamento muito parecido' : `Achei ${ps.length} lançamentos muito parecidos`} (valor, data e forma de pagamento). Quer lançar de novo?</div>
        <div className="ja-lista">
          {ps.map((p) => (
            <div key={p.l.id} className="ja-it">
              <div className="ja-l1"><b>{nomeExib(p.l.desc) || catN(p.l.cat)}</b><b className="num">{brl(p.l.tipo === 'saida' ? -p.l.valor : p.l.valor)}</b></div>
              <div className="ja-l2">{dm(p.l.data)} · {pag(p.l)}{(p.l.parcelas ?? 1) > 1 ? ` · ${p.l.parcelas}x` : ''}{quandoFoi(p) ? ` · ${quandoFoi(p)}` : ''}</div>
            </div>
          ))}
        </div>
        <button className="btn primary" onClick={onNao}>Não lançar — já está lá</button>
        <button className="btn ghost" onClick={onSim}>Lançar mesmo assim</button>
        <button className="ja-voltar" onClick={onVoltar}>Voltar e editar</button>
      </m.div>
    </m.div>
  );
}
