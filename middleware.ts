import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  PENDING_AUTH_COOKIE_NAME,
  AccessTokenPayload,
  RefreshTokenPayload,
  PendingAuthPayload,
  verifyJwt,
  verifyCsrfProtection,
} from '@/lib/session';

const PUBLIC_API_PREFIXES = ['/api/auth/', '/api/health', '/auth/google/'];
const PUBLIC_ASSET_PREFIXES = ['/icons/', '/manifest.webmanifest', '/apple-touch-icon.png', '/robots.txt'];
const PUBLIC_AUTH_PAGES = new Set(['/', '/login', '/signup', '/forgot-password', '/reset-password']);

function isPublicAuthOrHealthRoute(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // 0. Allow Google OAuth callback/start routes and PWA manifest/icons without session
  if (
    pathname.startsWith('/auth/google/') ||
    PUBLIC_ASSET_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix))
  ) {
    return NextResponse.next();
  }

  // 0b. Removed Profile Builder route -> send old URLs cleanly to /dashboard (or /login without /profile redirect)
  if (pathname === '/profile' || pathname.startsWith('/profile/')) {
    const accessTokenCheck = req.cookies.get(ACCESS_COOKIE_NAME)?.value;
    const payloadCheck = await verifyJwt<AccessTokenPayload>(accessTokenCheck, 'access');
    if (payloadCheck?.sub && payloadCheck?.sid) {
      return NextResponse.redirect(new URL('/dashboard', req.url));
    }
    const refreshCheck = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
    if (refreshCheck) {
      const refPayload = await verifyJwt<RefreshTokenPayload>(refreshCheck, 'refresh');
      if (refPayload?.sub && refPayload?.sid) {
        const refreshUrl = new URL('/api/auth/refresh', req.url);
        refreshUrl.searchParams.set('redirect', '/dashboard');
        return NextResponse.redirect(refreshUrl);
      }
    }
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', '/dashboard');
    return NextResponse.redirect(loginUrl);
  }

  // 1. CSRF / Origin protection on all state-changing API requests
  if (pathname.startsWith('/api/')) {
    const csrfCheck = await verifyCsrfProtection(req, { requireCsrfHeader: false });
    if (!csrfCheck.valid) {
      return NextResponse.json(
        { error: csrfCheck.reason || 'CSRF validation failed.' },
        { status: 403 }
      );
    }

    if (isPublicAuthOrHealthRoute(pathname)) {
      return NextResponse.next();
    }

    // All other API routes require a verified access JWT
    const accessToken = req.cookies.get(ACCESS_COOKIE_NAME)?.value;
    const accessPayload = await verifyJwt<AccessTokenPayload>(accessToken, 'access');
    if (!accessPayload) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in to continue.' },
        { status: 401 }
      );
    }

    return NextResponse.next();
  }

  // 2. Evaluate session cookies for page routes
  const accessToken = req.cookies.get(ACCESS_COOKIE_NAME)?.value;
  const refreshToken = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
  const pendingToken = req.cookies.get(PENDING_AUTH_COOKIE_NAME)?.value;

  const accessPayload = await verifyJwt<AccessTokenPayload>(accessToken, 'access');
  const isAccessValid = Boolean(accessPayload?.sub && accessPayload?.sid);

  // 3. Public Auth Pages ("/", "/login", "/signup", "/forgot-password", "/reset-password")
  if (PUBLIC_AUTH_PAGES.has(pathname)) {
    if (pathname === '/' || pathname === '/login' || pathname === '/signup') {
      if (isAccessValid) {
        return NextResponse.redirect(new URL('/dashboard', req.url));
      }

      if (refreshToken) {
        const refreshPayload = await verifyJwt<RefreshTokenPayload>(refreshToken, 'refresh');
        if (refreshPayload?.sub && refreshPayload?.sid) {
          const refreshUrl = new URL('/api/auth/refresh', req.url);
          refreshUrl.searchParams.set('redirect', '/dashboard');
          return NextResponse.redirect(refreshUrl);
        }
      }
    }

    return NextResponse.next();
  }

  // 4. Optional Google Email Verification Screen ("/verify-email")
  if (pathname === '/verify-email') {
    if (isAccessValid) {
      return NextResponse.redirect(new URL('/dashboard', req.url));
    }

    const pendingPayload = await verifyJwt<PendingAuthPayload>(pendingToken, 'pending_verification');
    if (!pendingPayload?.sub) {
      return NextResponse.redirect(new URL('/login', req.url));
    }

    return NextResponse.next();
  }

  // 5. All other pages ("/dashboard", "/welcome", "/jobs", "/resume-builder", etc.) require full authentication
  if (isAccessValid) {
    return NextResponse.next();
  }

  if (refreshToken) {
    const refreshPayload = await verifyJwt<RefreshTokenPayload>(refreshToken, 'refresh');
    if (refreshPayload?.sub && refreshPayload?.sid) {
      const refreshUrl = new URL('/api/auth/refresh', req.url);
      refreshUrl.searchParams.set('redirect', pathname + search);
      return NextResponse.redirect(refreshUrl);
    }
  }

  // Unauthenticated visitors are redirected to /login
  const loginUrl = new URL('/login', req.url);
  if (pathname !== '/logout') {
    loginUrl.searchParams.set('redirect', pathname + search);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
