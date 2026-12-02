import { test, expect, entrar, semearLancamentos, type Page } from './fixtures';
import { mesAtual, nomeDoMes, somarMeses } from '../../src/domain/datas';

/** Pedido do dono em 2/12/2026: na virada do mês o saldo voltava a zero. Agora acumula, como o VR. */
const resumo = (page: Page) => page.getByRole('region', { name: /^Resumo de / });
const linha = (page: Page, texto: string) => page.getByRole('listitem').filter({ hasText: texto });

test.describe('saldo da conta que acumula', () => {
  test('o que sobrou no mês passado vem para este ("Veio") e a água mede o que você tinha', async ({ page, usuario }) => {
    const passado = somarMeses(mesAtual(new Date()), -1);
    await semearLancamentos(usuario, [
      { tipo: 'receita', valor: 500000, categoria: 'Salário', descricao: 'Salário', data: `${passado}-05T12:00:00-03:00` },
      { valor: 120000, categoria: 'Moradia', descricao: 'Aluguel', data: `${passado}-06T12:00:00-03:00` },
      { valor: 13999, categoria: 'Mercado', descricao: 'Feira' },
    ]);
    await entrar(page, usuario);

    await expect(resumo(page).getByText('R$ 3.660,01')).toBeVisible();
    await expect(resumo(page).getByRole('group', { name: 'Veio' })).toContainText('R$ 3.800');
    await expect(resumo(page).getByRole('group', { name: 'Entrou' })).toContainText('R$ 0');
    await expect(resumo(page).getByRole('group', { name: 'Saiu' })).toContainText('R$ 140');
    await expect(page.getByText('96% do que tinha')).toBeVisible();

    // No mês passado, o saldo do fim dele (sem nada vindo de antes).
    await page.goto(`/?mes=${passado}`);
    await expect(resumo(page).getByText('R$ 3.800,00')).toBeVisible();
    await expect(resumo(page).getByRole('group', { name: 'Veio' })).toContainText('R$ 0');
  });

  test('tocar no saldo abre "Saldo na conta": a diferença vira um acerto, fora de Entrou e Saiu, e dá para apagar', async ({ page, usuario }) => {
    await semearLancamentos(usuario, [{ tipo: 'receita', valor: 100000, categoria: 'Salário', descricao: 'Salário' }]);
    await entrar(page, usuario);
    const sheet = page.getByRole('dialog', { name: 'Saldo na conta' });

    // Salvar sem mexer no valor não cria acerto.
    await page.getByRole('button', { name: 'Acertar o saldo na conta' }).click();
    await expect(sheet.getByLabel('Saldo de hoje')).toHaveValue('R$ 1.000,00');
    await sheet.getByRole('button', { name: 'Salvar saldo' }).click();
    await expect(sheet).toBeHidden();

    await page.getByRole('button', { name: 'Acertar o saldo na conta' }).click();
    await sheet.getByLabel('Saldo de hoje').fill('125000');
    await expect(sheet).toContainText('Pelo app: R$ 1.000,00');
    await expect(sheet).toContainText('+ R$ 250,00');
    await sheet.getByRole('button', { name: 'Salvar saldo' }).click();
    await expect(sheet).toBeHidden();
    await expect(resumo(page).getByText('R$ 1.250,00')).toBeVisible();
    await expect(resumo(page).getByRole('group', { name: 'Entrou' })).toContainText('R$ 1.000');

    await page.goto('/lancamentos');
    await expect(page.getByRole('region', { name: 'Na conta agora' })).toContainText('R$ 1.250,00');
    await expect(linha(page, 'Acerto do saldo')).toHaveCount(1);
    await expect(linha(page, 'Acerto do saldo')).toContainText('Fora de Entrou e Saiu');
    await expect(linha(page, 'Acerto do saldo')).toContainText('+ R$ 250,00');

    await linha(page, 'Acerto do saldo').getByRole('button').click();
    const acerto = page.getByRole('dialog', { name: 'Acerto do saldo' });
    await acerto.getByRole('button', { name: 'Apagar acerto' }).click();
    await expect(acerto).toBeHidden();
    await expect(linha(page, 'Acerto do saldo')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Na conta agora' })).toContainText('R$ 1.000,00');
  });

  test('o extrato de Débito começa com o que veio do mês passado', async ({ page, usuario }) => {
    const passado = somarMeses(mesAtual(new Date()), -1);
    await semearLancamentos(usuario, [
      { tipo: 'receita', valor: 500000, categoria: 'Salário', descricao: 'Salário', data: `${passado}-05T12:00:00-03:00` },
      { valor: 13999, categoria: 'Mercado', descricao: 'Feira' },
    ]);
    await entrar(page, usuario);
    await page.goto('/lancamentos');
    await expect(page.getByRole('region', { name: 'Na conta agora' })).toContainText('R$ 4.860,01');
    await expect(linha(page, `Veio de ${nomeDoMes(passado)}`)).toContainText('R$ 5.000,00');

    await page.goto(`/lancamentos?mes=${passado}`);
    await expect(page.getByRole('region', { name: /^Na conta no fim de / })).toContainText('R$ 5.000,00');
    await expect(linha(page, 'Veio de ')).toHaveCount(0);
  });
});
