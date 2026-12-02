'use client';

import { useActionState, useState } from 'react';
import { ChevronLeft, Info, Trash2 } from 'lucide-react';
import { excluirLancamento } from '@/app/(app)/actions';
import { Button } from '@/components/ui/button';
import { diaCurto, nomeDoMes } from '@/domain/datas';
import { formatBRL, formatSigned } from '@/domain/money';
import { cn } from '@/lib/utils';
import type { LancamentoListado } from '@/server/lancamentos';
import { BottomSheet } from './bottom-sheet';
import { metaDe } from './meta';
import { Privado } from './privado';
import { TransactionRow } from './transaction-row';

/**
 * "Acerto do saldo" no extrato de Débito (design-preview: saldo.html): tocar abre o acerto, que dá para apagar.
 * Para mudar o valor, acerte de novo pelo saldo do Início.
 */
export function LinhaAcertoSaldo({ l }: { l: LancamentoListado }) {
  const [aberto, setAberto] = useState(false);
  const [estado, apagar, apagando] = useActionState(async (anterior: { ok?: boolean; erro?: string }, form: FormData) => {
    const r = await excluirLancamento(anterior, form);
    if (r.ok) setAberto(false);
    return r;
  }, {});

  return (
    <li className="not-first:border-t not-first:border-border">
      <BottomSheet
        titulo="Acerto do saldo"
        aberto={aberto}
        onAbertoChange={setAberto}
        gatilho={
          <button type="button" className="w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <TransactionRow l={l} meta={metaDe(l)} como="div" />
          </button>
        }
      >
        <form action={apagar} className="grid gap-4">
          <input type="hidden" name="id" value={l.id} />
          <p className="text-center text-[13px] leading-[18px] text-muted-foreground">Feito em {diaCurto(l.data)}</p>
          <p className="text-center font-valor text-[46px] leading-[52px] font-bold tracking-[-0.02em] tabular-nums">
            {formatSigned(l.valor, l.tipo)}
          </p>
          <p className="flex gap-2 rounded-md bg-muted px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
            <Info className="mt-px size-4 shrink-0" aria-hidden />
            <span>A diferença entre o saldo que você informou e a conta do app. Muda o saldo, fora de Entrou, Saiu e das categorias.</span>
          </p>
          {estado.erro && (
            <p role="alert" className="text-sm font-semibold text-negative">
              {estado.erro}
            </p>
          )}
          <Button type="submit" variant="destructive" disabled={apagando} className="w-full">
            <Trash2 aria-hidden />
            Apagar acerto
          </Button>
        </form>
      </BottomSheet>
    </li>
  );
}

/** Primeira linha do mês no extrato de Débito: o que sobrou na conta no mês anterior. Só referência, não é lançamento. */
export function LinhaVeio({ mes, valor }: { mes: string; valor: number }) {
  const nome = nomeDoMes(mes);
  return (
    <li className="flex min-h-[60px] items-center gap-3 py-2.5 not-first:border-t not-first:border-border">
      <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-muted text-muted-foreground">
        <ChevronLeft className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base leading-[21px] font-medium">Veio de {nome}</p>
        <p className="text-[13px] leading-[18px] text-muted-foreground">O que sobrou na conta em {nome}</p>
      </div>
      <span className={cn('font-valor text-base leading-[21px] font-semibold whitespace-nowrap tabular-nums', valor < 0 && 'text-negative')}>
        <Privado>{formatBRL(valor)}</Privado>
      </span>
    </li>
  );
}
