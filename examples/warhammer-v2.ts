/**
 * Warhammer 40K Battle Scene - v2
 * 
 * Uses the new director agent with:
 * - FLUX for scene reference images (shot 1)
 * - Qwen Image Edit for subsequent shots (maintains character consistency)
 * - LTX for video generation from images
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { fal } from '@fal-ai/client';
import { createLLMProvider, LLM_PRESETS } from '../src/models/llm';
import { createVideoProvider, VIDEO_PRESETS } from '../src/models/video';
import { ScripterAgent } from '../src/agents/scripter';
import { DirectorAgent } from '../src/agents/director';

fal.config({ credentials: process.env.FAL_KEY });

const STORY = `
A Space Marine Ultramarine faces a horde of Chaos demons on a burning battlefield.
He raises his bolter and fires into the swarm, explosions ripping through demon flesh.
A massive Bloodthirster demon emerges from the flames.
The Space Marine charges with his chainsword, clashing against the demon's axe.
In the final moment, the Marine plunges his blade into the demon's heart as lightning cracks the sky.
`;

const STYLE = 'Warhammer 40K art style, grimdark, gothic sci-fi, highly detailed armor, dramatic lighting, battle scene, dark atmosphere, Games Workshop style, epic scale, blood and fire';

async function downloadFile(url: string, outputPath: string): Promise<void> {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile(outputPath, Buffer.from(buffer));
}

async function generateTTS(text: string): Promise<{ url: string; durationMs: number }> {
  console.log('🎤 Generating TTS with MiniMax...');
  
  const result = await fal.subscribe('fal-ai/minimax/speech-2.6-turbo', {
    input: {
      prompt: text,
      voice_setting: {
        voice_id: 'Wise_Woman',  // Wise_Man doesn't exist
        speed: 0.9,
        vol: 1,
        pitch: -2,
      },
      output_format: 'url',
    },
  });
  
  const data = result.data as { audio: { url: string }; duration_ms: number };
  console.log('   Duration:', (data.duration_ms / 1000).toFixed(1) + 's');
  return { url: data.audio.url, durationMs: data.duration_ms };
}

async function transcribeAudio(audioPath: string): Promise<Array<{ word: string; start: number; end: number }>> {
  console.log('📝 Transcribing...');
  
  const audioBuffer = fs.readFileSync(audioPath);
  const blob = new Blob([audioBuffer], { type: 'audio/mpeg' });
  const audioUrl = await fal.storage.upload(blob);
  
  const result = await fal.subscribe('fal-ai/whisper', {
    input: { audio_url: audioUrl, task: 'transcribe', language: 'en', chunk_level: 'word' },
  });
  
  const data = result.data as unknown as { chunks: Array<{ text: string; timestamp: [number, number] }> };
  return data.chunks.map(chunk => ({
    word: chunk.text.trim(),
    start: chunk.timestamp[0],
    end: chunk.timestamp[1],
  }));
}

async function main() {
  console.log('⚔️ Warhammer 40K Battle Pipeline v2\n');
  console.log('='.repeat(50));
  console.log('Using: Z-Image (reference) → Qwen Edit (consistency) → LTX (video)');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/warhammer_v2_${timestamp}`;
  
  // Phase 1: Generate Script
  console.log('\n📝 PHASE 1: Generating Script\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: STORY,
    targetDuration: 25,
    genre: ['action', 'sci-fi', 'dark fantasy'],
    tone: 'epic grimdark and brutal',
    style: STYLE,
    aspectRatio: '16:9',
    maxScenes: 1,
    maxShotsPerScene: 5,
    characters: [
      { 
        name: 'Space Marine', 
        description: 'Ultramarine Space Marine in blue power armor with gold trim, skull emblems, red eye lenses on helmet, massive bolter rifle and chainsword, battle-worn and scarred armor' 
      },
      { 
        name: 'Bloodthirster', 
        description: 'Massive Khorne demon with red skin, giant brass armor, huge black wings, wielding a massive hellforged axe, flaming eyes, horned head, terrifying presence' 
      },
    ],
  });
  
  console.log('✅ Script generated!');
  console.log('   Title:', script.metadata.title);
  console.log('   Scenes:', script.scenes.length);
  console.log('   Total shots:', script.scenes.reduce((acc, s) => acc + s.shots.length, 0));
  
  // Phase 2: Generate Images + Videos with Director
  console.log('\n🎬 PHASE 2: Director Agent - Images & Videos\n');
  
  // Use 16:9 landscape (standard cinematic)
  const videoProvider = createVideoProvider({
    ...VIDEO_PRESETS['ltx-fal'],
    defaultWidth: 1024,
    defaultHeight: 576,
  });
  
  const director = new DirectorAgent(videoProvider, {
    outputDir: './output',
    enableContinuity: true,
    defaultWidth: 1024,
    defaultHeight: 576,
  });
  
  const result = await director.generateFromScript(script, (progress) => {
    const symbol = progress.phase === 'images' ? '🎨' : '🎥';
    console.log(`${symbol} [${progress.phase}] Scene ${progress.currentScene} Shot ${progress.currentShot} (${progress.completedShots}/${progress.totalShots})`);
  });
  
  if (!result.success) {
    console.error('❌ Generation failed:', result.errors);
    return;
  }
  
  console.log('\n✅ Director complete!');
  console.log('   Output:', result.outputDir);
  console.log('   Shots generated:', result.shots.length);
  
  // Phase 3: Generate Narration
  console.log('\n🎤 PHASE 3: Generating Narration\n');
  
  const narrationText = "In the grim darkness of the far future, there is only war. Brother Titus of the Ultramarines stands alone against the tide of Chaos. His bolter roars, each shot a prayer to the Emperor. But from the warp-torn sky descends a Bloodthirster, daemon prince of Khorne. With chainsword screaming, the Marine charges into legend. For the Emperor. For mankind. FOR ULTRAMAR!";
  
  const tts = await generateTTS(narrationText);
  const audioPath = path.join(result.outputDir, 'narration.mp3');
  await downloadFile(tts.url, audioPath);
  console.log('✅ Audio saved:', audioPath);
  
  // Phase 4: Transcribe
  console.log('\n📝 PHASE 4: Transcription\n');
  
  const subtitles = await transcribeAudio(audioPath);
  await fs.promises.writeFile(
    path.join(result.outputDir, 'subtitles.json'), 
    JSON.stringify(subtitles, null, 2)
  );
  console.log('✅ Subtitles:', subtitles.length, 'words');
  
  // Phase 5: Render Config for revid
  console.log('\n📦 PHASE 5: Creating Render Config\n');
  
  const fps = 30;
  const renderConfig = {
    sourceDir: path.resolve(result.outputDir),
    clips: result.shots.map((shot, i) => ({
      type: shot.videoPath ? 'video' : 'image',
      src: shot.videoPath 
        ? path.basename(shot.videoPath)
        : path.basename(shot.imagePath),
      durationInFrames: Math.round(shot.durationSeconds * fps),
    })),
    audioFile: 'narration.mp3',
    subtitles,
    style: 'glow',
    fps,
  };
  
  await fs.promises.writeFile(
    path.join(result.outputDir, 'render-config.json'),
    JSON.stringify(renderConfig, null, 2)
  );
  
  console.log('\n' + '='.repeat(50));
  console.log('\n⚔️ Pipeline Complete!');
  console.log('   Output:', result.outputDir);
  console.log('   Next: cd to revid and run with render-config.json');
  
  // Show image URLs for preview
  console.log('\n📸 Generated Images (for consistency check):');
  result.shots.forEach(shot => {
    console.log(`   Scene ${shot.sceneNumber} Shot ${shot.shotNumber}: ${shot.isSceneReference ? '(REF)' : '(EDIT)'}`);
  });
}

main().catch(console.error);
