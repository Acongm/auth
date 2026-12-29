'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select } from '@acongm-peng/base-ui';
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

type SaveTarget = 'profile' | 'settings';
type Feedback =
  | { target: SaveTarget; status: 'saving' | 'saved' }
  | { target: SaveTarget | 'read'; status: 'error'; message: string };

/**
 * __CUSTOM__TAG__
 * @purpose 模型下拉框只回显用户自己的覆盖值，空选项跟随系统。
 * @reason 生效值可能来自平台默认值，直接回填会把未选择的模型误存为固定偏好。
 */
function chatSettingsOf(settings: UserSettingsView) {
  const chat = settings.overrides?.chat;
  const model = chat && typeof chat === 'object' && 'defaultModel' in chat ? chat.defaultModel : undefined;
  return {
    defaultModel: typeof model === 'string' ? model : '',
    defaultPrompt: settings.chat?.defaultPrompt ?? '',
  };
}

/**
 * __CUSTOM__TAG__
 * @purpose 同时提供两个 Flash 标识时只展示一个，已有偏好保留服务端原值。
 * @reason 兼容旧部署的别名不能导致用户保存其他偏好时改写原有模型。
 */
const modelOptions = (models: string[], selected: string) => {
  if (!models.includes('deepseek-flash') || !models.includes('deepseek-v4-flash')) return models;
  const duplicate = selected === 'deepseek-v4-flash' ? 'deepseek-flash' : 'deepseek-v4-flash';
  return models.filter((model) => model !== duplicate);
};

/**
 * __CUSTOM__TAG__
 * @purpose 会话失效或资料更新时通知宿主复查，登录按钮始终在顶层打开。
 * @reason 父站不接收令牌或用户资料，回跳只使用已握手的域名和账号锚点。
 */
