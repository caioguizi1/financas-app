import { AnimatePresence, m } from 'motion/react';
import { useMemo, useState } from 'react';
import { CAT_IN, CAT_OUT, catE, catN } from '../lib/categories';
import { dm, mesCurto, today } from '../lib/dates';
import { faixaParc, parcCurta, parcLonga } from '../lib/parcelaTexto';
import { acertarSeus, analisar, aplicarFimParcelas, comDatasDoPDF, conferirParcelas, juntasDeCompraExistente, proximasFaltando, seusSemPar, valorNaFatura, type EscolhaParcela, encaixar, lerArquivo, marcarAdiados, paraLancamentos, preparar, type Item, type MetaFatura, type TipoImport } from '../lib/importar';
import { cicloDoVenc } from '../lib/engine';
import type { Cartao, Data } from '../lib/types';
import { registrar } from '../lib/importacoes';
import { brl, uid } from '../lib/money';
import { provaveisMensalidades, type Provavel } from '../lib/mensalidade';
import { fixoDoLancamento } from '../lib/insights';
import { aprender, normalizar } from '../lib/smart';
import { closeSheet, getData, restore, mutate, toast } from '../store';
import { Button, Chip, Segmented } from '../ui/Controls';
import { SheetHeader } from '../ui/Sheet';
import { Expande } from '../ui/Expande';
import { spring } from '../ui/motion';
import { CartaoMini, Ico } from '../ui/Ico';
import { Aviso } from '../ui/Aviso';
import { CatGlyph, CatTile } from '../ui/CatIco';
import { nomeExib } from '../ui/nome';
import { ICalendar } from '../ui/Icons';

const MOTIVO: Record<string, string> = { duplicado: 'já lançado', provavel: 'parece já lançado — confira acima', parcela: 'parcela de compra já importada', fixo: 'já é fixo', pagamento: 'pagamento da fatura', entrada: 'estorno/crédito' };
const fmt = (iso: string) => `${dm(iso)}/${iso.slice(2, 4)}`;

/** Importar fatura do cartão ou extrato (opcional). */
/** Os dados com as datas reais desta fatura (do PDF) no cartão — pra comparar parcelas pelo vencimento certo. */
function comDatasDaFatura(D: Data, c: Cartao | undefined, meta: MetaFatura): Data {
  if (!c || !meta.vencimento) return D;
  return { ...D, cartoes: D.cartoes.map((x) => (x.id === c.id ? comDatasDoPDF(x, meta.vencimento, meta.fechamento) : x)) };
}

