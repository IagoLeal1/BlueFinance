import type { Metadata } from 'next';
import { after, connection } from 'next/server';
import { Suspense } from 'react';
import { EsqueletoLista } from '@/components/app/esqueleto';
import { ListaLancamentos, type DiaDeLancamentos, type Fatura, type PagamentoFatura } from '@/components/app/lista-lancamentos';
import { MesPicker } from '@/components/app/mes-picker';
import { CabecaTela } from '@/components/app/cabeca-tela';
import { TopoFlutuante } from '@/components/app/topo-flutuante';
import { diaDe, mesAtual, mesDaUrl, nomeDoMes, opcoesDeMes, rotuloDoDia, somarMeses, tituloDoMes } from '@/domain/datas';
import { diaDoFechamento, faturasDoCartao } from '@/domain/parcelas';
import { noMes } from '@/domain/summary';
import { applePayAConfirmar } from '@/server/apple-pay';
import { buscarSeAntigo, paraConferir } from '@/server/banco';
import { listarCartoes } from '@/server/cartoes';
import { categoriasDoUsuario } from '@/server/categorias';
import { completarAssinaturas, contaDoMes, ultimoMesComParcelas } from '@/server/lancamentos';
import { vrDoUsuario } from '@/server/vr';
import { supabaseServidor } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Lançamentos · BlueFinance' };

export default function Lancamentos({ searchParams }: PageProps<'/lancamentos'>) {
  return (
    <Suspense fallback={<EsqueletoLista titulo="Lançamentos" />}>
      <ListaDoMes searchParams={searchParams} />
    </Suspense>
  );
}

