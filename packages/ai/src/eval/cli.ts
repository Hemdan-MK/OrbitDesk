import { runEvaluationSuite } from './runner.js';

async function main(): Promise<void> {
  const report = await runEvaluationSuite();
  console.log(JSON.stringify(report, null, 2));
  if (report.failedCases > 0) {
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Evaluation suite failed');
  process.exit(1);
});
