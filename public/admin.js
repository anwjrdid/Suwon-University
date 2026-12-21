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

function buildAgreementText(item) {
  const lines = [
    '========================================',
    '수원대학교 학생 연서명 제출 내역',
    '========================================',
    `제출 번호: ${item.id}`,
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

  const rows = items.map((item) => [
    item.id,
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
    zip.file('동의내용.txt', buildAgreementText(target));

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
    const items = await fetchSignedItems(null);
    if (!items.length) {
      hideZipProgress();
      showAdminAlert('다운로드할 제출 내역이 없습니다.');
      return;
    }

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
        const seq = String(idx + 1).padStart(3, '0');
        const folderName = `${seq}_${sanitizeFilename(item.student_id)}_${sanitizeFilename(item.name)}`;
        const folder = zip.folder(folderName);

        folder.file('동의내용.txt', buildAgreementText(item));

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

    const sigTd = document.createElement('td');
    if (item.signature_original_name) {
      const sigLink = document.createElement('a');
      sigLink.href = `/api/admin/signature/${item.id}`;
      sigLink.target = '_blank';
      sigLink.rel = 'noopener noreferrer';
      sigLink.textContent = item.signature_original_name;
      sigLink.style.color = '#1d4ed8';
      sigLink.style.fontWeight = '600';
      sigTd.appendChild(sigLink);
    } else {
      sigTd.style.color = '#94a3b8';
      sigTd.textContent = '-';
    }
    tr.appendChild(sigTd);

    const agreeTd = document.createElement('td');
    agreeTd.style.maxWidth = '260px';
    agreeTd.style.whiteSpace = 'pre-wrap';
    agreeTd.textContent = item.petition_agreement_text;
    tr.appendChild(agreeTd);

    const zipTd = document.createElement('td');
    zipTd.style.whiteSpace = 'nowrap';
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
adminEls.downloadAllZipBtn.addEventListener('click', downloadAllZip);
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
