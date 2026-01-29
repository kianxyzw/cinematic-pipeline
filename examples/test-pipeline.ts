/**
 * Full Pipeline Test
 * Script generation → Video generation
 */

import 'dotenv/config';
import * as fs from 'fs';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { createVideoProvider, VIDEO_PRESETS } from '../src/models/video';
import { ScripterAgent } from '../src/agents/scripter';
import { DirectorAgent, stitchVideo } from '../src/agents/director';
import { extractPrompts } from '../src/schemas/script';

async function main() {
  console.log('🎬 Full Pipeline Test\n');
  console.log('='.repeat(50));
  
  // Phase 1: Generate Script
  console.log('\n📜 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: `
      A street musician plays violin alone at dusk in an empty subway station.
      A young girl stops to listen, mesmerized.
      The musician notices and plays with renewed passion.
    `,
    targetDuration: 12,  // Short for testing
    genre: ['drama'],
    tone: 'bittersweet and hopeful',
    style: 'cinematic, warm tungsten lighting, film grain',
    maxScenes: 1,
    maxShotsPerScene: 3,
  });
  
  console.log('✅ Script generated!');
  console.log(`   Title: ${script.metadata.title}`);
  console.log(`   Shots: ${script.scenes.reduce((sum, s) => sum + s.shots.length, 0)}`);
  
  const prompts = extractPrompts(script);
  console.log('\n   Visual Prompts:');
  for (const p of prompts) {
    console.log(`   [${p.duration}s] ${p.prompt.slice(0, 60)}...`);
  }
  
  // Save script
  await fs.promises.mkdir('./output', { recursive: true });
  const scriptPath = `./output/pipeline_script_${Date.now()}.json`;
  await fs.promises.writeFile(scriptPath, JSON.stringify(script, null, 2));
  console.log(`\n   📄 Script saved: ${scriptPath}`);
  
  // Phase 2: Generate Videos
  console.log('\n' + '='.repeat(50));
  console.log('\n🎥 Phase 2: Generating Videos...\n');
  
  const videoProvider = createVideoProvider(VIDEO_PRESETS['ltx-replicate']);
  const director = new DirectorAgent(videoProvider, {
    outputDir: './output',
    enableContinuity: false,  // Disable for first test
  });
  
  const result = await director.generateFromScript(script, (progress) => {
    console.log(`   [${progress.completedShots}/${progress.totalShots}] Scene ${progress.currentScene}, Shot ${progress.currentShot}`);
  });
  
  // Report results
  console.log('\n' + '='.repeat(50));
  console.log('\n📊 Results\n');
  
  if (result.success) {
    console.log('✅ Pipeline complete!');
    console.log(`   Shots generated: ${result.shots.length}`);
    console.log(`   Total duration: ${result.totalDurationSeconds}s`);
    console.log(`   Output: ${result.outputDir}`);
    
    // Stitch videos
    if (result.shots.length > 1) {
      console.log('\n🎬 Stitching final video...');
      const finalPath = await stitchVideo(result, {
        outputPath: `${result.outputDir}/final.mp4`,
      });
      console.log(`   ✅ Final video: ${finalPath}`);
    }
  } else {
    console.log('❌ Pipeline failed');
  }
  
  if (result.errors.length > 0) {
    console.log('\n⚠️ Errors:');
    for (const err of result.errors) {
      console.log(`   - ${err}`);
    }
  }
}

main().catch(console.error);
