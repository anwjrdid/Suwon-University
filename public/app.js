const state = {
  allowedDomain: 'suwon.ac.kr',
  targetCount: 600,
  authenticated: false,
  email: '',
  submission: null,
  isEditing: false,
  pendingEmail: '',
  otpExpiresAt: null,
  timerId: null,
  resendTimerId: null,
  gmailHintEmail: '',
  selectedFile: null,
  selectedSignatureFile: null,
  signaturePreviewUrl: null,
  colleges: []
};

const els = {
  petitionTitle: document.getElementById('petitionTitle'),
  petitionSubtitle: document.getElementById('petitionSubtitle'),
  submissionCount: document.getElementById('submissionCount'),
  progressFill: document.getElementById('progressFill'),
  progressPercent: document.getElementById('progressPercent'),
  targetCountText: document.getElementById('targetCountText'),
  globalAlert: document.getElementById('globalAlert'),

  sessionBar: document.getElementById('sessionBar'),
  loggedInEmail: document.getElementById('loggedInEmail'),
  logoutBtn: document.getElementById('logoutBtn'),

  authSection: document.getElementById('authSection'),
  requestCodeForm: document.getElementById('requestCodeForm'),
  googleLoginBtn: document.getElementById('googleLoginBtn'),
  schoolEmail: document.getElementById('schoolEmail'),
  sendCodeBtn: document.getElementById('sendCodeBtn'),
  devMailBox: document.getElementById('devMailBox'),
  verifyCodeForm: document.getElementById('verifyCodeForm'),
  otpCode: document.getElementById('otpCode'),
  otpTimerHint: document.getElementById('otpTimerHint'),
  verifyCodeBtn: document.getElementById('verifyCodeBtn'),
  resendBtn: document.getElementById('resendBtn'),

  submittedSection: document.getElementById('submittedSection'),
  receiptGrid: document.getElementById('receiptGrid'),
  editSubmissionBtn: document.getElementById('editSubmissionBtn'),
  deleteSubmissionBtn: document.getElementById('deleteSubmissionBtn'),

  petitionFormSection: document.getElementById('petitionFormSection'),
  formSectionTitle: document.getElementById('formSectionTitle'),
  petitionSummary: document.getElementById('petitionSummary'),
  loginRequiredBanner: document.getElementById('loginRequiredBanner'),
  petitionFieldset: document.getElementById('petitionFieldset'),
  petitionBodyBox: document.getElementById('petitionBodyBox'),
  petitionForm: document.getElementById('petitionForm'),
  nameInput: document.getElementById('nameInput'),
  studentIdInput: document.getElementById('studentIdInput'),
  collegeSelect: document.getElementById('collegeSelect'),
  collegeCustomInput: document.getElementById('collegeCustomInput'),
  certRequiredMark: document.getElementById('certRequiredMark'),
  existingCertNotice: document.getElementById('existingCertNotice'),
  dropzone: document.getElementById('dropzone'),
  certificateInput: document.getElementById('certificateInput'),
  fileSelectedBox: document.getElementById('fileSelectedBox'),
  fileSelectedName: document.getElementById('fileSelectedName'),
  removeFileBtn: document.getElementById('removeFileBtn'),
  existingSigNotice: document.getElementById('existingSigNotice'),
  clearSignatureRow: document.getElementById('clearSignatureRow'),
  clearSignatureCheck: document.getElementById('clearSignatureCheck'),
  signatureDropzone: document.getElementById('signatureDropzone'),
  signatureInput: document.getElementById('signatureInput'),
  sigSelectedBox: document.getElementById('sigSelectedBox'),
  sigSelectedName: document.getElementById('sigSelectedName'),
  removeSigBtn: document.getElementById('removeSigBtn'),
  sigPreviewWrap: document.getElementById('sigPreviewWrap'),
  sigPreviewImg: document.getElementById('sigPreviewImg'),
  petitionAgreedCheck: document.getElementById('petitionAgreedCheck'),
  agreementTextInput: document.getElementById('agreementTextInput'),
  charCount: document.getElementById('charCount'),
  privacyCollector: document.getElementById('privacyCollector'),
  privacyPurpose: document.getElementById('privacyPurpose'),
  privacyItems: document.getElementById('privacyItems'),
  privacyPublicScope: document.getElementById('privacyPublicScope'),
  privacyDeliveryScope: document.getElementById('privacyDeliveryScope'),
  privacyRetention: document.getElementById('privacyRetention'),
  privacyDestructionNotice: document.getElementById('privacyDestructionNotice'),
  privacyRefusal: document.getElementById('privacyRefusal'),
  privacyAgreedCheck: document.getElementById('privacyAgreedCheck'),
  goToAuthBtn: document.getElementById('goToAuthBtn'),
  formSubmitActions: document.getElementById('formSubmitActions'),
  submitPetitionBtn: document.getElementById('submitPetitionBtn'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
  footerOrg: document.getElementById('footerOrg'),
  openGuideBtn: document.getElementById('openGuideBtn'),
  guideModal: document.getElementById('guideModal'),
  closeGuideBtn: document.getElementById('closeGuideBtn'),
  openRankingBtn: document.getElementById('openRankingBtn'),
  rankingModal: document.getElementById('rankingModal'),
  closeRankingBtn: document.getElementById('closeRankingBtn'),
  rankingContent: document.getElementById('rankingContent'),
  statementBanner: document.getElementById('statementBanner'),
  openStatementBtn: document.getElementById('openStatementBtn'),
  statementModal: document.getElementById('statementModal'),
  closeStatementBtn: document.getElementById('closeStatementBtn')
};

function showAlert(message, type = 'error') {
  els.globalAlert.textContent = message;
  els.globalAlert.className = `alert alert-${type}`;
  els.globalAlert.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideAlert() {
  els.globalAlert.className = 'alert hidden';
  els.globalAlert.textContent = '';
}

function updateCounter(count) {
  const safeCount = Number(count) || 0;
  els.submissionCount.textContent = safeCount.toLocaleString('ko-KR');
  const rawPct = Math.min(100, (safeCount / Math.max(1, state.targetCount)) * 100);
  const displayPct =
    safeCount === 0 ? '0' : rawPct >= 100 ? '100' : rawPct.toFixed(1);
  const barWidth = safeCount > 0 ? Math.max(1, rawPct) : 0;
  els.progressFill.style.width = `${barWidth}%`;
  els.progressPercent.textContent = `목표 달성률 ${displayPct}%`;
  els.targetCountText.textContent = `목표 ${state.targetCount.toLocaleString('ko-KR')}명`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function startOtpTimer(expiresAt) {
  if (state.timerId) clearInterval(state.timerId);
  state.otpExpiresAt = expiresAt;

  const tick = () => {
    const remainSec = Math.max(0, Math.floor((state.otpExpiresAt - Date.now()) / 1000));
    const min = String(Math.floor(remainSec / 60)).padStart(2, '0');
    const sec = String(remainSec % 60).padStart(2, '0');
    if (remainSec > 0) {
      els.otpTimerHint.textContent = `남은 인증 유효시간 ${min}:${sec} · 1회 사용 후 즉시 만료됩니다.`;
    } else {
      els.otpTimerHint.textContent = '인증코드가 만료되었습니다. 인증 메시지를 다시 요청해 주세요.';
      clearInterval(state.timerId);
    }
  };

  tick();
  state.timerId = setInterval(tick, 1000);
}

function resetPetitionForm() {
  els.petitionForm.reset();
  els.collegeCustomInput.classList.add('hidden');
  els.collegeCustomInput.value = '';
  els.charCount.textContent = '0';
  els.clearSignatureCheck.checked = false;
  setSelectedFile(null);
  setSelectedSignatureFile(null);
}

function populateFormForEdit(submission) {
  els.nameInput.value = submission.name || '';
  els.studentIdInput.value = submission.student_id || '';

  const normalizedColleges = state.colleges.map((c) =>
    typeof c === 'string' ? { value: c, label: c } : c
  );
  const matchedCollege = normalizedColleges.find(
    (c) => !c.value.includes('기타') && c.value === submission.college
  );
  if (matchedCollege) {
    els.collegeSelect.value = matchedCollege.value;
    els.collegeCustomInput.classList.add('hidden');
    els.collegeCustomInput.value = '';
  } else {
    const otherOption = normalizedColleges.find((c) => c.value.includes('기타'));
    els.collegeSelect.value = otherOption ? otherOption.value : '';
    els.collegeCustomInput.classList.remove('hidden');
    els.collegeCustomInput.value = submission.college || '';
  }

  setSelectedFile(null);
  setSelectedSignatureFile(null);
  els.clearSignatureCheck.checked = false;
  els.agreementTextInput.value = submission.petition_agreement_text || '';
  els.charCount.textContent = String(els.agreementTextInput.value.length);
  els.petitionAgreedCheck.checked = Boolean(submission.petition_agreed);
  els.privacyAgreedCheck.checked = Boolean(submission.privacy_agreed);
}

function renderReceipt(submission) {
  const rows = [
    ['인증 이메일', submission.email],
    ['이름', submission.name],
    ['학번', submission.student_id],
    ['소속대학', submission.college],
    [
      '재학증명서',
      `${submission.certificate_original_name} (${formatBytes(submission.certificate_size)})`
    ],
    [
      '자필 서명',
      submission.signature_original_name
        ? `${submission.signature_original_name} (${formatBytes(submission.signature_size)})`
        : '미첨부'
    ],
    ['연서 동의글', submission.petition_agreement_text],
    ['동의 여부', '연서 내용 동의 · 개인정보 수집 및 이용 동의'],
    ['제출 일시', new Date(submission.created_at).toLocaleString('ko-KR')]
  ];

  if (submission.updated_at && submission.updated_at !== submission.created_at) {
    rows.push(['최근 수정 일시', new Date(submission.updated_at).toLocaleString('ko-KR')]);
  }

  els.receiptGrid.innerHTML = '';
  for (const [k, v] of rows) {
    const keyEl = document.createElement('div');
    keyEl.className = 'receipt-key';
    keyEl.textContent = k;

    const valEl = document.createElement('div');
    valEl.className = 'receipt-val';
    valEl.textContent = v;

    els.receiptGrid.appendChild(keyEl);
    els.receiptGrid.appendChild(valEl);
  }
}

function renderView() {
  // 1. 비로그인 상태: 인증 카드 + 연서명 페이지 모두 표시 (단, 폼은 읽기/잠금 상태)
  if (!state.authenticated) {
    els.sessionBar.classList.add('hidden');
    els.authSection.classList.remove('hidden');
    els.submittedSection.classList.add('hidden');
    els.petitionFormSection.classList.remove('hidden');

    els.formSectionTitle.textContent = '연서명 작성 및 제출';
    els.loginRequiredBanner.classList.remove('hidden');
    els.petitionFieldset.disabled = true;
    els.goToAuthBtn.classList.remove('hidden');
    els.formSubmitActions.classList.add('hidden');
    els.existingCertNotice.classList.add('hidden');
    els.certRequiredMark.classList.remove('hidden');
    els.existingSigNotice.classList.add('hidden');
    els.clearSignatureRow.classList.add('hidden');
    return;
  }

  // 2. 로그인 완료 상태
  els.sessionBar.classList.remove('hidden');
  els.loggedInEmail.textContent = state.email;
  els.authSection.classList.add('hidden');
  els.loginRequiredBanner.classList.add('hidden');
  els.goToAuthBtn.classList.add('hidden');

  // 2-A. 이미 제출했고 수정 모드가 아닌 경우 -> 내 제출 내역(수정/삭제 버튼) 표시
  if (state.submission && !state.isEditing) {
    els.submittedSection.classList.remove('hidden');
    els.petitionFormSection.classList.add('hidden');
    renderReceipt(state.submission);
    return;
  }

  // 2-B. 신규 작성 또는 수정 모드 -> 연서명 폼 활성화
  els.submittedSection.classList.add('hidden');
  els.petitionFormSection.classList.remove('hidden');
  els.petitionFieldset.disabled = false;
  els.formSubmitActions.classList.remove('hidden');

  if (state.isEditing && state.submission) {
    els.formSectionTitle.textContent = '연서명 내용 수정';
    els.submitPetitionBtn.textContent = '수정 내용 저장';
    els.cancelEditBtn.classList.remove('hidden');
    els.certRequiredMark.classList.add('hidden');
    els.existingCertNotice.classList.remove('hidden');
    els.existingCertNotice.textContent = `현재 첨부된 재학증명서: ${state.submission.certificate_original_name} (${formatBytes(state.submission.certificate_size)}) · 새 파일을 선택하지 않으면 기존 파일이 유지됩니다.`;
    if (state.submission.signature_original_name) {
      els.existingSigNotice.classList.remove('hidden');
      els.existingSigNotice.textContent = `현재 첨부된 자필 서명: ${state.submission.signature_original_name} (${formatBytes(state.submission.signature_size)}) · 새 이미지를 선택하지 않으면 유지됩니다.`;
      els.clearSignatureRow.classList.remove('hidden');
    } else {
      els.existingSigNotice.classList.add('hidden');
      els.clearSignatureRow.classList.add('hidden');
    }
  } else {
    els.formSectionTitle.textContent = '연서명 작성 및 제출';
    els.submitPetitionBtn.textContent = '연서명 제출하기';
    els.cancelEditBtn.classList.add('hidden');
    els.certRequiredMark.classList.remove('hidden');
    els.existingCertNotice.classList.add('hidden');
    els.existingSigNotice.classList.add('hidden');
    els.clearSignatureRow.classList.add('hidden');
  }
}

function applyAuthData(me) {
  state.authenticated = Boolean(me.authenticated);
  state.email = me.email || '';
  state.submission = me.submission || null;
  if (!state.authenticated || !state.submission) {
    state.isEditing = false;
  }
  updateCounter(me.count);
  renderView();
}

async function loadInitialData() {
  const params = new URLSearchParams(window.location.search);
  const authError = params.get('authError');
  const verified = params.get('verified');

  if (authError) {
    showAlert(authError, 'error');
    window.history.replaceState({}, '', '/');
  } else if (verified === '1') {
    showAlert('이메일 인증이 완료되었습니다. 연서명에 참여해 주세요.', 'success');
    window.history.replaceState({}, '', '/');
  } else if (verified === 'google') {
    showAlert('구글 로그인이 완료되었습니다.', 'success');
    window.history.replaceState({}, '', '/');
  }

  const [configRes, meRes] = await Promise.all([
    fetch('/api/petition/config'),
    fetch('/api/auth/me')
  ]);

  const configData = await configRes.json();
  const meData = await meRes.json();

  if (!configRes.ok) {
    showAlert(configData.error || '서버 설정을 불러올 수 없습니다.', 'error');
    return;
  }

  state.allowedDomain = configData.allowedDomain || 'suwon.ac.kr';
  state.targetCount = configData.petition?.targetCount || 600;
  state.colleges = configData.petition?.colleges || [];

  const p = configData.petition;
  if (p) {
    document.title = String(p.title || '').replace(/\s+/g, ' ').trim();
    els.petitionTitle.textContent = p.title;
    els.petitionSubtitle.textContent = p.subtitle;
    els.petitionSummary.textContent = p.summary;
    els.footerOrg.textContent = p.organization;

    els.petitionBodyBox.innerHTML = '';
    for (const line of p.petitionBody || []) {
      const para = document.createElement('p');
      para.textContent = line;
      els.petitionBodyBox.appendChild(para);
    }

    els.collegeSelect.innerHTML = '<option value="">소속대학을 선택해 주세요</option>';
    for (const col of state.colleges) {
      const item = typeof col === 'string' ? { value: col, label: col } : col;
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      els.collegeSelect.appendChild(opt);
    }

    if (p.privacyPolicy) {
      els.privacyCollector.textContent = p.privacyPolicy.collector;
      els.privacyPurpose.textContent = p.privacyPolicy.purpose;
      els.privacyItems.textContent = p.privacyPolicy.items;
      if (els.privacyPublicScope) {
        els.privacyPublicScope.textContent = p.privacyPolicy.publicScope || '-';
      }
      if (els.privacyDeliveryScope) {
        els.privacyDeliveryScope.textContent = p.privacyPolicy.deliveryScope || '-';
      }
      els.privacyRetention.textContent = p.privacyPolicy.retention;
      if (els.privacyDestructionNotice) {
        els.privacyDestructionNotice.textContent = p.privacyPolicy.destructionNotice || '-';
      }
      els.privacyRefusal.textContent = p.privacyPolicy.refusalNotice;
    }
  }

  applyAuthData(meData);
}

// 재발송 가능 시각까지 "다시 보내기" 버튼에 남은 시간을 표시
function startResendCountdown(seconds) {
  clearInterval(state.resendTimerId);
  const availableAt = Date.now() + seconds * 1000;
  const tick = () => {
    const left = Math.ceil((availableAt - Date.now()) / 1000);
    els.resendBtn.disabled = left > 0;
    if (left > 0) {
      els.resendBtn.textContent = `다시 보내기 (${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')})`;
    } else {
      els.resendBtn.textContent = '다시 보내기';
      clearInterval(state.resendTimerId);
    }
  };
  tick();
  state.resendTimerId = setInterval(tick, 1000);
}

async function requestVerificationCode(email) {
  hideAlert();
  els.sendCodeBtn.disabled = true;
  els.resendBtn.disabled = true;
  let retryAfterSec = 0;
  els.sendCodeBtn.textContent = '발송 중...';

  try {
    const res = await fetch('/api/auth/request-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    retryAfterSec = data.retryAfterSec || 0;

    if (!res.ok) {
      // 이미 보낸 메일의 코드를 입력할 수 있도록 입력란을 열어 둠
      if (res.status === 429) {
        state.pendingEmail = email;
        els.verifyCodeForm.classList.remove('hidden');
      }
      showAlert(data.error || '인증 메일 발송에 실패했습니다.', 'error');
      return;
    }

    state.pendingEmail = data.email;
    els.schoolEmail.value = data.email;
    els.verifyCodeForm.classList.remove('hidden');
    els.otpCode.value = '';
    els.otpCode.focus();
    startOtpTimer(data.expiresAt);
    showAlert(data.message, 'success');

    if (data.devMode) {
      els.devMailBox.classList.remove('hidden');
      els.devMailBox.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = '[개발/테스트 모드] ';
      const text1 = document.createTextNode(
        'SMTP 미설정 상태라 1회용 인증 정보를 여기에 표시합니다. 인증코드: '
      );
      const codeEl = document.createElement('code');
      codeEl.textContent = data.devCode;
      const text2 = document.createTextNode(' 또는 ');
      const linkEl = document.createElement('a');
      linkEl.href = data.devVerifyUrl;
      linkEl.textContent = '원클릭 인증 링크로 바로 로그인';
      linkEl.style.fontWeight = '700';
      linkEl.style.color = '#1d4ed8';

      els.devMailBox.append(strong, text1, codeEl, text2, linkEl);
    } else {
      els.devMailBox.classList.add('hidden');
    }
  } catch {
    showAlert('서버와 통신할 수 없습니다. 잠시 후 다시 시도해 주세요.', 'error');
  } finally {
    els.sendCodeBtn.disabled = false;
    startResendCountdown(retryAfterSec);
    els.sendCodeBtn.textContent = '인증 메시지 발송';
  }
}

els.requestCodeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = els.schoolEmail.value.trim().toLowerCase();
  const emailRegex = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/;
  if (!emailRegex.test(email)) {
    showAlert('올바른 이메일 주소를 입력해 주세요.', 'error');
    els.schoolEmail.focus();
    return;
  }
  // Gmail 주소는 메일을 기다릴 필요가 없는 구글 로그인을 먼저 안내 (한 번 더 누르면 메일 발송)
  if (email.endsWith('@gmail.com') && state.gmailHintEmail !== email) {
    state.gmailHintEmail = email;
    showAlert(
      'Gmail은 위의 "Google 계정으로 로그인"을 누르면 메일을 기다리지 않고 바로 로그인됩니다. 메일로 받으시려면 "인증 메시지 발송"을 한 번 더 눌러 주세요.',
      'info'
    );
    return;
  }
  await requestVerificationCode(email);
});

els.resendBtn.addEventListener('click', async () => {
  const email = (state.pendingEmail || els.schoolEmail.value).trim().toLowerCase();
  if (!email) return;
  await requestVerificationCode(email);
});

els.verifyCodeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert();

  const email = (state.pendingEmail || els.schoolEmail.value).trim().toLowerCase();
  const code = els.otpCode.value.trim();

  if (!/^\d{6}$/.test(code)) {
    showAlert('6자리 숫자 인증코드를 입력해 주세요.', 'error');
    els.otpCode.focus();
    return;
  }

  els.verifyCodeBtn.disabled = true;
  els.verifyCodeBtn.textContent = '인증 확인 중...';

  try {
    const res = await fetch('/api/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code })
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert(data.error || '인증에 실패했습니다.', 'error');
      return;
    }

    if (state.timerId) clearInterval(state.timerId);
    els.devMailBox.classList.add('hidden');
    showAlert('이메일 인증이 완료되었습니다.', 'success');
    applyAuthData({
      authenticated: true,
      email: data.email,
      submission: data.submission,
      count: data.count
    });
  } catch {
    showAlert('인증 처리 중 오류가 발생했습니다.', 'error');
  } finally {
    els.verifyCodeBtn.disabled = false;
    els.verifyCodeBtn.textContent = '인증하고 로그인하기';
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  els.verifyCodeForm.classList.add('hidden');
  els.devMailBox.classList.add('hidden');
  els.otpCode.value = '';
  resetPetitionForm();
  hideAlert();
  const meRes = await fetch('/api/auth/me');
  applyAuthData(await meRes.json());
});

// 구글은 앱 내장 브라우저에서의 로그인을 차단하므로 외부 브라우저로 안내
els.googleLoginBtn.addEventListener('click', (e) => {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) {
    e.preventDefault();
    window.location.href =
      'kakaotalk://web/openExternal?url=' + encodeURIComponent(window.location.origin + '/');
  } else if (/everytime|Instagram|FBAN|FBAV|NAVER\(inapp|\bLine\/|; wv\)/i.test(ua)) {
    e.preventDefault();
    showAlert(
      '앱 안의 브라우저에서는 구글 로그인을 할 수 없습니다. Chrome이나 Safari에서 열거나 이메일 로그인을 이용해 주세요.',
      'error'
    );
  }
});

