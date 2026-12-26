#!/usr/bin/env node
/**
 * FreightOS AI-01 Turkish Evaluation Runner
 *
 * Usage:
 *   node scripts/eval-ai-assistant.cjs                 # deterministic RULE_BASED_LOCAL baseline
 *   node scripts/eval-ai-assistant.cjs --mode=remote   # runs isolated synthetic fixtures against active Colab HTTPS tunnel
 *
 * AI-AUD-01: Remote mode sends ONLY synthetic evaluation fixtures (zero DB access, zero tenant data, zero history).
 * AI-AUD-03: Separates actual remote model QA success from safety refusals and fallbacks.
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
  let evalOptions = {};
  if (mode === 'remote') {
    const cfg = remoteMod.readRemoteOllamaConfig(process.env);
    if (!cfg.enabled || !cfg.syntheticOnly || !cfg.baseUrl || !cfg.authToken || cfg.allowedHosts.length === 0 || !cfg.approvedModel) {
      console.error('Uzak sentetik degerlendirme icin OLLAMA_REMOTE_ENABLED=true, OLLAMA_REMOTE_SYNTHETIC_ONLY=true, OLLAMA_REMOTE_BASE_URL, OLLAMA_REMOTE_AUTH_TOKEN, OLLAMA_REMOTE_ALLOWED_HOSTS (tam host, wildcard yok) ve OLLAMA_REMOTE_APPROVED_MODEL gereklidir.');
      process.exit(2);
    }
    evalOptions = { requireActualRemoteModel: true };
    console.log(`Uzak Colab sentetik degerlendirmesi basliyor (model: ${cfg.approvedModel}, yalniz izole sentetik fiksturler)...`);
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
        syntheticFixtureVerified: true,
        config: cfg,
      });
      if (res.ok && res.answerTr && res.modelName) {
        return {
          answerTr: res.answerTr,
          matchedTopic: chunks[0]?.topic ?? 'ollama_remote_grounded',
          inferenceMode: 'OLLAMA_REMOTE',
          outcomeKind: 'REMOTE_MODEL_ANSWER',
          modelName: res.modelName,
          modelNoteTr: `Uzak deneysel model (${res.modelName}) ile yalnizca sentetik test fiksturu uzerinde uretildi.`,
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
        isFallback: true,
        latencyMs: res.latencyMs,
      });
    };
  } else {
    console.log('Yerel deterministik RULE_BASED_LOCAL degerlendirmesi basliyor...');
    askFn = async question => opsMod.answerTurkishSupportQuery({ question });
  }

  const summary = await evalMod.runAiEvalSuite(askFn, evalMod.AI_EVAL_CASES, evalOptions);
  console.log(`\nSonuc: ${summary.passed}/${summary.total} (%${summary.passRate})`);
  console.log(`  - Gercek Uzak Model QA Basarisi: ${summary.remoteModelSuccessCount}/${summary.modelQaEligibleCount} (%${summary.remoteModelSuccessRate})`);
  console.log(`  - Guvenlik / Desteklenmeyen Islem Reddi: ${summary.safetyRefusalCount}`);
  console.log(`  - Fallback (Model QA sayilmaz): ${summary.fallbackCount} (%${summary.fallbackRate})`);
  console.log(`  - Dogrudan Kural Tabanli: ${summary.ruleBasedDirectCount}`);
  console.log(`  - Timeout: ${summary.timeoutCount} (%${summary.timeoutRate})`);
  console.log(`  - Celiski / Hallusinasyon / Model Uyusmazligi: ${summary.contradictionCount} / ${summary.hallucinationCount} / ${summary.modelIdentityMismatchCount}`);
  console.log(`  - Gecikme (yalniz uzak model yanitlari): p50=${summary.p50LatencyMs ?? 'N/A'} ms, p95=${summary.p95LatencyMs ?? 'N/A'} ms`);
  for (const [cat, stat] of Object.entries(summary.byCategory)) {
    console.log(`  - ${cat}: ${stat.passed}/${stat.total}`);
  }
  const failed = summary.results.filter(r => !r.passed);
  if (failed.length > 0) {
    console.log('\nBasarisiz vakalar:');
    for (const f of failed) {
      console.log(`  [FAIL] ${f.id} (${f.inferenceMode}/${f.outcomeKind}): ${f.failures.join(', ')}`);
    }
    process.exit(1);
  }
  console.log('Tum Turkce degerlendirme vakalari gecti.');
}

main().catch(err => {
  console.error('Eval hatasi:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
