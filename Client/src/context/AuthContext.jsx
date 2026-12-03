import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  FacebookAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth'
import { auth } from '../lib/firebase.js'
import { api } from '../lib/api.js'
import { AuthContext } from './auth-context.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [pendingTwoFactor, setPendingTwoFactor] = useState(null)
  const [loading, setLoading] = useState(true)

  /**
   * Gọi /api/auth/login bằng token hiện tại.
   * - Server trả profile → đăng nhập xong.
   * - Server trả requiresOtp → giữ phiên Firebase nhưng chưa coi là đã đăng nhập.
   */
  const finishAuth = useCallback(async (fbUser) => {
    const token = await fbUser.getIdToken()
    const data = await api.post('/api/auth/login', {}, token)

    if (data?.requiresOtp) {
      const pending = {
        purpose: data.purpose ?? 'login_2fa',
        maskedEmail: data.maskedEmail ?? '',
      }
      setPendingTwoFactor(pending)
      setUser(null)
      return { requiresOtp: true, ...pending }
    }

    const profile = data.user
    const next = {
      ...profile,
      uid: profile.uid ?? fbUser.uid,
      email: profile.email ?? fbUser.email,
      emailVerified: Boolean(fbUser.emailVerified),
    }
    setUser(next)
    setPendingTwoFactor(null)
    return next
  }, [])

  // Đồng bộ trạng thái với Firebase + lấy profile (chứa role) từ server
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        setUser(null)
        setPendingTwoFactor(null)
        setLoading(false)
        return
      }

      finishAuth(fbUser)
        .catch((error) => {
          // Không lấy được role (server chết, token lỗi...) → coi như chưa đăng nhập
          console.error('[auth] Không thể tải profile:', error)
          setUser(null)
          setPendingTwoFactor(null)
        })
        .finally(() => setLoading(false))
    })

    return unsubscribe
  }, [finishAuth])

  const login = useCallback(
    async (email, password, remember = true) => {
      await setPersistence(
        auth,
        remember ? browserLocalPersistence : browserSessionPersistence,
      )

      const credential = await signInWithEmailAndPassword(auth, email, password)
      return finishAuth(credential.user)
    },
    [finishAuth],
  )

  const loginWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider()

    // Popup yêu cầu thao tác trực tiếp từ người dùng nên gọi trong handler click
    const credential = await signInWithPopup(auth, provider)
    return finishAuth(credential.user)
  }, [finishAuth])

  const loginWithFacebook = useCallback(async () => {
    const provider = new FacebookAuthProvider()

    const credential = await signInWithPopup(auth, provider)
    return finishAuth(credential.user)
  }, [finishAuth])

  const register = useCallback(
    async ({ fullName, email, phone, password, role }) => {
      const credential = await createUserWithEmailAndPassword(
        auth,
        email,
        password,
      )

      if (fullName) {
        await updateProfile(credential.user, { displayName: fullName })
      }

      // Gửi email xác nhận đăng ký (không chặn luồng nếu gửi thất bại)
      let emailSent = true
      try {
        await sendEmailVerification(credential.user)
      } catch (error) {
        emailSent = false
        console.warn('[auth] Không gửi được email xác nhận:', error)
      }

      const token = await credential.user.getIdToken()
      const { user: profile } = await api.post(
        '/api/auth/register',
        { displayName: fullName, phone, role },
        token,
      )

      const next = {
        ...profile,
        uid: profile.uid ?? credential.user.uid,
        email: profile.email ?? credential.user.email,
        emailVerified: Boolean(credential.user.emailVerified),
        verificationEmailSent: emailSent,
      }
      setUser(next)
      setPendingTwoFactor(null)
      return next
    },
    [],
  )

  /** Gửi mã OTP đăng nhập 2FA. */
  const requestLoginOtp = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser) {
      throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
    }

    const token = await fbUser.getIdToken()
    const data = await api.post('/api/auth/2fa/resend', {}, token)

    setPendingTwoFactor((prev) => ({
      purpose: 'login_2fa',
      maskedEmail: data.maskedEmail ?? prev?.maskedEmail ?? '',
      challengeId: data.challengeId,
      expiresAt: data.expiresAt,
      resendAfter: data.resendAfter,
      devCode: data.devCode,
    }))

    return data
  }, [])

  /** Xác thực mã OTP đăng nhập, hoàn tất phiên. */
  const verifyLoginOtp = useCallback(async (challengeId, code) => {
    const fbUser = auth.currentUser
    if (!fbUser) {
      throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
    }

    const token = await fbUser.getIdToken()
    const { user: profile } = await api.post(
      '/api/auth/2fa/verify',
      { challengeId, code },
      token,
    )

    const next = {
      ...profile,
      uid: profile.uid ?? fbUser.uid,
      email: profile.email ?? fbUser.email,
      emailVerified: Boolean(fbUser.emailVerified),
    }
    setUser(next)
    setPendingTwoFactor(null)
    return next
  }, [])

  /** Huỷ phiên đang chờ 2FA và đăng xuất Firebase. */
  const cancelTwoFactor = useCallback(async () => {
    setPendingTwoFactor(null)
    setUser(null)
    try {
      await signOut(auth)
    } catch (error) {
      console.warn('[auth] Bỏ qua lỗi khi huỷ 2FA:', error)
    }
  }, [])

  /** Gửi lại email xác nhận cho tài khoản đang đăng nhập */
  const resendVerificationEmail = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser) throw new Error('Bạn cần đăng nhập để gửi lại email xác nhận.')
    await sendEmailVerification(fbUser)
    return true
  }, [])

  /** Kiểm tra lại trạng thái xác nhận email (sau khi người dùng bấm link trong mail) */
  const refreshEmailVerification = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser) return false
    await reload(fbUser)
    setUser((prev) =>
      prev ? { ...prev, emailVerified: Boolean(fbUser.emailVerified) } : prev,
    )
    return Boolean(fbUser.emailVerified)
  }, [])

  const resetPassword = useCallback(
    async (email) => sendPasswordResetEmail(auth, email),
    [],
  )

  const logout = useCallback(async () => {
    const fbUser = auth.currentUser

    if (fbUser) {
      try {
        const token = await fbUser.getIdToken()
        await api.post('/api/auth/logout', {}, token)
      } catch (error) {
        console.warn('[auth] Bỏ qua lỗi logout:', error)
      }
    }

    await signOut(auth)
    setUser(null)
    setPendingTwoFactor(null)
  }, [])

  // Cập nhật cục bộ profile sau khi người dùng sửa thông tin
  const updateUser = useCallback((patch) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev))
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading,
      pendingTwoFactor,
      login,
      loginWithGoogle,
      loginWithFacebook,
      register,
      logout,
      resetPassword,
      updateUser,
      requestLoginOtp,
      verifyLoginOtp,
      cancelTwoFactor,
      resendVerificationEmail,
      refreshEmailVerification,
    }),
    [
      user,
      loading,
      pendingTwoFactor,
      login,
      loginWithGoogle,
      loginWithFacebook,
      register,
      logout,
      resetPassword,
      updateUser,
      requestLoginOtp,
      verifyLoginOtp,
      cancelTwoFactor,
      resendVerificationEmail,
      refreshEmailVerification,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
