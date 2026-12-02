'use client';

import { useActionState, useState } from 'react';
import { Check, Info } from 'lucide-react';
import { acertarSaldoDaConta } from '@/app/(app)/lancamentos/actions';
import { Button } from '@/components/ui/button';
import { diaCurto } from '@/domain/datas';
import { formatBRL } from '@/domain/money';
import { AmountInput } from './amount-input';
import { BottomSheet } from './bottom-sheet';

/**
 * Tocar no saldo do Início abre "Saldo na conta" (design-preview: saldo.html): você digita o que o app do banco
 * mostra hoje e a diferença para a conta do app vira um "Acerto do saldo", fora de Entrou, Saiu e das categorias.
 * Sem mexer no valor, salvar não cria acerto (como o saldo do VR).
 */
export function SaldoNaConta({ saldo, children }: { saldo: number; children: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const [centavos, setCentavos] = useState(saldo);
  const [estado, salvar, salvando] = useActionState(async (anterior: { ok?: boolean; erro?: string }, form: FormData) => {
    const r = await acertarSaldoDaConta(anterior, form);
    if (r.ok) setAberto(false);
    return r;
  }, {});
  const diferenca = centavos - saldo;

  return (
    <BottomSheet
      titulo="Saldo na conta"
      aberto={aberto}
      onAbertoChange={(v) => {
        setAberto(v);
        if (v) setCentavos(saldo);
      }}
      gatilho={
        <button
          type="button"
          aria-label="Acertar o saldo na conta"
          className="rounded-md text-left underline decoration-white/35 decoration-dotted decoration-2 underline-offset-8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {children}
        </button>
      }
    >
      <form action={salvar} className="grid gap-4">
        <input type="hidden" name="saldo_mostrado" value={saldo} />
        <div className="grid gap-0">
          <p aria-hidden className="text-center text-[13px] leading-[18px] text-muted-foreground">
            Quanto tem na conta hoje, {diaCurto(new Date().toISOString())}
          </p>
          <AmountInput teclado nome="saldo" rotulo="Saldo de hoje" centavos={centavos} onChange={setCentavos} />
        </div>
        <p className="flex gap-2 rounded-md bg-muted px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
          <Info className="mt-px size-4 shrink-0" aria-hidden />
          <span>
            Pelo app: <b className="text-foreground">{formatBRL(saldo)}</b>.{' '}
            {diferenca === 0 ? (
              'Se o banco mostra outro valor, digite o de hoje: a diferença entra como "Acerto do saldo" no extrato de Débito, fora de Entrou, Saiu e das categorias.'
            ) : (
              <>
                Os <b className="text-foreground">{`${diferenca > 0 ? '+' : '−'} ${formatBRL(Math.abs(diferenca))}`}</b> de diferença entram como
                &quot;Acerto do saldo&quot; no extrato de Débito, fora de Entrou, Saiu e das categorias.
              </>
            )}
          </span>
        </p>
        {estado.erro && (
          <p role="alert" className="text-sm font-semibold text-negative">
            {estado.erro}
          </p>
        )}
        <Button type="submit" disabled={salvando} className="w-full">
          <Check aria-hidden />
          Salvar saldo
        </Button>
      </form>
    </BottomSheet>
  );
}
