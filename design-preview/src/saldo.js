/* Página "Saldo que acumula": desenha os ícones e troca o tema. */
desenhaTudo(document);
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tema]');
  if (t) { document.documentElement.dataset.theme = t.dataset.tema; document.querySelectorAll('[data-tema]').forEach((o) => o.setAttribute('aria-pressed', o === t)); }
});
