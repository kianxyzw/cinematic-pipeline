/**
 * Full Pipeline: Naruto Action Scene
 * ScripterAgent → Z-Image → TTS → Whisper → Remotion Ken Burns
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { fal } from '@fal-ai/client';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { ScripterAgent } from '../src/agents/scripter';
import { ZImageProvider } from '../src/models/image';
import { extractPrompts } from '../src/schemas/script';

fal.config({ credentials: process.env.FAL_KEY });

// ============================================================================
// CONFIG
// ============================================================================

const STORY = `
Naruto faces off against Sasuke in an epic final battle.
Lightning crackles around Sasuke's Chidori while Naruto charges his Rasengan.
They leap toward each other through the rain, their attacks colliding in a massive explosion of energy.
The aftermath shows them both standing, exhausted but determined.
`;

const STYLE = 'anime style, dynamic action, dramatic lighting, rain effects, energy auras, cinematic composition, high contrast, vibrant colors';

// ============================================================================
// HELPERS
// ============================================================================

async function downloadFile(url: string, outputPath: string): Promise<void> {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile(outputPath, Buffer.from(buffer));
}

async function generateTTS(text: string): Promise<{ url: string; duration: number }> {
  console.log('   Generating TTS...');
  
  // Use ElevenLabs via fal or direct API
  // For now, use a simple TTS endpoint
  const result = await fal.subscribe('fal-ai/playht-tts', {
    input: {
      text,
      voice: 'en-US-ChristopherNeural', // Epic narrator voice
      speed: 0.9,
    },
  });
  
  const data = result.data as { audio_url: string };
  return { url: data.audio_url, duration: 0 }; // Duration calculated later
}

async function transcribeAudio(audioPath: string): Promise<Array<{ word: string; start: number; end: number }>> {
  console.log('   Transcribing with Whisper...');
  
  const audioBuffer = fs.readFileSync(audioPath);
  const blob = new Blob([audioBuffer], { type: 'audio/mpeg' });
  const audioUrl = await fal.storage.upload(blob);
  
  const result = await fal.subscribe('fal-ai/whisper', {
    input: {
      audio_url: audioUrl,
      task: 'transcribe',
      language: 'en',
      chunk_level: 'word',
    },
  });
  
  const data = result.data as { chunks: Array<{ text: string; timestamp: [number, number] }> };
  
  return data.chunks.map(chunk => ({
    word: chunk.text.trim(),
    start: chunk.timestamp[0],
    end: chunk.timestamp[1],
  }));
}

// ============================================================================
// MAIN PIPELINE
// ============================================================================

async function main() {
  console.log('⚡ Naruto Action Scene Pipeline\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/naruto_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // ========================================
  // Phase 1: Generate Script with ScripterAgent
  // ========================================
  console.log('\n📝 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: STORY,
    targetDuration: 20,
    genre: ['action', 'anime'],
    tone: 'epic and intense',
    style: STYLE,
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 5,
    characters: [
      { name: 'Naruto', description: 'Blonde spiky hair, orange and black outfit, blue eyes, whisker marks on cheeks, determined expression' },
      { name: 'Sasuke', description: 'Black spiky hair, dark outfit, Sharingan red eyes, intense cold expression' },
    ],
  });
  
  console.log('   ✅ Script generated!');
  console.log('   Title:', script.metadata.title);
  console.log('   Logline:', script.metadata.logline);
  
  // Save script
  const scriptPath = path.join(outputDir, 'script.json');
  await fs.promises.writeFile(scriptPath, JSON.stringify(script, null, 2));
  console.log('   Saved:', scriptPath);
  
  // Extract visual prompts
  const prompts = extractPrompts(script);
  console.log('\n   Shots:', prompts.length);
  prompts.forEach((p, i) => {
    console.log(`   [${i + 1}] ${p.prompt.slice(0, 70)}...`);
  });
  
  // ========================================
  // Phase 2: Generate Images with Z-Image
  // ========================================
  console.log('\n🎨 Phase 2: Generating Images...\n');
  
  const imageProvider = new ZImageProvider({ acceleration: 'regular' });
  const generatedImages: string[] = [];
  
  for (let i = 0; i < prompts.length; i++) {
    const p = prompts[i];
    console.log(`   [${i + 1}/${prompts.length}] Generating...`);
    
    const result = await imageProvider.generate({
      prompt: `${p.prompt}, ${STYLE}`,
      negativePrompt: 'blurry, low quality, 3D render, realistic, photograph',
      imageSize: 'portrait_16_9',
    });
    
    if (result.success && result.imageUrl) {
      const imagePath = path.join(outputDir, `shot_${i + 1}.png`);
      await downloadFile(result.imageUrl, imagePath);
      generatedImages.push(imagePath);
      console.log(`   ✅ Shot ${i + 1} saved`);
    } else {
      console.log(`   ❌ Shot ${i + 1} failed: ${result.error}`);
    }
  }
  
  // ========================================
  // Phase 3: Generate Narration
  // ========================================
  console.log('\n🎤 Phase 3: Generating Narration...\n');
  
  // Create narration from the script
  const narrationText = script.scenes.map(scene => 
    scene.shots.map(shot => shot.action).join('. ')
  ).join('. ');
  
  console.log('   Narration:', narrationText.slice(0, 100) + '...');
  
  let audioPath: string;
  let subtitles: Array<{ word: string; start: number; end: number }> = [];
  
  try {
    const tts = await generateTTS(narrationText);
    audioPath = path.join(outputDir, 'narration.mp3');
    await downloadFile(tts.url, audioPath);
    console.log('   ✅ Audio saved');
    
    // Transcribe for subtitles
    subtitles = await transcribeAudio(audioPath);
    console.log('   ✅ Subtitles:', subtitles.length, 'words');
    
    // Save subtitles
    await fs.promises.writeFile(
      path.join(outputDir, 'subtitles.json'),
      JSON.stringify(subtitles, null, 2)
    );
  } catch (e) {
    console.log('   ⚠️ TTS failed, continuing without audio:', e);
    audioPath = '';
  }
  
  // ========================================
  // Phase 4: Create Remotion Input
  // ========================================
  console.log('\n🎬 Phase 4: Preparing Render...\n');
  
  const fps = 30;
  const shotDuration = 4; // 4 seconds per shot
  const framesPerShot = shotDuration * fps;
  
  const kenBurnsEffects = [
    { type: 'zoom-in' as const },
    { type: 'pan-right' as const },
    { type: 'zoom-out' as const },
    { type: 'pan-left' as const },
    { type: 'zoom-in' as const },
  ];
  
  const remotionInput = {
    fps,
    durationInFrames: generatedImages.length * framesPerShot,
    clips: generatedImages.map((imgPath, i) => ({
      type: 'image' as const,
      src: `file:///${imgPath.replace(/\\/g, '/')}`,
      durationInFrames: framesPerShot,
      kenBurns: kenBurnsEffects[i % kenBurnsEffects.length],
    })),
    audioSrc: audioPath ? `file:///${audioPath.replace(/\\/g, '/')}` : undefined,
    subtitles,
    style: 'glow',
  };
  
  const inputPath = path.join(outputDir, 'remotion-input.json');
  await fs.promises.writeFile(inputPath, JSON.stringify(remotionInput, null, 2));
  console.log('   ✅ Remotion input saved');
  
  // ========================================
  // Summary
  // ========================================
  console.log('\n' + '='.repeat(50));
  console.log('\n⚡ Pipeline Complete!\n');
  console.log('   Output:', outputDir);
  console.log('   Images:', generatedImages.length);
  console.log('   Script:', scriptPath);
  console.log('\n   To render:');
  console.log('   cd ../revid && npx tsx scripts/render-kenburns.ts');
}

main().catch(console.error);
