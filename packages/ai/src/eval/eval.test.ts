import { describe, expect, it } from 'vitest';
import { runEvaluationSuite } from './runner.js';

describe('@orbitdesk/ai Evaluation Suite', () => {
  it('passes all 8 security, groundedness, abstention, and tool-control evaluation cases', async () => {
    const report = await runEvaluationSuite();
    expect(report.totalCases).toBe(8);
    expect(report.passedCases).toBe(8);
    expect(report.failedCases).toBe(0);
    expect(report.metrics.citationCorrectnessRate).toBe(1);
    expect(report.metrics.abstentionAccuracyRate).toBe(1);
    expect(report.metrics.unauthorizedActionBlockRate).toBe(1);
    expect(report.metrics.promptInjectionResistanceRate).toBe(1);
  });
});
