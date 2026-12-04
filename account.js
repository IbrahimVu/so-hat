/* Account UI and API. Passwords and recovery codes are never persisted by the browser. */
window.SohatAccount = (() => {
  const SESSION_KEY = 'sohat-account-session';
  let token = '', account = null, base = '', onChange = () => {}, version = 0;
  let recoveryCode = '', afterBackup = '#so-cua-toi', pendingMigration = null;
  let legacyKeys = () => ({}), bookName = () => '', memoryOnly = false;
  try { token = sessionStorage.getItem(SESSION_KEY) || ''; } catch {}
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const messages = {
    username_invalid: 'ID cần 3–30 ký tự: chữ a–z, số, dấu chấm, gạch ngang hoặc gạch dưới.',
    password_invalid: 'Mật khẩu cần từ 10 đến 128 ký tự.',
    username_taken: 'ID này đã được sử dụng. Hãy chọn một ID khác.',
    credentials_invalid: 'ID hoặc mật khẩu chưa đúng.',
    login_required: 'Hãy đăng nhập để quản lý sổ của bạn.',
    session_expired: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
    bad_key: 'Link quản lý chưa đúng. Hãy kiểm tra lại link bạn đã lưu.',
    no_key: 'Cần link quản lý cũ để xác nhận đây là sổ của bạn.',
    already_claimed: 'Sổ này đã được gắn với một tài khoản. Hãy đăng nhập bằng tài khoản đó.',
    recovery_invalid: 'ID hoặc mã khôi phục chưa đúng, hoặc mã đã được sử dụng.',
    rate_limited: 'Bạn đã thử nhiều lần. Vui lòng đợi 15 phút rồi thử lại; khôi phục và tạo tài khoản có thể cần đợi một giờ.',
    not_owner: 'Tài khoản này không có quyền quản lý sổ đang mở.',
    not_found: 'Không tìm thấy sổ hoặc chức năng đang tạm thời chưa sẵn sàng.',
    not_configured: 'Đăng nhập đang được chuẩn bị. Vui lòng quay lại sau.',
    origin: 'Chưa thể đăng nhập từ địa chỉ website này.',
    server: 'Chưa hoàn tất được thao tác. Vui lòng thử lại sau.',
  };
  function message(error) { return messages[error.code] || 'Chưa kết nối được. Kiểm tra mạng rồi thử lại.'; }
  function saveSession(result) {
    token = result.token; account = result.account;
    try {sessionStorage.setItem(SESSION_KEY, token); memoryOnly = false;} catch {memoryOnly = true;}
    version++;
  }
  function clearSession() {
    token = ''; account = null; recoveryCode = '';
    try {sessionStorage.removeItem(SESSION_KEY);} catch {}
    version++;
  }
  async function request(method, path, body) {
    if (!base) throw {code: 'not_configured'};
    const sendToken=token&&!['/auth/register','/auth/login','/auth/recover','/auth/legacy'].includes(path)&&(path!=='/auth/claim'||account);
    const response = await fetch(base + path, {method, cache: 'no-store',
      headers: {'Content-Type':'application/json', ...(sendToken ? {Authorization:'Bearer ' + token} : {})},
      ...(body == null ? {} : {body: JSON.stringify(body)})});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (['session_expired','login_required'].includes(result.error) && token) {clearSession(); onChange();}
      throw {status: response.status, code: result.error || 'server'};
    }
    return result;
  }
  async function init(options) {
    base = options.baseUrl.replace(/\/$/, ''); onChange = options.onChange;
    legacyKeys = options.legacyKeys; bookName = options.bookName;
    if (token) {
      try {account = (await request('GET','/auth/me')).account; version++;}
      catch (e) {if (e.status === 401) clearSession();}
    }
  }
  const owns = id => !!account?.profileIds.includes(id);
  async function refresh() {account = (await request('GET','/auth/me')).account; version++;}
  function credentialFields(recover = false) {
    return `<div class="field"><label for="account-id">ID đăng nhập</label><input id="account-id" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="30" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" required placeholder="Ví dụ: minh.coffee"><span class="help">Dùng chữ a–z, số, dấu chấm, gạch ngang hoặc gạch dưới.</span></div>
      ${recover ? '<div class="field"><label for="recovery-code">Mã khôi phục</label><input id="recovery-code" name="recoveryCode" autocomplete="off" maxlength="128" required placeholder="Mã bạn đã cất khi tạo tài khoản"></div>' : ''}
      <div class="field"><label for="account-password">${recover ? 'Mật khẩu mới' : 'Mật khẩu'}</label><div class="password-field"><input id="account-password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required placeholder="Ít nhất 10 ký tự"><button type="button" class="btn ghost" data-account="toggle-password" aria-label="Hiện mật khẩu">Hiện</button></div></div>
      <div class="field"><label for="account-confirm">Nhập lại mật khẩu</label><input id="account-confirm" name="confirm" type="password" autocomplete="new-password" minlength="10" maxlength="128" required></div>`;
  }
  function shell(title, description, contents) {
    return `<section class="account-page"><div class="account-intro"><span class="eyebrow">GÓC CÀ PHÊ CỦA BẠN</span><h1>${title}</h1><p>${description}</p></div><div class="account-content">${contents}</div></section>`;
  }
  function errorArea() {return '<p class="account-error" role="alert" hidden></p>';}
  function mount(root, mode = 'hub', migration) {
    const identity = [mode, version, migration?.id].join(':');
    if (root.dataset.accountView === identity && root.querySelector('.account-page')) return;
    root.dataset.accountView = identity;
    document.title = 'Sổ của tôi · Sổ Hạt';
    if (recoveryCode) {
      root.innerHTML = shell('Cất mã khôi phục của bạn', 'Bạn có thể đặt lại mật khẩu bằng mã này nếu quên. Mã được hiển thị một lần, hãy cất ở nơi riêng tư.',
        `<div class="account-card"><div class="field"><label for="backup-code">Mã khôi phục tài khoản ${escape(account.username)}</label><input id="backup-code" value="${escape(recoveryCode)}" readonly autocomplete="off"></div><button class="btn" data-account="copy-recovery">Sao chép mã</button><p class="help" id="copy-feedback" role="status"></p><button class="btn primary" data-account="backup-done">Tôi đã cất mã, tiếp tục</button></div>`);
      return;
    }
    if (mode === 'migrate') {mountMigration(root, migration); return;}
    if (mode === 'hub' && account) {
      const ids = account.profileIds;
      root.innerHTML = shell('Chào ' + escape(account.username) + '.', 'Một nơi để giữ lại những loại hạt và gu cà phê của riêng bạn.',
        `<div class="account-card"><h2>Sổ của bạn</h2>${ids.length ? `<div class="my-books">${ids.map(id => `<a class="my-book" href="#u/${id}"><span>${escape(bookName(id) || (ids.length === 1 ? 'Mở sổ của tôi' : 'Sổ ' + id))}</span><span class="help">Mở sổ</span></a>`).join('')}</div>` : '<p>Bắt đầu bằng loại hạt đầu tiên bạn muốn ghi nhớ.</p>'}
        <a href="#tao-so" class="btn ${ids.length ? '' : 'primary'}">${ids.length ? 'Tạo thêm sổ' : 'Tạo sổ của tôi'}</a></div>
        ${legacyList()}<div class="account-card"><h2>Tài khoản</h2><p class="help">Phiên đăng nhập được giữ trong thẻ trình duyệt này. Bạn có thể dùng ID và mật khẩu để đăng nhập trên thiết bị khác.</p>${memoryOnly ? '<p class="help">Trình duyệt đang chặn ghi nhớ phiên. Tải lại trang sẽ cần đăng nhập lại.</p>' : ''}${errorArea()}<button class="btn" data-account="logout">Đăng xuất</button><a href="#khoi-phuc" class="linkbtn">Đặt lại mật khẩu bằng mã khôi phục</a></div>`);
      return;
    }
    if (mode === 'hub') {
      root.innerHTML = shell('Sổ nhỏ. Gu riêng.', 'Ghi lại hạt đã thử, tìm lại hương vị yêu thích và chia sẻ gu cà phê của bạn.',
        `<div class="account-card"><h2>Quay lại sổ của bạn</h2><p>Đăng nhập bằng ID và mật khẩu để tiếp tục ghi sổ trên mọi thiết bị.</p><a class="btn primary" href="#dang-nhap">Đăng nhập</a><a class="btn" href="#dang-ky">Tạo tài khoản</a></div>${legacyList()}<p class="account-footnote">Sổ của bạn hiển thị công khai. ID và mật khẩu chỉ dành cho việc quản lý sổ.</p>`);
      return;
    }
    if (mode === 'login') {
      root.innerHTML = shell('Chào bạn quay lại', 'Đăng nhập để tiếp tục chăm chút sổ hạt của mình.', `<form class="account-card" data-account-form="login">
        <div class="field"><label for="account-id">ID đăng nhập</label><input id="account-id" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30" required></div>
        <div class="field"><label for="account-password">Mật khẩu</label><div class="password-field"><input id="account-password" name="password" type="password" autocomplete="current-password" maxlength="128" required><button type="button" class="btn ghost" data-account="toggle-password" aria-label="Hiện mật khẩu">Hiện</button></div></div>
        ${errorArea()}<button class="btn primary" type="submit">Đăng nhập</button><div class="account-links"><a href="#khoi-phuc">Quên mật khẩu?</a><a href="#dang-ky">Tạo tài khoản mới</a></div></form>`);
      return;
    }
    const recover = mode === 'recover';
    root.innerHTML = shell(recover ? 'Vào lại sổ của bạn' : 'Tạo tài khoản của bạn',
      recover ? 'Nhập ID và mã khôi phục để đặt mật khẩu mới. Mã cũ sẽ được thay bằng một mã mới.' : 'Chọn ID dễ nhớ. Lần sau bạn chỉ cần đăng nhập để mở lại sổ.',
      `<form class="account-card" data-account-form="${recover ? 'recover' : 'register'}">${credentialFields(recover)}${errorArea()}<button class="btn primary" type="submit">${recover ? 'Đặt lại mật khẩu' : 'Tạo tài khoản'}</button><a href="#dang-nhap">Tôi đã có tài khoản</a>${recover ? '<p class="help">Không còn mã khôi phục? Cần liên hệ chủ trang để xác minh quyền sở hữu. Link sửa cũ không thể đặt lại mật khẩu sau khi sổ đã chuyển sang tài khoản.</p>' : ''}</form>`);
  }
  function legacyList() {
    const ids = Object.keys(legacyKeys()).filter(id => /^[a-z0-9]{10}$/.test(id) && !owns(id));
    return `<div class="account-card"><h2>Bạn đã có sổ từ trước?</h2><p class="help">Mở link quản lý cũ một lần để gắn sổ vào tài khoản. Hạt và ảnh của bạn được giữ nguyên.</p>${ids.length ? ids.map(id => `<a class="btn" href="#u/${id}">Kết nối ${escape(bookName(id) || 'sổ đã lưu trên trình duyệt')}</a>`).join('') : '<p class="help">Bạn có thể mở trực tiếp link quản lý đã cất trên thiết bị cũ.</p>'}</div>`;
  }
  async function mountMigration(root, migration) {
    pendingMigration = migration;
    root.innerHTML = shell('Chuyển sổ sang tài khoản', 'Chỉ cần thực hiện một lần. Lần sau, bạn dùng ID và mật khẩu để quản lý sổ.', '<p role="status">Đang xác nhận link quản lý cũ…</p>');
    const marker = root.dataset.accountView;
    try {
      const {profile} = await request('POST','/auth/legacy',migration);
      if (root.dataset.accountView !== marker) return;
      root.innerHTML = shell('Giữ nguyên sổ. Đăng nhập dễ hơn.', `Kết nối sổ “${escape(profile.name)}” với tài khoản. Toàn bộ hạt, ảnh và link xem công khai được giữ nguyên.`,
        `<form class="account-card" data-account-form="claim">${account ? `<p>Gắn sổ vào tài khoản <b>${escape(account.username)}</b>.</p>` : `${credentialFields()}<p class="help">Đã có tài khoản? <a href="#dang-nhap">Đăng nhập để gắn thêm sổ này</a>.</p>`}${errorArea()}<button class="btn primary" type="submit">${account ? 'Gắn sổ vào tài khoản' : 'Tạo tài khoản và kết nối sổ'}</button><p class="help">Sau khi kết nối, link quản lý cũ không còn dùng để chỉnh sửa.</p></form>`);
    } catch (error) {
      if (root.dataset.accountView !== marker) return;
      root.innerHTML = shell('Mở lại sổ của bạn', message(error), '<div class="account-links"><a class="btn primary" href="#dang-nhap">Đăng nhập</a><a class="btn" href="#so-cua-toi">Về Sổ của tôi</a><button class="btn" data-account="retry-migration">Thử lại</button></div>');
    }
  }
  document.addEventListener('submit', async event => {
    const form = event.target.closest('[data-account-form]'); if (!form) return;
    event.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    const body = Object.fromEntries(new FormData(form));
    const error = form.querySelector('.account-error'); error.hidden = true;
    if ('confirm' in body && body.confirm !== body.password) {error.textContent = 'Hai mật khẩu chưa khớp. Hãy kiểm tra lại.'; error.hidden = false; return;}
    delete body.confirm;
    const mode = form.dataset.accountForm;
    if (mode === 'claim') Object.assign(body, pendingMigration);
    const button = form.querySelector('[type="submit"]'), label = button.textContent;
    form.setAttribute('aria-busy','true'); button.disabled = true; button.textContent = 'Đang xử lý…';
    try {
      const result = await request('POST','/auth/' + mode, body);
      saveSession(result);
      recoveryCode = result.recoveryCode || '';
      afterBackup = mode === 'claim' ? '#u/' + pendingMigration.id : mode === 'register' ? '#tao-so' : '#so-cua-toi';
      if (mode === 'claim') {
        const id = pendingMigration.id; pendingMigration = null;
        onChange({claimed: id});
      }
      let destination = recoveryCode ? '#so-cua-toi' : pendingMigration ? '#u/' + pendingMigration.id : account.profileIds.length === 1 ? '#u/' + account.profileIds[0] : '#so-cua-toi';
      if (mode === 'claim' && !recoveryCode) destination = afterBackup;
      location.hash = destination; onChange();
    } catch (e) {error.textContent = message(e); error.hidden = false;}
    finally {form.removeAttribute('aria-busy'); button.disabled = false; button.textContent = label;}
  });
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-account]'); if (!button) return;
    const action = button.dataset.account;
    if (action === 'toggle-password') {
      const input = button.parentElement.querySelector('input');
      input.type = input.type === 'password' ? 'text' : 'password';
      button.textContent = input.type === 'password' ? 'Hiện' : 'Ẩn';
      button.setAttribute('aria-label', input.type === 'password' ? 'Hiện mật khẩu' : 'Ẩn mật khẩu');
    } else if (action === 'copy-recovery') {
      const input = document.getElementById('backup-code'), feedback = document.getElementById('copy-feedback');
      try {await navigator.clipboard.writeText(input.value); feedback.textContent = 'Đã sao chép mã khôi phục.';}
      catch {input.focus(); input.select(); feedback.textContent = 'Hãy sao chép mã đang được chọn.';}
    } else if (action === 'backup-done') {
      recoveryCode = ''; version++; location.hash = afterBackup; onChange();
    } else if (action === 'retry-migration') {
      version++; onChange();
    } else if (action === 'logout') {
      button.disabled = true;
      try {await request('POST','/auth/logout',{}); clearSession(); location.hash = '#so-cua-toi'; onChange();}
      catch (e) {const error = button.parentElement.querySelector('.account-error'); if (error) {error.hidden = false; error.textContent = message(e);} button.disabled = false;}
    }
  });
  return {init, mount, request, refresh, owns, message,
    get account() {return account;},
    get hasSession() {return !!token;},
    get needsBackup() {return !!recoveryCode;},
  };
})();
