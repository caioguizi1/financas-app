/**
 * v2.68 · Onde ficam os dados, conforme o aparelho. O Fluxo não tem servidor nem conta: tudo fica no
 * armazenamento do navegador/app neste aparelho. A "nuvem" só entra pelo backup que a pessoa exporta.
 * Sobre o backup automático do aparelho: a Apple e o Google não garantem que dados de sites entrem nele —
 * por isso o texto diz "pode não incluir" e manda pro Exportar backup.
 */
export type Sistema = 'ios' | 'android' | 'outro';

export function sistema(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', toque = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0): Sistema {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && toque > 1)) return 'ios'; // iPad novo se apresenta como Mac
  if (/Android/i.test(ua)) return 'android';
  return 'outro';
}

export const instalado = () => {
  try { return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true; } catch { return false; }
};

export interface OndeFicam { resumo: string; itens: string[]; dica?: string }

export function ondeFicamOsDados(so: Sistema = sistema(), app = instalado()): OndeFicam {
  const base = 'Não existe servidor nem conta do Fluxo: o que você lança não sai deste aparelho, e ninguém além de você tem acesso.';
  if (so === 'ios') return {
    resumo: app ? 'Neste iPhone, no app da Tela de Início' : 'Neste iPhone, no Safari',
    itens: [
      base,
      'No iPhone, o Fluxo da Tela de Início e o Fluxo aberto no Safari guardam dados separados — um não vê o do outro.',
      'O backup do iCloud do aparelho pode não incluir esses dados (a Apple não garante para apps da web). Pra não depender disso, use “Exportar backup” e salve o arquivo no iCloud Drive, pelo app Arquivos.',
    ],
    ...(app ? {} : { dica: 'Aberto pelo Safari, o iPhone pode apagar dados de sites que ficam dias sem uso. Instale: Compartilhar → “Adicionar à Tela de Início”.' }),
  };
  if (so === 'android') return {
    resumo: app ? 'Neste Android, no app instalado' : 'Neste Android, no navegador',
    itens: [
      base,
      'Os dados ficam no navegador deste aparelho (Chrome, por exemplo). Limpar os dados do navegador ou desinstalar o app apaga o Fluxo junto.',
      'O backup do Google do aparelho pode não incluir esses dados. Use “Exportar backup” e salve o arquivo no Google Drive.',
    ],
  };
  return {
    resumo: 'Neste computador, no navegador',
    itens: [
      base,
      'Cada navegador (e cada perfil dele) guarda os seus próprios dados. Limpar os dados de navegação apaga o Fluxo junto.',
      'Use “Exportar backup” e guarde o arquivo onde quiser (uma pasta na nuvem, por exemplo).',
    ],
  };
}
