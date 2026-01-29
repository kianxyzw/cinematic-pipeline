/**
 * Full Pipeline Test - New Story
 */

import 'dotenv/config';
import * as fs from 'fs';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { ScripterAgent } from '../src/agents/scripter';
import { extractPrompts } from '../src/schemas/script';
import Replicate from 'replicate';

async function main() {
  console.log('🎬 Full Pipeline Test - New Story\n');
  console.log('='.repeat(50));
  
  // Generate script
  console.log('\n📜 Phase 1: Generating Script...\n');
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: `
      A tired office worker stays late, alone in the building.
      She looks out the window at the city lights.
      A shooting star crosses the sky. She smiles and makes a wish.
    `,
    targetDuration: 16,
    genre: ['drama', 'slice-of-life'],
    tone: 'hopeful and contemplative',
    style: 'cinematic, moody blue lighting, shallow depth of field, film grain',
    maxScenes: 1,
    maxShotsPerScene: 4,
  });
  
  console.log('✅ Script generated!');
  console.log('   Title:', script.metadata.title);
  console.log('   Logline:', script.metadata.logline);
  
  const prompts = extractPrompts(script);
  console.log('   Shots:', prompts.length);
  
  console.log('\n   Visual Prompts:');
  for (const p of prompts) {
    console.log(`   [${p.duration}s] ${p.prompt.slice(0, 60)}...`);
  }
  
  // Save script
  const timestamp = Date.now();
  await fs.promises.mkdir('./output', { recursive: true });
  const scriptPath = `./output/script_${timestamp}.json`;
  await fs.promises.writeFile(scriptPath, JSON.stringify(script, null, 2));
  console.log(`\n   📄 Script saved: ${scriptPath}`);
  
  // Generate videos
  console.log('\n' + '='.repeat(50));
  console.log('\n🎥 Phase 2: Generating Videos...\n');
  
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  const videos: string[] = [];
  
  for (let i = 0; i < prompts.length; i++) {
    const p = prompts[i];
    const shotNum = i + 1;
    console.log(`   [${shotNum}/${prompts.length}] Generating shot ${shotNum}...`);
    
    try {
      const output = await replicate.run('lightricks/ltx-2-fast', {
        input: {
          prompt: `${p.prompt}, cinematic, film grain, high quality`,
          negative_prompt: 'blurry, low quality, distorted, watermark, text',
          width: 768,
          height: 512,
          num_frames: 97,
          guidance_scale: 3.5,
          num_inference_steps: 30,
        },
      });
      
      const url = Array.isArray(output) ? output[0] : String(output);
      const videoPath = `./output/shot_${shotNum}_${timestamp}.mp4`;
      
      const response = await fetch(url);
      const buffer = await response.arrayBuffer();
      await fs.promises.writeFile(videoPath, Buffer.from(buffer));
      
      videos.push(videoPath);
      const sizeMB = (buffer.byteLength / 1024 / 1024).toFixed(2);
      console.log(`   ✅ Shot ${shotNum} saved (${sizeMB} MB)`);
    } catch (error) {
      console.error(`   ❌ Shot ${shotNum} failed:`, error);
    }
  }
  
  // Summary
  console.log('\n' + '='.repeat(50));
  console.log('\n🎉 Pipeline Complete!\n');
  console.log('   Title:', script.metadata.title);
  console.log('   Total shots:', videos.length);
  console.log('   Output files:');
  for (const v of videos) {
    console.log(`     - ${v}`);
  }
}

main().catch(console.error);
