const adminEls = {
  alert: document.getElementById('adminAlert'),
  loginCard: document.getElementById('adminLoginCard'),
  loginForm: document.getElementById('adminLoginForm'),
  password: document.getElementById('adminPassword'),
  dashboard: document.getElementById('adminDashboard'),
  totalCount: document.getElementById('adminTotalCount'),
  searchInput: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  downloadAllZipBtn: document.getElementById('downloadAllZipBtn'),
  zipProgress: document.getElementById('zipProgress'),
  logoutBtn: document.getElementById('adminLogoutBtn'),
  collegeStats: document.getElementById('collegeStats'),
  tbody: document.getElementById('submissionsTbody'),
  paginationBar: document.getElementById('paginationBar'),
  paginationInfo: document.getElementById('paginationInfo'),
  paginationButtons: document.getElementById('paginationButtons'),
  agreementModal: document.getElementById('agreementModal'),
  closeAgreementBtn: document.getElementById('closeAgreementBtn'),
  agreementModalMeta: document.getElementById('agreementModalMeta'),
  agreementModalText: document.getElementById('agreementModalText')
};

const PAGE_SIZE = 10;
let allItems = [];
let filteredItems = [];
let currentPage = 1;

function showAdminAlert(msg, type = 'error') {
  adminEls.alert.textContent = msg;
  adminEls.alert.className = `alert alert-${type}`;
}

function hideAdminAlert() {
  adminEls.alert.className = 'alert hidden';
}

function showZipProgress(msg) {
  adminEls.zipProgress.textContent = msg;
  adminEls.zipProgress.className = 'alert alert-info';
}

function hideZipProgress() {
  adminEls.zipProgress.className = 'alert alert-info hidden';
  adminEls.zipProgress.textContent = '';
}

