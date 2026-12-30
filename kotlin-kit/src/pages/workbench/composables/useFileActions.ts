import { computed, reactive } from 'vue';
import { GRADLE_WRAPPER_JAR_BASE64 } from '../domain/templates';
import gradlewScript from '../domain/templates/gradlew?raw';
import { dirname, joinPath } from '../domain/paths';
import { shellQuote } from '../domain/planner';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import type { Feedback } from './useFeedback';

export interface FileActionsDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  markInternalWrite: () => void;
  onFilesChanged: () => Promise<void>;
  feedback: Feedback;
}

export function useFileActions({ bridge, getContext, markInternalWrite, onFilesChanged, feedback }: FileActionsDeps) {
  const fileEditor = reactive({
    path: '', title: '', content: '', original: '',
    loading: false, saving: false, existed: true, notice: ''
  });
  const dirty = computed(() => fileEditor.content !== fileEditor.original);

  function opts() {
    const ctx = getContext();
    return ctx ? { contextKey: ctx.contextKey } : undefined;
  }

  async function openFile(path: string, title?: string, force = false): Promise<void> {
    if (!force && fileEditor.path === path && dirty.value) {
      feedback.ui.fileSheet = true;
      feedback.toast('已恢复未保存的草稿');
      return;
    }
    Object.assign(fileEditor, {
      path, title: title || path.split('/').pop() || '文件', loading: true, notice: ''
    });
    feedback.ui.fileSheet = true;
    try {
      const existed = (await bridge.fs.stat(path, opts())).exists;
      const content = existed ? (await bridge.fs.read(path, opts())).content : '';
      Object.assign(fileEditor, { content, original: content, existed });
    } catch (caught) {
      Object.assign(fileEditor, { content: '', original: '', existed: false, notice: `读取失败：${errorMessage(caught)}` });
    } finally {
      fileEditor.loading = false;
    }
  }

  async function saveFile(): Promise<void> {
    if (!fileEditor.path || fileEditor.saving || fileEditor.loading) return;
    if (fileEditor.content.length > 500 * 1024) {
      fileEditor.notice = '文件超过 500 KiB，请改用代码编辑器修改';
      return;
    }
    fileEditor.saving = true;
    fileEditor.notice = '';
    try {
      let existedNow = false;
      let diskContent = '';
      try {
        existedNow = (await bridge.fs.stat(fileEditor.path, opts())).exists;
        if (existedNow) diskContent = (await bridge.fs.read(fileEditor.path, opts())).content;
      } catch {
        existedNow = false;
      }

      const externallyChanged = fileEditor.existed ? existedNow && diskContent !== fileEditor.original : existedNow;
      if (externallyChanged) {
        const confirmed = await feedback.askConfirm({
          title: '磁盘上的文件已被修改',
          message: '编辑期间外部（如 AI 或编辑器）修改过该文件。继续保存会覆盖磁盘最新内容，是否确认？',
          confirmText: '覆盖保存'
        });
        if (!confirmed) return;
      }

      markInternalWrite();
      await bridge.fs.mkdir(dirname(fileEditor.path), opts());
      await bridge.fs.write(fileEditor.path, fileEditor.content, opts());
      fileEditor.original = fileEditor.content;
      fileEditor.existed = true;
      feedback.setUndo({
        label: `已保存 ${fileEditor.title}`,
        path: fileEditor.path,
        existed: existedNow,
        previousContent: existedNow ? diskContent : '',
        expectedContent: fileEditor.content
      });
      await onFilesChanged();
      feedback.toast('已保存文件');
    } catch (caught) {
      fileEditor.notice = `保存失败：${errorMessage(caught)}`;
    } finally {
      fileEditor.saving = false;
    }
  }

  async function undoLastWrite(): Promise<void> {
    const record = feedback.undoRecord.value;
    if (!record) return;
    try {
      markInternalWrite();
      if (!record.existed) {
        if ((await bridge.fs.stat(record.path, opts())).exists) {
          await bridge.fs.delete(record.path, opts());
        }
      } else {
        const current = (await bridge.fs.read(record.path, opts())).content;
        if (current !== record.expectedContent) {
          feedback.toast('文件在写入后又有新改动，为避免覆盖未自动撤销');
          return;
        }
        await bridge.fs.write(record.path, record.previousContent, opts());
      }
      feedback.dismissUndo();
      await onFilesChanged();
      feedback.toast('已撤销上次文件修改');
    } catch (caught) {
      feedback.toast(`撤销失败：${errorMessage(caught)}`);
    }
  }

  async function ensureWrapper(rootPath: string, currentGradleVersion = ''): Promise<void> {
    if (!rootPath) return;
    const gradlewPath = joinPath(rootPath, 'gradlew');
    const jarPath = joinPath(rootPath, 'gradle/wrapper/gradle-wrapper.jar');
    const propsPath = joinPath(rootPath, 'gradle/wrapper/gradle-wrapper.properties');
    try {
      const propsExist = (await bridge.fs.stat(propsPath, opts())).exists;
      const jarExist = (await bridge.fs.stat(jarPath, opts())).exists;
      markInternalWrite();
      await bridge.fs.mkdir(dirname(propsPath), opts());
      if (!propsExist) {
        const version = currentGradleVersion || '8.10.2';
        await bridge.fs.write(propsPath, [
          'distributionBase=GRADLE_USER_HOME', 'distributionPath=wrapper/dists',
          `distributionUrl=https\\://mirrors.cloud.tencent.com/gradle/gradle-${version}-bin.zip`,
          'networkTimeout=10000', 'validateDistributionUrl=true', 'zipStoreBase=GRADLE_USER_HOME', 'zipStorePath=wrapper/dists', ''
        ].join('\n'), opts());
      }
      if (!jarExist) await bridge.fs.writeBinary(jarPath, GRADLE_WRAPPER_JAR_BASE64, opts());
      await bridge.fs.write(gradlewPath, gradlewScript, opts());
      await bridge.bash(`chmod +x ${shellQuote(gradlewPath)}`, { timeout: 15 });
      await onFilesChanged();
      feedback.toast('Gradle Wrapper 已补齐');
    } catch (caught) {
      feedback.toast(`补齐 Wrapper 失败：${errorMessage(caught)}`);
    }
  }

  return { fileEditor, dirty, openFile, saveFile, undoLastWrite, ensureWrapper };
}

export type FileActionsState = ReturnType<typeof useFileActions>;
