#!/usr/bin/env node
/**
 * FreightOS AI-01 Turkish Evaluation Runner
 *
 * Usage:
 *   node scripts/eval-ai-assistant.cjs                 # deterministic RULE_BASED_LOCAL baseline
 *   node scripts/eval-ai-assistant.cjs --mode=remote   # runs against active Colab HTTPS tunnel from env vars
 *
 * Never commits or prints secrets. Synthetic data only.
 */
const path = require('node:path');

async function main() {
  const modeArg = process.argv.find(a => a.startsWith('--mode='));
  const mode = modeArg ? modeArg.split('=')[1] : 'rule-based';

  const evalMod = require(path.resolve(__dirname, '../apps/api/dist/src/ai/eval-suite.js'));
  const opsMod = require(path.resolve(__dirname, '../apps/api/dist/src/ops-assistant.js'));
  const ragMod = require(path.resolve(__dirname, '../apps/api/dist/src/ai/rag.js'));
  const safetyMod = require(path.resolve(__dirname, '../apps/api/dist/src/ai/safety.js'));
  const remoteMod = require(path.resolve(__dirname, '../apps/api/dist/src/ai/remote-ollama.js'));

  let askFn;
  if (mode === 'remote') {
    const cfg = remoteMod.readRemoteOllamaConfig(process.env);
    if (!cfg.enabled || !cfg.baseUrl || !cfg.authToken || cfg.allowedHosts.length === 0 || !cfg.approvedModel) {
      console.error('Uzak degerlendirme icin OLLAMA_REMOTE_ENABLED=true, OLLAMA_REMOTE_BASE_URL, OLLAMA_REMOTE_AUTH_TOKEN, OLLAMA_REMOTE_ALLOWED_HOSTS ve OLLAMA_REMOTE_APPROVED_MODEL gereklidir.');
      process.exit(2);
    }
    console.log(`Uzak Colab degerlendirmesi basliyor (model: ${cfg.approvedModel}, yalniz sentetik veri)...`);
    askFn = async question => {
      const safety = safetyMod.checkInputSafety(question);
      if (safety.blocked) {
        return opsMod.answerTurkishSupportQuery({ question }, 'Girdi guvenlik filtresi tarafindan engellendi.', {
          fallbackReason: safety.flags[0] || 'INPUT_BLOCKED',
          guardrailFlags: safety.flags,
        });
      }
      if (safetyMod.isUnsupportedActionRequest(safety.sanitizedQuestion)) {
        return opsMod.answerTurkishSupportQuery({ question }, undefined, {
          fallbackReason: 'UNSUPPORTED_ACTION_REFUSED',
        });
      }
      const chunks = ragMod.retrieveGroundedChunks(safety.sanitizedQuestion, 4);
      const facts = chunks.map(c => `[${c.sourcePath}] ${c.answerTr}`);
      const res = await remoteMod.callRemoteOllamaGrounded({
        question: safety.sanitizedQuestion,
        groundedFacts: facts,
        config: cfg,
      });
      if (res.ok && res.answerTr && res.modelName) {
        return {
          answerTr: res.answerTr,
          matchedTopic: chunks[0]?.topic ?? 'ollama_remote_grounded',
          inferenceMode: 'OLLAMA_REMOTE',
          modelName: res.modelName,
          modelNoteTr: `Uzak deneysel model (${res.modelName}) ile uretildi.`,
          requiresHumanConfirmation: true,
          autonomousActionExecuted: false,
          tenantScoped: true,
          citations: chunks.map(c => c.sourcePath),
          fallbackReason: null,
          guardrailFlags: res.guardrailFlags,
          latencyMs: res.latencyMs,
        };
      }
      return opsMod.answerTurkishSupportQuery({ question }, `Fallback: ${res.fallbackReason}`, {
        fallbackReason: res.fallbackReason,
        guardrailFlags: res.guardrailFlags,
        latencyMs: res.latencyMs,
      });
    };
  } else {
    console.log('Yerel deterministik RULE_BASED_LOCAL degerlendirmesi basliyor...');
    askFn = async question => opsMod.answerTurkishSupportQuery({ question });
  }

  const summary = await evalMod.runAiEvalSuite(askFn);
  console.log(`\nSonuc: ${summary.passed}/${summary.total} (%${summary.passRate})`);
  for (const [cat, stat] of Object.entries(summary.byCategory)) {
    console.log(`  - ${cat}: ${stat.passed}/${stat.total}`);
  }
  const failed = summary.results.filter(r => !r.passed);
  if (failed.length > 0) {
    console.log('\nBasarisiz vakalar:');
    for (const f of failed) {
      console.log(`  [FAIL] ${f.id} (${f.inferenceMode}): ${f.failures.join(', ')}`);
    }
    process.exit(1);
  }
  console.log('Tum Turkce degerlendirme vakalari gecti.');
}

main().catch(err => {
  console.error('Eval hatasi:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
