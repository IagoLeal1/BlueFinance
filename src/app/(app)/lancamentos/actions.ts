'use server';

import { refresh } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { ehLugar, escolherCartao, linhasDoLancamento } from '@/domain/banco';
import { mesAtual } from '@/domain/datas';
import { supabaseServidor } from '@/lib/supabase/server';
import { contaDoMes } from '@/server/lancamentos';

export interface EstadoDoBanco {
  ok?: boolean;
  erro?: string;
}

/**
 * Para conferir › Lançar: a transação do banco vira um lançamento (origem "banco") na categoria escolhida, e o
 * estabelecimento aprende a categoria e o "com o quê" — da próxima vez entra sozinho.
 */
export async function lancarDoBanco(_anterior: EstadoDoBanco, form: FormData): Promise<EstadoDoBanco> {
  const id = String(form.get('id') ?? '');
  const categoriaId = String(form.get('categoria_id') ?? '');
  const supabase = await supabaseServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { erro: 'Sua sessão expirou. Entre de novo.' };

  const { data: t } = await supabase
    .from('transacoes_banco')
    .select('id, tipo, forma, valor, parcelas, data, descricao, nome, estabelecimento, nome_da_conta')
    .eq('id', id)
    .maybeSingle();
  if (!t) return { erro: 'Não achei essa transação do banco.' };
  const tipo = t.tipo as 'despesa' | 'receita';
  const { data: categoria } = await supabase.from('categorias').select('id').eq('id', categoriaId).eq('tipo', tipo).maybeSingle();
  if (!categoria) return { erro: 'Escolha a categoria.' };
  const descricao = String(form.get('descricao') ?? '').trim() || t.nome || t.descricao;
  const { data: cartoes } = await supabase.from('cartoes').select('id, nome, dia_fechamento').order('criado_em');
  const cartao = t.forma === 'credito' ? escolherCartao((cartoes ?? []).map((c) => ({ id: c.id, nome: c.nome, diaFechamento: c.dia_fechamento })), t.nome_da_conta) : null;

  let linhas;
  try {
    linhas = linhasDoLancamento(
      { tipo, forma: t.forma as 'debito' | 'pix' | 'credito', valor: t.valor, parcelas: t.parcelas, data: t.data },
      { userId, categoriaId: categoria.id, descricao, compraId: randomUUID(), cartao },
    );
  } catch (e) {
    return { erro: (e as Error).message };
  }

  // Marca antes de lançar: dois toques seguidos não lançam duas vezes.
  const { data: marcada } = await supabase
    .from('transacoes_banco')
    .update({ situacao: 'lancado' })
    .eq('id', t.id)
    .eq('situacao', 'conferir')
    .select('id');
  if (!marcada?.length) {
    refresh();
    return { ok: true };
  }
  const { data: criados, error } = await supabase.from('lancamentos').insert(linhas).select('id, parcela').order('parcela');
  if (error || !criados?.length) {
    await supabase.from('transacoes_banco').update({ situacao: 'conferir' }).eq('id', t.id);
    return { erro: 'Não foi possível lançar. Tente de novo.' };
  }
  await supabase.from('transacoes_banco').update({ lancamento_id: criados[0]!.id }).eq('id', t.id);
  // Só aprende quando o banco diz o lugar ("Débito de Cartão" não é lugar).
  if (ehLugar(t.estabelecimento)) {
    await supabase
      .from('regras_banco')
      .upsert({ user_id: userId, tipo, estabelecimento: t.estabelecimento, categoria_id: categoria.id, descricao }, { onConflict: 'user_id,tipo,estabelecimento' });
  }
  refresh();
  return { ok: true };
}

/** Para conferir › Ignorar: sai da lista sem lançar (ex.: transferência entre contas suas). */
export async function ignorarDoBanco(_anterior: EstadoDoBanco, form: FormData): Promise<EstadoDoBanco> {
  const supabase = await supabaseServidor();
  const { error } = await supabase
    .from('transacoes_banco')
    .update({ situacao: 'ignorado' })
    .eq('id', String(form.get('id') ?? ''))
    .eq('situacao', 'conferir');
  if (error) return { erro: 'Não foi possível ignorar. Tente de novo.' };
  refresh();
  return { ok: true };
}

