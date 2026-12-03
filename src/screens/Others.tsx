import { AnimatePresence, m } from 'motion/react';
import { porMes } from '../lib/recorrencia';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { diaLabel, dm, mesCurto, MESL, monthKey, today } from '../lib/dates';
import { resumoMes } from '../lib/engine';
import { ativaEm, serieDe } from '../lib/versions';
import { agruparFaturas, comprasNoCartao, fixosNoCartao } from '../lib/faturas';
import type { Data, Recorrente } from '../lib/types';
import { ExtraSheet } from '../sheets/Extras';
import { ImportarSheet } from '../sheets/Importar';
import { CarteiraSheet } from '../sheets/Carteira';
import { RendaSheet, resumoRenda } from '../sheets/Renda';
import { brl } from '../lib/money';
import type { Evento } from '../lib/types';
import { useAosPoucos } from '../ui/useAosPoucos';
import { openSheet, resetData, useData, useUI } from '../store';
import { EditCartao } from '../sheets/EditCartao';
import { EditRec } from '../sheets/EditRec';
import { AjustarSaldo, EditNome, OndeFicamSheet } from '../sheets/Misc';
import { RegistroSheet } from '../sheets/Registro';
import { ondeFicamOsDados } from '../lib/armazenamento';
import { horaDoLanc, porHoraDesc } from '../lib/hora';
import { abrirPreviaBoasVindas } from '../ui/BoasVindas';
import { Button, Chip, Segmented } from '../ui/Controls';
import { catN } from '../lib/categories';
import { getTema, setTema, type Tema } from '../lib/tema';
import { IChevron } from '../ui/Icons';
import { Lista } from '../ui/Lista';
import { CompraCartaoItem, EvItem, FixoCartaoItem, RecItem } from '../ui/Items';
import { AnimatedBRL } from '../ui/Money';
import { spring } from '../ui/motion';
import { diasSemBackup, exportar, importar, lembrarBackup } from './backup';
import { Aviso } from '../ui/Aviso';
import { CatGlyph, useEstiloIco } from '../ui/CatIco';
import { setEstiloIco } from '../lib/estiloIco';
import { ImportacoesTodasSheet } from '../sheets/ImportacoesTodas';
import { setAbrirSempreOculto, useAbrirSempreOculto, useValoresOcultos } from '../lib/oculto';
import { CartaoMini, Ico } from '../ui/Ico';

/* ================= Extrato ================= */
// v2.67 · bloco "Previsto" do mês atual: começa aberto; depois fica como a pessoa deixou (neste aparelho)
const CHAVE_PREVISTO = 'fluxo.extrato.previsto';
const lerPrevisto = () => { try { return localStorage.getItem(CHAVE_PREVISTO) !== '0'; } catch { return true; } };
const gravarPrevisto = (aberto: boolean) => { try { localStorage.setItem(CHAVE_PREVISTO, aberto ? '1' : '0'); } catch { /* sem armazenamento: só nesta sessão */ } };
/** Dias do mês aos poucos: os primeiros já na troca de mês, o resto nos frames seguintes (trocar de mês travava 64 ms em CPU 4x — v2.43). */
function DiasDoMes({ total, children }: { total: number; children: (lim: number) => ReactNode }) {
  const lim = useAosPoucos(total, 6, 10, 220);
  return <>{children(lim)}</>;
}

type ItemCartao = ReturnType<typeof comprasNoCartao>[number];
type ItemFixoCartao = ReturnType<typeof fixosNoCartao>[number];
interface DiaExtrato { d: string; evs: Evento[]; cartao: ItemCartao[]; fixos: ItemFixoCartao[] }

