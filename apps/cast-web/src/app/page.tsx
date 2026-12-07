import Link from 'next/link';

export default function HomePage() {
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '64px 24px' }}>
      <p style={{ color: '#38bdf8', textTransform: 'uppercase', letterSpacing: 2 }}>SunShade Cast</p>
      <h1>Broadcast tools for guests, producers, and replay viewers.</h1>
      <p>
        Producer console routes are protected by SunShade Hub SSO. Overlay and replay routes are scoped for OBS browser sources and public clip sharing.
      </p>
      <p>
        <Link href="/api/health" style={{ color: '#7dd3fc' }}>Service health</Link>
      </p>
    </main>
  );
}
