const $ = (id) => document.getElementById(id);
const PDF_TITLE = '[붙임1] 학생총회 소집 요구 연서명부';
const PAGE_TITLE = document.title;

let roster = [];

function showAlert(message) {
  $('rosterAlert').textContent = message;
  $('rosterAlert').className = 'alert alert-error';
}

function hideAlert() {
  $('rosterAlert').className = 'alert hidden';
}

function setLoggedIn(loggedIn) {
  $('loginCard').classList.toggle('hidden', loggedIn);
  $('dashboard').classList.toggle('hidden', !loggedIn);
  if (!loggedIn) {
    roster = [];
    for (const id of ['rosterTbody', 'collegeStats', 'printTbody', 'printCollegeTbody']) {
      $(id).replaceChildren();
    }
  }
}

function formatKst(value) {
  return new Date(value).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function maskName(name) {
  const chars = [...String(name)];
  return chars[0] + '○'.repeat(Math.max(1, chars.length - 1));
}

function maskStudentId(studentId) {
  const id = String(studentId);
  // 짧은 학번은 앞뒤를 모두 남기면 거의 드러나므로 첫 글자만 표시
  if (id.length < 7) return id[0] + '*'.repeat(id.length - 1);
  return id.slice(0, 2) + '*'.repeat(id.length - 4) + id.slice(-2);
}

function countByCollege(items) {
  const counts = new Map();
  for (const { college } of items) counts.set(college, (counts.get(college) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
}

function buildRow(cells) {
  const tr = document.createElement('tr');
  for (const cell of cells) {
    const td = document.createElement('td');
    td.append(cell);
    tr.append(td);
  }
  return tr;
}

function buildFileLink(kind, id) {
  const link = document.createElement('a');
  link.href = `/api/admin/${kind}/${id}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = '보기';
  return link;
}

function renderTable() {
  const q = $('searchInput').value.trim().toLowerCase();
  const items = roster.filter((item) =>
    `${item.name} ${item.student_id} ${item.college}`.toLowerCase().includes(q)
  );
  $('rosterTbody').replaceChildren(
    ...items.map((item) =>
      buildRow([
        String(item.seq),
        item.name,
        item.student_id,
        item.college,
        formatKst(item.created_at),
        item.signature_original_name ? buildFileLink('signature', item.id) : '-',
        buildFileLink('certificate', item.id)
      ])
    )
  );
  if (!items.length) {
    const tr = buildRow([q ? '검색 결과가 없습니다.' : '제출된 연서가 없습니다.']);
    tr.firstChild.colSpan = 7;
    $('rosterTbody').append(tr);
  }
}

async function loadRoster() {
  const res = await fetch('/api/admin/submissions');
  if (res.status === 401) {
    setLoggedIn(false);
    throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '명부를 불러오지 못했습니다.');

  // 제출 순서대로 연번 부여
  roster = data.items
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
    .map((item, index) => ({ ...item, seq: index + 1 }));

  setLoggedIn(true);
  $('totalCount').textContent = String(roster.length);
  $('collegeStats').replaceChildren(
    ...countByCollege(roster).map(([college, count]) => {
      const chip = document.createElement('span');
      chip.className = 'stat-chip';
      chip.textContent = `${college} ${count}명`;
      return chip;
    })
  );
  renderTable();
}

async function exportPdf() {
  await loadRoster();
  if (!roster.length) throw new Error('내보낼 연서가 없습니다.');

  const full = document.querySelector('input[name="exportMode"]:checked').value === 'full';
  $('printMeta').textContent = `총 ${roster.length}명 · ${formatKst(new Date())} 기준`;
  $('printCollegeTbody').replaceChildren(
    ...countByCollege(roster).map(([college, count]) => buildRow([college, `${count}명`]))
  );
  $('printTbody').replaceChildren(
    ...roster.map((item) =>
      buildRow([
        String(item.seq),
        full ? item.name : maskName(item.name),
        full ? item.student_id : maskStudentId(item.student_id),
        item.college,
        formatKst(item.created_at),
        item.petition_agreed ? '동의' : '미동의'
      ])
    )
  );

  // 문서 제목이 PDF 기본 파일명으로 사용됨
  document.title = PDF_TITLE;
  document.body.classList.add('printing-roster');
  window.print();
}

window.addEventListener('afterprint', () => {
  document.title = PAGE_TITLE;
  document.body.classList.remove('printing-roster');
});

async function run(action) {
  hideAlert();
  try {
    await action();
  } catch (err) {
    showAlert(err?.message || '요청 처리 중 오류가 발생했습니다.');
  }
}

$('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  run(async () => {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: $('passwordInput').value })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '로그인에 실패했습니다.');
    $('passwordInput').value = '';
    await loadRoster();
  });
});

$('logoutBtn').addEventListener('click', () =>
  run(async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    setLoggedIn(false);
  })
);
$('refreshBtn').addEventListener('click', () => run(loadRoster));
$('exportPdfBtn').addEventListener('click', () => run(exportPdf));
$('searchInput').addEventListener('input', renderTable);

run(async () => {
  const res = await fetch('/api/admin/me');
  const data = await res.json();
  if (data.authenticated) await loadRoster();
});
