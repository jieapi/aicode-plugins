import type { PluginHandler } from '@jieapi/plugin-sdk';
import { listModels, listProviders } from '../model';

export const targets: PluginHandler = async (args) => {
  const providerId = typeof args.providerId === 'string' ? args.providerId.trim() : '';

  if (providerId) {
    const all = await listModels(providerId);
    // 模型句柄只接受聊天模型，嵌入等其它类型在创建时会直接失败。
    const models = all.filter((model) => !model.modelType || model.modelType === 'chat');
    return {
      providerId,
      models: models.map((model) => ({
        id: model.id,
        supportsReasoning: model.supportsReasoning === true,
        reasoningLevels: model.reasoningLevels ?? []
      })),
      skipped: all.length - models.length
    };
  }

  const providers = (await listProviders()).filter(
    (provider) => provider.enabled !== false && provider.hasKey !== false
  );
  return {
    providers: providers.map((provider) => ({
      id: provider.id,
      name: provider.name ?? provider.id,
      isDefault: provider.isDefault === true,
      selectedModel: provider.selectedModel ?? provider.defaultModel ?? null,
      modelCount: provider.modelCount ?? null
    })),
    hint: providers.length
      ? '带 providerId 再调用一次可列出该供应商的聊天模型。'
      : '没有已启用且有 Key 的供应商。'
  };
};