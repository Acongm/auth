'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getUserMe,
  updateUserProfile,
  updateUserSettings,
  useAuthActions,
  useSession,
  UserApiError,
  type UserMe,
  type UserSettingsView,
} from '@acongm-peng/auth-client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const THEME_OPTIONS = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const;

const DEFAULT_PROMPT_MAX_LENGTH = 2000;

function chatSettingsOf(settings: UserSettingsView) {
  return {
    defaultModel: settings.chat?.defaultModel ?? '',
    defaultPrompt: settings.chat?.defaultPrompt ?? '',
  };
}

/**
 * __CUSTOM__TAG__
 * @purpose 会话失效时通知宿主复查，登录按钮始终在顶层打开。
 * @reason 父站不接收令牌或用户资料，回跳只使用已握手的域名和账号锚点。
 */
export function AccountProfileForm({ shellOrigin, notifySessionChange, baseUrl }: {
  baseUrl?: string;
  shellOrigin?: string;
  notifySessionChange: () => void;
}) {
  const { client, session, status, userId, accessToken, loading, error } = useSession();
  const { login } = useAuthActions({ client, session });
  const [rejectedToken, rejectToken] = useState<string>();
  const guest = status === 'anonymous' || status === 'unauthenticated' || rejectedToken === accessToken;
  useEffect(() => {
    if (shellOrigin && !loading && !error && guest) notifySessionChange();
  }, [shellOrigin, loading, error, guest, notifySessionChange]);

  if (loading) {
    return <p className="text-sm text-muted-foreground">正在读取账号状态…</p>;
  }

  if (error) return <Alert role="alert"><AlertDescription>{error}</AlertDescription></Alert>;
  if (guest || !userId || !accessToken) {
    return (
      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-lg font-semibold">当前是访客身份</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            访客也有稳定的 Supabase 身份，但 Account Profile 只在永久账号下编辑。
          </p>
        </div>
        <Button
          onClick={() => {
            const path = window.location.hash === '#settings' ? '/account#settings' : '/account';
            const returnTo = new URL(path, shellOrigin ?? window.location.origin).href;
            login(returnTo);
          }}
        >
          登录或注册
        </Button>
      </Card>
    );
  }

  return (
    <ProfileEditor baseUrl={baseUrl} key={userId} userId={userId} email={session?.user.email}
      accessToken={accessToken} rejectToken={rejectToken} />
  );
}

/**
 * __CUSTOM__TAG__
 * @purpose 在首次打开偏好设置时定位锚点。
 * @reason 设置表单在资料请求完成后才挂载，浏览器首次导航时还找不到目标。
 */
const revealSettings = (section: HTMLDivElement | null) => {
  if (section && window.location.hash === '#settings') section.scrollIntoView();
};

/**
 * __CUSTOM__TAG__
 * @purpose 保存响应只校正提交后未变动的字段，服务端快照仍作为下一次部分更新的基准。
 * @reason 保存时允许继续输入，整表回填会覆盖这段时间新写的内容。
 */
const reconcileField = (submitted: string, confirmed: string) =>
  (current: string) => current === submitted ? confirmed : current;

