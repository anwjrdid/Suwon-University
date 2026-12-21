const adminEls = {
  alert: document.getElementById('adminAlert'),
  loginCard: document.getElementById('adminLoginCard'),
  loginForm: document.getElementById('adminLoginForm'),
  password: document.getElementById('adminPassword'),
  dashboard: document.getElementById('adminDashboard'),
  totalCount: document.getElementById('adminTotalCount'),
  searchInput: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  logoutBtn: document.getElementById('adminLogoutBtn'),
  collegeStats: document.getElementById('collegeStats'),
  tbody: document.getElementById('submissionsTbody')
};

let allItems = [];

function showAdminAlert(msg, type = 'error') {
  adminEls.alert.textContent = msg;
  adminEls.alert.className = `alert alert-${type}`;
}

function hideAdminAlert() {
  adminEls.alert.className = 'alert hidden';
}

function renderStats(items) {
  const counts = new Map();
  for (const item of items) {
    counts.set(item.college, (counts.get(item.college) || 0) + 1);
  }
  adminEls.collegeStats.innerHTML = '';
  for (const [college, cnt] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const chip = document.createElement('span');
    chip.className = 'stat-chip';
    chip.textContent = `${college} ${cnt}명`;
    adminEls.collegeStats.appendChild(chip);
  }
}

function renderTable(items) {
  adminEls.tbody.innerHTML = '';
  if (!items.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.style.textAlign = 'center';
    td.style.padding = '28px';
    td.style.color = '#64748b';
    td.textContent = '제출된 연서명이 없습니다.';
    tr.appendChild(td);
    adminEls.tbody.appendChild(tr);
    return;
  }

  for (const item of items) {
    const tr = document.createElement('tr');

    const cells = [
      String(item.id),
      new Date(item.created_at).toLocaleString('ko-KR'),
      item.name,
      item.student_id,
      item.college,
      item.email
    ];

    for (const text of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }

    const fileTd = document.createElement('td');
    const link = document.createElement('a');
    link.href = `/api/admin/certificate/${item.id}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.certificate_original_name;
    link.style.color = '#1d4ed8';
    link.style.fontWeight = '600';
    fileTd.appendChild(link);
    tr.appendChild(fileTd);

    const agreeTd = document.createElement('td');
    agreeTd.style.maxWidth = '280px';
    agreeTd.style.whiteSpace = 'pre-wrap';
    agreeTd.textContent = item.petition_agreement_text;
    tr.appendChild(agreeTd);

    adminEls.tbody.appendChild(tr);
  }
}

async function loadSubmissions() {
  hideAdminAlert();
  const res = await fetch('/api/admin/submissions');
  if (res.status === 401) {
    adminEls.loginCard.classList.remove('hidden');
    adminEls.dashboard.classList.add('hidden');
    return;
  }
  const data = await res.json();
  allItems = data.items || [];
  adminEls.totalCount.textContent = String(data.count || 0);
  renderStats(allItems);
  applyFilter();
}

function applyFilter() {
  const q = adminEls.searchInput.value.trim().toLowerCase();
  if (!q) {
    renderTable(allItems);
    return;
  }
  const filtered = allItems.filter((item) =>
    [item.name, item.student_id, item.email, item.college, item.petition_agreement_text]
      .join(' ')
      .toLowerCase()
      .includes(q)
  );
  renderTable(filtered);
}

adminEls.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAdminAlert();
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminEls.password.value })
  });
  const data = await res.json();
  if (!res.ok) {
    showAdminAlert(data.error || '로그인에 실패했습니다.');
    return;
  }
  adminEls.password.value = '';
  adminEls.loginCard.classList.add('hidden');
  adminEls.dashboard.classList.remove('hidden');
  await loadSubmissions();
});

adminEls.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/admin/logout', { method: 'POST' });
  adminEls.dashboard.classList.add('hidden');
  adminEls.loginCard.classList.remove('hidden');
});

adminEls.refreshBtn.addEventListener('click', loadSubmissions);
adminEls.searchInput.addEventListener('input', applyFilter);

(async () => {
  const res = await fetch('/api/admin/me');
  const data = await res.json();
  if (data.authenticated) {
    adminEls.loginCard.classList.add('hidden');
    adminEls.dashboard.classList.remove('hidden');
    await loadSubmissions();
  }
})();
