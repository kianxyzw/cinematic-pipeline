/**
 * Full Render Pipeline
 * Script → 9:16 Videos → TTS → Remotion → Final MP4
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { ScripterAgent } from '../src/agents/scripter';
import { extractPrompts } from '../src/schemas/script';
import Replicate from 'replicate';

const REVID_PATH = 'C:/Users/K/clawd/revid';

async function main() {
  console.log('🎬 Full Render Pipeline (9:16 + TTS + Subtitles)\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/render_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // ========== PHASE 1: Generate Script ==========
  console.log('\n📜 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: `
      A tired office worker stays late, alone in the building.
      She looks out the window at the city lights.
      A shooting star crosses the sky. She closes her eyes and makes a wish.
    `,
    targetDuration: 12,
    genre: ['drama'],
    tone: 'hopeful and contemplative',
    style: 'cinematic, moody blue lighting, shallow depth of field',
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 3,
  });
  
  console.log('✅ Script:', script.metadata.title);
  console.log('   Logline:', script.metadata.logline);
  
  // Create narration text
  const narration = `Sometimes the universe reminds us to dream. Even in our darkest hours, hope finds a way. Make a wish.`;
  console.log('   Narration:', narration);
  
  // ========== PHASE 2: Generate Videos (9:16) ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n🎥 Phase 2: Generating 9:16 Videos...\n');
  
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  const prompts = extractPrompts(script);
  const videos: string[] = [];
  
  for (let i = 0; i < prompts.length; i++) {
    const p = prompts[i];
    console.log(`   [${i + 1}/${prompts.length}] Generating shot ${i + 1}...`);
    
    try {
      const output = await replicate.run('lightricks/ltx-2-fast', {
        input: {
          prompt: `${p.prompt}, vertical video, portrait orientation, cinematic`,
          negative_prompt: 'blurry, low quality, distorted, watermark, horizontal',
          width: 768,
          height: 1344,  // 9:16 aspect ratio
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
  
  // Use Qwen3-TTS via Replicate
  const ttsOutput = await replicate.run(
    'qwen/qwen3-tts',
    {
      input: {
        text: narration,
        speed: 0.9,  // Slightly slower for dramatic effect
      },
    }
  );
  
  const ttsUrl = String(ttsOutput);
  const ttsPath = path.join(outputDir, 'voiceover.wav');
  const ttsResponse = await fetch(ttsUrl);
  await fs.promises.writeFile(ttsPath, Buffer.from(await ttsResponse.arrayBuffer()));
  console.log('   ✅ Voiceover saved:', ttsPath);
  
  // Estimate audio duration (150 words per minute, adjusted for speed 0.9)
  const wordCount = narration.split(/\s+/).length;
  const audioDuration = (wordCount / 150) * 60 / 0.9;
  console.log('   Estimated duration:', audioDuration.toFixed(2), 'seconds');
  
  // ========== PHASE 4: Generate Word Timestamps ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n📝 Phase 4: Generating Subtitles...\n');
  
  // Simple word timing based on duration
  const words = narration.split(/\s+/);
  const wordDuration = audioDuration / words.length;
  const subtitles = words.map((word, i) => ({
    word: word.replace(/[.,!?]/g, ''),
    start: i * wordDuration,
    end: (i + 1) * wordDuration - 0.05,
  }));
  
  console.log('   Words:', subtitles.length);
  
  // Save subtitles
  const subtitlesPath = path.join(outputDir, 'subtitles.json');
  await fs.promises.writeFile(subtitlesPath, JSON.stringify(subtitles, null, 2));
  
  // ========== PHASE 5: Create Remotion Input ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n🎬 Phase 5: Preparing Remotion Render...\n');
  
  const fps = 30;
  const totalFrames = Math.ceil(audioDuration * fps);
  const framesPerClip = Math.ceil(totalFrames / videos.length);
  
  const remotionInput = {
    clips: videos.map((v, i) => ({
      type: 'video',
      src: path.resolve(v).replace(/\\/g, '/'),
      durationInFrames: framesPerClip,
    })),
    audioSrc: path.resolve(ttsPath).replace(/\\/g, '/'),
    subtitles,
    style: 'bounce',
  };
  
  const inputPath = path.join(outputDir, 'remotion-input.json');
  await fs.promises.writeFile(inputPath, JSON.stringify(remotionInput, null, 2));
  console.log('   ✅ Remotion input saved');
  
  // ========== PHASE 6: Render with FFmpeg ==========
  console.log('\n' + '='.repeat(50));
  console.log('\n🎥 Phase 6: Rendering Final Video...\n');
  
  // Check if ffmpeg is available
  let hasFFmpeg = false;
  try {
    execSync('ffmpeg -version', { stdio: 'pipe' });
    hasFFmpeg = true;
  } catch {
    console.log('   ⚠️ FFmpeg not found in PATH');
  }
  
  const finalOutput = path.join(outputDir, 'final.mp4');
  
  if (hasFFmpeg) {
    // Concat videos
    const concatFile = path.join(outputDir, 'concat.txt');
    const concatContent = videos.map(v => `file '${path.resolve(v).replace(/\\/g, '/')}'`).join('\n');
    await fs.promises.writeFile(concatFile, concatContent);
    
    const concatOutput = path.join(outputDir, 'video_concat.mp4');
    execSync(`ffmpeg -y -f concat -safe 0 -i "${concatFile}" -c:v libx264 -crf 23 "${concatOutput}"`, { stdio: 'inherit' });
    
    // Add audio
    execSync(`ffmpeg -y -i "${concatOutput}" -i "${ttsPath}" -c:v copy -c:a aac -shortest "${finalOutput}"`, { stdio: 'inherit' });
    
    console.log('   ✅ Final video rendered:', finalOutput);
  } else {
    console.log('   📁 Assets ready for manual assembly or Remotion:');
    console.log('      Videos:', videos.join(', '));
    console.log('      Audio:', ttsPath);
    console.log('      Subtitles:', subtitlesPath);
    console.log('\n   To render with FFmpeg, run:');
    console.log(`      ffmpeg -i "concat:${videos.join('|')}" -i "${ttsPath}" -c:v libx264 -c:a aac "${finalOutput}"`);
  }
  
  console.log('\n' + '='.repeat(50));
  console.log('\n🎉 Pipeline Complete!\n');
  console.log('   Title:', script.metadata.title);
  console.log('   Format: 9:16 (Portrait)');
  console.log('   Duration:', audioDuration.toFixed(2), 'seconds');
  console.log('   Output:', outputDir);
}

main().catch(console.error);
