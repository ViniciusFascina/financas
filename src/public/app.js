const brl = (cents) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const monthLabel = (m) => {
  const [y, mo] = m.split('-');
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${names[Number(mo) - 1]}/${y.slice(2)}`;
};

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 5000);
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  let body = null;
  try { body = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok) throw new Error(body?.error || `Erro ${res.status}`);
  return body;
}

// --- Tabs ---------------------------------------------------------------

const TABS = ['resumo', 'mes', 'pendentes', 'importar', 'regras'];
function showTab(name) {
  for (const t of TABS) {
    document.getElementById(`tab-${t}`).hidden = t !== name;
    document.querySelector(`.tab[data-tab="${t}"]`).classList.toggle('active', t === name);
  }
  if (name === 'resumo') loadSummary();
  if (name === 'mes') loadMonthTab();
  if (name === 'pendentes') loadPending();
  if (name === 'regras') loadRules();
}

for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
}

// --- Bar chart helper -----------------------------------------------------

function renderBars(container, rows, max) {
  container.innerHTML = '';
  if (!rows.length) {
    container.innerHTML = '<p class="muted">Nada aqui.</p>';
    return;
  }
  const scale = max || Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const pct = Math.max((Math.abs(r.value) / scale) * 100, 1);
    row.innerHTML = `
      <span class="bar-label" title="${r.label}">${r.label}</span>
      <span class="bar-track"><span class="bar-fill ${r.color || 'blue'}" style="width:${pct}%"></span></span>
      <span class="bar-value">${brl(r.value)}</span>`;
    container.appendChild(row);
  }
}

// --- Resumo ---------------------------------------------------------------

let summaryCache = null;

async function loadSummary() {
  const data = await api('/api/summary');
  summaryCache = data;
  updatePendingBadge(data.pending);

  const tiles = document.getElementById('resumo-tiles');
  const last = data.rows.at(-1);
  if (!last) {
    tiles.innerHTML = '';
    document.getElementById('resumo-chart').innerHTML =
      '<p class="muted">Nada importado ainda. Vá em "Importar" para começar.</p>';
    document.querySelector('#resumo-table tbody').innerHTML = '';
    return;
  }
  const balance = last.income + last.expense;
  tiles.innerHTML = `
    <div class="tile"><div class="label">Receitas (${monthLabel(last.month)})</div><div class="value income">${brl(last.income)}</div></div>
    <div class="tile"><div class="label">Despesas (${monthLabel(last.month)})</div><div class="value expense">${brl(-last.expense)}</div></div>
    <div class="tile"><div class="label">Saldo (${monthLabel(last.month)})</div><div class="value balance ${balance >= 0 ? 'pos' : 'neg'}">${brl(balance)}</div></div>`;

  const max = Math.max(...data.rows.map((r) => Math.max(r.income, Math.abs(r.expense))), 1);
  const chart = document.getElementById('resumo-chart');
  chart.innerHTML = '<div class="legend"><span><i class="blue"></i>Receitas</span><span><i class="orange"></i>Despesas</span></div>';
  const wrap = document.createElement('div');
  wrap.className = 'chart';
  chart.appendChild(wrap);
  const barRows = data.rows.flatMap((r) => [
    { label: `${monthLabel(r.month)} · receitas`, value: r.income, color: 'blue' },
    { label: `${monthLabel(r.month)} · despesas`, value: -r.expense, color: 'orange' },
  ]);
  renderBars(wrap, barRows, max);

  const tbody = document.querySelector('#resumo-table tbody');
  tbody.innerHTML = data.rows.map((r) => `
    <tr>
      <td>${monthLabel(r.month)}</td>
      <td class="num">${brl(r.income)}</td>
      <td class="num">${brl(-r.expense)}</td>
      <td class="num">${brl(r.income + r.expense)}</td>
      <td class="num">${r.n}</td>
    </tr>`).join('');
}

function updatePendingBadge(n) {
  const badge = document.getElementById('pending-badge');
  badge.hidden = !n;
  badge.textContent = n || '';
}

// --- Mês --------------------------------------------------------------

async function loadMonthTab() {
  if (!summaryCache) summaryCache = await api('/api/summary');
  const select = document.getElementById('mes-select');
  const months = summaryCache.rows.map((r) => r.month);
  if (!months.length) {
    document.getElementById('mes-expenses').innerHTML = '<p class="muted">Nada importado ainda.</p>';
    document.getElementById('mes-income').innerHTML = '';
    return;
  }
  select.innerHTML = months.map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('');
  select.value = months.at(-1);
  await loadMonth(select.value);
}

document.getElementById('mes-select').addEventListener('change', (e) => loadMonth(e.target.value));

async function loadMonth(month) {
  const data = await api(`/api/month/${encodeURIComponent(month)}`);
  const totalExp = Math.abs(data.totalExpense);
  renderBars(
    document.getElementById('mes-expenses'),
    data.expenses.map((r) => ({ label: r.category, value: -r.total, color: 'orange' })),
  );
  renderBars(
    document.getElementById('mes-income'),
    data.income.map((r) => ({ label: r.category, value: r.total, color: 'blue' })),
  );
  const internalWrap = document.getElementById('mes-internal-wrap');
  internalWrap.hidden = !data.internal.length;
  if (data.internal.length) {
    renderBars(
      document.getElementById('mes-internal'),
      data.internal.map((r) => ({ label: r.category, value: r.total, color: 'blue' })),
    );
  }
  document.getElementById('mes-saldo').textContent =
    `Saldo do mês (receitas - despesas): ${brl(data.totalIncome + data.totalExpense)} · despesas totais ${brl(totalExp)}`;
}

// --- Pendentes --------------------------------------------------------

async function loadPending() {
  const rows = await api('/api/pending');
  const tbody = document.querySelector('#pendentes-table tbody');
  document.getElementById('pendentes-empty').hidden = !!rows.length;
  tbody.innerHTML = rows.map((r, i) => `
    <tr>
      <td>${escapeHtml(r.merchant)}</td>
      <td class="num">${r.n}</td>
      <td class="num">${brl(r.total)}</td>
      <td>${r.first} a ${r.last}</td>
      <td>
        <form class="classify-form" data-merchant="${escapeAttr(r.merchant)}">
          <input type="text" placeholder="Categoria" required />
          <label><input type="checkbox" /> interna</label>
          <button class="btn" type="submit">Classificar</button>
        </form>
      </td>
    </tr>`).join('');

  for (const form of tbody.querySelectorAll('.classify-form')) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const merchant = form.dataset.merchant;
      const category = form.querySelector('input[type="text"]').value.trim();
      const internal = form.querySelector('input[type="checkbox"]').checked;
      if (!category) return;
      try {
        const { n } = await api('/api/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ merchant, category, internal }),
        });
        toast(`Regra salva: "${merchant}" -> ${category} (${n} transações).`);
        await loadPending();
        summaryCache = null;
      } catch (err) {
        toast(err.message);
      }
    });
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

// --- Importar -----------------------------------------------------------

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');

fileInput.addEventListener('change', () => uploadFiles(fileInput.files));

['dragenter', 'dragover'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag'); }));
['dragleave', 'drop'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); }));
dropzone.addEventListener('drop', (e) => uploadFiles(e.dataTransfer.files));

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);

  const list = document.getElementById('import-results');
  try {
    const { results } = await api('/api/import', { method: 'POST', body: form });
    list.innerHTML = results.map((r) =>
      `<li>${r.file} [${r.kind}, ${r.period}]: ${r.total} linhas, ${r.added} novas, ${r.duplicates} já existentes</li>`,
    ).join('') + list.innerHTML;
    summaryCache = null;
    loadSummary();
  } catch (err) {
    list.innerHTML = `<li class="error">${err.message}</li>` + list.innerHTML;
  }
  fileInput.value = '';
}

// --- Regras ---------------------------------------------------------------

async function loadRules() {
  const { user, default: defaults } = await api('/api/rules');
  const userBody = document.getElementById('rules-user');
  userBody.innerHTML = user.length
    ? user.map((r) => `
      <tr>
        <td><code class="pattern">${escapeHtml(r.pattern)}</code></td>
        <td>${escapeHtml(r.category)}</td>
        <td>${r.internal ? 'sim' : ''}</td>
        <td><button class="btn danger" data-pattern="${escapeAttr(r.pattern)}">Remover</button></td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="muted">Nenhuma regra sua ainda.</td></tr>';

  document.getElementById('rules-default').innerHTML = defaults.map((r) => `
    <tr>
      <td><code class="pattern">${escapeHtml(r.pattern)}</code></td>
      <td>${escapeHtml(r.category)}</td>
      <td>${r.internal ? 'sim' : ''}</td>
    </tr>`).join('');

  for (const btn of userBody.querySelectorAll('button[data-pattern]')) {
    btn.addEventListener('click', async () => {
      try {
        await api('/api/rules/user', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pattern: btn.dataset.pattern }),
        });
        toast('Regra removida.');
        loadRules();
        summaryCache = null;
      } catch (err) {
        toast(err.message);
      }
    });
  }
}

// --- Início -----------------------------------------------------------

loadSummary();
