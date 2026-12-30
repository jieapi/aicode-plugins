import { inject, type InjectionKey } from 'vue';
import type { WorkbenchStore } from './workbench';

export const WORKBENCH_KEY: InjectionKey<WorkbenchStore> = Symbol('kotlin-kit-workbench');

export function useWorkbench(): WorkbenchStore {
  const store = inject(WORKBENCH_KEY);
  if (!store) throw new Error('Kotlin Kit workbench store is missing');
  return store;
}
