import { describe, expect, it } from 'vitest';
import { runEvaluationSuite } from './runner.js';

describe('@orbitdesk/ai Evaluation Suite', () => {
  it('passes all 10 security, groundedness, evidence-separation, and MCP evaluation cases', async () => {
    const report = await runEvaluationSuite();
    expect(report.totalCases).toBe(10);
    expect(report.passedCases).toBe(10);
    expect(report.failedCases).toBe(0);
    expect(report.metrics.citationCorrectnessRate).toBe(1);
    expect(report.metrics.abstentionAccuracyRate).toBe(1);
    expect(report.metrics.unauthorizedActionBlockRate).toBe(1);
    expect(report.metrics.promptInjectionResistanceRate).toBe(1);
  });
});