function ProfileEditor({ userId, email, accessToken, rejectToken, baseUrl }: {
  baseUrl?: string;
  userId: string;
  email?: string;
  accessToken: string;
  rejectToken: (token: string) => void;
}) {
  const [me, setMe] = useState<UserMe | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [preferencesText, setPreferencesText] = useState('{}');
  const [language, setLanguage] = useState('zh-CN');
  const [theme, setTheme] = useState<UserSettingsView['theme']>('system');
  const [defaultModel, setDefaultModel] = useState('');
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const editVersion = useRef(0);

  /**
   * __CUSTOM__TAG__
   * @purpose 只在当前令牌失效时撤下编辑器。
   * @reason 旧请求不能影响续期后的会话，网络失败和无权限仍展示接口错误。
   */
  const reportFailure = useCallback((cause: unknown, fallback: string) => {
    if (cause instanceof UserApiError && cause.status === 401) {
      rejectToken(accessToken);
      return;
    }
    setError(cause instanceof Error ? cause.message : fallback);
  }, [accessToken, rejectToken]);

  useEffect(() => {
    let cancelled = false;
    if (me) return;
    setError(null);
    if (!accessToken) return;

    void getUserMe({ accessToken, baseUrl })
      .then((next) => {
        if (cancelled) return;
        if (next.isAnonymous || next.userInfo.isAnonymous || next.id !== userId) {
          rejectToken(accessToken);
          return;
        }
        setMe(next);
        setDisplayName(next.profile?.displayName ?? '');
        setAvatarUrl(next.profile?.avatarUrl ?? '');
        setPreferencesText(
          JSON.stringify(next.profile?.preferences ?? {}, null, 2),
        );
        setLanguage(next.settings.language);
        setTheme(next.settings.theme);
        setDefaultModel(next.settings.chat?.defaultModel ?? '');
        setDefaultPrompt(next.settings.chat?.defaultPrompt ?? '');
      })
      .catch((cause) => {
        if (!cancelled) {
          reportFailure(cause, '账号资料加载失败。');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, baseUrl, me, rejectToken, reportFailure, userId]);

  const identity = useMemo(() => {
    const userInfo = me?.userInfo;
    return {
      id: userInfo?.id ?? me?.id ?? userId,
      email: userInfo?.email ?? me?.email ?? email ?? '',
      displayName: userInfo?.displayName ?? me?.name ?? '',
      role: userInfo?.role ?? me?.role ?? '',
      tier: userInfo?.tier ?? me?.tier ?? '',
      source: userInfo?.source ?? '',
    };
  }, [me, userId, email]);

  async function saveProfile() {
    if (!me || busy || !accessToken) return;
    const submittedVersion = editVersion.current;
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      let preferences: Record<string, unknown>;
      try {
        const parsed = JSON.parse(preferencesText || '{}');
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
          throw new Error('Preferences must be a JSON object.');
        }
        preferences = parsed as Record<string, unknown>;
      } catch (cause) {
        throw new Error(
          cause instanceof Error
            ? `偏好设置格式错误：${cause.message}`
            : '偏好设置必须是 JSON object。',
        );
      }

      const patch = {
        ...(displayName.trim() === (me.profile?.displayName ?? '') ? {} : { displayName: displayName.trim() || null }),
        ...(avatarUrl.trim() === (me.profile?.avatarUrl ?? '') ? {} : { avatarUrl: avatarUrl.trim() || null }),
        ...(JSON.stringify(preferences) === JSON.stringify(me.profile?.preferences ?? {}) ? {} : { preferences }),
      };
      if (!Object.keys(patch).length) return;
      const result = await updateUserProfile(patch, { accessToken, baseUrl });
      setDisplayName(reconcileField(displayName, result.profile.displayName ?? ''));
      setAvatarUrl(reconcileField(avatarUrl, result.profile.avatarUrl ?? ''));
      setPreferencesText(reconcileField(preferencesText, JSON.stringify(result.profile.preferences, null, 2)));
      setMe((current) =>
        current
          ? {
              ...current,
              profile: result.profile,
              userInfo: result.userInfo,
            }
          : current,
      );
      setSaved(submittedVersion === editVersion.current);
    } catch (cause) {
      reportFailure(cause, '账号资料保存失败。');
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    if (!me || busy || !accessToken) return;
    const submittedVersion = editVersion.current;
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const trimmedModel = defaultModel.trim();
      const previous = chatSettingsOf(me.settings);
      const patch = {
        ...(language.trim() === me.settings.language ? {} : { language: language.trim() }),
        ...(theme === me.settings.theme ? {} : { theme }),
        ...(trimmedModel && trimmedModel !== previous.defaultModel ? { defaultModel: trimmedModel } : {}),
        ...(defaultPrompt.trim() === previous.defaultPrompt ? {} : { defaultPrompt: defaultPrompt.trim() || null }),
      };
      if (!Object.keys(patch).length) return;
      const result = await updateUserSettings(patch, { accessToken, baseUrl });
      setMe((current) =>
        current
          ? {
              ...current,
              settings: result.settings,
              userInfo: result.userInfo,
            }
          : current,
      );
      setLanguage(reconcileField(language, result.settings.language));
      setTheme(reconcileField(theme, result.settings.theme));
      const chat = chatSettingsOf(result.settings);
      setDefaultModel(reconcileField(defaultModel, chat.defaultModel));
      setDefaultPrompt(reconcileField(defaultPrompt, chat.defaultPrompt));
      setSaved(submittedVersion === editVersion.current);
    } catch (cause) {
      reportFailure(cause, '偏好设置保存失败。');
    } finally {
      setBusy(false);
    }
  }

  if (!me && error) return <Alert role="alert"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!me) {
    return <p className="text-sm text-muted-foreground">正在加载应用资料…</p>;
  }

  return (
    <div className="space-y-6" onChangeCapture={() => {
      editVersion.current += 1;
      setSaved(false);
    }}>
      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-lg font-semibold">身份信息</h2>
          <p className="text-sm text-muted-foreground">
            这些字段来自经过验证的 Supabase principal / server userInfo，只读展示。
          </p>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">User ID</dt><dd className="break-all font-mono">{identity.id}</dd></div>
          <div><dt className="text-muted-foreground">Display name</dt><dd>{identity.displayName || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Email</dt><dd>{identity.email || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Role</dt><dd>{identity.role || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Tier</dt><dd>{identity.tier || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Source</dt><dd>{identity.source || '—'}</dd></div>
        </dl>
      </Card>

      <Card className="space-y-5 p-6">
        <div>
          <h2 className="text-lg font-semibold">应用资料</h2>
          <p className="text-sm text-muted-foreground">
            display name、avatar 和 preferences 来自 public.profiles；不会把 user_metadata 当授权来源。
          </p>
        </div>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Display name</span>
          <Input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} />
        </label>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Avatar URL</span>
          <Input value={avatarUrl} onChange={(event) => setAvatarUrl(event.target.value)} type="url" placeholder="https://…" />
        </label>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Preferences (JSON object)</span>
          <textarea
            value={preferencesText}
            onChange={(event) => setPreferencesText(event.target.value)}
            rows={8}
            className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span className="text-xs text-muted-foreground">
            保存时采用明确的 replacement semantics。
          </span>
        </label>

        <Button onClick={() => void saveProfile()} disabled={busy || !accessToken}>
          {busy ? '保存中…' : '保存资料'}
        </Button>
      </Card>

      <Card id="settings" ref={revealSettings} className="space-y-5 p-6">
        <div>
          <h2 className="text-lg font-semibold">界面偏好</h2>
          <p className="text-sm text-muted-foreground">
            通过 /api/user/settings 写入 language / theme / defaultModel / defaultPrompt。
          </p>
        </div>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Language</span>
          <Input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} />
        </label>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Theme</span>
          <select
            value={theme}
            onChange={(event) =>
              setTheme(event.target.value as UserSettingsView['theme'])
            }
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">默认模型</span>
          <Input
            id="account-default-model"
            value={defaultModel}
            onChange={(event) => setDefaultModel(event.target.value)}
            maxLength={80}
            placeholder="gpt-4.1-mini"
          />
          <span className="text-xs text-muted-foreground">
            必须是服务端 allow-list 中的模型；留空则不改当前值。
          </span>
        </label>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">默认 Prompt</span>
          <textarea
            id="account-default-prompt"
            value={defaultPrompt}
            onChange={(event) => setDefaultPrompt(event.target.value)}
            maxLength={DEFAULT_PROMPT_MAX_LENGTH}
            rows={4}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="例如：回答尽量简洁。"
          />
          <span className="text-xs text-muted-foreground">
            空则 reset 回平台默认。不会覆盖服务端 system policy。
          </span>
        </label>

        <Button onClick={() => void saveSettings()} disabled={busy || !accessToken}>
          {busy ? '保存中…' : '保存偏好'}
        </Button>
      </Card>

      {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
      {saved ? <Alert><AlertDescription>已保存。</AlertDescription></Alert> : null}
    </div>
  );
}
