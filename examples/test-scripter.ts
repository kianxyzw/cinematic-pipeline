/**
 * Test Script Generation Only
 * Quick way to test the ScripterAgent without video generation
 */

import 'dotenv/config';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { ScripterAgent } from '../src/agents/scripter';
import { validateScript, calculateDuration, extractPrompts } from '../src/schemas/script';

async function main() {
  console.log('🎬 Testing ScripterAgent...\n');
  
  // Create LLM provider (use OpenRouter Haiku for cheap testing)
  // Falls back to direct Anthropic if no OPENROUTER_API_KEY
  const preset = process.env.OPENROUTER_API_KEY 
    ? LLM_PRESETS['openrouter-haiku']
    : LLM_PRESETS['claude-haiku'];
  console.log('Using LLM preset:', process.env.OPENROUTER_API_KEY ? 'openrouter-haiku' : 'claude-haiku');
  const llm = createLLMProvider(preset);
  
  // Create scripter
  const scripter = new ScripterAgent(llm);
  
  // Test input
  const input = {
    dialogue: `
      MAYA: (looking at the old photograph) I never knew him, you know.
      JAMES: He talked about you all the time.
      MAYA: (surprised) He did?
      JAMES: Every letter. "Maya would love this." "Maya would hate that."
      MAYA: (voice breaking) Why didn't he ever write to me?
      JAMES: (pause) He did. Every week. Your mother... she thought it was better.
    `,
    targetDuration: 45,
    genre: ['drama'],
    tone: 'intimate and melancholic',
    style: 'soft natural lighting, shallow depth of field, muted colors',
    aspectRatio: '21:9' as const,
    characters: [
      { name: 'Maya', description: 'Woman in her 30s, dark hair, expressive eyes, wearing a simple sweater' },
      { name: 'James', description: 'Man in his 60s, grey hair, kind weathered face, wearing a worn cardigan' },
    ],
  };
  
  console.log('Input:', JSON.stringify(input, null, 2));
  console.log('\n---\n');
  
  try {
    // Generate script
    console.log('Generating script...\n');
    const script = await scripter.generateScript(input);
    
    // Output results
    console.log('✅ Script generated!\n');
    console.log('Title:', script.metadata.title);
    console.log('Logline:', script.metadata.logline);
    console.log('Duration:', calculateDuration(script), 'seconds');
    console.log('Scenes:', script.scenes.length);
    console.log('Total shots:', script.scenes.reduce((sum, s) => sum + s.shots.length, 0));
    
    // Validate
    const validation = validateScript(script);
    console.log('\nValidation:', validation.valid ? '✅ Valid' : `❌ Invalid: ${validation.errors.join(', ')}`);
    
    // Show prompts
    console.log('\n--- Visual Prompts ---\n');
    const prompts = extractPrompts(script);
    for (const p of prompts) {
      console.log(`Scene ${p.sceneNumber}, Shot ${p.shotNumber} (${p.duration}s):`);
      console.log(`  ${p.prompt.slice(0, 150)}...`);
      console.log();
    }
    
    // Save full script
    const fs = await import('fs');
    const outputPath = `./output/test_script_${Date.now()}.json`;
    await fs.promises.mkdir('./output', { recursive: true });
    await fs.promises.writeFile(outputPath, JSON.stringify(script, null, 2));
    console.log(`\n📄 Full script saved to: ${outputPath}`);
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

main();
