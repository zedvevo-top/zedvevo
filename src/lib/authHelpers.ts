// Helper functions for authentication and authorization

export const ADMIN_EMAILS = [
  'topkuchalo@gmail.com',
  'songiezkuchalo@gmail.com',
] as const

export const ADMIN_EMAIL = ADMIN_EMAILS[0]

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === normalized)
}

export function isSuperAdminEmail(email?: string | null): boolean {
  return isAdminEmail(email)
}

// Check if user should be admin based on email
export function shouldBeAdmin(email?: string | null, isFirstUser: boolean = false): boolean {
  return isAdminEmail(email) || isFirstUser
}
