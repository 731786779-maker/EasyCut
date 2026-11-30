import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCodexModels,configuredModels} from '../model-catalog.mjs';
test('model directory exposes visual models and supported effort only',()=>{
  const result=normalizeCodexModels([
    {model:'visual',displayName:'Visual',inputModalities:['text','image'],isDefault:true,
      supportedReasoningEfforts:[{reasoningEffort:'high'},{reasoningEffort:'invented'}],defaultReasoningEffort:'high'},
    {model:'text-only',inputModalities:['text']},{model:'hidden',hidden:true},{model:'visual'},
    {model:'--untrusted-flag'}]);
  assert.deepEqual(result,[{id:'visual',label:'Visual',description:'',isDefault:true,efforts:['high'],defaultEffort:'high'}]);
  assert.deepEqual(configuredModels(' alpha, alpha, --bad, beta/v2 ').map(item=>item.id),['alpha','beta/v2']);
});
