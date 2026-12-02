import { diaCurto, diaDe } from '@/domain/datas';
import type { LancamentoListado } from '@/server/lancamentos';

const FORMA = { debito: 'Débito', pix: 'Pix', credito: 'Crédito', vr: 'VR' } as const;

/**
 * Texto de baixo da linha (design kit: TelaFatura): "Lazer · 1/3 · comprado em 7 nov",
 * "Mercado · à vista · 20 nov", "Transporte · Débito · pelo Atalho · ✓ banco", "Uber · Pix · do banco", "Salário".
 */
export function metaDe(l: LancamentoListado): string {
  if (l.origem === 'vr') return `VR · todo dia ${Number(diaDe(l.data).slice(8))}`;
  if (l.origem === 'acerto') return l.forma === 'vr' ? 'VR · saldo informado' : 'Fora de Entrou e Saiu';
  const partes = [l.categoria];
  if (l.recorrente) {
    partes.push('todo mês');
  } else if (l.forma === 'credito') {
    const parcelado = (l.parcelas ?? 1) > 1;
    const quando = parcelado ? `comprado em ${diaCurto(l.data)}` : diaCurto(l.data);
    // Espaços não separáveis: a data não quebra no meio ("7" numa linha, "out" na outra).
    partes.push(parcelado ? `${l.parcela}/${l.parcelas}` : 'à vista', quando.replaceAll(' ', '\u00a0'));
  } else if (l.forma) {
    partes.push(FORMA[l.forma]);
  }
  if (l.origem === 'atalho') partes.push('pelo Atalho');
  if (l.origem === 'applepay') partes.push('Apple Pay');
  if (l.aConfirmar) partes.push('a confirmar');
  // Open Finance: veio do banco, ou bateu com uma transação dele.
  if (l.origem === 'banco') partes.push('do banco');
  else if (l.conferido) partes.push('✓\u00a0banco');
  return partes.join(' · ');
}
