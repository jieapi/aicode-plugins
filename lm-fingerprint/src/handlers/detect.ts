import type { PluginHandler } from '@jieapi/plugin-sdk';
import { loadReference, makeChallenges, score } from '../sdk';
import { sampleModel } from '../model';
import type { Output } from 'lmfpd-sdk';

const DECISION_TEXT: Record<string, string> = {
  scored: '已评分',
  partial: '部分样本排名',
  unscorable: '样本不足，无法评分',
  not_model: '不像语言模型回答'
};

function topCandidates(analysis: ReturnType<typeof score>, limit = 10) {
  return analysis.results.slice(0, limit).map((candidate) => ({
    model: candidate.model,
    display_name: candidate.display_name,
    family: candidate.family,
    score: Math.round(candidate.score * 10000) / 10000,
    probability:
      typeof candidate.probability === 'number'
        ? Number(candidate.probability.toPrecision(3))
        : null
  }));
}

export const detect: PluginHandler = async (args) => {
  const providerId = String(args.providerId ?? '').trim();
  const model = String(args.model ?? '').trim();
  if (!providerId || !model) throw new Error('providerId 和 model 必填');

  const count = Math.min(3, Math.max(1, Number(args.count ?? 3)));
  const strict = args.strict === true;
  if (strict && count !== 3) throw new Error('strict 模式要求 count=3');

  const logs: string[] = [`参考库: ${args.refresh === true ? '强制刷新' : '使用缓存'}`];
  const detector = await loadReference(args.refresh === true);
  const challenges = makeChallenges(count);

  logs.push(`采样 ${providerId} / ${model}，${count} 条`);
  const settled = await Promise.all(
    challenges.map(async (challenge) => {
      try {
        const sample = await sampleModel({
          providerId,
          model,
          prompt: challenge.prompt,
          effort: typeof args.effort === 'string' && args.effort ? args.effort : undefined,
          maxOutputTokens: args.maxOutputTokens ? Number(args.maxOutputTokens) : undefined
        });
        return { challenge, text: sample.text, error: null as string | null };
      } catch (error) {
        return { challenge, text: '', error: error instanceof Error ? error.message : String(error) };
      }
    })
  );

  const outputs: Output[] = settled.map((item) => ({
    text: item.text,
    expected_count: item.challenge.expected_count
  }));
  const analysis = score(detector, outputs, strict);
  const samples = settled.map((item) => ({
    expected_count: item.challenge.expected_count,
    error: item.error
  }));

  return {
    ok: true,
    builtAt: detector.builtAt,
    decision: analysis.decision,
    decisionText: DECISION_TEXT[analysis.decision] ?? analysis.decision,
    prediction: analysis.prediction || null,
    predictionName: analysis.prediction_name || null,
    family: analysis.family_prediction_name || null,
    probability:
      typeof analysis.probability === 'number'
        ? Number(analysis.probability.toPrecision(3))
        : null,
    candidates: topCandidates(analysis),
    usedOutputs: analysis.used_outputs,
    evidence: analysis.evidence,
    samples,
    note: '结果是参考库内的闭集统计排序，可能出错，不能证明或否定 API 或模型的真伪。',
    logs: [...logs, `有效样本 ${analysis.used_outputs}/${count}`]
  };
};