function sanitizeFilename(value, fallback = 'unknown') {
  const cleaned = String(value || '')
    .replace(/[\\/:*?"<>|\r\n\t\0]/g, '_')
    .trim();
  return cleaned || fallback;
}

function formatKst(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
}

function formatCompactDate(value) {
  if (!value) return '-';
  const d = new Date(value);
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}

function buildAgreementText(item, seq) {
  const displayNo = seq ?? item.seq ?? item.id;
  const lines = [
    '========================================',
    '수원대학교 학생 연서명 제출 내역',
    '========================================',
    `제출 번호: ${displayNo}`,
    `이름: ${item.name}`,
    `학번: ${item.student_id}`,
    `소속대학: ${item.college}`,
    `학교 이메일: ${item.email}`,
    `제출 일시: ${formatKst(item.created_at)}`,
    `최근 수정 일시: ${formatKst(item.updated_at || item.created_at)}`,
    `재학증명서 파일명: ${item.certificate_original_name}`,
    `자필 서명 파일명: ${item.signature_original_name || '미첨부'}`,
    `연서명 내용 동의: ${item.petition_agreed ? '동의' : '미동의'}`,
    `개인정보 수집 및 이용 동의: ${item.privacy_agreed ? '동의' : '미동의'}`,
    '',
    '-------------- [연서 동의글] --------------',
    item.petition_agreement_text || '',
    ''
  ];
  return '\uFEFF' + lines.join('\r\n');
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function buildSummaryCsv(items) {
  const headers = [
    '번호',
    '제출일시',
    '수정일시',
    '학교이메일',
    '이름',
    '학번',
    '소속대학',
    '재학증명서파일명',
    '연서동의글',
    '연서동의여부',
    '개인정보동의여부'
  ];

  const rows = items.map((item, idx) => [
    item.seq ?? idx + 1,
    formatKst(item.created_at),
    formatKst(item.updated_at || item.created_at),
    item.email,
    item.name,
    item.student_id,
    item.college,
    item.certificate_original_name,
    item.petition_agreement_text,
    item.petition_agreed ? '동의' : '미동의',
    item.privacy_agreed ? '동의' : '미동의'
  ]);

  return (
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
  );
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function fetchSignedItems(ids = null) {
  const res = await fetch('/api/admin/certificate-urls', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ids ? { ids } : {})
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || '재학증명서 다운로드 링크를 가져오지 못했습니다.');
  }
  return data.items || [];
}

async function downloadSingleZip(item, buttonEl) {
  if (typeof window.JSZip === 'undefined') {
    showAdminAlert('ZIP 라이브러리(JSZip)를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    return;
  }

  hideAdminAlert();
  const originalText = buttonEl.textContent;
  buttonEl.disabled = true;
  buttonEl.textContent = '생성 중...';

  try {
    const [target] = await fetchSignedItems([item.id]);
    if (!target) {
      throw new Error('제출 내역을 찾을 수 없습니다.');
    }

    const zip = new window.JSZip();
    const baseName = `${sanitizeFilename(target.student_id)}_${sanitizeFilename(target.name)}`;
    zip.file('동의내용.txt', buildAgreementText(target, item.seq));

    if (target.signedUrl) {
      const fileRes = await fetch(target.signedUrl);
      if (!fileRes.ok) {
        throw new Error('재학증명서 파일 다운로드에 실패했습니다.');
      }
      const blob = await fileRes.blob();
      const certName = `재학증명서_${sanitizeFilename(target.certificate_original_name, 'certificate')}`;
      zip.file(certName, blob);
    }

    if (target.signatureSignedUrl) {
      const sigRes = await fetch(target.signatureSignedUrl);
      if (sigRes.ok) {
        const sigBlob = await sigRes.blob();
        const sigName = `자필서명_${sanitizeFilename(target.signature_original_name, 'signature.png')}`;
        zip.file(sigName, sigBlob);
      }
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerBlobDownload(zipBlob, `${baseName}.zip`);
  } catch (err) {
    showAdminAlert(err?.message || '개별 ZIP 생성 중 오류가 발생했습니다.');
  } finally {
    buttonEl.disabled = false;
    buttonEl.textContent = originalText;
  }
}

async function downloadAllZip() {
  if (typeof window.JSZip === 'undefined') {
    showAdminAlert('ZIP 라이브러리(JSZip)를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    return;
  }

  hideAdminAlert();
  adminEls.downloadAllZipBtn.disabled = true;
  adminEls.downloadAllZipBtn.textContent = 'ZIP 준비 중...';
  showZipProgress('전체 제출 목록과 재학증명서 다운로드 링크를 준비하고 있습니다...');

  try {
    const rawItems = await fetchSignedItems(null);
    if (!rawItems.length) {
      hideZipProgress();
      showAdminAlert('다운로드할 제출 내역이 없습니다.');
      return;
    }

    // 제출 순서대로 1번부터 빈 번호 없이 연번 부여
    const items = rawItems
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
      .map((item, idx) => ({ ...item, seq: idx + 1 }));

    const zip = new window.JSZip();
    zip.file('00_전체목록.csv', buildSummaryCsv(items));

    let completed = 0;
    let failedCount = 0;
    const total = items.length;
    const concurrency = 5;
    let cursor = 0;

    async function worker() {
      while (cursor < total) {
        const idx = cursor++;
        const item = items[idx];
        const seqStr = String(item.seq).padStart(3, '0');
        const folderName = `${seqStr}_${sanitizeFilename(item.student_id)}_${sanitizeFilename(item.name)}`;
        const folder = zip.folder(folderName);

        folder.file('동의내용.txt', buildAgreementText(item, item.seq));

        if (item.signedUrl) {
          try {
            const fileRes = await fetch(item.signedUrl);
            if (fileRes.ok) {
              const blob = await fileRes.blob();
              const certName = `재학증명서_${sanitizeFilename(item.certificate_original_name, 'certificate')}`;
              folder.file(certName, blob);
            } else {
              failedCount++;
              folder.file('재학증명서_다운로드실패.txt', `HTTP ${fileRes.status}`);
            }
          } catch {
            failedCount++;
            folder.file('재학증명서_다운로드실패.txt', '네트워크 오류로 파일을 가져오지 못했습니다.');
          }
        }

        if (item.signatureSignedUrl) {
          try {
            const sigRes = await fetch(item.signatureSignedUrl);
            if (sigRes.ok) {
              const sigBlob = await sigRes.blob();
              const sigName = `자필서명_${sanitizeFilename(item.signature_original_name, 'signature.png')}`;
              folder.file(sigName, sigBlob);
            }
          } catch {
            // 자필 서명 개별 실패는 전체 ZIP 생성을 중단하지 않음
          }
        }

        completed++;
        showZipProgress(`재학증명서 수집 중... (${completed} / ${total}명)`);
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));

    showZipProgress(`ZIP 파일 압축 중... (${total}명)`);
    const zipBlob = await zip.generateAsync(
      { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } },
      (meta) => {
        showZipProgress(`ZIP 파일 압축 중... ${Math.round(meta.percent)}%`);
      }
    );

    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    triggerBlobDownload(zipBlob, `suwon-petition-all-${today}.zip`);

    hideZipProgress();
    if (failedCount > 0) {
      showAdminAlert(
        `전체 ZIP 다운로드 완료 (총 ${total}명 중 ${failedCount}건의 증명서 파일은 가져오지 못했습니다.)`,
        'error'
      );
    } else {
      showAdminAlert(`총 ${total}명의 동의 내용과 재학증명서를 ZIP으로 다운로드했습니다.`, 'success');
    }
  } catch (err) {
    hideZipProgress();
    showAdminAlert(err?.message || '전체 ZIP 생성 중 오류가 발생했습니다.');
  } finally {
    adminEls.downloadAllZipBtn.disabled = false;
    adminEls.downloadAllZipBtn.textContent = '전체 ZIP 다운로드';
  }
}

// 연서 동의글 상세 팝업
function openAgreementModal(item) {
  const metaRows = [
    ['제출 번호', `#${item.seq ?? item.id}`],
    ['이름 / 학번', `${item.name} (${item.student_id})`],
    ['소속대학', item.college],
    ['학교 이메일', item.email],
    ['제출 일시', formatKst(item.created_at)]
  ];

  adminEls.agreementModalMeta.innerHTML = '';
  for (const [label, val] of metaRows) {
    const k = document.createElement('div');
    k.style.fontWeight = '700';
    k.style.color = '#64748b';
    k.textContent = label;

    const v = document.createElement('div');
    v.style.fontWeight = '600';
    v.style.color = '#0f172a';
    v.style.wordBreak = 'break-word';
    v.textContent = val;

    adminEls.agreementModalMeta.append(k, v);
  }

  adminEls.agreementModalText.textContent = item.petition_agreement_text || '(내용 없음)';
  adminEls.agreementModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeAgreementModal() {
  adminEls.agreementModal.classList.add('hidden');
  document.body.style.overflow = '';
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

function renderPagination(totalCount, totalPages) {
  if (totalCount === 0) {
    adminEls.paginationBar.classList.add('hidden');
    return;
  }

  adminEls.paginationBar.classList.remove('hidden');
  const start = (currentPage - 1) * PAGE_SIZE + 1;
  const end = Math.min(totalCount, currentPage * PAGE_SIZE);
  adminEls.paginationInfo.textContent = `총 ${totalCount}건 중 ${start}–${end}번째 (${currentPage} / ${totalPages} 페이지)`;

  adminEls.paginationButtons.innerHTML = '';

  const addBtn = (label, targetPage, { active = false, disabled = false } = {}) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `page-btn${active ? ' active' : ''}`;
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled && !active) {
      btn.addEventListener('click', () => {
        currentPage = targetPage;
        renderCurrentPage();
      });
    }
    adminEls.paginationButtons.appendChild(btn);
  };

  addBtn('이전', currentPage - 1, { disabled: currentPage <= 1 });

  const windowSize = 7;
  let startPage = Math.max(1, currentPage - Math.floor(windowSize / 2));
  let endPage = Math.min(totalPages, startPage + windowSize - 1);
  if (endPage - startPage + 1 < windowSize) {
    startPage = Math.max(1, endPage - windowSize + 1);
  }

  if (startPage > 1) {
    addBtn('1', 1);
    if (startPage > 2) {
      const dots = document.createElement('span');
      dots.style.padding = '0 4px';
      dots.style.color = '#64748b';
      dots.textContent = '…';
      adminEls.paginationButtons.appendChild(dots);
    }
  }

  for (let p = startPage; p <= endPage; p++) {
    addBtn(String(p), p, { active: p === currentPage });
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) {
      const dots = document.createElement('span');
      dots.style.padding = '0 4px';
      dots.style.color = '#64748b';
      dots.textContent = '…';
      adminEls.paginationButtons.appendChild(dots);
    }
    addBtn(String(totalPages), totalPages);
  }

  addBtn('다음', currentPage + 1, { disabled: currentPage >= totalPages });
}

function renderTable(items) {
  adminEls.tbody.innerHTML = '';
  if (!items.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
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

    const displayNo = String(item.seq ?? item.id);
    const cells = [
      { text: displayNo, title: displayNo },
      { text: formatCompactDate(item.created_at), title: formatKst(item.created_at) },
      { text: item.name, title: item.name },
      { text: item.student_id, title: item.student_id },
      { text: item.college, title: item.college },
      { text: item.email, title: item.email }
    ];

    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c.text;
      td.title = c.title;
      tr.appendChild(td);
    }

    const fileTd = document.createElement('td');
    const link = document.createElement('a');
    link.href = `/api/admin/certificate/${item.id}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'cell-ellipsis-link';
    link.textContent = item.certificate_original_name;
    link.title = item.certificate_original_name;
    fileTd.appendChild(link);
    tr.appendChild(fileTd);

    const sigTd = document.createElement('td');
    if (item.signature_original_name) {
      const sigLink = document.createElement('a');
      sigLink.href = `/api/admin/signature/${item.id}`;
      sigLink.target = '_blank';
      sigLink.rel = 'noopener noreferrer';
      sigLink.className = 'cell-ellipsis-link';
      sigLink.textContent = item.signature_original_name;
      sigLink.title = item.signature_original_name;
      sigTd.appendChild(sigLink);
    } else {
      sigTd.style.color = '#94a3b8';
      sigTd.textContent = '-';
    }
    tr.appendChild(sigTd);

    const agreeTd = document.createElement('td');
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn btn-outline btn-sm';
    viewBtn.textContent = '내용보기';
    viewBtn.addEventListener('click', () => openAgreementModal(item));
    agreeTd.appendChild(viewBtn);
    tr.appendChild(agreeTd);

    const zipTd = document.createElement('td');
    const zipBtn = document.createElement('button');
    zipBtn.type = 'button';
    zipBtn.className = 'btn btn-outline btn-sm';
    zipBtn.textContent = '개별 ZIP';
    zipBtn.addEventListener('click', () => downloadSingleZip(item, zipBtn));
    zipTd.appendChild(zipBtn);
    tr.appendChild(zipTd);

    adminEls.tbody.appendChild(tr);
  }
}

function renderCurrentPage() {
  const totalCount = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;

  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filteredItems.slice(startIdx, startIdx + PAGE_SIZE);
  renderTable(pageItems);
  renderPagination(totalCount, totalPages);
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
  // 제출 순서대로 1번부터 빈 번호 없는 연번 부여 후, 테이블은 최신순(큰 번호가 위)으로 표시
  const orderedAsc = (data.items || [])
    .slice()
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
    .map((item, idx) => ({ ...item, seq: idx + 1 }));
  allItems = orderedAsc.reverse();
  adminEls.totalCount.textContent = String(data.count || 0);
  renderStats(allItems);
  applyFilter(false);
}

function applyFilter(resetPage = true) {
  const q = adminEls.searchInput.value.trim().toLowerCase();
  if (!q) {
    filteredItems = allItems;
  } else {
    filteredItems = allItems.filter((item) =>
      [item.name, item.student_id, item.email, item.college, item.petition_agreement_text]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }
  if (resetPage) currentPage = 1;
  renderCurrentPage();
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
adminEls.downloadAllZipBtn.addEventListener('click', downloadAllZip);
adminEls.searchInput.addEventListener('input', () => applyFilter(true));

adminEls.closeAgreementBtn?.addEventListener('click', closeAgreementModal);
adminEls.agreementModal?.addEventListener('click', (e) => {
  if (e.target === adminEls.agreementModal) closeAgreementModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !adminEls.agreementModal.classList.contains('hidden')) {
    closeAgreementModal();
  }
});

(async () => {
  const res = await fetch('/api/admin/me');
  const data = await res.json();
  if (data.authenticated) {
    adminEls.loginCard.classList.add('hidden');
    adminEls.dashboard.classList.remove('hidden');
    await loadSubmissions();
  }
})();