/** Um dia do extrato (lançamentos + compras no cartão daquele dia). Memo: abrir/fechar o Previsto não redesenha os dias. */
// `oculto` entra nas props de propósito: com memo, sem ele o olho não redesenharia os valores (R$ •••••)
const DiaDoExtrato = memo(function DiaDoExtrato({ dia, t, marcarPrevisto }: { dia: DiaExtrato; t: string; marcarPrevisto: boolean; oculto: boolean }) {
  const { d, evs, cartao, fixos } = dia;
  const tot = evs.reduce((a, e) => a + e.valor, 0);
  const noCartao = -cartao.reduce((s, x) => s + x.l.valor, 0) - fixos.reduce((s, x) => s + x.r.valor, 0);
  return (
    <div>
      <div className="day"><span>{diaLabel(d)}{marcarPrevisto && d > t ? ' · previsto' : ''}</span>{evs.length > 0 && <span className="num">{brl(tot, true)}</span>}</div>
      {evs.length > 0 && <div className="list"><AnimatePresence presenceAffectsLayout={false} initial={false}>
        {evs.map((e) => <EvItem key={`${e.ref}-${e.desc}`} e={e} showDate={false} />)}
      </AnimatePresence></div>}
      {cartao.length + fixos.length > 0 && (
        <>
          <div className="nc-lab"><span>No cartão · sai na fatura</span><span className="num">{brl(noCartao)}</span></div>
          <div className="list nc-list"><AnimatePresence presenceAffectsLayout={false} initial={false}>
            {fixos.map((x) => <FixoCartaoItem key={`fc-${x.r.id}-${x.data}`} r={x.r} cartao={x.cartao} venc={x.venc} data={x.data} />)}
            {cartao.map((x) => <CompraCartaoItem key={`cc-${x.l.id}`} l={x.l} cartao={x.cartao} venc={x.venc} />)}
          </AnimatePresence></div>
        </>
      )}
    </div>
  );
});

/**
 * v2.67.1 · "Previsto" do mês atual. Componente próprio (abrir/fechar só redesenha ele), lista sempre montada e
 * aberta/fechada em CSS (sem montar 20 itens a cada toque, sem cascata de entrada) — no iPhone abria devagar.
 * Cabeçalho no formato das linhas do extrato (ícone, título, resumo), pra ficar na mesma proporção.
 */
const Previsto = memo(function Previsto({ dias, t, ate, n, sai, entra, oculto }: { dias: DiaExtrato[]; t: string; ate: string; n: number; sai: number; entra: number; oculto: boolean }) {
  const [aberto, setAberto] = useState(lerPrevisto);
  const alternar = () => setAberto((a) => { gravarPrevisto(!a); return !a; });
  return (
    <div className={`prev ${aberto ? 'on' : ''}`}>
      <button className="prev-h" onClick={alternar} aria-expanded={aberto}>
        <span className="ico prev-ico"><Ico n="cronograma" size={19} /></span>
        <span className="prev-tx">
          <span className="prev-t">Previsto até {dm(ate)}<small> · {n} {n === 1 ? 'item' : 'itens'}</small></span>
          <span className="prev-s">{sai > 0 && <span>sai <b className="num">{brl(sai)}</b></span>}{entra > 0 && <span>entra <b className="num pos">{brl(entra)}</b></span>}{sai === 0 && entra === 0 && <span>só compras no cartão</span>}</span>
        </span>
        <span className="prev-chev" aria-hidden><IChevron /></span>
      </button>
      <div className="prev-corpo" inert={!aberto} aria-hidden={!aberto}>
        <div><div className="prev-list">{dias.map((x) => <DiaDoExtrato key={x.d} dia={x} t={t} marcarPrevisto={false} oculto={oculto} />)}</div></div>
      </div>
    </div>
  );
});

