/**
 * Titanic Story - Full Cinematic Pipeline
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { ScripterAgent } from '../src/agents/scripter';
import { extractPrompts } from '../src/schemas/script';
import Replicate from 'replicate';

async function main() {
  console.log('🚢 Titanic Story - Full Pipeline\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/titanic_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // ========== PHASE 1: Generate Script ==========
  console.log('\n📜 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: `
      The Titanic's final moments.
      A young couple stands at the stern as the ship tilts.
      The man helps the woman onto a lifeboat.
      He watches her drift away into the dark Atlantic night.
      The ship's lights flicker and die.
    `,
    targetDuration: 15,
    genre: ['drama', 'historical', 'romance'],
    tone: 'tragic and poignant',
    style: 'cinematic, 1912 period, dark ocean, dramatic lighting, film grain',
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 4,
  });
  
  console.log('✅ Script:', script.metadata.title);
  console.log('   Logline:', script.metadata.logline);
  
  const prompts = extractPrompts(script);
  console.log('   Shots:', prompts.length);
  
  console.log('\n   Shot breakdown:');
  for (const p of prompts) {
    console.log(`   [${p.duration}s] ${p.prompt.slice(0, 70)}...`);
  }
  
  // Save script
  await fs.promises.writeFile(
    path.join(outputDir, 'script.json'),
    JSON.stringify(script, null, 2)
  );
  
  // Create narration
  const narration = `Some goodbyes last forever. In the cold Atlantic night, love became legend. April 15th, 1912.`;
  console.log('\n   Narration:', narration);
  
  // ========== PHASE 2: Generate Videos (9:16) ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n🎥 Phase 2: Generating 9:16 Videos...\n');
  
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  const videos: string[] = [];
  
  for (let i = 0; i < prompts.length; i++) {
    const p = prompts[i];
    console.log(`   [${i + 1}/${prompts.length}] Generating shot ${i + 1}...`);
    
    try {
      const output = await replicate.run('lightricks/ltx-2-fast', {
        input: {
          prompt: `${p.prompt}, 1912 period, Titanic ship, cinematic, film grain, dramatic lighting, vertical composition`,
          negative_prompt: 'modern elements, blurry, low quality, cartoon, anime',
          width: 768,
          height: 1344,
          num_frames: 97,
          guidance_scale: 3.5,
          num_inference_steps: 30,
        },
      });
      
      const url = Array.isArray(output) ? output[0] : String(output);
      const videoPath = path.join(outputDir, `shot_${i + 1}.mp4`);
      
      const response = await fetch(url);
      const buffer = await response.arrayBuffer();
      await fs.promises.writeFile(videoPath, Buffer.from(buffer));
      
      videos.push(videoPath);
      console.log(`   ✅ Shot ${i + 1} saved`);
    } catch (error) {
      console.error(`   ❌ Shot ${i + 1} failed:`, error);
    }
  }
  
  // ========== PHASE 3: Generate TTS ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n🎤 Phase 3: Generating Voiceover...\n');
  
  const ttsOutput = await replicate.run('qwen/qwen3-tts', {
    input: {
      text: narration,
      speed: 0.85,
    },
  });
  
  const ttsUrl = String(ttsOutput);
  const ttsPath = path.join(outputDir, 'voiceover.wav');
  const ttsResponse = await fetch(ttsUrl);
  await fs.promises.writeFile(ttsPath, Buffer.from(await ttsResponse.arrayBuffer()));
  console.log('   ✅ Voiceover saved');
  
  // ========== PHASE 4: Generate Subtitles ==========
  const words = narration.split(/\s+/);
  const audioDuration = (words.length / 150) * 60 / 0.85;
  const wordDuration = audioDuration / words.length;
  
  const subtitles = words.map((word, i) => ({
    word: word,
    start: i * wordDuration,
    end: (i + 1) * wordDuration - 0.05,
  }));
  
  await fs.promises.writeFile(
    path.join(outputDir, 'subtitles.json'),
    JSON.stringify(subtitles, null, 2)
  );
  
  // ========== PHASE 5: Copy to revid for render ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n📦 Phase 5: Preparing for Remotion...\n');
  
  const revidOutput = 'C:/Users/K/clawd/revid/output';
  
  // Copy files
  for (let i = 0; i < videos.length; i++) {
    await fs.promises.copyFile(videos[i], path.join(revidOutput, `shot_${i + 1}.mp4`));
  }
  await fs.promises.copyFile(ttsPath, path.join(revidOutput, 'voiceover.wav'));
  
  // Create render job
  const fps = 30;
  const totalFrames = Math.ceil(audioDuration * fps);
  const framesPerClip = Math.ceil(totalFrames / videos.length);
  
  const renderJob = {
    clips: videos.map((_, i) => ({
      type: 'video',
      src: `shot_${i + 1}.mp4`,
      durationInFrames: framesPerClip,
    })),
    audioSrc: 'voiceover.wav',
    subtitles,
    style: 'bounce',
    outputPath: 'output/titanic_final.mp4',
    fps,
  };
  
  await fs.promises.writeFile(
    path.join(revidOutput, 'render-titanic.json'),
    JSON.stringify(renderJob, null, 2)
  );
  
  console.log('   ✅ Assets ready for render');
  console.log('   Run: cd revid && npx tsx scripts/render.ts --input="output/render-titanic.json"');
  
  console.log('\n' + '='.repeat(50));
  console.log('\n🎉 Pipeline Complete!\n');
  console.log('   Title:', script.metadata.title);
  console.log('   Shots:', videos.length);
  console.log('   Output:', outputDir);
}

main().catch(console.error);
