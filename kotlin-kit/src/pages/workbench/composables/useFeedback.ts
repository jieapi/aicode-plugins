import { reactive, ref, watch } from 'vue';
import type { UndoRecord } from '../domain/types';
import { errorMessage, type HostBridge } from '../services/host';

export function useFeedback(bridge: HostBridge) {
  const ui = reactive({
    projectSheet: false,
    createSheet: false,
    buildTypeSheet: false,
    presetSheet: false,
    taskSheet: false,
    artifactSheet: false,
    deviceSheet: false,
    fileSheet: false,
    envSheet: false
  });

  const notice = ref('');
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  function showNotice(message: string): void {
    notice.value = message;
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.value = ''; }, 4500);
  }

  function toast(message: string): void {
    void bridge.toast(message).catch(() => undefined);
  }

  async function copyText(text: string, label = '已复制'): Promise<void> {
    try {
      await bridge.clipboard.write(text);
      toast(label);
    } catch (caught) {
      toast(`复制失败：${errorMessage(caught)}`);
    }
  }

  const confirmState = reactive({ open: false, title: '', message: '', confirmText: '确定' });
  let confirmResolver: ((value: boolean) => void) | null = null;

  function askConfirm(input: { title: string; message: string; confirmText?: string }): Promise<boolean> {
    if (confirmResolver) confirmResolver(false);
    confirmState.title = input.title;
    confirmState.message = input.message;
    confirmState.confirmText = input.confirmText || '确定';
    confirmState.open = true;
    return new Promise<boolean>((resolve) => {
      confirmResolver = resolve;
    });
  }

  function resolveConfirm(value: boolean): void {
    const resolve = confirmResolver;
    confirmResolver = null;
    confirmState.open = false;
    if (resolve) resolve(value);
  }

  watch(() => confirmState.open, (open) => {
    if (!open && confirmResolver) resolveConfirm(false);
  });

  const undoRecord = ref<UndoRecord | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;

  function setUndo(record: UndoRecord): void {
    undoRecord.value = record;
    if (undoTimer !== undefined) clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { undoRecord.value = null; }, 30000);
  }

  function dismissUndo(): void {
    undoRecord.value = null;
  }

  function dispose(): void {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    if (undoTimer !== undefined) clearTimeout(undoTimer);
    if (confirmResolver) confirmResolver(false);
  }

  return {
    ui, notice, showNotice, toast, copyText,
    confirmState, askConfirm, resolveConfirm,
    undoRecord, setUndo, dismissUndo, dispose
  };
}

export type Feedback = ReturnType<typeof useFeedback>;
