import type { PluginHandler } from '@jieapi/plugin-sdk';
import { loadReference, score } from '../sdk';
import type { Output } from 'lmfpd-sdk';

const DECISION_TEXT: Record<string, string> = {
  scored: '已评分',
  partial: '部分样本排名',
  unscorable: '样本不足，无法评分',
  not_model: '不像语言模型回答'
};

export const analyze: PluginHandler = async (args) => {
  const raw = Array.isArray(args.outputs) ? args.outputs : [];
  if (raw.length < 1 || raw.length > 3) throw new Error('outputs 需要 1 到 3 条');

  const outputs: Output[] = raw.map((item, index) => {
    const text = typeof item?.text === 'string' ? item.text : '';
    const expected = Number(item?.expected_count);
    if (!Number.isSafeInteger(expected) || expected <= 0) {
      throw new Error(`第 ${index + 1} 条的 expected_count 必须是正整数`);
    }
    return { text, expected_count: expected };
  });

  const strict = args.strict === true;
  const detector = await loadReference(args.refresh === true);
  const analysis = score(detector, outputs, strict);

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
    candidates: analysis.results.slice(0, 10).map((candidate) => ({
      model: candidate.model,
      display_name: candidate.display_name,
      family: candidate.family,
      score: Math.round(candidate.score * 10000) / 10000,
      probability:
        typeof candidate.probability === 'number'
          ? Number(candidate.probability.toPrecision(3))
          : null
    })),
    usedOutputs: analysis.used_outputs,
    diagnostics: analysis.diagnostics,
    evidence: analysis.evidence,
    note: '结果是参考库内的闭集统计排序，可能出错，不能证明或否定 API 或模型的真伪。'
  };
};