export function Extrato() {
  const oculto = useValoresOcultos(); // re-renderiza quando o olho troca (valores R$ •••••) — e passa pros blocos com memo
  const D = useData();
  const n = new Date();
  const [[y, mo], setYM] = useState<[number, number]>([n.getFullYear(), n.getMonth()]);
  // v2.67: virou o mês com o extrato no mês que era o atual → acompanha o novo mês
  const mkHoje = monthKey(today());
  const [mkVisto, setMkVisto] = useState(mkHoje);
  useEffect(() => {
    if (mkHoje === mkVisto) return;
    if (`${y}-${String(mo + 1).padStart(2, '0')}` === mkVisto) setYM([Number(mkHoje.slice(0, 4)), Number(mkHoje.slice(5, 7)) - 1]);
    setMkVisto(mkHoje);
  }, [mkHoje, mkVisto, y, mo]);
  const [dir, setDir] = useState(1);
  const t = today();
  // filtro por categoria: mostra cada compra (inclusive as do cartão, no dia da fatura) e o total da categoria
  const [cat, setCat] = useState<string | null>(null);
  // vindo de "Para onde foi": abre no mês e na categoria escolhidos
  const pedido = useUI((s) => s.extratoPedido);
  useEffect(() => {
    if (!pedido) return;
    setYM([Number(pedido.mk.slice(0, 4)), Number(pedido.mk.slice(5, 7)) - 1]);
    setCat(pedido.cat);
    useUI.getState().pedirExtrato(null);
  }, [pedido]);
  // v2.67.1: a conta do mês numa vez só por (dados, mês, categoria, dia) — antes refazia a cada toque na tela
  const v = useMemo(() => {
    const r = resumoMes(D, y, mo);
    const cats = new Map<string, number>();
    for (const e of r.evs) if (e.valor < 0) cats.set(e.cat, (cats.get(e.cat) ?? 0) - e.valor);
    const listaCats = [...cats.entries()].sort((a, b) => b[1] - a[1]);
    const evsView = cat ? r.evs.filter((e) => e.cat === cat) : agruparFaturas(r.evs, D.cartoes);
    const ent = cat ? evsView.filter((e) => e.valor > 0).reduce((a, e) => a + e.valor, 0) : r.ent;
    const sai = cat ? -evsView.filter((e) => e.valor < 0).reduce((a, e) => a + e.valor, 0) : r.sai;
    const mk = `${y}-${String(mo + 1).padStart(2, '0')}`;
    const ini = `${mk}-01`, fim = `${mk}-31`;
    const dias = new Map<string, DiaExtrato>();
    const diaDe = (d: string) => { let x = dias.get(d); if (!x) { x = { d, evs: [], cartao: [], fixos: [] }; dias.set(d, x); } return x; };
    evsView.forEach((e) => diaDe(e.data).evs.push(e));
    // compras no cartão no dia da compra: só informativo (saem da conta no vencimento da fatura)
    comprasNoCartao(D, ini, fim).filter((x) => !cat || x.l.cat === cat).forEach((x) => diaDe(x.l.data).cartao.push(x));
    fixosNoCartao(D, ini, fim).filter((x) => !cat || x.r.cat === cat).forEach((x) => diaDe(x.data).fixos.push(x));
    // v2.69: dentro do dia, o que tem hora vem primeiro, da mais recente pra mais antiga
    for (const x of dias.values()) { x.evs = porHoraDesc(x.evs, (e) => e.hora, (e) => e.criado); x.cartao = porHoraDesc(x.cartao, (y) => horaDoLanc(y.l), (y) => y.l.criado); }
    const todos = [...dias.values()].sort((a, b) => (a.d < b.d ? 1 : -1));
    // v2.67 · mês atual: o que ainda vai acontecer (depois de hoje) no "Previsto", o mais próximo primeiro;
    // abaixo, hoje e o que já passou, do mais novo pro mais velho
    const mesAtual = mk === monthKey(t);
    const futuros = mesAtual ? todos.filter((x) => x.d > t).reverse() : [];
    const passados = mesAtual ? todos.filter((x) => x.d <= t) : todos;
    const evsFut = futuros.flatMap((x) => x.evs);
    return {
      cats, listaCats, ent, sai, mesAtual, futuros, passados, total: todos.length,
      nFut: futuros.reduce((a, x) => a + x.evs.length + x.cartao.length + x.fixos.length, 0),
      saiFut: -evsFut.filter((e) => e.valor < 0).reduce((a, e) => a + e.valor, 0),
      entFut: evsFut.filter((e) => e.valor > 0).reduce((a, e) => a + e.valor, 0),
      fimMes: `${mk}-${String(new Date(y, mo + 1, 0).getDate()).padStart(2, '0')}`,
      saiMes: r.sai,
    };
  }, [D, y, mo, cat, t]);
  const { cats, listaCats, ent, sai, mesAtual, futuros, passados } = v;
  const sob = ent - sai;
  const move = (d: 1 | -1) => { const x = new Date(y, mo + d, 1); setDir(d); setYM([x.getFullYear(), x.getMonth()]); };

  return (
    <>
      <h1 style={{ marginBottom: 16 }}>Extrato</h1>
      <div className="mnav">
        <m.button whileTap={{ scale: 0.85 }} onClick={() => move(-1)} aria-label="Mês anterior">‹</m.button>
        <AnimatePresence presenceAffectsLayout={false} mode="popLayout" initial={false} custom={dir}>
          <m.b key={`${y}-${mo}`} custom={dir} initial={{ x: dir * 30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: dir * -30, opacity: 0 }} transition={spring}>{MESL[mo]} {y}</m.b>
        </AnimatePresence>
        <m.button whileTap={{ scale: 0.85 }} onClick={() => move(1)} aria-label="Próximo mês">›</m.button>
      </div>
      <div className="tot">
        <div><div className="k">Entrou</div><div className="v num pos"><AnimatedBRL value={ent} /></div></div>
        <div><div className="k">{cat ? `Em ${catN(cat)}` : 'Saiu'}</div><div className="v num"><AnimatedBRL value={-sai} /></div></div>
        {cat
          ? <div><div className="k">Do total</div><div className="v num">{v.saiMes ? Math.round((sai / v.saiMes) * 100) : 0}%</div></div>
          : <div><div className="k">Sobra</div><div className={`v num ${sob < 0 ? 'neg' : 'pos'}`}><AnimatedBRL value={sob} sign /></div></div>}
      </div>
      {listaCats.length > 1 && (
        <div className="catf">
          <Chip on={!cat} onClick={() => setCat(null)}>Todas</Chip>
          {listaCats.map(([k, val]) => <Chip key={k} on={cat === k} onClick={() => setCat(cat === k ? null : k)}><CatGlyph cat={k} />{catN(k)} · {brl(val)}</Chip>)}
          {cat && !cats.has(cat) && <Chip on onClick={() => setCat(null)}><CatGlyph cat={cat} />{catN(cat)}</Chip>}
        </div>
      )}
      {mesAtual && (futuros.length > 0
        ? <Previsto dias={futuros} t={t} ate={v.fimMes} n={v.nFut} sai={v.saiFut} entra={v.entFut} oculto={oculto} />
        : <div className="prev vazio"><span className="ico prev-ico"><Ico n="cronograma" size={19} /></span><span>{cat ? `Nada previsto em ${catN(cat)} até ${dm(v.fimMes)}.` : `Nada mais previsto em ${MESL[mo].toLowerCase()}.`}</span></div>)}
      {mesAtual && passados.length > 0 && <div className="prev-lab">Até hoje</div>}
      <DiasDoMes key={`${y}-${mo}-${cat ?? ''}`} total={passados.length}>{(lim) => (
      <Lista>
        {passados.length ? passados.slice(0, lim).map((x) => <DiaDoExtrato key={x.d} dia={x} t={t} marcarPrevisto oculto={oculto} />)
          : mesAtual && futuros.length ? null
          : <div className="card empty" style={{ marginTop: 14 }}>{cat ? `Nada em ${catN(cat)} neste mês.` : 'Nenhuma movimentação neste mês.'}</div>}
      </Lista>
      )}</DiasDoMes>
      <div className="footnote">Compras e fixos no cartão aparecem no dia da compra como "no cartão" (sem entrar nos totais) e saem da conta no dia em que a fatura vence.</div>
    </>
  );
}