els.goToAuthBtn.addEventListener('click', () => {
  els.authSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
  els.googleLoginBtn.focus({ preventScroll: true });
});

els.editSubmissionBtn.addEventListener('click', () => {
  if (!state.submission) return;
  hideAlert();
  state.isEditing = true;
  populateFormForEdit(state.submission);
  renderView();
  els.petitionFormSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

els.cancelEditBtn.addEventListener('click', () => {
  hideAlert();
  state.isEditing = false;
  resetPetitionForm();
  renderView();
});

els.deleteSubmissionBtn.addEventListener('click', async () => {
  if (!state.submission) return;
  const confirmed = window.confirm(
    '정말로 제출한 연서명을 삭제(철회)하시겠습니까?\n첨부된 재학증명서와 제출 내역이 모두 삭제되며, 이후 다시 참여하실 수 있습니다.'
  );
  if (!confirmed) return;

  hideAlert();
  els.deleteSubmissionBtn.disabled = true;
  els.deleteSubmissionBtn.textContent = '삭제 중...';

  try {
    const res = await fetch('/api/petition/me', { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || '삭제 중 오류가 발생했습니다.', 'error');
      return;
    }

    resetPetitionForm();
    state.isEditing = false;
    showAlert(data.message, 'success');
    applyAuthData({
      authenticated: true,
      email: state.email,
      submission: null,
      count: data.count
    });
  } catch {
    showAlert('삭제 요청 중 네트워크 오류가 발생했습니다.', 'error');
  } finally {
    els.deleteSubmissionBtn.disabled = false;
    els.deleteSubmissionBtn.textContent = '제출 삭제(철회)하기';
  }
});

els.collegeSelect.addEventListener('change', () => {
  const isOther = els.collegeSelect.value.includes('기타');
  els.collegeCustomInput.classList.toggle('hidden', !isOther);
  if (isOther) {
    els.collegeCustomInput.focus();
  } else {
    els.collegeCustomInput.value = '';
  }
});

// 파일 업로드 UI 처리
function setSelectedFile(file) {
  if (!file) {
    state.selectedFile = null;
    els.certificateInput.value = '';
    els.fileSelectedBox.classList.add('hidden');
    return;
  }

  const maxSize = 10 * 1024 * 1024;
  if (file.size > maxSize) {
    showAlert('재학증명서 파일은 최대 10MB까지 업로드할 수 있습니다.', 'error');
    return;
  }

  state.selectedFile = file;
  els.fileSelectedName.textContent = `${file.name} (${formatBytes(file.size)})`;
  els.fileSelectedBox.classList.remove('hidden');
}

els.dropzone.addEventListener('click', () => {
  if (!state.authenticated) return;
  els.certificateInput.click();
});
els.dropzone.addEventListener('keydown', (e) => {
  if (!state.authenticated) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    els.certificateInput.click();
  }
});
els.dropzone.addEventListener('dragover', (e) => {
  if (!state.authenticated) return;
  e.preventDefault();
  els.dropzone.classList.add('dragover');
});
els.dropzone.addEventListener('dragleave', () => {
  els.dropzone.classList.remove('dragover');
});
els.dropzone.addEventListener('drop', (e) => {
  if (!state.authenticated) return;
  e.preventDefault();
  els.dropzone.classList.remove('dragover');
  if (e.dataTransfer.files?.length) {
    setSelectedFile(e.dataTransfer.files[0]);
  }
});

els.certificateInput.addEventListener('change', () => {
  if (els.certificateInput.files?.length) {
    setSelectedFile(els.certificateInput.files[0]);
  }
});

els.removeFileBtn.addEventListener('click', () => setSelectedFile(null));

// 자필 서명 이미지 업로드 UI 처리
function setSelectedSignatureFile(file) {
  if (state.signaturePreviewUrl) {
    URL.revokeObjectURL(state.signaturePreviewUrl);
    state.signaturePreviewUrl = null;
  }

  if (!file) {
    state.selectedSignatureFile = null;
    els.signatureInput.value = '';
    els.sigSelectedBox.classList.add('hidden');
    els.sigPreviewWrap.classList.add('hidden');
    els.sigPreviewImg.removeAttribute('src');
    return;
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    showAlert('자필 서명은 JPG, PNG, WEBP 이미지 형식만 첨부할 수 있습니다.', 'error');
    return;
  }

  const maxSize = 5 * 1024 * 1024;
  if (file.size > maxSize) {
    showAlert('자필 서명 이미지는 최대 5MB까지 업로드할 수 있습니다.', 'error');
    return;
  }

  state.selectedSignatureFile = file;
  els.clearSignatureCheck.checked = false;
  els.sigSelectedName.textContent = `${file.name} (${formatBytes(file.size)})`;
  els.sigSelectedBox.classList.remove('hidden');
  state.signaturePreviewUrl = URL.createObjectURL(file);
  els.sigPreviewImg.src = state.signaturePreviewUrl;
  els.sigPreviewWrap.classList.remove('hidden');
}

els.signatureDropzone.addEventListener('click', () => {
  if (!state.authenticated) return;
  els.signatureInput.click();
});
els.signatureDropzone.addEventListener('keydown', (e) => {
  if (!state.authenticated) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    els.signatureInput.click();
  }
});
els.signatureDropzone.addEventListener('dragover', (e) => {
  if (!state.authenticated) return;
  e.preventDefault();
  els.signatureDropzone.classList.add('dragover');
});
els.signatureDropzone.addEventListener('dragleave', () => {
  els.signatureDropzone.classList.remove('dragover');
});
els.signatureDropzone.addEventListener('drop', (e) => {
  if (!state.authenticated) return;
  e.preventDefault();
  els.signatureDropzone.classList.remove('dragover');
  if (e.dataTransfer.files?.length) {
    setSelectedSignatureFile(e.dataTransfer.files[0]);
  }
});
els.signatureInput.addEventListener('change', () => {
  if (els.signatureInput.files?.length) {
    setSelectedSignatureFile(els.signatureInput.files[0]);
  }
});
els.removeSigBtn.addEventListener('click', () => setSelectedSignatureFile(null));

