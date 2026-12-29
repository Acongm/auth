import { PlatformBar } from '@/components/platform-bar';
import { Google, Github } from "@acongm-peng/platform-header/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type AuthShellProps = {
  title: string;
  description: string;
  children: React.ReactNode;
};

export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <>
    <PlatformBar current="login" />
    <main className="auth-screen relative flex min-h-[calc(100dvh-var(--ac-header-height))] justify-center sm:items-center sm:px-4 sm:py-10">
      <div className="grid w-full max-w-5xl sm:gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <Card className="bg-card/70 p-8 backdrop-blur max-sm:sr-only">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-primary">
            Platform v2 SSO
          </p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground">
            {description}
          </p>
          <ul className="mt-8 space-y-3 text-sm text-muted-foreground">
            <li>• 邮箱账号或第三方 OAuth 统一登录</li>
            <li>• `.acongm.com` 共享 Supabase Session Cookie</li>
            <li>• portal / chat / API 通过 JWT 统一鉴权</li>
          </ul>
        </Card>

        <Card className="p-8 shadow-2xl">{children}</Card>
      </div>
    </main>
    </>
  );
}

type SocialSignInButtonProps = {
  provider: "github" | "google";
  disabled?: boolean;
  onClick?: () => void;
};

const PROVIDER_LABEL = {
  github: "使用 GitHub 登录",
  google: "使用 Google 登录",
} as const;

export function SocialSignInButton({
  provider,
  disabled,
  onClick,
}: SocialSignInButtonProps) {
  return (
    <Button
      className="w-full gap-3"
      disabled={disabled}
      onClick={onClick}
      size="lg"
      variant={provider === "github" ? "secondary" : "outline"}
    >
      {provider === "github" ? (
        <Github className="h-5 w-5" />
      ) : (
        <Google className="h-5 w-5" />
      )}
      {PROVIDER_LABEL[provider]}
    </Button>
  );
}

/** @deprecated 使用 SocialSignInButton */
export function GitHubSignInButton({
  disabled,
  onClick,
}: {
  disabled?: boolean;
  onClick?: () => void;
  href?: string;
}) {
  return (
    <SocialSignInButton provider="github" disabled={disabled} onClick={onClick} />
  );
}
