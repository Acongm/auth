export type AuthSessionStatus =
  | 'restoring'
  | 'anonymous'
  | 'authenticated'
  | 'unauthenticated'
  | 'error';

/**
 * __CUSTOM__TAG__
 * @purpose 公开配置尚未就绪时，让调用方能区分恢复中、恢复失败与正常访客。
 * @reason 缺少客户端配置时还会查询同源会话，不能提前跳过加载和重试入口。
 */
export function resolveAuthSessionStatus(input: {
  configured: boolean;
  loading: boolean;
  hasSession: boolean;
  isAnonymous: boolean;
  error?: string | null;
}): AuthSessionStatus {
  if (input.loading) return 'restoring';
  if (input.error) return 'error';
  if (!input.configured || !input.hasSession) return 'unauthenticated';
  if (input.isAnonymous) return 'anonymous';
  return 'authenticated';
}
