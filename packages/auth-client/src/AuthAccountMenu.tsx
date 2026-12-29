'use client';

import { ChevronDown } from '@acongm-peng/base-ui/icons'
import { useState, type ReactNode } from 'react';
import { Menu } from '@base-ui/react/menu';
import { getAuthBaseUrl } from './client';

function avatarChar(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return 'U';
  const local = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  return Array.from(local)[0]?.toUpperCase() || 'U';
}

function UserAvatar({
  label,
  src,
  className,
}: {
  label: string;
  src: string | null;
  className?: string;
}) {
  const mark = avatarChar(label);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- OAuth avatar URL
      <img
        className={className ?? 'acongm-auth-avatar'}
        src={src}
        alt=""
        width={28}
        height={28}
        referrerPolicy="no-referrer"
        decoding="async"
      />
    );
  }
  return (
    <span className={className ?? 'acongm-auth-avatar'} aria-hidden>
      {mark}
    </span>
  );
}

export type AuthAccountMenuProps = {
  label: string;
  photo: string | null;
  email: string | null;
  variant: 'nav' | 'sidebar' | 'icon' | 'avatar';
  className?: string;
  onLogout: () => void;
  /** e.g. theme toggle below menu actions */
  menuFooter?: ReactNode;
};

/**
 * __CUSTOM__TAG__
 * @purpose 所有布局共用“账号菜单”这个可访问名称。
 * @reason 头像触发器的图片和首字母不提供文本，默认的 aria-labelledby 会覆盖菜单自己的名称。
 */
export function AuthAccountMenu({
  label,
  photo,
  email,
  variant,
  className,
  onLogout,
  menuFooter,
}: AuthAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const title = email && email !== label ? `${label} · ${email}` : label;
  const accountBase = `${getAuthBaseUrl().replace(/\/$/, '')}/account`;

  const triggerClass =
    variant === 'icon' || variant === 'avatar'
      ? className ?? 'acongm-auth-icon-btn'
      : className ?? 'acongm-auth-menu-trigger';

  return (
    <div
      className="acongm-auth-menu"
      data-variant={variant}
      data-open={open ? 'true' : 'false'}
    >
      <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
        <Menu.Trigger className={triggerClass} title={title}>
          {variant === 'icon' || variant === 'avatar' ? (
            photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="acongm-auth-icon-btn__photo"
                src={photo}
                alt=""
                width={22}
                height={22}
                referrerPolicy="no-referrer"
                decoding="async"
              />
            ) : (
              <span className="acongm-auth-icon-btn__mark" aria-hidden>
                {avatarChar(label)}
              </span>
            )
          ) : (
            <>
              <UserAvatar label={label} src={photo} />
              <div className="acongm-auth-user__meta">
                <span className="acongm-auth-user__name" title={title}>
                  {label}
                </span>
                {email && email !== label ? (
                  <span className="acongm-auth-user__account" title={email}>
                    {email}
                  </span>
                ) : null}
              </div>
              <span className="acongm-auth-menu-trigger__chevron" aria-hidden>
                <ChevronDown size={16} />
              </span>
            </>
          )}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            side={variant === 'sidebar' ? 'top' : 'bottom'}
            align={variant === 'sidebar' ? 'start' : 'end'}
            sideOffset={6}
            style={{ zIndex: 1300 }}
          >
            <Menu.Popup
              style={{ position: 'static' }}
              className="acongm-auth-menu__panel"
              aria-labelledby={undefined}
              aria-label="账号菜单"
            >
              <div className="acongm-auth-menu__header">
                <span className="acongm-auth-menu__header-name">{label}</span>
                {email ? <span className="acongm-auth-menu__header-email">{email}</span> : null}
              </div>
              <Menu.LinkItem className="acongm-auth-menu__item" href={accountBase} target="_top" closeOnClick>
                账号
              </Menu.LinkItem>
              <Menu.LinkItem
                className="acongm-auth-menu__item"
                href={`${accountBase}#settings`}
                target="_top"
                closeOnClick
              >
                设置
              </Menu.LinkItem>
              <Menu.Item className="acongm-auth-menu__item is-danger" onClick={onLogout}>
                退出登录
              </Menu.Item>
              {menuFooter ? <div className="acongm-auth-menu__footer">{menuFooter}</div> : null}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
