import type { HostBridge } from './host';

export async function deliverPromptToChat(
  bridge: HostBridge,
  prompt: string,
  sessionId?: string,
  successText = '提示词已放入聊天输入框，确认后发送'
): Promise<'draft' | 'copied'> {
  try {
    const result = await bridge.chat.setDraft(prompt, sessionId ? { sessionId } : undefined);
    if (result.accepted !== false) {
      await bridge.toast(successText).catch(() => undefined);
      try {
        await bridge.ui.close();
      } catch {
        // 页面未关闭时草稿仍然有效
      }
      return 'draft';
    }
  } catch {
    // 聊天页不可用时回退剪贴板
  }
  await bridge.clipboard.write(prompt);
  await bridge.toast('聊天页未就绪，提示词已复制到剪贴板').catch(() => undefined);
  return 'copied';
}
