import { NextResponse, type NextRequest } from "next/server";
import type { CookieOptions } from "@supabase/ssr";
import { createServerClient } from "@acongm-peng/auth-client/server";
import { getSupabasePublicEnv } from "@/lib/supabase/env";

export async function middleware(request: NextRequest) {
  /**
   * __CUSTOM__TAG__
   * @purpose 在处理 OAuth 和退出前拦截框架内的认证请求。
   * @reason CSP 在浏览器收到响应时才生效，无法阻止服务器换取或清除会话。
   */
  const destination = request.headers.get("sec-fetch-dest");
  if (
    destination && ["iframe", "frame", "fencedframe", "object", "embed"].includes(destination) &&
    (request.nextUrl.pathname !== "/account" || request.nextUrl.search)
  ) {
    return new NextResponse(null, { status: 403 });
  }

  // Site URL misconfig often lands OAuth codes on `/` — forward to /callback.
  if (
    request.nextUrl.pathname === "/" &&
    request.nextUrl.searchParams.has("code")
  ) {
    const target = request.nextUrl.clone();
    target.pathname = "/callback";
    return NextResponse.redirect(target);
  }

  const supabaseEnv = getSupabasePublicEnv();
  if (!supabaseEnv) {
    return NextResponse.next({ request });
  }

  try {
    const updates: Array<{ name: string; value: string; options: CookieOptions }> = [];

    const supabase = createServerClient({
      supabaseUrl: supabaseEnv.supabaseUrl,
      supabaseAnonKey: supabaseEnv.supabaseAnonKey,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set(name, value);
          updates.push({ name, value, options });
        },
      },
    });

    await supabase.auth.getUser();
    const response = NextResponse.next({ request });
    for (const { name, value, options } of updates) {
      response.cookies.set(name, value, options);
    }
    return response;
  } catch {
    return NextResponse.next({ request });
  }
}

export const config = {
  matcher: [
    "/((?!mf/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