els.agreementTextInput.addEventListener('input', () => {
  els.charCount.textContent = String(els.agreementTextInput.value.length);
});

async function uploadSelectedFileToStorage(file, kind = 'certificate') {
  const urlRes = await fetch('/api/petition/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind,
      filename: file.name,
      mimeType: file.type,
      size: file.size
    })
  });
  const urlData = await urlRes.json();
  if (!urlRes.ok) {
    throw new Error(urlData.error || '파일 업로드 준비에 실패했습니다.');
  }

  const uploadRes = await fetch(urlData.signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'false'
    },
    body: file
  });
  if (!uploadRes.ok) {
    throw new Error('파일 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }

  if (kind === 'signature') {
    return {
      signaturePath: urlData.path,
      signatureOriginalName: file.name,
      signatureMime: file.type,
      signatureSize: file.size
    };
  }

  return {
    certificatePath: urlData.path,
    certificateOriginalName: file.name,
    certificateMime: file.type,
    certificateSize: file.size
  };
}

els.petitionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert();

  if (!state.authenticated) {
    showAlert('먼저 로그인을 완료해 주세요.', 'error');
    els.authSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const name = els.nameInput.value.trim();
  const studentId = els.studentIdInput.value.trim();
  const selectedCollege = els.collegeSelect.value;
  const college = selectedCollege.includes('기타')
    ? els.collegeCustomInput.value.trim()
    : selectedCollege;
  const agreementText = els.agreementTextInput.value.trim();
  const editing = state.isEditing && Boolean(state.submission);

  if (!name) return showAlert('이름을 입력해 주세요.', 'error');
  if (!studentId) return showAlert('학번을 입력해 주세요.', 'error');
  if (!college) return showAlert('소속대학을 선택하거나 입력해 주세요.', 'error');
  if (!editing && !state.selectedFile) {
    return showAlert('재학증명서 파일을 첨부해 주세요.', 'error');
  }
  if (!els.petitionAgreedCheck.checked) {
    return showAlert('연서명 내용에 동의 체크를 해주세요.', 'error');
  }
  if (agreementText.length < 5) {
    return showAlert('연서 동의글을 5자 이상 작성해 주세요.', 'error');
  }
  if (!els.privacyAgreedCheck.checked) {
    return showAlert('개인정보 수집 및 이용안내에 동의해 주세요.', 'error');
  }

  els.submitPetitionBtn.disabled = true;
  els.cancelEditBtn.disabled = true;

  try {
    let certFields = {};
    if (state.selectedFile) {
      els.submitPetitionBtn.textContent = '재학증명서 업로드 중...';
      certFields = await uploadSelectedFileToStorage(state.selectedFile, 'certificate');
    }

    let sigFields = {};
    if (state.selectedSignatureFile) {
      els.submitPetitionBtn.textContent = '자필 서명 이미지 업로드 중...';
      sigFields = await uploadSelectedFileToStorage(state.selectedSignatureFile, 'signature');
    }

    els.submitPetitionBtn.textContent = editing ? '수정 내용 저장 중...' : '연서명 저장 중...';

    const endpoint = editing ? '/api/petition/me' : '/api/petition/submit';
    const method = editing ? 'PUT' : 'POST';

    const res = await fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        studentId,
        college,
        ...certFields,
        ...sigFields,
        clearSignature: editing && els.clearSignatureCheck.checked && !state.selectedSignatureFile,
        petitionAgreementText: agreementText,
        petitionAgreed: true,
        privacyAgreed: true
      })
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert(data.error || '처리에 실패했습니다.', 'error');
      return;
    }

    state.isEditing = false;
    setSelectedFile(null);
    setSelectedSignatureFile(null);
    els.clearSignatureCheck.checked = false;
    showAlert(data.message, 'success');
    applyAuthData({
      authenticated: true,
      email: data.submission.email,
      submission: data.submission,
      count: data.count
    });
  } catch (err) {
    showAlert(err?.message || '요청 처리 중 네트워크 오류가 발생했습니다.', 'error');
  } finally {
    els.submitPetitionBtn.disabled = false;
    els.cancelEditBtn.disabled = false;
    els.submitPetitionBtn.textContent = state.isEditing ? '수정 내용 저장' : '연서명 제출하기';
  }
});