/**
 * Para conferir › Confirmar (Apple Pay em lugar novo): o gasto já conta no mês; aqui ele fica com a categoria e o
 * "com o quê" escolhidos, e o lugar aprende — da próxima vez entra sozinho assim.
 */
export async function confirmarApplePay(_anterior: EstadoDoBanco, form: FormData): Promise<EstadoDoBanco> {
  const id = String(form.get('id') ?? '');
  const supabase = await supabaseServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { erro: 'Sua sessão expirou. Entre de novo.' };

  const { data: l } = await supabase.from('lancamentos').select('id, descricao, estabelecimento').eq('id', id).maybeSingle();
  if (!l) return { erro: 'Não achei esse gasto.' };
  const { data: categoria } = await supabase
    .from('categorias')
    .select('id')
    .eq('id', String(form.get('categoria_id') ?? ''))
    .eq('tipo', 'despesa')
    .maybeSingle();
  if (!categoria) return { erro: 'Escolha a categoria.' };
  const descricao = String(form.get('descricao') ?? '').trim() || l.descricao;

  const { error } = await supabase.from('lancamentos').update({ categoria_id: categoria.id, descricao, a_confirmar: false }).eq('id', l.id);
  if (error) return { erro: 'Não foi possível confirmar. Tente de novo.' };
  if (l.estabelecimento && ehLugar(l.estabelecimento)) {
    await supabase
      .from('regras_banco')
      .upsert(
        { user_id: userId, tipo: 'despesa', estabelecimento: l.estabelecimento, categoria_id: categoria.id, descricao },
        { onConflict: 'user_id,tipo,estabelecimento' },
      );
  }
  refresh();
  return { ok: true };
}

/**
 * Extrato do VR › Depósito do VR: quanto caiu de verdade naquele mês (design kit: TelaDepositoVr). Muda só esse
 * depósito; o valor de Ajustes continua sendo o previsto dos próximos meses.
 */
export async function acertarDepositoVr(_anterior: EstadoDoBanco, form: FormData): Promise<EstadoDoBanco> {
  const valor = Number(form.get('valor_centavos'));
  if (!Number.isSafeInteger(valor) || valor <= 0) return { erro: 'Digite quanto caiu, maior que zero.' };
  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from('lancamentos')
    .update({ valor })
    .eq('id', String(form.get('id') ?? ''))
    .eq('origem', 'vr')
    .select('id');
  if (error || !data?.length) return { erro: 'Não foi possível salvar. Tente de novo.' };
  refresh();
  return { ok: true };
}

/**
 * "Saldo na conta" (tocar no saldo do Início): o saldo de hoje que o banco mostra. A diferença para o saldo que o
 * app calculou vira um "Acerto do saldo" (origem "acerto", fora de Entrou, Saiu e das categorias). Sem mexer no
 * valor que o app mostrava, não há acerto.
 */
export async function acertarSaldoDaConta(_anterior: EstadoDoBanco, form: FormData): Promise<EstadoDoBanco> {
  const saldo = Number(form.get('saldo'));
  const mostrado = Number(form.get('saldo_mostrado'));
  if (!Number.isSafeInteger(saldo)) return { erro: 'Digite o saldo de hoje.' };
  if (Number.isSafeInteger(mostrado) && saldo === mostrado) return { ok: true };
  const supabase = await supabaseServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { erro: 'Sua sessão expirou. Entre de novo.' };

  const agora = new Date();
  const { resumo } = await contaDoMes(mesAtual(agora), agora);
  const diferenca = saldo - resumo.sobrou;
  if (diferenca !== 0) {
    const { error } = await supabase.from('lancamentos').insert({
      user_id: userId,
      tipo: diferenca > 0 ? 'receita' : 'despesa',
      valor: Math.abs(diferenca),
      descricao: 'Acerto do saldo',
      data: agora.toISOString(),
      forma_pagamento: 'debito',
      origem: 'acerto',
    });
    if (error) return { erro: 'Não foi possível salvar o saldo. Tente de novo.' };
  }
  refresh();
  return { ok: true };
}