/* ================= Fixos ================= */
export function Fixos() {
  useValoresOcultos(); // re-renderiza quando o olho troca (valores R$ •••••)
  const D = useData();
  const mk = monthKey(today());
  // uma linha por série: a versão de agora (ou a próxima, se ainda vai começar) + a mudança agendada
  const series = new Map<string, Recorrente[]>();
  D.recorrentes.forEach((r) => series.set(serieDe(r), [...(series.get(serieDe(r)) ?? []), r]));
  const linhas = [...series.values()].flatMap((vs) => {
    vs.sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
    const atual = vs.find((v) => ativaEm(v, mk)) ?? vs.find((v) => v.inicio > mk);
    if (!atual) return [];
    return [{ r: atual, prox: vs.find((v) => v.inicio > atual.inicio && v.inicio > mk) }];
  });
  const ent = linhas.filter((x) => x.r.tipo === 'entrada').sort((a, b) => a.r.dia - b.r.dia);
  const sai = linhas.filter((x) => x.r.tipo === 'saida').sort((a, b) => a.r.dia - b.r.dia);
  const soma = (xs: typeof linhas) => xs.reduce((a, x) => a + (ativaEm(x.r, mk) ? porMes(x.r) : 0), 0);
  const temNaoMensal = linhas.some((x) => x.r.freq && ativaEm(x.r, mk));
  const te = soma(ent);
  const ts = soma(sai);
  const t = today();
  const extras = D.lancamentos.filter((l) => l.tipo === 'entrada' && l.data >= t).sort((a, b) => (a.data < b.data ? -1 : 1));
  return (
    <>
      <h1>Fixos</h1><div className="mut" style={{ marginTop: 4 }}>Tudo que se repete (todo mês, semana ou ano), automático.</div>
      <div className="stats">
        <div className="stat"><div className="k">Entra por mês</div><div className="v num pos"><AnimatedBRL value={te} /></div></div>
        <div className="stat"><div className="k">Sai por mês</div><div className="v num"><AnimatedBRL value={-ts} /></div></div>
      </div>
      <Aviso nivel={te - ts < 0 ? 'atencao' : 'bom'}>Sobra fixa de <b>{brl(te - ts, true)}</b> por mês, antes dos gastos do dia a dia.{temNaoMensal && ' Semanais e anuais entram pela média do mês.'}</Aviso>
      <div className="mut small" style={{ margin: '14px 2px -6px' }}>Deslize um item pro lado pra editar ou apagar.</div>
      <h2>Entradas</h2>
      {ent.length > 0 && <Lista className="list"><AnimatePresence presenceAffectsLayout={false}>{ent.map((x) => <RecItem key={x.r.id} r={x.r} prox={x.prox} />)}</AnimatePresence></Lista>}
      <div className="btn-row">
        <Button kind="ghost" onClick={() => openSheet(<RendaSheet />)}><CatGlyph cat="salario" ico="💼" />Minha renda</Button>
        <Button kind="ghost" onClick={() => openSheet(<EditRec tipo="entrada" />)}>＋ Outro fixo</Button>
      </div>
      <h2>Extras previstos</h2>
      <div className="mut small" style={{ margin: '-6px 2px 10px' }}>13º, PLR, férias, bônus… entram na projeção na data prevista.</div>
      {extras.length > 0 && (
        <Lista className="list">
          <AnimatePresence presenceAffectsLayout={false} initial={false}>
            {extras.map((l) => <EvItem key={l.id} e={{ data: l.data, valor: l.valor, desc: l.desc, cat: l.cat, ico: l.ico, ref: l.id, lanc: true, cartao: null, criado: l.criado }} />)}
          </AnimatePresence>
        </Lista>
      )}
      <Button kind="ghost" style={{ marginTop: 10 }} onClick={() => openSheet(<ExtraSheet />)}>＋ 13º, PLR, férias, bônus…</Button>
      <h2>Saídas</h2>
      {sai.length > 0 && <Lista className="list"><AnimatePresence presenceAffectsLayout={false}>{sai.map((x) => <RecItem key={x.r.id} r={x.r} prox={x.prox} />)}</AnimatePresence></Lista>}
      <Button kind="ghost" style={{ marginTop: 10 }} onClick={() => openSheet(<EditRec tipo="saida" />)}>＋ Gasto fixo</Button>
    </>
  );
}