// 참여 방법 모달 열기/닫기
function openGuideModal() {
  els.guideModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeGuideModal() {
  els.guideModal.classList.add('hidden');
  document.body.style.overflow = '';
}

els.openGuideBtn?.addEventListener('click', openGuideModal);
els.closeGuideBtn?.addEventListener('click', closeGuideModal);
els.guideModal?.addEventListener('click', (e) => {
  if (e.target === els.guideModal) closeGuideModal();
});

// 단과대학별 화력 TOP 3 모달 열기/닫기
async function openRankingModal() {
  els.rankingModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  els.rankingContent.innerHTML =
    '<div style="text-align: center; padding: 24px; color: var(--text-light);">실시간 화력 집계 불러오는 중...</div>';

  try {
    const res = await fetch('/api/petition/rankings');
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '집계를 불러오지 못했습니다.');
    }

    const top = data.top || [];
    if (!top.length) {
      els.rankingContent.innerHTML =
        '<div style="text-align: center; padding: 24px; color: var(--text-light);">아직 참여 집계 데이터가 없습니다.</div>';
      return;
    }

    const maxCount = Math.max(1, top[0].count);
    const medals = ['🥇', '🥈', '🥉'];
    els.rankingContent.innerHTML = '';

    top.forEach((entry, idx) => {
      const rank = idx + 1;
      const itemEl = document.createElement('div');
      itemEl.className = `ranking-item rank-${rank}`;

      const row = document.createElement('div');
      row.className = 'ranking-row';

      const left = document.createElement('div');
      left.className = 'ranking-left';

      const medal = document.createElement('span');
      medal.className = 'ranking-medal';
      medal.textContent = medals[idx] || `${rank}위`;

      const name = document.createElement('span');
      name.className = 'ranking-college';
      name.textContent = `${rank}위 · ${entry.college}`;

      left.append(medal, name);

      const cnt = document.createElement('span');
      cnt.className = 'ranking-count';
      cnt.textContent = `${Number(entry.count).toLocaleString('ko-KR')}명`;

      row.append(left, cnt);

      const track = document.createElement('div');
      track.className = 'ranking-bar-track';

      const fill = document.createElement('div');
      fill.className = 'ranking-bar-fill';
      fill.style.width = `${Math.max(8, Math.round((entry.count / maxCount) * 100))}%`;
      track.appendChild(fill);

      itemEl.append(row, track);
      els.rankingContent.appendChild(itemEl);
    });
  } catch (err) {
    els.rankingContent.innerHTML = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'alert alert-error';
    errDiv.style.marginBottom = '0';
    errDiv.textContent = err?.message || '집계를 불러오는 중 오류가 발생했습니다.';
    els.rankingContent.appendChild(errDiv);
  }
}