export function AccountProfileForm({ shellOrigin, notifySessionChange, baseUrl }: {
  baseUrl?: string;
  shellOrigin?: string;
  notifySessionChange?: () => void;
}) {
  const { client, session, status, userId, accessToken, error, retry } = useSession();
  const { login } = useAuthActions({ client, session });
  const [rejectedToken, rejectToken] = useState<string>();
  const guest = status === 'anonymous' || status === 'unauthenticated' ||
    (status === 'authenticated' && rejectedToken === accessToken);
  useEffect(() => {
    if (shellOrigin && guest) notifySessionChange?.();
  }, [shellOrigin, guest, notifySessionChange]);

  if (status === 'restoring') {
    return <p className="text-sm text-muted-foreground">正在读取账号状态…</p>;
  }

  if (status === 'error') {
    return (
      <Alert role="alert">
        <AlertDescription>
          {error}
          <Button type="button" variant="outline" size="sm" onClick={retry}>重试</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (guest || !userId || !accessToken) {
    return (
      <Card className="sm:space-y-4 sm:p-6">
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
      accessToken={accessToken} rejectToken={rejectToken} notifySessionChange={notifySessionChange} />
  );
}

/**
 * __CUSTOM__TAG__
 * @purpose 在首次打开偏好设置时定位锚点。
 * @reason 设置表单在资料请求完成后才挂载，浏览器首次导航时还找不到目标。
 */
const revealSettings = (section: HTMLDivElement | null) => {
  if (section && window.location.hash === '#settings') {
    section.focus({ preventScroll: true });
    section.scrollIntoView();
  }
};

/**
 * __CUSTOM__TAG__
 * @purpose 保存响应只校正提交后未变动的字段，服务端快照仍作为下一次部分更新的基准。
 * @reason 保存时允许继续输入，整表回填会覆盖这段时间新写的内容。
 */
const reconcileField = (submitted: string, confirmed: string) =>
  (current: string) => current === submitted ? confirmed : current;

function ProfileEditor({ userId, email, accessToken, rejectToken, notifySessionChange, baseUrl }: {
  baseUrl?: string;
  userId: string;
  email?: string;
  accessToken: string;
  rejectToken: (token: string) => void;
  notifySessionChange?: () => void;
}) {
  const [me, setMe] = useState<UserMe | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [preferencesText, setPreferencesText] = useState('{}');
  const [language, setLanguage] = useState('zh-CN');
  const [theme, setTheme] = useState<UserSettingsView['theme']>('system');
  const [defaultModel, setDefaultModel] = useState('');
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const busy = feedback?.status === 'saving';
  const editVersion = useRef(0);

  /**
   * __CUSTOM__TAG__
   * @purpose 只在当前令牌失效时撤下编辑器。
   * @reason 旧请求不能影响续期后的会话，网络失败和无权限仍展示接口错误。
   */
  const reportFailure = useCallback((target: Feedback['target'], cause: unknown, fallback: string) => {
    if (cause instanceof UserApiError && cause.status === 401) {
      setFeedback(null);
      rejectToken(accessToken);
      return;
    }
    setFeedback({ target, status: 'error', message: cause instanceof Error ? cause.message : fallback });
  }, [accessToken, rejectToken]);

  useEffect(() => {
    let cancelled = false;
    if (me) return;
    setFeedback(null);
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
        const chat = chatSettingsOf(next.settings);
        setDefaultModel(chat.defaultModel);
        setDefaultPrompt(chat.defaultPrompt);
      })
      .catch((cause) => {
        if (!cancelled) {
          reportFailure('read', cause, '账号资料加载失败。');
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
    setFeedback(null);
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
      setFeedback({ target: 'profile', status: 'saving' });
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
      setFeedback(submittedVersion === editVersion.current ? { target: 'profile', status: 'saved' } : null);
      notifySessionChange?.();
    } catch (cause) {
      reportFailure('profile', cause, '账号资料保存失败。');
    }
  }

  async function saveSettings() {
    if (!me || busy || !accessToken) return;
    const submittedVersion = editVersion.current;
    setFeedback(null);
    try {
      const previous = chatSettingsOf(me.settings);
      const patch = {
        ...(language.trim() === me.settings.language ? {} : { language: language.trim() }),
        ...(theme === me.settings.theme ? {} : { theme }),
        ...(defaultModel === previous.defaultModel ? {} : { defaultModel: defaultModel || null }),
        ...(defaultPrompt.trim() === previous.defaultPrompt ? {} : { defaultPrompt: defaultPrompt.trim() || null }),
      };
      if (!Object.keys(patch).length) return;
      setFeedback({ target: 'settings', status: 'saving' });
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
      setFeedback(submittedVersion === editVersion.current ? { target: 'settings', status: 'saved' } : null);
    } catch (cause) {
      reportFailure('settings', cause, '偏好设置保存失败。');
    }
  }

  if (!me && feedback?.status === 'error') {
    return <Alert role="alert"><AlertDescription>{feedback.message}</AlertDescription></Alert>;
  }
  if (!me) {
    return <p className="text-sm text-muted-foreground">正在加载应用资料…</p>;
  }

  const models = modelOptions(me.settings.allowedModels ?? [], defaultModel);

  /**
   * __CUSTOM__TAG__
   * @purpose 保存期间保留键盘焦点，只在提交的区域显示进度、成功和错误反馈。
   * @reason 两个区域共享写入锁，不能把另一处未提交的编辑标记为已保存。
   */
  const saveControls = (target: SaveTarget) => {
    const current = feedback?.target === target ? feedback : null;
    const saving = current?.status === 'saving';
    const action = target === 'profile' ? saveProfile : saveSettings;
    const label = target === 'profile' ? '保存资料' : '保存偏好';
    return (
      <>
        <Button
          onClick={() => void action()}
          disabled={busy || !accessToken}
          focusableWhenDisabled
          aria-busy={saving}
          className="aria-disabled:opacity-50"
        >
          {saving ? '保存中…' : label}
        </Button>
        {current?.status === 'error' && (
          <Alert variant="destructive"><AlertDescription>{current.message}</AlertDescription></Alert>
        )}
        {current?.status === 'saved' && (
          <Alert role="status"><AlertDescription>已保存。</AlertDescription></Alert>
        )}
      </>
    );
  };

  // Select 通过 onValueChange 回传值，和原生输入一样计入保存后的编辑版本。
  const markEdited = () => {
    editVersion.current += 1;
    if (feedback?.status === 'saved') setFeedback(null);
  };

  return (
    <div className="space-y-6" onChangeCapture={markEdited}>
      <Card className="sm:space-y-4 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">身份信息</h2>
          <p className="hidden text-sm text-muted-foreground sm:block">
            这些字段来自经过验证的 Supabase principal / server userInfo，只读展示。
          </p>
        </div>
        <dl className="grid gap-2 text-sm max-sm:[&>div]:grid max-sm:[&>div]:grid-cols-[7rem_minmax(0,1fr)] sm:grid-cols-2 sm:gap-3">
          <div><dt className="text-muted-foreground">User ID</dt><dd className="break-all font-mono">{identity.id}</dd></div>
          <div><dt className="text-muted-foreground">Display name</dt><dd>{identity.displayName || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Email</dt><dd>{identity.email || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Role</dt><dd>{identity.role || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Tier</dt><dd>{identity.tier || '—'}</dd></div>
          <div><dt className="text-muted-foreground">Source</dt><dd>{identity.source || '—'}</dd></div>
        </dl>
      </Card>

      <Card className="sm:space-y-5 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">应用资料</h2>
          <p className="hidden text-sm text-muted-foreground sm:block">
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

        {saveControls('profile')}
      </Card>

      <Card id="settings" ref={revealSettings} role="region" aria-labelledby="settings-heading" tabIndex={-1} className="sm:space-y-5 sm:p-6">
        <div>
          <h2 id="settings-heading" className="text-lg font-semibold">界面偏好</h2>
          <p className="hidden text-sm text-muted-foreground sm:block">
            通过 /api/user/settings 写入 language / theme / defaultModel / defaultPrompt。
          </p>
        </div>

        <label className="block space-y-2 text-sm">
          <span className="font-medium">Language</span>
          <Input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} />
        </label>

        <div className="space-y-2 text-sm">
          <label htmlFor="account-theme" className="block font-medium">Theme</label>
          <Select
            id="account-theme"
            className="w-full"
            items={THEME_OPTIONS}
            value={theme}
            onValueChange={(value) => {
              markEdited();
              setTheme(value);
            }}
          />
        </div>

        <div className="space-y-2 text-sm">
          <label id="model-label" htmlFor="account-default-model" className="block font-medium">默认模型</label>
          <Select
            id="account-default-model"
            aria-labelledby="model-label"
            aria-describedby="model-help"
            className="w-full"
            items={[
              { value: '', label: '跟随系统' },
              ...(defaultModel && !models.includes(defaultModel)
                ? [{ value: defaultModel, label: defaultModel, disabled: true }]
                : []),
              ...models.map((model) => ({ value: model, label: model })),
            ]}
            value={defaultModel}
            onValueChange={(value) => {
              markEdited();
              setDefaultModel(value);
            }}
          />
          <span id="model-help" className="text-xs text-muted-foreground">
            必须是服务端 allow-list 中的模型。
          </span>
        </div>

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

        {saveControls('settings')}
      </Card>
    </div>
  );
}
