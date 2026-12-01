import React, { useState } from 'react';
import { ASSET_IMAGES } from '../data/seedData';

interface AuthScreenProps {
  onLoginSuccess: (displayName: string, credentials?: { email: string; password: string; rememberMe?: boolean; register?: boolean }) => void | Promise<void>;
  onNotify: (msg: string, icon?: string, variant?: 'default' | 'success' | 'error') => void;
}

interface AlertState {
  title: string;
  desc: string;
  code: string;
  type: 'error' | 'success' | 'info';
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLoginSuccess, onNotify }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [loginEmail, setLoginEmail] = useState('minhtri.organizer@paymates.vn');
  const [loginPassword, setLoginPassword] = useState('EmeraldPass2025!');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [regTerms, setRegTerms] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [alertState, setAlertState] = useState<AlertState | null>(null);
  const [imgError, setImgError] = useState(false);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setAlertState(null);

    if (loginPassword.length < 8) {
      setAlertState({
        title: 'Lỗi xác thực (UNAUTHENTICATED)',
        desc: 'Mật khẩu tối thiểu 8 ký tự hoặc thông tin đăng nhập chưa chính xác.',
        code: '401 UNAUTHENTICATED',
        type: 'error',
      });
      return;
    }

    setIsLoading(true);
    setTimeout(async () => {
      setIsLoading(false);
      onNotify('Xác thực Trưởng nhóm thành công!', 'check_circle', 'success');
      const inferredName = loginEmail.includes('minhtri')
        ? 'Minh Trí'
        : loginEmail.split('@')[0] || 'Minh Trí';
      await onLoginSuccess(inferredName, { email: loginEmail, password: loginPassword, rememberMe: rememberSession });
    }, 350);
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setAlertState(null);

    if (
      regEmail.toLowerCase().includes('existing') ||
      regEmail.trim().toLowerCase() === 'minhtri.organizer@paymates.vn'
    ) {
      setAlertState({
        title: 'Tài khoản đã tồn tại (ACCOUNT_ALREADY_EXISTS)',
        desc: 'Email này đã được đăng ký cho một trưởng nhóm khác trên hệ thống.',
        code: '409 ACCOUNT_ALREADY_EXISTS',
        type: 'error',
      });
      return;
    }

    if (regPassword.length < 8) {
      setAlertState({
        title: 'Mật khẩu chưa đạt chuẩn bảo mật',
        desc: 'Vui lòng nhập mật khẩu khởi tạo tối thiểu 8 ký tự.',
        code: '422 VALIDATION_ERROR',
        type: 'error',
      });
      return;
    }

    setIsLoading(true);
    setTimeout(async () => {
      setIsLoading(false);
      const finalName = regName.trim() || 'Minh Trí';
      onNotify(`Chào mừng ${finalName} đến với PayMates!`, 'check_circle', 'success');
      await onLoginSuccess(finalName, { email: regEmail, password: regPassword, rememberMe: rememberSession, register: true });
    }, 350);
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#f8f9ff] text-slate-800 antialiased selection:bg-teal-100 selection:text-teal-900">
      {/* Top Global Bar */}
      <header className="w-full bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between shadow-xs sticky top-0 z-30">
        <div className="flex items-center space-x-2.5 sm:space-x-3">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0d5f52] text-white flex items-center justify-center shadow-sm shrink-0">
            <span className="material-symbols-outlined text-[20px]">account_balance_wallet</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-headline font-bold text-base sm:text-lg tracking-tight text-slate-900">
                PayMates
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 line-clamp-1">
              Hệ thống phân bổ chi tiêu &amp; đối soát công nợ thông minh
            </p>
          </div>
        </div>
        <div className="text-xs font-mono-num text-[#00463b] font-semibold hidden sm:block">
          Emerald Ledger
        </div>
      </header>

      {/* Main Auth Card */}
      <main className="flex-1 flex items-center justify-center p-3 sm:p-6 lg:p-8 py-6 sm:py-8">
        <div className="w-full max-w-5xl bg-white rounded-2xl shadow-xl border border-slate-200/80 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left Column (5 cols) */}
          <div className="lg:col-span-5 bg-gradient-to-br from-teal-900 via-teal-950 to-slate-950 text-white p-5 sm:p-8 flex flex-col justify-between relative overflow-hidden min-h-[280px] lg:min-h-[520px]">
            <div className="absolute inset-0 z-0 overflow-hidden">
              {!imgError ? (
                <img
                  src={ASSET_IMAGES.authBackdrop}
                  alt="Không gian quản trị sổ quỹ PayMates"
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-full h-full object-cover object-center filter brightness-[0.72] contrast-[1.08] scale-105"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#00463b] via-[#083E36] to-[#0b1c30]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-teal-950/70 to-teal-900/80" />
            </div>

            <div className="absolute -right-16 -top-16 w-64 h-64 bg-teal-500/20 rounded-full blur-3xl pointer-events-none z-10" />
            <div className="absolute -left-16 -bottom-16 w-64 h-64 bg-emerald-500/20 rounded-full blur-3xl pointer-events-none z-10" />

            <div className="relative z-20 flex flex-col h-full justify-between gap-6">
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center space-x-2.5 bg-slate-900/40 backdrop-blur-md px-3 py-1.5 rounded-xl border border-teal-500/30 shadow-md">
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-teal-700/90 border border-teal-400/50 text-emerald-300 flex items-center justify-center shadow-sm">
                      <span className="material-symbols-outlined text-[18px]">
                        account_balance_wallet
                      </span>
                    </div>
                    <span className="font-headline font-bold text-sm sm:text-base tracking-tight text-white">
                      PayMates
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h1 className="font-headline text-2xl lg:text-3xl font-bold tracking-tight text-white leading-tight drop-shadow-md">
                    Quản trị sổ quỹ
                    <br />
                    <span className="text-emerald-300">minh bạch</span> &amp; bất biến
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-normal max-w-sm drop-shadow-sm">
                    Hệ thống phân bổ chi tiêu nhóm tự động, bóc tách từng món bằng AI OCR và đối soát
                    VietQR thời gian thực.
                  </p>
                </div>
              </div>
                            
            </div>
          </div>

          {/* Right Column: Interactive Tabbed Form (7 cols) */}
          <div className="lg:col-span-7 p-6 sm:p-8 md:p-10 flex flex-col justify-center bg-white">
            {/* Tab Switcher */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-6">
              <div
                role="tablist"
                className="w-full flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                <button
                  id="tab-login-btn"
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setAlertState(null);
                  }}
                  className={`flex-1 py-2.5 rounded-lg transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                    tab === 'login'
                      ? 'bg-white text-teal-900 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="material-symbols-outlined text-[17px]">login</span>
                  <span>Đăng nhập</span>
                </button>
                <button
                  id="tab-register-btn"
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setAlertState(null);
                  }}
                  className={`flex-1 py-2.5 rounded-lg transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                    tab === 'register'
                      ? 'bg-white text-teal-900 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="material-symbols-outlined text-[17px]">person_add</span>
                  <span>Đăng ký mới</span>
                </button>
              </div>
            </div>

            {/* API Alert Banner */}
            {alertState && (
              <div
                id="api-alert"
                className={`mb-6 p-3.5 rounded-xl border text-xs flex items-start gap-3 transition-all duration-200 ${
                  alertState.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : alertState.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-teal-200 bg-teal-50 text-teal-900'
                }`}
              >
                <span className="material-symbols-outlined text-[18px] mt-0.5 shrink-0">
                  {alertState.type === 'error'
                    ? 'warning'
                    : alertState.type === 'success'
                    ? 'check_circle'
                    : 'info'}
                </span>
                <div className="flex-1">
                  <div className="font-semibold">{alertState.title}</div>
                  <p className="text-slate-600 mt-0.5">{alertState.desc}</p>
                  <div className="mt-1.5 font-mono-num text-[10px] px-2 py-0.5 rounded inline-block bg-white/80 border border-current/20 font-semibold">
                    HTTP {alertState.code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAlertState(null)}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              </div>
            )}

            {/* LOGIN FORM */}
            {tab === 'login' ? (
              <form id="login-form" className="space-y-4" onSubmit={handleLogin}>
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      mail
                    </span>
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="truongnhom@congty.vn"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-transparent transition-all text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Mật khẩu <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      lock
                    </span>
                    <input
                      id="login-password"
                      name="password"
                      type={showLoginPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Tối thiểu 8 ký tự bảo mật"
                      className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-transparent transition-all text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPass((v) => !v)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showLoginPass ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <label className="flex items-center space-x-2 cursor-pointer select-none">
                    <input
                      id="login-remember"
                      type="checkbox"
                      checked={rememberSession}
                      onChange={(e) => setRememberSession(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-800 focus:ring-teal-700 border-slate-300"
                    />
                    <span className="text-slate-600 font-medium">Ghi nhớ phiên đăng nhập</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAlertState({
                        title: 'Khôi phục mật khẩu OTP',
                        desc: 'Liên kết xác thực OTP sẽ được gửi về email đã đăng ký.',
                        code: '202 OTP_DISPATCHED',
                        type: 'info',
                      })
                    }
                    className="font-medium text-teal-800 hover:text-teal-900 hover:underline cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                </div>

                <div className="pt-2">
                  <button
                    id="login-submit-btn"
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3 px-4 bg-[#00463b] hover:bg-[#083E36] text-white font-semibold rounded-xl shadow-md hover:shadow-lg transition-all duration-200 flex items-center justify-center gap-2 group cursor-pointer disabled:opacity-70"
                  >
                    <span>{isLoading ? 'Đang xác thực...' : 'Đăng nhập Quản trị'}</span>
                    <span className="material-symbols-outlined text-[18px] group-hover:translate-x-1 transition-transform">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              /* REGISTER FORM */
              <form id="register-form" className="space-y-4" onSubmit={handleRegister}>
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tên hiển thị <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      person
                    </span>
                    <input
                      id="reg-name"
                      name="displayName"
                      type="text"
                      required
                      maxLength={120}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="VD: Minh Trí (Trưởng nhóm du lịch)"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-transparent transition-all text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      mail
                    </span>
                    <input
                      id="reg-email"
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="minhtri.lead@paymates.vn"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-transparent transition-all text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Mật khẩu khởi tạo <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      lock
                    </span>
                    <input
                      id="reg-password"
                      name="password"
                      type={showRegPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Tối thiểu 8 ký tự an toàn"
                      className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-700 focus:border-transparent transition-all text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showRegPass ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="pt-1">
                  <label className="flex items-start space-x-2 cursor-pointer select-none">
                    <input
                      id="reg-terms"
                      type="checkbox"
                      required
                      checked={regTerms}
                      onChange={(e) => setRegTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-teal-800 focus:ring-teal-700 border-slate-300"
                    />
                    <span className="text-xs text-slate-600 leading-tight">
                      Tôi đồng ý với điều khoản phân bổ công nợ khách quan và quản lý bảo mật danh
                      tính thành viên của PayMates.
                    </span>
                  </label>
                </div>

                <div className="pt-2">
                  <button
                    id="reg-submit-btn"
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3 px-4 bg-[#00463b] hover:bg-[#083E36] text-white font-semibold rounded-xl shadow-md hover:shadow-lg transition-all duration-200 flex items-center justify-center gap-2 group cursor-pointer disabled:opacity-70"
                  >
                    <span>{isLoading ? 'Đang khởi tạo...' : 'Đăng ký tài khoản'}</span>
                    <span className="material-symbols-outlined text-[18px] group-hover:scale-110 transition-transform">
                      how_to_reg
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