function closeRankingModal() {
  els.rankingModal.classList.add('hidden');
  document.body.style.overflow = '';
}

els.openRankingBtn?.addEventListener('click', openRankingModal);
els.closeRankingBtn?.addEventListener('click', closeRankingModal);
els.rankingModal?.addEventListener('click', (e) => {
  if (e.target === els.rankingModal) closeRankingModal();
});

// 제42대 중앙운영위원회 입장문 모달 열기/닫기
function openStatementModal() {
  els.statementModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeStatementModal() {
  els.statementModal.classList.add('hidden');
  document.body.style.overflow = '';
}

els.statementBanner?.addEventListener('click', openStatementModal);
els.statementBanner?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    openStatementModal();
  }
});
els.openStatementBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  openStatementModal();
});
els.closeStatementBtn?.addEventListener('click', closeStatementModal);
els.statementModal?.addEventListener('click', (e) => {
  if (e.target === els.statementModal) closeStatementModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!els.guideModal.classList.contains('hidden')) closeGuideModal();
    if (!els.rankingModal.classList.contains('hidden')) closeRankingModal();
    if (!els.statementModal.classList.contains('hidden')) closeStatementModal();
  }
});

loadInitialData().catch(() => {
  showAlert('초기 데이터를 불러오는 중 오류가 발생했습니다.', 'error');
});