async function ListaDoMes({ searchParams }: { searchParams: PageProps<'/lancamentos'>['searchParams'] }) {
  await connection();
  const agora = new Date();
  const params = await searchParams;
  const mes = mesDaUrl(params.mes, agora);
  const extrato = params.ver === 'credito' ? 'credito' : params.ver === 'vr' ? 'vr' : 'debito';
  const categoria = typeof params.categoria === 'string' ? params.categoria : null;
  await completarAssinaturas(agora);
  const [{ caixa, resumo }, categorias, ultimaParcela, cartoes, vr, doBanco, applePay, claims] = await Promise.all([
    contaDoMes(mes, agora),
    categoriasDoUsuario(),
    ultimoMesComParcelas(mesAtual(agora)),
    listarCartoes(),
    vrDoUsuario(),
    paraConferir(),
    applePayAConfirmar(),
    supabaseServidor().then((s) => s.auth.getClaims()),
  ]);
  // Open Finance: se a última busca no banco foi há horas, busca de novo depois de mostrar a tela.
  const userId = claims.data?.claims.sub;
  if (userId) after(() => buscarSeAntigo(userId).catch((e) => console.error('Busca no banco:', e)));

  // Crédito: as compras da fatura do mês, juntas por cartão. Débito: a conta, dia a dia — e cada fatura
  // que vence no mês numa linha só, no vencimento ("A pagar" até lá).
  const hoje = diaDe(agora);
  const faturas = new Map<string, Fatura>();
  const pagamentos = new Map<string, PagamentoFatura>();
  const itens: { dia: string; rotulo: string; l?: (typeof caixa)[number]; f?: PagamentoFatura; veio?: { mes: string; valor: number } }[] = [];
  // VR: um extrato à parte, com o saldo dele (depósitos, acertos e os gastos pagos com VR).
  const itensVr: typeof itens = [];
  for (const l of caixa) {
    if (l.forma === 'credito' && l.cartao && l.pagoEm && l.pagoEm.slice(0, 7) === mes) {
      const id = `${l.cartao.id}@${l.mes}`;
      const p = pagamentos.get(id) ?? {
        id,
        cartao: l.cartao.nome,
        mesFatura: l.mes!,
        vence: l.pagoEm,
        total: 0,
        href: l.mes === mesAtual(agora) ? '/lancamentos?ver=credito' : `/lancamentos?mes=${l.mes}&ver=credito`,
      };
      pagamentos.set(id, { ...p, total: p.total + l.valor });
    }
    if (l.mes !== mes) continue;
    if (l.forma === 'credito') {
      const id = l.cartao?.id ?? 'sem-cartao';
      const f = faturas.get(id) ?? {
        id,
        nome: l.cartao?.nome ?? 'cartão excluído',
        fecha: l.cartao ? `Fecha dia ${diaDoFechamento(mes, l.cartao.diaFechamento)} de ${nomeDoMes(mes)}` : null,
        total: 0,
        lancamentos: [],
      };
      faturas.set(id, { ...f, total: f.total + l.valor, lancamentos: [...f.lancamentos, l] });
      continue;
    }
    (l.forma === 'vr' ? itensVr : itens).push({ dia: diaDe(l.data), rotulo: rotuloDoDia(l.data, agora), l });
  }
  // A conta acumula de mês a mês: o primeiro dia mostra o que veio do mês anterior (só referência).
  if (resumo.veio !== 0) {
    const primeiro = `${mes}-01`;
    itens.push({ dia: primeiro, rotulo: rotuloDoDia(`${primeiro}T00:00:00-03:00`, agora), veio: { mes: somarMeses(mes, -1), valor: resumo.veio } });
  }
  const aPagar = [...pagamentos.values()].filter((f) => f.vence > hoje).sort((a, b) => a.vence.localeCompare(b.vence));
  for (const f of pagamentos.values()) {
    if (f.vence <= hoje) itens.push({ dia: f.vence, rotulo: rotuloDoDia(`${f.vence}T12:00:00-03:00`, agora), f });
  }
  const porDia = (lista: typeof itens) => {
    const dias: DiaDeLancamentos[] = [];
    for (const item of lista.sort((a, b) => b.dia.localeCompare(a.dia))) {
      let d = dias.at(-1);
      if (!d || d.rotulo !== item.rotulo) dias.push((d = { rotulo: item.rotulo, lancamentos: [], faturas: [] }));
      if (item.l) d.lancamentos.push(item.l);
      if (item.f) d.faturas.push(item.f);
      if (item.veio) d.veio = item.veio;
    }
    return dias;
  };
  const dias = porDia(itens);
  // A última fatura que fechou, se nada dela foi lançado, aparece vazia com "Lançar o total da fatura".
  for (const c of cartoes) {
    const fechada = somarMeses(faturasDoCartao(agora.toISOString(), c.diaFechamento, c.diaVencimento).aberta, -1);
    if (fechada !== mes || faturas.has(c.id)) continue;
    const fechou = diaDoFechamento(mes, c.diaFechamento);
    faturas.set(c.id, {
      id: c.id,
      nome: c.nome,
      fecha: `Fechou dia ${fechou} · vence dia ${c.diaVencimento}`,
      total: 0,
      lancamentos: [],
      semCompras: { cartao: { id: c.id, nome: c.nome }, mes, fechou },
    });
  }
  return (
    <>
      <TopoFlutuante>
        <MesPicker base="/lancamentos" atual={mes} meses={opcoesDeMes(agora, ultimaParcela)} />
      </TopoFlutuante>
      <CabecaTela titulo="Lançamentos" subtitulo={tituloDoMes(mes, agora)} />
      <ListaLancamentos
        key={`${mes}-${extrato}-${categoria ?? ''}`}
        extratoInicial={extrato}
        faturas={[...faturas.values()]}
        dias={dias}
        aPagar={aPagar}
        categorias={categorias}
        cartoes={cartoes}
        vr={vr && { saldo: vr.saldo, valorMensal: vr.valorMensal, proximo: vr.proximo }}
        diasVr={porDia(itensVr)}
        conta={
          mes > mesAtual(agora)
            ? null
            : { rotulo: mes === mesAtual(agora) ? 'Na conta agora' : `Na conta no fim de ${nomeDoMes(mes)}`, saldo: resumo.sobrou }
        }
        mes={mes}
        gastos={caixa.filter((l) => l.tipo === 'despesa' && l.origem !== 'acerto' && noMes(l, mes))}
        categoriaInicial={categoria}
        doBanco={doBanco}
        applePay={applePay}
      />
    </>
  );
}