export function ImportarSheet({ cartaoId }: { cartaoId?: string }) {
  const D = getData();
  const [tipo, setTipo] = useState<TipoImport>(cartaoId || D.cartoes.length ? 'fatura' : 'extrato');
  const [cid, setCid] = useState(cartaoId ?? D.cartoes[0]?.id);
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState('');
  const [lendo, setLendo] = useState(false);
  // v2.64: o típico agora é o à vista e não vem marcado (um mês fora do normal não vira a previsão)
  const [usarTipico, setUsarTipico] = useState(false);
  const [escolhas, setEscolhas] = useState<Record<string, EscolhaParcela>>({});
  const [meta, setMeta] = useState<MetaFatura>({});
  const [nomeArquivo, setNomeArquivo] = useState<string>();
  const [ajustarDias, setAjustarDias] = useState(false);
  const [catAberta, setCatAberta] = useState<string | null>(null);
  /** itens que você marcou "Todo mês? Virar fixo" (pela chave do nome) */
  const [virarFixo, setVirarFixo] = useState<Set<string>>(() => new Set());
  // v2.73 · conferência com o que você lançou: "é a mesma" usa o valor/data do banco; sem par → manter ou apagar
  const [usarBanco, setUsarBanco] = useState(true);
  // v2.73.1: o seu sem par vai pra próxima fatura (esta já fechou) — ou sai, se for repetido
  const [semParEsc, setSemParEsc] = useState<Record<string, 'proxima' | 'apagar'>>({});
  const cartao = tipo === 'fatura' ? D.cartoes.find((c) => c.id === cid) : undefined;

  const escolher = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.csv,.ofx,.pdf,.txt,text/csv,application/pdf,application/x-ofx';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      setErro(''); setLendo(true);
      try {
        const texto = f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf'
          ? await (await import('../lib/pdfTexto')).textoDoPDF(f)
          : await f.text();
        const lido = lerArquivo(f.name, texto, today());
        if (!lido.linhas.length) throw new Error('vazio');
        // fatura em PDF diz de qual banco é: escolhe o cartão certo sozinho
        let alvo = cartao;
        if (tipo === 'fatura' && lido.meta.banco) {
          const b = normalizarNome(lido.meta.banco);
          alvo = getData().cartoes.find((c) => normalizarNome(c.nome).includes(b) || b.includes(normalizarNome(c.nome))) ?? cartao;
          if (alvo) setCid(alvo.id);
        }
        setMeta(lido.meta);
        setNomeArquivo(f.name);
        setItens(preparar(comDatasDaFatura(getData(), alvo, lido.meta), lido.linhas, tipo, alvo && tipo === 'fatura' ? comDatasDoPDF(alvo, lido.meta.vencimento, lido.meta.fechamento) : alvo, tipo === 'fatura' ? lido.meta.vencimento : undefined));
      } catch {
        setErro('Não consegui ler esse arquivo. Tente exportar em CSV ou OFX pelo app do banco — ou continue lançando à mão, que funciona igual.');
      } finally { setLendo(false); }
    };
    inp.click();
  };

  const a = useMemo(() => (itens ? analisar(itens, today(), cartao, meta) : null), [itens, cartao, meta]);
  // v2.64: conferência das parcelas que o app esperava nesta fatura
  const confParc = useMemo(() => (itens && tipo === 'fatura' && cartao && meta.vencimento
    ? conferirParcelas(comDatasDaFatura(getData(), cartao, meta), comDatasDoPDF(cartao, meta.vencimento, meta.fechamento), meta.vencimento, itens) : null), [itens, tipo, cartao, meta]);
  const escolhaDe = (p: { lanc: { id: string }; sugestao?: EscolhaParcela }) => escolhas[p.lanc.id] ?? p.sugestao;
  // v2.65: parcelas que continuam mas o banco não lista em "próximas faturas" (antecipada/cancelada)
  const faltandoProx = useMemo(() => (itens && tipo === 'fatura' ? proximasFaltando(itens, meta.proximas) : []), [itens, tipo, meta.proximas]);
  const escolhaProx = (i: Item): EscolhaParcela => escolhas['p:' + i.id] ?? 'antecipada';
  const temConferencia = (!!confParc && (confParc.vieram.length > 0 || confParc.naoVieram.length > 0)) || faltandoProx.length > 0;
  const incluidos = itens?.filter((i) => i.incluir) ?? [];

  // dias de fechamento/vencimento que a fatura informa (quando diferem do cadastro)
  const diaFecha = meta.fechamento ? +meta.fechamento.slice(8) : undefined;
  const diaVence = meta.vencimento ? +meta.vencimento.slice(8) : undefined;
  // v2.59: por padrão as datas do PDF valem SÓ pra esta fatura (o banco muda pelo calendário); marcando
  // "o banco mudou o dia de vez", vira o novo dia normal do cartão (como era antes desta versão)
  const comDatas = cartao && tipo === 'fatura' ? comDatasDoPDF(cartao, meta.vencimento, meta.fechamento) : cartao;
  const datasDesta = comDatas && meta.vencimento ? comDatas.datas?.[cicloDoVenc(comDatas, meta.vencimento)] : undefined;
  const difDias = !!cartao && !!datasDesta;
  const cartaoFinal: Cartao | undefined = !cartao ? cartao : ajustarDias && difDias
    ? (({ datas: _d, ...c }) => ({ ...c, fechamento: diaFecha ?? cartao.fechamento, vencimento: diaVence ?? cartao.vencimento }))(cartao)
    : comDatas;

  // v2.73 · conferência com o que você lançou à mão
  const lancDe = (id?: string) => (id ? D.lancamentos.find((l) => l.id === id) : undefined);
  const iguais = (itens ?? []).filter((i) => i.motivo === 'duplicado' && !lancDe(i.jaLancado)?.importado).length;
  const provaveis = (itens ?? []).filter((i) => i.motivo === 'provavel');
  const semPar = useMemo(() => (tipo === 'fatura' && cartaoFinal && meta.vencimento && itens ? seusSemPar(D, itens, cartaoFinal, meta.vencimento) : []), [tipo, cartaoFinal, meta.vencimento, itens, D]);

  // como a importação se encaixa no que já existe (valores informados à mão nas faturas seguintes)
  const plano = useMemo(() => {
    if (!itens) return null;
    const D0 = getData();
    // v2.72.2: parcelas cobradas juntas de uma compra que já estava no app → cobrança nesta fatura (+ para, se veio a última)
    const juntas = tipo === 'fatura' && cartaoFinal && meta.vencimento ? juntasDeCompraExistente(D0, itens, cartaoFinal, meta.vencimento) : { escolhas: [], cobrancas: [] };
    const novos = [...paraLancamentos(itens, tipo, cartaoFinal, meta.vencimento, new Map(faltandoProx.filter((i) => i.incluir).map((i) => [i.id, escolhaProx(i)]))), ...juntas.cobrancas];
    if (tipo !== 'fatura' || !cartaoFinal || !meta.vencimento) return { novos, escolhasJuntas: juntas.escolhas, lancamentos: [...D0.lancamentos, ...novos], reajustes: [] };
    const base = { ...D0, cartoes: D0.cartoes.map((c) => (c.id === cartaoFinal.id ? cartaoFinal : c)) };
    return { novos, escolhasJuntas: juntas.escolhas, ...encaixar(base, novos, cartaoFinal, meta.vencimento) };
  }, [itens, tipo, cartaoFinal, meta.vencimento, faltandoProx, escolhas]); // eslint-disable-line react-hooks/exhaustive-deps

  // prováveis mensalidades: o que, somado ao que já está no app, aparece 1×/mês com valor e dia estáveis em 2 meses seguidos
  const mensais = useMemo(() => {
    if (!plano) return new Map<string, Provavel>();
    const chavesNovas = new Set(plano.novos.filter((l) => l.tipo === 'saida').map((l) => normalizar(l.desc)));
    const ps = provaveisMensalidades({ ...getData(), lancamentos: plano.lancamentos }, today());
    return new Map(ps.filter((p) => chavesNovas.has(p.chave)).map((p) => [p.chave, p]));
  }, [plano]);

  // compras que já estavam no app e chegam agora com a marca FIN (adiada)
  const recuperaveis = useMemo(() => {
    if (!itens) return 0;
    const ja = new Set(getData().lancamentos.filter((l) => l.adiado).map((l) => l.id));
    return new Set(itens.filter((i) => i.adiado && i.jaLancado && !ja.has(i.jaLancado)).map((i) => i.jaLancado)).size;
  }, [itens]);

  const importar = () => {
    if (!itens) return;
    if (!plano) return;
    const escolhasFinais = [...(confParc?.naoVieram ?? []).map((p) => ({ id: p.lanc.id, i: p.i, escolha: escolhaDe(p) ?? 'depois' as EscolhaParcela })),
      // já no app e o banco não lista a próxima: para nesta parcela (i+1 em diante saem)
      ...faltandoProx.filter((i) => !i.incluir && i.jaLancado).map((i) => ({ id: i.jaLancado!, i: i.parcela!.i + 1, escolha: escolhaProx(i) })),
      ...plano.escolhasJuntas];
    const before = getData();
    const novos = plano.novos;
    // v2.73.1: os seus que casaram ficam nesta fatura (e, se pedido, com o valor/data do banco); sem par → próxima ou saem
    const escSemPar = Object.fromEntries(semPar.map((l) => [l.id, semParEsc[l.id] ?? 'proxima'])) as Record<string, 'proxima' | 'apagar'>;
    const acerto = (lancs: Data['lancamentos']) => (tipo === 'fatura' && cartaoFinal && meta.vencimento ? acertarSeus(lancs, itens, cartaoFinal, meta.vencimento, usarBanco, escSemPar) : { lancamentos: lancs, antes: [], apagados: [] });
    const previa = acerto(before.lancamentos);
    const ajustados = previa.antes, apagados = previa.apagados;
    mutate((d) => {
      let mem = d.aprendido ?? {};
      for (const l of novos) if (l.desc) mem = aprender(mem, l.desc, l.tipo, l.cat, l.ico);
      const nd: Data = {
        ...d,
        lancamentos: acerto(aplicarFimParcelas(marcarAdiados(plano.lancamentos, itens, meta.vencimento), escolhasFinais, meta.vencimento ?? today())).lancamentos,
        aprendido: mem,
        cartoes: cartaoFinal ? d.cartoes.map((c) => {
          if (c.id !== cartaoFinal.id) return c;
          if (usarTipico && a && a.tipicoSugerido > 0) { const { estimativaModo: _m, ...sem } = cartaoFinal; return { ...sem, estimativa: a.tipicoSugerido }; }
          return { ...cartaoFinal, estimativa: c.estimativa, ...(c.estimativaModo ? { estimativaModo: c.estimativaModo } : {}) };
        }) : d.cartoes,
      };
      // marcados como mensalidade: viram fixo a partir do mês seguinte ao desta cobrança (que entra agora como lançamento)
      for (const k of virarFixo) {
        const l = novos.filter((x) => x.tipo === 'saida' && normalizar(x.desc) === k).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
        if (l && mensais.has(k)) nd.recorrentes = [...nd.recorrentes, fixoDoLancamento(l, today(), uid())];
      }
      if (!novos.length && !confParc?.vieram.length && !confParc?.naoVieram.length && !ajustados.length && !apagados.length) return nd; // só recuperou a marca de adiadas: não é uma importação nova
      // histórico: qual fatura foi enviada pra qual cartão, e se bateu com o banco
      const conf = a?.conferencia;
      return registrar(nd, {
        tipo, cartaoId: cartaoFinal?.id, venc: meta.vencimento, fechamento: meta.fechamento, arquivo: nomeArquivo,
        total: a?.total ?? 0, totalBanco: conf?.banco, conferida: conf ? Math.abs(conf.lido - conf.banco) <= 100 : undefined,
        ids: novos.map((l) => l.id),
        ...(escolhasFinais.some((e) => e.escolha === 'duplicada') || apagados.length ? { removidos: [...getData().lancamentos.filter((l) => escolhasFinais.some((e) => e.escolha === 'duplicada' && e.id === l.id)), ...apagados] } : {}),
        ...(ajustados.length ? { ajustados } : {}),
        ...(confParc && (confParc.vieram.length || confParc.naoVieram.length || faltandoProx.length) ? { parcelas: {
          vieram: confParc.vieram.length,
          naoVieram: [...confParc.naoVieram.map((p) => ({ id: p.lanc.id, desc: p.lanc.desc, i: p.i, n: p.n, valor: p.valor, escolha: escolhaDe(p) ?? 'depois' })),
            ...faltandoProx.map((i) => ({ id: i.jaLancado ?? i.id, desc: (i.jaLancado && getData().lancamentos.find((l) => l.id === i.jaLancado)?.desc) || i.desc, i: i.parcela!.i + 1, n: i.parcela!.n, valor: Math.abs(i.valor), escolha: escolhaProx(i) }))],
        } } : {}),
      });
    });
    closeSheet();
    const adiadas = recuperaveis ? ` · ${recuperaveis} ${recuperaveis === 1 ? 'compra marcada' : 'compras marcadas'} como pulada${recuperaveis === 1 ? '' : 's'}` : '';
    const nFixos = [...virarFixo].filter((k) => mensais.has(k)).length;
    const fixosTxt = nFixos ? ` · ${nFixos} ${nFixos === 1 ? 'virou fixo' : 'viraram fixos'}` : '';
    const nFim = escolhasFinais.filter((e) => e.escolha !== 'depois').length + faltandoProx.filter((i) => i.incluir && escolhaProx(i) !== 'depois').length;
    const nDup = escolhasFinais.filter((e) => e.escolha === 'duplicada').length;
    const fimTxt = (nFim - nDup ? ` · ${nFim - nDup} ${nFim - nDup === 1 ? 'parcelado encerrado' : 'parcelados encerrados'}` : '') + (nDup ? ` · ${nDup} ${nDup === 1 ? 'compra repetida apagada' : 'compras repetidas apagadas'}` : '');
    // v2.73.2: o que a conferência com os seus lançamentos fez (atualizou / mandou pra próxima / apagou)
    const nAtual = !usarBanco ? 0 : previa.antes.filter((l) => itens.some((i) => i.jaLancado === l.id && i.motivo === 'provavel' && !i.incluir)).length;
    const nProx = semPar.filter((l) => escSemPar[l.id] === 'proxima').length;
    const seusTxt = (nAtual ? ` · ${nAtual} ${nAtual === 1 ? 'sua atualizada' : 'suas atualizadas'} com o valor do banco` : '') + (nProx ? ` · ${nProx} pra próxima fatura` : '') + (apagados.length ? ` · ${apagados.length} ${apagados.length === 1 ? 'repetida apagada' : 'repetidas apagadas'}` : '');
    const nNovos = `${novos.length} ${novos.length === 1 ? 'lançamento importado' : 'lançamentos importados'}`;
    const msg = !novos.length && !recuperaveis && temConferencia ? `Conferência salva${fimTxt}${seusTxt}`
      : novos.length || nFim ? `${nNovos}${adiadas}${fixosTxt}${fimTxt}${seusTxt}`
      : recuperaveis ? `${recuperaveis} ${recuperaveis === 1 ? 'compra marcada' : 'compras marcadas'} como pulada${recuperaveis === 1 ? '' : 's'}${seusTxt}`
        : `Conferência salva${fimTxt}${seusTxt}`;
    toast(msg, () => restore(before));
  };

  const alternar = (id: string) => setItens((xs) => xs!.map((i) => (i.id === id ? { ...i, incluir: !i.incluir } : i)));
  const marcarMesma = (id: string, mesma: boolean) => setItens((xs) => xs!.map((i) => (i.id === id ? { ...i, incluir: !mesma } : i)));
  const mudarCat = (id: string, cat: string) => { setItens((xs) => xs!.map((i) => (i.id === id ? { ...i, cat, ico: catE(cat) } : i))); setCatAberta(null); };

  // ---------- passo 1: escolher ----------
  if (!itens) {
    return (
      <div className="sl">
        <SheetHeader title="Importar" />
        <div className="sl-mid" data-scroll>
          <div className="imp-opc"><Ico n="info" size={16} />Opcional: um atalho pra preencher mais rápido. O Fluxo funciona igual lançando à mão.</div>
          <Segmented value={tipo} onChange={setTipo} options={[{ v: 'fatura', label: 'Fatura do cartão' }, { v: 'extrato', label: 'Extrato da conta' }]} />
          {tipo === 'fatura' && (
            D.cartoes.length ? (
              <>
                <div className="lab">De qual cartão?</div>
                <div className="chips scroll">{D.cartoes.map((c) => <Chip key={c.id} on={c.id === cid} onClick={() => setCid(c.id)}><CartaoMini c={c} />{c.nome}</Chip>)}</div>
              </>
            ) : <div className="pay-info" style={{ marginTop: 12, height: 'auto', padding: 12 }}>Cadastre um cartão em Ajustes antes de importar uma fatura.</div>
          )}
          <button className="imp-drop" onClick={escolher} disabled={lendo || (tipo === 'fatura' && !cartao)}>
            <span className="imp-ico">{lendo ? <Ico n="carregando" size={30} className="spin" /> : <Ico n="arquivo" size={30} />}</span>
            <b>{lendo ? 'Lendo o arquivo…' : 'Escolher arquivo'}</b>
            <span className="mut small">CSV, OFX ou PDF exportado do app do banco</span>
          </button>
          {erro && <Aviso nivel="atencao" style={{ marginTop: 12 }}>{erro}</Aviso>}
          <div className="imp-dicas">
            <div><Ico n="privado" size={16} />O arquivo é lido só no seu celular — nada é enviado.</div>
            <div><Ico n="parcelas" size={16} />Parcelas como "PARC 03/10" viram as 7 parcelas restantes nos meses seguintes.</div>
            <div><Ico n="semDuplicar" size={16} />O que você já lançou, os fixos e o pagamento da fatura são reconhecidos e não duplicam.</div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- passo 2: revisar + análise ----------
  return (
    <div className="sl">
      <SheetHeader title={tipo === 'fatura' ? `Fatura · ${cartao?.nome}` : 'Extrato'} />
      <div className="sl-mid" data-scroll>
        {tipo === 'fatura' && meta.vencimento && (
          <div className={`imp-venc ${meta.vencimento < today() ? 'passada' : ''}`}>
            <b>{meta.vencimento < today() ? `Fatura que venceu em ${fmt(meta.vencimento)}` : `Fatura que vence em ${fmt(meta.vencimento)}`}</b>
            <span>{meta.fechamento && !difDias ? `Fechou em ${fmt(meta.fechamento)}. ` : ''}{meta.vencimento < today()
              ? 'Já foi paga: entra como histórico e não mexe no saldo de hoje. As parcelas que continuam caem sozinhas nas próximas faturas.'
              : 'Ainda vai sair da conta: entra na previsão no dia do vencimento.'}</span>
          </div>
        )}
        {a && (a.conferencia || a.confProxima || a.confRestante) && (
          <div className="imp-conf">
            {a.conferencia && <Conf ok={Math.abs(a.conferencia.lido - a.conferencia.banco) <= 100} t={Math.abs(a.conferencia.lido - a.conferencia.banco) <= 100 ? `Soma das compras confere com o banco (${brl(a.conferencia.banco)})` : `Li ${brl(a.conferencia.lido)}, o banco diz ${brl(a.conferencia.banco)} — algum item pode não ter sido lido`} />}
            {a.confProxima && <Conf ok={Math.abs(a.confProxima.calc - a.confProxima.banco) <= Math.max(100, a.confProxima.banco * 0.01)} t={`Parcelas na próxima fatura: ${brl(a.confProxima.calc)} (banco: ${brl(a.confProxima.banco)})`} />}
            {a.confRestante && <Conf ok={Math.abs(a.confRestante.calc - a.confRestante.banco) <= Math.max(100, a.confRestante.banco * 0.02)} t={`Parcelas futuras no total: ${brl(a.confRestante.calc)} (banco: ${brl(a.confRestante.banco)})`} />}
          </div>
        )}
        {difDias && cartao && (
          <div className="imp-datas">
            <div className="imp-datas-h"><ICalendar size={18} /><b>Datas desta fatura</b></div>
            <div className="imp-datas-l">
              {meta.fechamento && <span>Fecha <b>{dm(meta.fechamento)}</b>{diaFecha !== cartao.fechamento ? <em> (normal: dia {cartao.fechamento})</em> : null}</span>}
              {meta.vencimento && <span>Vence <b>{dm(meta.vencimento)}</b>{diaVence !== cartao.vencimento ? <em> (normal: dia {cartao.vencimento})</em> : null}</span>}
            </div>
            <div className="imp-datas-s">{ajustarDias
              ? <>Daqui pra frente o {cartao.nome} fecha dia <b>{diaFecha ?? cartao.fechamento}</b> e vence dia <b>{diaVence ?? cartao.vencimento}</b>.</>
              : <>Vale só pra esta fatura: sai da conta em <b>{meta.vencimento ? dm(meta.vencimento) : ''}</b>. As próximas continuam no dia {cartao.vencimento}.</>}</div>
            <label className="imp-opt imp-datas-o"><input type="checkbox" checked={ajustarDias} onChange={(e) => setAjustarDias(e.target.checked)} />
              <span>O banco mudou o dia de vez: usar fecha {diaFecha ?? cartao.fechamento} · vence {diaVence ?? cartao.vencimento} daqui pra frente</span></label>
          </div>
        )}
        {plano && plano.reajustes.length > 0 && (
          <div className="imp-conf">
            {plano.reajustes.map((r) => (
              <Conf key={r.venc} ok t={`Fatura de ${mesCurto(r.venc.slice(0, 7))}: o valor que você informou à mão já incluía ${brl(r.antes - r.depois)} destas parcelas — descontei pra não contar em dobro`} />
            ))}
          </div>
        )}
        {a && (
          <div className="imp-an">
            {/* v2.72.2: em destaque, o total da fatura como o banco mostra (compras − estornos/créditos); antes era só
                as compras, e com estornos parecia que o app somava errado (4.329 × 4.120 no PDF) */}
            {tipo === 'fatura' && a.creditos > 0 ? (
              <>
                <div className="imp-tot"><span className="mut">Total da fatura</span><b className="num">{brl(a.total - a.creditos)}</b></div>
                {meta.totalFatura != null && <div className={`imp-banco ${Math.abs(a.total - a.creditos - meta.totalFatura) <= 100 ? 'ok' : ''}`}>{Math.abs(a.total - a.creditos - meta.totalFatura) <= 100 ? '✓ Igual ao total do PDF' : `No PDF: ${brl(meta.totalFatura)} (inclui saldo da fatura anterior)`}</div>}
                <div className="imp-split"><span>Compras <b className="num">{brl(a.total)}</b></span><span>Estornos/créditos <b className="num pos">−{brl(a.creditos)}</b></span></div>
              </>
            ) : (
              <div className="imp-tot"><span className="mut">{tipo === 'fatura' ? 'Compras na fatura' : 'Total de saídas'}</span><b className="num">{brl(a.total)}</b></div>
            )}
            <div className="imp-split"><span>À vista <b className="num">{brl(a.avista)}</b></span><span>Parcelas <b className="num">{brl(a.total - a.avista)}</b></span></div>
            <div className="lab">Onde foi o dinheiro</div>
            {a.porCategoria.slice(0, 5).map((c) => (
              <div key={c.cat} className="imp-cat">
                <span><CatGlyph cat={c.cat} />{catN(c.cat)}</span>
                <div className="imp-bar"><m.i initial={{ width: 0 }} animate={{ width: `${Math.max(4, c.pct * 100)}%` }} transition={spring} /></div>
                <span className="num">{brl(c.valor)}</span>
              </div>
            ))}
            {a.parcelados.length > 0 && (
              <>
                <div className="lab">Já comprometido nas próximas faturas</div>
                <div className="imp-meses">
                  {a.proximosMeses.filter((x) => x.valor > 0).map((x) => <div key={x.mes}><span className="mut">{mesCurto(x.mes)}</span><b className="num">{brl(x.valor)}</b></div>)}
                </div>
                <div className="dim hint">{a.parcelados.length} {a.parcelados.length === 1 ? 'compra parcelada continua' : 'compras parceladas continuam'} — entram sozinhas nas próximas faturas.</div>
              </>
            )}
            {a.assinaturas.length > 0 && <div className="dim hint"><Ico n="assinatura" size={16} />Assinaturas nesta fatura: {a.assinaturas.map((i) => i.desc).join(', ')}. Vale cadastrar como fixo no cartão.</div>}
            {cartao && (cartao.estimativa && !cartao.estimativaModo
              ? <div className="dim hint">Gasto típico à vista do {cartao.nome}: {brl(cartao.estimativa)} (esta fatura: {brl(a.avistaTipico)} à vista). Ajuste em Editar cartão se mudou.</div>
              : a.tipicoSugerido > 0 && <div className="tip-box">
                <label className="imp-opt"><input type="checkbox" checked={usarTipico} onChange={(e) => setUsarTipico(e.target.checked)} />
                  <span>{cartao.estimativaModo === 'total'
                    ? <>Trocar o gasto típico do {cartao.nome} ({brl(cartao.estimativa!)}, total com parcelas) por <b>{brl(a.tipicoSugerido)}</b> à vista</>
                    : <>Usar <b>{brl(a.tipicoSugerido)}</b> como gasto típico <b>à vista</b> do {cartao.nome}</>}</span></label>
                <div className="dim hint tip-s">Esta fatura: {brl(a.total - a.avistaTipico)} em parcelas e fixos + {brl(a.avistaTipico)} à vista. As parcelas já entram sozinhas; o típico prevê só as compras à vista. Mês fora do normal? Deixe desmarcado.</div>
              </div>
            )}
          </div>
        )}

        {(iguais > 0 || provaveis.length > 0 || semPar.length > 0) && (
          <div className="rep">
            <div className="rep-h"><Ico n="semDuplicar" size={18} /><b>Conferência com o que você lançou</b></div>
            {iguais > 0 && <div className="rep-ok"><span className="cp-i ok">✓</span>{iguais} {iguais === 1 ? 'compra já estava lançada' : 'compras já estavam lançadas'} (mesmo valor e data) — não {iguais === 1 ? 'entra' : 'entram'} de novo</div>}
            {provaveis.length > 0 && (
              <>
                <div className="rep-warn"><span className="cp-i warn">!</span>{provaveis.length} {provaveis.length === 1 ? 'parece já lançada' : 'parecem já lançadas'} — confira</div>
                {provaveis.map((i) => {
                  const x = lancDe(i.jaLancado);
                  return (
                    <div key={i.id} className="rep-row">
                      <div className="rep-row-t"><span>{nomeExib(i.desc)} <span className="dim">· {dm(i.data)}</span></span><b className="num">{brl(-i.valor)}</b></div>
                      {i.adiado && <div className="rep-pul">Compra pulada (Pula Compra): voltou nesta fatura com o valor corrigido. “É a mesma” traz a sua pra esta fatura, com o valor do banco.</div>}
                      {x && <div className="rep-voce">Você lançou: <b>{nomeExib(x.desc) || catN(x.cat)}</b> · {dm(x.data)} · <b className="num">{brl(x.tipo === 'saida' ? -x.valor : x.valor)}</b>{i.parecido && (i.parecido.dv > 1 || i.parecido.dd > 0) ? <span className="dim"> ({[i.parecido.dv > 1 ? `${brl(i.parecido.dv)} de diferença` : '', i.parecido.dd > 0 ? `${i.parecido.dd} ${i.parecido.dd === 1 ? 'dia' : 'dias'}` : ''].filter(Boolean).join(' · ')})</span> : null}</div>}
                      <div className="rep-chips">
                        <button className={`chip ${!i.incluir ? 'on' : ''}`} aria-pressed={!i.incluir} onClick={() => marcarMesma(i.id, true)}>É a mesma</button>
                        <button className={`chip ${i.incluir ? 'on' : ''}`} aria-pressed={i.incluir} onClick={() => marcarMesma(i.id, false)}>São diferentes</button>
                      </div>
                    </div>
                  );
                })}
                <label className="imp-opt rep-ck"><input type="checkbox" checked={usarBanco} onChange={(e) => setUsarBanco(e.target.checked)} /><span>Quando for a mesma, usar o valor e a data do banco</span></label>
              </>
            )}
            {semPar.length > 0 && (
              <>
                <div className="rep-warn rep-sem"><span className="cp-i warn">!</span>{semPar.length} {semPar.length === 1 ? 'lançamento seu não veio nesta fatura' : 'lançamentos seus não vieram nesta fatura'}</div>
                <div className="dim hint">Esta fatura já fechou: o que não veio nela passa pra próxima (ex.: a loja cobra quando envia). Se a compra veio no arquivo com outro valor ou nome, apague a sua pra não ficar repetida.</div>
                {semPar.map((x) => (
                  <div key={x.id} className="rep-row">
                    <div className="rep-row-t"><span>{nomeExib(x.desc) || catN(x.cat)} <span className="dim">· {dm(x.data)}</span></span><b className="num">{brl(x.tipo === 'saida' ? -x.valor : x.valor)}</b></div>
                    <div className="rep-chips">
                      <button className={`chip ${semParEsc[x.id] !== 'apagar' ? 'on' : ''}`} aria-pressed={semParEsc[x.id] !== 'apagar'} onClick={() => setSemParEsc((s) => ({ ...s, [x.id]: 'proxima' }))}>Vai pra próxima fatura</button>
                      <button className={`chip ${semParEsc[x.id] === 'apagar' ? 'on' : ''}`} aria-pressed={semParEsc[x.id] === 'apagar'} onClick={() => setSemParEsc((s) => ({ ...s, [x.id]: 'apagar' }))}>Apagar (é repetida)</button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {confParc && (confParc.vieram.length > 0 || confParc.naoVieram.length > 0 || confParc.creditos.length > 0 || faltandoProx.length > 0) && (
          <div className="cp">
            <div className="cp-h"><Ico n="parcelas" size={18} /><b>Conferência das parcelas</b></div>
            {confParc.vieram.length > 0 && <div className="cp-ok"><span className="cp-i ok">✓</span>{confParc.vieram.length} {confParc.vieram.length === 1 ? 'parcela veio' : 'parcelas vieram'} como o app esperava</div>}
            {confParc.naoVieram.length > 0 && <>
              <div className="cp-warn"><span className="cp-i warn">!</span>{confParc.naoVieram.length} {confParc.naoVieram.length === 1 ? 'parcela que o app esperava não veio' : 'parcelas que o app esperava não vieram'}</div>
              {confParc.naoVieram.map((p) => {
                const esc = escolhaDe(p);
                return (
                  <div key={p.lanc.id} className="cp-row">
                    <div className="cp-row-t"><span>{nomeExib(p.lanc.desc) || catN(p.lanc.cat)} <span className="cp-tag">{parcCurta(p.i, p.n)}</span></span><b className="num">{brl(-p.valor)}</b></div>
                    {p.gemea && p.mesmaData
                      ? <div className="cp-dup">Parece a <b>mesma compra registrada 2×</b>: “{nomeExib(p.gemea.desc) || catN(p.gemea.cat)}” ({dm(p.gemea.data)}{p.gemea.importado ? ', importada' : ''}) veio nesta fatura como {parcLonga(p.i, p.n)}, de {brl(p.valor)}. Esta aqui ({dm(p.lanc.data)}{p.lanc.importado ? ', importada' : ', lançada à mão'}) tem a mesma data — é a repetida.</div>
                      : p.gemea
                      ? <div className="cp-dup">Tem outra compra igual neste cartão que veio nesta fatura ({parcLonga(p.i, p.n)}, de {brl(p.valor)}), mas com <b>outra data</b>: {dm(p.gemea.data)} e esta, {dm(p.lanc.data)}. Se foram duas compras no mesmo lugar, esta não veio; se for repetida, apague.</div>
                      : <div className="dim hint cp-nota">{p.temLinha ? 'Há uma linha com esse valor no PDF, mas ligada a outra compra.' : `Não achei nenhuma linha de ${brl(p.valor)} no PDF.`}</div>}
                    <div className="cp-chips" role="radiogroup" aria-label={`O que houve com ${p.lanc.desc}`}>
                      {(p.gemea && p.mesmaData ? [['duplicada', 'É repetida, apagar'], ['depois', 'São compras diferentes']] as const
                        : p.gemea ? [['duplicada', 'É repetida, apagar'], ['antecipada', 'Antecipei/quitei'], ['cancelada', 'Foi cancelada'], ['depois', 'Vem depois']] as const
                        : [['antecipada', 'Antecipei/quitei'], ['cancelada', 'Foi cancelada'], ['depois', 'Vem depois']] as const).map(([k, r]) => (
                        <Chip key={k} on={esc === k} onClick={() => setEscolhas((s) => ({ ...s, [p.lanc.id]: k }))}>{r}</Chip>
                      ))}
                    </div>
                    <div className="dim hint cp-nota">{esc === 'duplicada' ? `A repetida sai do app (as ${p.n} parcelas dela, ${brl(p.valor * p.n)}). Fica só a que veio no PDF. Desfazer a importação traz de volta.`
                      : esc === 'antecipada' ? `${p.faltam === 1 ? `A ${parcLonga(p.i, p.n)} (${brl(p.restante)}) sai do app.` : `A partir desta fatura, as ${p.faltam} parcelas que faltavam (${brl(p.restante)}) saem do app.`}${p.sugestao && !escolhas[p.lanc.id] ? ' Escolhido porque um crédito desta fatura bate com esse valor.' : ''}`
                      : esc === 'cancelada' ? `${p.faltam === 1 ? `A ${parcLonga(p.i, p.n)} sai do app` : `A partir desta fatura, as ${p.faltam} parcelas que faltavam saem do app`}; as já pagas ficam no histórico.`
                      : esc === 'depois' ? (p.gemea && p.mesmaData ? 'As duas continuam no app.' : 'Continua prevista: o app espera de novo na próxima fatura.') : 'Sem escolha, continua prevista.'}</div>
                  </div>
                );
              })}
            </>}
            {faltandoProx.length > 0 && <>
              <div className="cp-sub">Próximas faturas</div>
              <div className="cp-warn"><span className="cp-i warn">!</span>{faltandoProx.length === 1 ? 'O banco não lista 1 parcela que o app prevê' : `O banco não lista ${faltandoProx.length} parcelas que o app prevê`}</div>
              {faltandoProx.map((i) => {
                const esc = escolhaProx(i);
                const prox = i.parcela!.i + 1, n = i.parcela!.n;
                const noApp = i.jaLancado ? getData().lancamentos.find((l) => l.id === i.jaLancado) : undefined;
                const nome = noApp?.desc ? nomeExib(noApp.desc) : nomeExib(i.desc);
                const parc = Math.abs(i.valor), faltam = n - i.parcela!.i;
                return (
                  <div key={i.id} className="cp-row cp-prox">
                    <div className="cp-row-t"><span>{nome} <span className="cp-tag">{parcCurta(prox, n)}</span></span><b className="num">{brl(parc)}</b></div>
                    <div className="dim hint cp-nota">{faltam === 1 ? `O app ainda prevê a última (${brl(parc)})` : `O app ainda prevê ${faltam} (${brl(parc * faltam)})`}, mas a {parcLonga(prox, n)} não está em "próximas faturas" do PDF.</div>
                    <div className="cp-chips" role="radiogroup" aria-label={`O que houve com ${i.desc}, ${parcLonga(prox, n)}`}>
                      {([['antecipada', 'Antecipei/quitei'], ['cancelada', 'Foi cancelada'], ['depois', 'Vem depois']] as const).map(([k, r]) => <Chip key={k} on={esc === k} onClick={() => setEscolhas((s) => ({ ...s, ['p:' + i.id]: k }))}>{r}</Chip>)}
                    </div>
                    <div className="dim hint cp-nota">{esc === 'depois' ? 'Continua prevista.' : `${prox === n ? `A ${parcLonga(prox, n)} sai` : `As ${faixaParc(prox, n, n)} saem`} da previsão${esc === 'antecipada' ? ' (o banco já tirou da lista)' : ''}.`}</div>
                  </div>
                );
              })}
            </>}
            {confParc.creditos.length > 0 && <>
              <div className="cp-sub">Créditos nesta fatura</div>
              {confParc.creditos.map((i) => {
                const ant = /antecip|adiant/i.test(i.desc);
                return <div key={i.id} className="cp-cred"><span>{nomeExib(i.desc)}<span className={`cp-tag ${ant ? 'ant' : ''}`}>{ant ? 'antecipação' : 'estorno'}</span></span><b className="num pos">{brl(-i.valor, true)}</b></div>;
              })}
            </>}
          </div>
        )}
        <div className="lab">{itens.length} itens · {incluidos.length} serão lançados</div>
        <div className="list">
          {itens.map((i) => (
            <div key={i.id} className={`imp-it ${i.incluir ? '' : 'off'}`}>
              <button className="imp-chk" onClick={() => alternar(i.id)} aria-label={i.incluir ? 'Não importar' : 'Importar'}>{i.incluir ? '✓' : ''}</button>
              <CatTile cat={i.cat} ico={i.ico} onClick={() => setCatAberta(catAberta === i.id ? null : i.id)} />
              <div className="m">
                <div className="t">{nomeExib(i.desc)}{i.parcela && <span className="tag">{i.juntas ? `${i.parcela.i}ª a ${i.juntas.ate}ª de ${i.parcela.n}` : parcCurta(i.parcela.i, i.parcela.n)}</span>}</div>{nomeExib(i.desc) !== i.desc && <div className="raw">{i.desc}</div>}
                <div className="s">{fmt(i.data)} · {catN(i.cat)}{i.motivo ? ` · ${MOTIVO[i.motivo]}` : ''}{i.adiado && <span className="tag tag-l" title="Compra pulada (Pula Compra): paga nesta fatura">PULADA</span>}</div>
                {i.juntas && <div className="s">Parcelas cobradas juntas nesta fatura{i.juntas.ate >= i.parcela!.n ? ' — nada fica pras próximas' : ''}</div>}
                {i.incluir && i.valor > 0 && mensais.has(normalizar(i.desc)) && (() => {
                  const k = normalizar(i.desc), on = virarFixo.has(k), p = mensais.get(k)!;
                  return (
                    <button className={`imp-mens ${on ? 'on' : ''}`} aria-pressed={on} title={`Apareceu em ${p.meses.slice(-2).map((m) => mesCurto(m)).join(' e ')} com o mesmo valor e dia`}
                      onClick={() => setVirarFixo((xs) => { const n = new Set(xs); if (on) n.delete(k); else n.add(k); return n; })}>
                      <Ico n="fixo" size={14} />{on ? `Vira fixo · todo dia ${p.dia}` : 'Todo mês? Virar fixo'}
                    </button>
                  );
                })()}
                <AnimatePresence presenceAffectsLayout={false} initial={false}>
                  {catAberta === i.id && (
                    <Expande className="chips scroll" style={{ marginTop: 8 }}>
                      {(i.valor > 0 ? CAT_OUT : CAT_IN).map(([k, e, n]) => <Chip key={k} on={i.cat === k} onClick={() => mudarCat(i.id, k)}>{e} {n}</Chip>)}
                    </Expande>
                  )}
                </AnimatePresence>
              </div>
              <div className={`v num ${i.valor < 0 ? 'pos' : ''}`}>{brl(-valorNaFatura(i))}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="sl-foot">
        {/* v2.64.1: reimportar só pra conferir as parcelas (nada novo) também salva */}
        <Button disabled={!incluidos.length && !recuperaveis && !temConferencia} onClick={importar}>
          {incluidos.length ? `Importar ${incluidos.length} ${incluidos.length === 1 ? 'lançamento' : 'lançamentos'}` : recuperaveis ? `Marcar ${recuperaveis} ${recuperaveis === 1 ? 'compra pulada' : 'compras puladas'}` : 'Salvar conferência'}
        </Button>
      </div>
    </div>
  );
}

const normalizarNome = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

function Conf({ ok, t }: { ok: boolean; t: string }) {
  return <div className={`imp-c ${ok ? 'ok' : 'warn'}`}><span>{ok ? '✓' : '!'}</span><div>{t}</div></div>;
}
