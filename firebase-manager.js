/* =======================================================================
   FIREBASE MANAGER — The Annals Kingdom
   Authentication · Cloud Save · World Management
   ======================================================================= */

// ═══════════════ CONFIG ═══════════════
// 🔥 THAY THẾ CÁC GIÁ TRỊ BÊN DƯỚI BẰNG CONFIG TỪ FIREBASE CONSOLE
// Vào https://console.firebase.google.com → Project Settings → Your apps → Config
const firebaseConfig = {
  apiKey: "AIzaSyDU7RDa3DwTPgZCnX3_XNPMc-k5WxQM810",
  authDomain: "annal-kingdom.firebaseapp.com",
  projectId: "annal-kingdom",
  storageBucket: "annal-kingdom.firebasestorage.app",
  messagingSenderId: "819333542082",
  appId: "1:819333542082:web:bc6bd9798ea1e4ccf38b5b",
  measurementId: "G-D13HBKX9ZB"
};

// ═══════════════ FB GLOBAL ═══════════════
const FB = {
  user: null,
  ready: false,
  _saveTimer: null,
  _lastSave: 0,
  _authReady: null,
  _resolveAuth: null,

  // --- Auth ---
  async signInGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    return firebase.auth().signInWithPopup(provider);
  },
  async signInEmail(email, password, isRegister) {
    if (isRegister) return firebase.auth().createUserWithEmailAndPassword(email, password);
    return firebase.auth().signInWithEmailAndPassword(email, password);
  },
  async signInAnonymous() {
    return firebase.auth().signInAnonymously();
  },
  async signOut() {
    return firebase.auth().signOut();
  },

  // --- Profile ---
  async saveProfile() {
    if (!this.user || !firebase.firestore) return;
    try {
      await firebase.firestore().collection('users').doc(this.user.uid).set({
        displayName: this.user.displayName || 'Ẩn danh',
        email: this.user.email || '',
        photoURL: this.user.photoURL || '',
        lastLogin: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (e) { console.warn('[FB] saveProfile:', e.message); }
  },

  // --- World CRUD ---
  _worldId(seed) {
    return 'w_' + String(seed).replace(/[^a-zA-Z0-9_-]/g, '_');
  },
  async saveWorld(seed, data) {
    if (!this.user) return;
    const id = this._worldId(seed);
    await firebase.firestore().collection('users').doc(this.user.uid)
      .collection('worlds').doc(id).set(data, { merge: true });
  },
  async loadWorld(seed) {
    if (!this.user) return null;
    const id = this._worldId(seed);
    const doc = await firebase.firestore().collection('users').doc(this.user.uid)
      .collection('worlds').doc(id).get();
    return doc.exists ? doc.data() : null;
  },
  async getWorlds() {
    if (!this.user) return [];
    const snap = await firebase.firestore().collection('users').doc(this.user.uid)
      .collection('worlds').orderBy('lastPlayedAt', 'desc').get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  },
  async deleteWorld(seed) {
    if (!this.user) return;
    const id = this._worldId(seed);
    await firebase.firestore().collection('users').doc(this.user.uid)
      .collection('worlds').doc(id).delete();
  }
};

// Promise for first auth resolution
FB._authReady = new Promise(resolve => { FB._resolveAuth = resolve; });

// ═══════════════ SYNC INDICATOR ═══════════════
function showSyncStatus(msg) {
  const el = document.getElementById('syncIndicator');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ═══════════════ INIT FIREBASE ═══════════════
let _fbInitOk = false;
try {
  if (firebaseConfig.apiKey && firebaseConfig.apiKey !== 'YOUR_API_KEY' && typeof firebase !== 'undefined') {
    firebase.initializeApp(firebaseConfig);
    // Enable offline persistence
    firebase.firestore().enablePersistence({ synchronizeTabs: true }).catch(err => {
      console.warn('[FB] Persistence:', err.code);
    });
    _fbInitOk = true;
  }
} catch (e) {
  console.error('[FB] Init failed:', e);
}

if (!_fbInitOk) {
  // Firebase not configured or failed — fallback to offline mode
  window._firebaseNotConfigured = true;
  FB.ready = true;
  FB._resolveAuth(null);
  console.warn('[FB] Firebase không được cấu hình. Chạy ở chế độ offline.');
  document.addEventListener('DOMContentLoaded', () => {
    const la = document.getElementById('loadingAuth');
    if (la) la.style.opacity = '0'; setTimeout(() => { if (la) la.style.display = 'none'; }, 500);
    const ls = document.getElementById('loginScreen');
    if (ls) ls.style.display = 'none';
    const ss = document.getElementById('splashScreen');
    if (ss) ss.style.display = 'flex';
  });
}

// ═══════════════ AUTH STATE LISTENER ═══════════════
if (_fbInitOk) {
  let _firstAuth = true;
  firebase.auth().onAuthStateChanged(user => {
    FB.user = user;
    if (_firstAuth) {
      _firstAuth = false;
      FB.ready = true;
      FB._resolveAuth(user);
      const la = document.getElementById('loadingAuth');
      if (la) { la.style.opacity = '0'; setTimeout(() => la.style.display = 'none', 500); }
    }
    if (user) {
      FB.saveProfile().catch(() => { });
      const loginEl = document.getElementById('loginScreen');
      if (loginEl) loginEl.style.display = 'none';
      
      // If no hash, show world manager
      if (!location.hash.match(/#s=(.+)/)) {
        showWorldManager(user);
      }
    } else {
      // Logged out
      const loginEl = document.getElementById('loginScreen');
      const wmEl = document.getElementById('worldManager');
      const splashEl = document.getElementById('splashScreen');
      if (loginEl) loginEl.style.display = 'flex';
      if (wmEl) wmEl.style.display = 'none';
      if (splashEl) splashEl.style.display = 'none';
    }
  });

  // Timeout fallback — if auth doesn't resolve in 8s, go offline
  setTimeout(() => {
    if (!FB.ready) {
      console.warn('[FB] Auth timeout — falling back to offline.');
      FB.ready = true;
      FB._resolveAuth(null);
      window._firebaseNotConfigured = true;
      const la = document.getElementById('loadingAuth');
      if (la) { la.style.opacity = '0'; setTimeout(() => la.style.display = 'none', 500); }
      const ls = document.getElementById('loginScreen');
      if (ls) ls.style.display = 'none';
      const ss = document.getElementById('splashScreen');
      if (ss) ss.style.display = 'flex';
    }
  }, 8000);
}

// ═══════════════ WORLD MANAGER ═══════════════
function _timeAgo(date) {
  if (!date) return '';
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Vừa xong';
  if (mins < 60) return mins + ' phút trước';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + ' giờ trước';
  const days = Math.floor(hours / 24);
  if (days < 30) return days + ' ngày trước';
  return Math.floor(days / 30) + ' tháng trước';
}

async function showWorldManager(user) {
  const wm = document.getElementById('worldManager');
  if (!wm) return;
  wm.style.display = 'flex';

  const nameEl = document.getElementById('wmUserName');
  const avatarEl = document.getElementById('wmUserAvatar');
  if (nameEl) nameEl.textContent = user.displayName || user.email || 'Ẩn danh';
  if (avatarEl && user.photoURL) avatarEl.src = user.photoURL;

  // Update user badge in HUD
  const badge = document.getElementById('userBadge');
  if (badge) {
    badge.style.display = 'flex';
    const bi = badge.querySelector('img');
    const bs = badge.querySelector('.ub-name');
    if (bi && user.photoURL) bi.src = user.photoURL;
    if (bs) bs.textContent = user.displayName || user.email || 'Ẩn danh';
  }

  await renderWorldList();
}

async function renderWorldList() {
  const container = document.getElementById('wmWorldsList');
  if (!container) return;
  container.innerHTML = '<div style="color:var(--parch2);font-style:italic;font-size:13px;">⏳ Đang tải...</div>';

  try {
    const worlds = await FB.getWorlds();
    if (worlds.length === 0) {
      container.innerHTML = '<div style="color:var(--parch2);font-style:italic;font-size:14px;padding:20px 0;text-align:center;">Chưa có vương quốc nào. Hãy tạo mới bên dưới! ⬇</div>';
      return;
    }
    container.innerHTML = '';
    worlds.forEach(w => {
      const card = document.createElement('div');
      card.className = 'wm-world-card';
      const lp = w.lastPlayedAt && w.lastPlayedAt.toDate ? w.lastPlayedAt.toDate() : (w.lastPlayedAt ? new Date(w.lastPlayedAt) : null);
      const yearNum = Math.floor((w.day || 74) / 360) + 1;
      card.innerHTML =
        '<span class="wm-delete" title="Xóa vương quốc">✕</span>' +
        '<div class="wm-name">' + (w.realmName || w.seed || 'Vương quốc') + '</div>' +
        '<div class="wm-seed">🌱 ' + (w.seed || '?') + '</div>' +
        '<div class="wm-info">' +
        '📜 Năm <b>' + yearNum + '</b> · 👥 <b>' + (w.population || 0) + '</b> dân<br>' +
        '🕐 ' + (lp ? _timeAgo(lp) : 'Chưa chơi') +
        '</div>';
      // Delete handler
      card.querySelector('.wm-delete').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm('Xóa vĩnh viễn "' + (w.realmName || w.seed) + '"?')) {
          await FB.deleteWorld(w.seed);
          await renderWorldList();
        }
      });
      // Load handler
      card.addEventListener('click', () => {
        document.getElementById('worldManager').style.display = 'none';
        window._loadingCloudData = w;
        if (typeof window.startSeed === 'function') {
          window.startSeed(w.seed);
        } else {
          // Game not ready yet, wait
          const iv = setInterval(() => {
            if (typeof window.startSeed === 'function') {
              clearInterval(iv);
              window.startSeed(w.seed);
            }
          }, 200);
        }
      });
      container.appendChild(card);
    });
  } catch (e) {
    console.error('[FB] Load worlds:', e);
    container.innerHTML = '<div style="color:#c97a7a;font-size:13px;">Lỗi tải: ' + e.message + '</div>';
  }
}

function wmCreateWorld(seed) {
  document.getElementById('worldManager').style.display = 'none';
  window._loadingCloudData = null;
  if (typeof window.startSeed === 'function') {
    window.startSeed(seed);
  } else {
    const iv = setInterval(() => {
      if (typeof window.startSeed === 'function') {
        clearInterval(iv);
        window.startSeed(seed);
      }
    }, 200);
  }
}

// ═══════════════ LOGIN EVENT HANDLERS ═══════════════
document.addEventListener('DOMContentLoaded', () => {
  if (window._firebaseNotConfigured) return;

  // Google Sign-In
  const btnGoogle = document.getElementById('btnGoogleLogin');
  if (btnGoogle) btnGoogle.addEventListener('click', async () => {
    const errEl = document.getElementById('loginError');
    try {
      if (errEl) errEl.textContent = '';
      btnGoogle.disabled = true;
      btnGoogle.textContent = '⏳ Đang kết nối...';
      await FB.signInGoogle();
    } catch (e) {
      if (e.code !== 'auth/popup-closed-by-user') {
        if (errEl) errEl.textContent = e.message;
      }
      btnGoogle.innerHTML = '<span class="login-icon">G</span> Đăng nhập bằng Google';
    } finally {
      btnGoogle.disabled = false;
    }
  });

  // Anonymous
  const btnAnon = document.getElementById('btnAnonLogin');
  if (btnAnon) btnAnon.addEventListener('click', async () => {
    const errEl = document.getElementById('loginError');
    try {
      if (errEl) errEl.textContent = '';
      await FB.signInAnonymous();
    } catch (e) {
      if (errEl) errEl.textContent = e.message;
    }
  });

  // Email Submit
  const btnEmail = document.getElementById('btnEmailSubmit');
  if (btnEmail) btnEmail.addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value.trim();
    const pass = document.getElementById('loginPassword').value;
    const errEl = document.getElementById('loginError');
    const isReg = btnEmail.dataset.mode === 'register';
    if (!email || !pass) {
      if (errEl) errEl.textContent = 'Vui lòng nhập email và mật khẩu';
      return;
    }
    try {
      if (errEl) errEl.textContent = '';
      await FB.signInEmail(email, pass, isReg);
    } catch (e) {
      let msg = e.message;
      if (e.code === 'auth/user-not-found') msg = 'Email chưa đăng ký. Hãy chọn Đăng ký.';
      else if (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential') msg = 'Thông tin đăng nhập không hợp lệ.';
      else if (e.code === 'auth/email-already-in-use') msg = 'Email đã được sử dụng.';
      else if (e.code === 'auth/weak-password') msg = 'Mật khẩu quá yếu (tối thiểu 6 ký tự).';
      else if (e.code === 'auth/invalid-email') msg = 'Định dạng email không hợp lệ.';
      if (errEl) errEl.textContent = msg;
    }
  });

  // Toggle register / login
  const loginToggle = document.getElementById('loginToggle');
  if (loginToggle) loginToggle.addEventListener('click', () => {
    const btn = document.getElementById('btnEmailSubmit');
    if (!btn) return;
    if (btn.dataset.mode === 'register') {
      btn.dataset.mode = 'login';
      btn.textContent = '⚔ Đăng nhập';
      loginToggle.textContent = 'Chưa có tài khoản? Đăng ký';
    } else {
      btn.dataset.mode = 'register';
      btn.textContent = '✦ Đăng ký';
      loginToggle.textContent = 'Đã có tài khoản? Đăng nhập';
    }
  });

  // HUD Logout
  const btnLogout = document.getElementById('btnLogoutHud');
  if (btnLogout) btnLogout.addEventListener('click', async () => {
    if (typeof saveWorldToCloud === 'function') {
      try { await saveWorldToCloud(); } catch (e) { }
    }
    await FB.signOut();
    location.hash = '';
    location.reload();
  });

  // HUD Back to worlds
  const btnBack = document.getElementById('btnBackToWorlds');
  if (btnBack) btnBack.addEventListener('click', async () => {
    if (typeof saveWorldToCloud === 'function') {
      try { await saveWorldToCloud(); } catch (e) { }
    }
    location.hash = '';
    location.reload();
  });

  // Enter key on password field
  const passInput = document.getElementById('loginPassword');
  if (passInput) passInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const btn = document.getElementById('btnEmailSubmit');
      if (btn) btn.click();
    }
  });
});