/* ================= Ajustes ================= */
/** "nov, out, set · 2 cartões" — os últimos meses importados e de quantos cartões. */
function resumoImportadas(D: Data) {
  const fs = (D.importacoes ?? []).filter((x) => x.tipo === 'fatura' && x.venc).sort((a, b) => (b.venc! > a.venc! ? 1 : -1));
  const meses = [...new Set(fs.map((x) => mesCurto(monthKey(x.venc!)).split('/')[0]))].slice(0, 3).join(', ');
  const n = new Set(fs.map((x) => x.cartaoId)).size;
  return `${meses} · ${n} ${n === 1 ? 'cartão' : 'cartões'}`;
}
// linha de Ajustes fora do componente: definida dentro, era um componente novo a cada render (recriava as linhas)
const Row = ({ ico, t, s, onClick }: { ico: React.ReactNode; t: string; s?: string; onClick: () => void }) => (
  <m.button className="item" onClick={onClick}>
    <div className="ico">{ico}</div><div className="m"><div className="t">{t}</div>{s && <div className="s">{s}</div>}</div><span className="dim"><IChevron /></span>
  </m.button>
);
export function Ajustes() {
  useValoresOcultos(); // re-renderiza quando o olho troca (valores R$ •••••)
  const D = useData();
  const [confirm, setConfirm] = useState(false);
  const [tema, setT] = useState<Tema>(getTema);
  const estiloIco = useEstiloIco();
  const sempreOculto = useAbrirSempreOculto();
  return (
    <>
      <h1 style={{ marginBottom: 6 }}>Ajustes</h1>
      <h2>Você</h2>
      <Lista className="list">
        <Row ico={<Ico n="nome" size={20} />} t="Nome" s={D.perfil.nome} onClick={() => openSheet(<EditNome />)} />
        {D.cartoes.length > 0 && <Row ico={<Ico n="carteira" size={20} />} t="Carteira e faturas" s={D.cartoes.map((c) => c.nome).join(', ')} onClick={() => openSheet(<CarteiraSheet />)} />}
        <Row ico={<Ico n="importar" size={20} />} t="Importar fatura ou extrato" s="Opcional · CSV, OFX ou PDF" onClick={() => openSheet(<ImportarSheet />)} />
        {(D.importacoes ?? []).some((x) => x.tipo === 'fatura') && <Row ico={<Ico n="cronograma" size={20} />} t="Faturas importadas" s={resumoImportadas(D)} onClick={() => openSheet(<ImportacoesTodasSheet />)} />}
        <Row ico={<Ico n="saldo" size={20} />} t="Conferir saldo com o banco" s={`Último ajuste: ${dm(D.saldo.data)}`} onClick={() => openSheet(<AjustarSaldo />)} />
        <Row ico={<CatGlyph cat="salario" ico="💼" size={20} solo />} t="Minha renda" s={resumoRenda()} onClick={() => openSheet(<RendaSheet />)} />
        <Row ico={<CatGlyph cat="extra" ico="🎁" size={20} solo />} t="Recebimentos extras" s="13º, PLR, férias, bônus, IR" onClick={() => openSheet(<ExtraSheet />)} />
      </Lista>
      <h2>Cartões</h2>
      {D.cartoes.length > 0 && (
        <Lista className="list">
          {D.cartoes.map((c) => <Row key={c.id} ico={<CartaoMini c={c} />} t={c.nome} s={`Fecha dia ${c.fechamento} · vence dia ${c.vencimento}`} onClick={() => openSheet(<EditCartao cartao={c} />)} />)}
        </Lista>
      )}
      <Button kind="ghost" style={{ marginTop: 10 }} onClick={() => openSheet(<EditCartao />)}>＋ Adicionar cartão</Button>
      <h2>Aparência</h2>
      <Segmented value={tema} onChange={(t) => { setT(t); setTema(t); }} options={[{ v: 'auto', label: <><Ico n="auto" size={16} />Auto</> }, { v: 'claro', label: <><Ico n="sol" size={16} />Claro</> }, { v: 'escuro', label: <><Ico n="lua" size={16} />Escuro</> }]} />
      <div className="dim hint" style={{ margin: '8px 2px 0' }}>Auto segue o modo do iPhone.</div>
      <div className="lab" style={{ margin: '16px 2px 8px' }}>Figuras das categorias</div>
      <Segmented value={estiloIco} onChange={setEstiloIco} options={[{ v: 'icone', label: <><CatGlyph cat="comida" ico="🍔" forcar="icone" />Ícones</> }, { v: 'emoji', label: <><CatGlyph cat="comida" ico="🍔" forcar="emoji" />Emoji</> }]} />
      {/* v2.68.1 · cada seção com o mesmo título (h2) e a mesma dica embaixo; linhas do mesmo assunto num grupo só */}
      <h2>Privacidade</h2>
      <div className="list">
        <div className="item aj-sw">
          <div className="ico"><Ico n="olhoFechado" size={20} /></div>
          <div className="m"><div className="t">Abrir com valores escondidos</div><div className="s">Mostra R$ ••••• no lugar dos valores. No Início, toque no olho pra ver.</div></div>
          <button className={`fs-sw${sempreOculto ? ' on' : ''}`} role="switch" aria-checked={sempreOculto} aria-label="Abrir sempre com valores escondidos" onClick={() => setAbrirSempreOculto(!sempreOculto)}><i /></button>
        </div>
      </div>
      <h2>Seus dados</h2>
      {lembrarBackup(D) && <Aviso nivel="atencao" style={{ marginBottom: 10 }}>{D.backupEm ? <>Seu último backup foi há <b>{diasSemBackup(D.backupEm)} dias</b>.</> : <>Você ainda não fez nenhum backup.</>} Se o iPhone for trocado ou o app apagado, os dados vão junto. Leva 10 segundos: toque em <b>Exportar backup</b> e salve no iCloud.</Aviso>}
      <Lista className="list">
        <Row ico={<Ico n="aparelho" size={20} />} t="Onde ficam seus dados" s={ondeFicamOsDados().resumo} onClick={() => openSheet(<OndeFicamSheet />)} />
        <Row ico={<Ico n="exportar" size={20} />} t="Exportar backup" s={D.backupEm ? `Último: ${diasSemBackup(D.backupEm) === 0 ? 'hoje' : diasSemBackup(D.backupEm) === 1 ? 'ontem' : `há ${diasSemBackup(D.backupEm)} dias`} · salve no Arquivos/iCloud` : 'Nunca feito · salve no Arquivos/iCloud'} onClick={exportar} />
        <Row ico={<Ico n="restaurar" size={20} />} t="Restaurar backup" s="Substitui os dados atuais" onClick={importar} />
        <Row ico={<Ico n="relogio" size={20} />} t="Registro de lançamentos" s="Quando cada um entrou no app" onClick={() => openSheet(<RegistroSheet />)} />
      </Lista>
      <div className="dim hint" style={{ margin: '8px 2px 0' }}>Tudo fica salvo só neste aparelho. Faça backup de vez em quando.</div>
      <h2>Sobre</h2>
      <Lista className="list">
        <Row ico={<Ico n="folha" size={20} />} t="Ver a tela de boas-vindas" s="O que quem começa a usar vê primeiro" onClick={abrirPreviaBoasVindas} />
      </Lista>
      <button className={`aj-zerar${confirm ? ' on' : ''}`} onClick={() => { if (!confirm) return setConfirm(true); resetData(); useUI.getState().setTab('home'); }}>
        <Ico n="apagar" size={18} />{confirm ? 'Toque de novo pra apagar TUDO' : 'Apagar tudo e recomeçar'}
      </button>
      <div className="dim hint" style={{ margin: '8px 2px 0', textAlign: 'center' }}>Apaga lançamentos, fixos e cartões deste aparelho. Faça um backup antes.</div>
      <div className="footnote">Fluxo · v{__APP_VERSION__}</div>
    </>
  );
}
