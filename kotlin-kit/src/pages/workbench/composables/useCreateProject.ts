import { reactive } from 'vue';
import { GRADLE_WRAPPER_JAR_BASE64, blankProjectFiles, isValidPackageName } from '../domain/templates';
import { isValidProjectName, shellQuote } from '../domain/planner';
import { joinPath } from '../domain/paths';
import { isWorkspaceRootEmpty } from '../services/projectScanner';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import type { Feedback } from './useFeedback';
import type { TemplateKind } from '../domain/types';

export interface CreateProjectDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  getSdkDir: () => string;
  markInternalWrite: () => void;
  onCreated: (rootPath: string) => Promise<void>;
  feedback: Feedback;
}

export function useCreateProject(deps: CreateProjectDeps) {
  const form = reactive({
    template: 'android' as TemplateKind,
    name: 'android-app',
    packageName: 'com.example.app',
    compileSdk: '36',
    minSdk: 24,
    createAtRoot: false,
    rootEmpty: false,
    busy: false,
    error: ''
  });

  function setTemplate(template: TemplateKind): void {
    const wasDefaultName = form.name === 'android-app' || form.name === 'kotlin-app';
    form.template = template;
    if (wasDefaultName) form.name = template === 'android' ? 'android-app' : 'kotlin-app';
    if (template === 'android') {
      if (!form.packageName) form.packageName = 'com.example.app';
    } else if (form.packageName === 'com.example.app') {
      form.packageName = '';
    }
    form.error = '';
  }

  async function open(template: TemplateKind = 'android'): Promise<void> {
    setTemplate(template);
    const ctx = deps.getContext();
    let names = new Set<string>();
    try {
      const entries = await deps.bridge.fs.list(ctx?.workspace || '', ctx ? { contextKey: ctx.contextKey } : undefined);
      form.rootEmpty = isWorkspaceRootEmpty(entries.entries);
      names = new Set(entries.entries.map((item) => item.name));
    } catch {
      form.rootEmpty = false;
    }
    form.createAtRoot = form.rootEmpty;
    const base = template === 'android' ? 'android-app' : 'kotlin-app';
    let candidate = base;
    let index = 2;
    while (names.has(candidate)) candidate = `${base}-${index++}`;
    form.name = candidate;
    deps.feedback.ui.projectSheet = false;
    deps.feedback.ui.createSheet = true;
  }

  async function submit(availablePlatforms: string[] = []): Promise<boolean> {
    const name = form.name.trim();
    const ctx = deps.getContext();
    if (!ctx) return false;
    if (!isValidProjectName(name)) {
      form.error = '名称需以字母开头，仅含字母、数字、- 和 _，最长 64 字符';
      return false;
    }
    const packageName = form.packageName.trim();
    if (form.template === 'android' && !isValidPackageName(packageName)) {
      form.error = 'Android 需要有效包名（如 com.example.app），每段不能是 Kotlin 关键字';
      return false;
    }
    if (packageName && !isValidPackageName(packageName)) {
      form.error = '包名格式无效，示例：com.example.app';
      return false;
    }
    const compileSdkNumber = Number(form.compileSdk);
    const minSdk = Number(form.minSdk);
    if (!Number.isInteger(minSdk) || minSdk < 1 || (Number.isInteger(compileSdkNumber) && minSdk > compileSdkNumber)) {
      form.error = 'minSdk 需为正整数且不大于 compileSdk';
      return false;
    }

    const compileSdk = /^\d+$/.test(String(form.compileSdk))
      ? String(form.compileSdk)
      : availablePlatforms[0] || '36';
    form.busy = true;
    form.error = '';
    const opts = { contextKey: ctx.contextKey };
    const useRoot = form.createAtRoot && form.rootEmpty;
    const targetDir = useRoot ? ctx.workspace : joinPath(ctx.workspace, name);
    let cleanupDir = '';

    try {
      if (useRoot) {
        const entries = await deps.bridge.fs.list(ctx.workspace, opts);
        if (!isWorkspaceRootEmpty(entries.entries)) {
          form.rootEmpty = false;
          form.createAtRoot = false;
          form.error = '工作区根目录出现了其他文件，已改为子目录创建，请重试';
          return false;
        }
      } else if ((await deps.bridge.fs.stat(targetDir, opts)).exists) {
        form.error = `目录已存在：${name}`;
        return false;
      }

      const files = blankProjectFiles(name, {
        template: form.template,
        packageName: packageName || undefined,
        compileSdk,
        minSdk,
        sdkDir: deps.getSdkDir() || undefined
      });
      const dirs = new Set<string>();
      for (const relative of Object.keys(files)) {
        const slash = relative.lastIndexOf('/');
        if (slash > 0) dirs.add(relative.slice(0, slash));
      }

      if (!useRoot) {
        await deps.bridge.fs.mkdir(targetDir, opts);
        cleanupDir = targetDir;
      }
      for (const dir of Array.from(dirs).sort((a, b) => a.length - b.length)) {
        await deps.bridge.fs.mkdir(joinPath(targetDir, dir), opts);
      }
      for (const [relative, content] of Object.entries(files)) {
        await deps.bridge.fs.write(joinPath(targetDir, relative), content, opts);
      }
      await deps.bridge.fs.writeBinary(joinPath(targetDir, 'gradle/wrapper/gradle-wrapper.jar'), GRADLE_WRAPPER_JAR_BASE64, opts);
      deps.markInternalWrite();
      await deps.bridge.bash(`chmod +x ${shellQuote(joinPath(targetDir, 'gradlew'))}`, { timeout: 15 });

      deps.feedback.ui.createSheet = false;
      await deps.onCreated(targetDir);
      deps.feedback.toast(`已创建 ${name}（含 Wrapper），可以开始构建`);
      return true;
    } catch (caught) {
      if (cleanupDir) await deps.bridge.fs.delete(cleanupDir, opts).catch(() => undefined);
      form.error = `创建失败：${errorMessage(caught)}`;
      return false;
    } finally {
      form.busy = false;
    }
  }

  return { form, setTemplate, open, submit };
}

export type CreateProjectState = ReturnType<typeof useCreateProject>;
