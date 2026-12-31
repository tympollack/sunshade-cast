/**
 * SunShade / @digitalcanopy/ui aligned broadcast design tokens for apps/cast-web.
 */
export const castTokens = {
  color: {
    canvas: '#020617',
    surface: '#0f172a',
    surfaceElevated: '#1e293b',
    border: '#334155',
    borderAccent: 'rgba(56, 189, 248, 0.55)',
    textPrimary: '#f8fafc',
    textSecondary: '#cbd5e1',
    textMuted: '#94a3b8',
    accent: '#38bdf8',
    accentStrong: '#0ea5e9',
    success: '#22c55e',
    warning: '#f59e0b',
    danger: '#ef4444',
  },
  radius: {
    sm: 6,
    md: 10,
    lg: 16,
  },
  space: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
  },
  obs: {
    width: 1920,
    height: 1080,
    safeMarginX: 48,
    safeMarginY: 40,
  },
  transition: {
    fast: '220ms cubic-bezier(0.16, 1, 0.3, 1)',
    normal: '320ms cubic-bezier(0.16, 1, 0.3, 1)',
  },
} as const;
