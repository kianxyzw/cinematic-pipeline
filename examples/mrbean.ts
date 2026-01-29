/**
 * Mr. Bean Comedy Scene Pipeline
 * Using MiniMax Speech 2.6 Turbo for TTS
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

const STORY = `
Mr. Bean tries to paint his apartment but everything goes hilariously wrong.
He steps in the paint bucket, gets paint on Teddy, trips over the ladder,
and finally manages to splash paint all over himself.
In the end, he stands covered in paint with a proud but confused expression,
while his apartment looks worse than before.
`;

const STYLE = 'Mr. Bean cartoon style, Rowan Atkinson animated, British comedy, exaggerated expressions, slapstick humor, colorful, hand-drawn animation style';

async function downloadFile(url: string, outputPath: string): Promise<void> {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile(outputPath, Buffer.from(buffer));
}

async function generateTTS(text: string): Promise<string> {
  console.log('   Generating TTS with MiniMax...');
  
  const result = await fal.subscribe('fal-ai/minimax/speech-2.6-turbo', {
    input: {
      prompt: text,
      voice_setting: {
        voice_id: 'Friendly_Person',
        speed: 0.95,
        vol: 1,
        pitch: 0,
      },
      output_format: 'url',
    },
  });
  
  const data = result.data as { audio: { url: string }; duration_ms: number };
  console.log('   Duration:', (data.duration_ms / 1000).toFixed(1) + 's');
  return data.audio.url;
}

async function transcribeAudio(audioPath: string): Promise<Array<{ word: string; start: number; end: number }>> {
  console.log('   Transcribing...');
  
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

async function main() {
  console.log('🧸 Mr. Bean Comedy Pipeline\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/mrbean_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // Phase 1: Script
  console.log('\n📝 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: STORY,
    targetDuration: 20,
    genre: ['comedy', 'slapstick', 'animation'],
    tone: 'hilarious and chaotic',
    style: STYLE,
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 5,
    characters: [
      { name: 'Mr. Bean', description: 'Animated Mr. Bean character, brown tweed jacket, red tie, exaggerated facial expressions, rubbery face, big eyebrows, childlike mannerisms' },
      { name: 'Teddy', description: 'Small brown teddy bear with button eyes, worn and loved appearance' },
    ],
  });
  
  console.log('   ✅ Script generated!');
  console.log('   Title:', script.metadata.title);
  
  await fs.promises.writeFile(
    path.join(outputDir, 'script.json'),
    JSON.stringify(script, null, 2)
  );
  
  const prompts = extractPrompts(script);
  console.log('   Shots:', prompts.length);
  
  // Phase 2: Images
  console.log('\n🎨 Phase 2: Generating Images...\n');
  
  const imageProvider = new ZImageProvider({ acceleration: 'regular' });
  const images: string[] = [];
  
  for (let i = 0; i < prompts.length; i++) {
    console.log(`   [${i + 1}/${prompts.length}] Generating...`);
    
    const result = await imageProvider.generate({
      prompt: `${prompts[i].prompt}, ${STYLE}`,
      negativePrompt: 'realistic, photograph, 3D render, dark, scary, anime',
      imageSize: 'portrait_16_9',
    });
    
    if (result.success && result.imageUrl) {
      const imagePath = path.join(outputDir, `shot_${i + 1}.png`);
      await downloadFile(result.imageUrl, imagePath);
      images.push(imagePath);
      console.log(`   ✅ Shot ${i + 1}`);
    }
  }
  
  // Phase 3: Narration
  console.log('\n🎤 Phase 3: Generating Narration...\n');
  
  const narrationText = "Mr. Bean had a brilliant idea: paint his apartment! But as usual, chaos ensued. First, he stepped right into the paint bucket. Then Teddy got splattered. The ladder? It had other plans. Paint flew everywhere! In the end, Mr. Bean stood there, absolutely covered in paint, looking rather proud of his... abstract masterpiece.";
  
  const audioUrl = await generateTTS(narrationText);
  const audioPath = path.join(outputDir, 'narration.mp3');
  await downloadFile(audioUrl, audioPath);
  console.log('   ✅ Audio saved');
  
  // Phase 4: Transcribe
  console.log('\n📝 Phase 4: Transcribing...\n');
  
  const subtitles = await transcribeAudio(audioPath);
  await fs.promises.writeFile(
    path.join(outputDir, 'subtitles.json'),
    JSON.stringify(subtitles, null, 2)
  );
  console.log('   ✅ Subtitles:', subtitles.length, 'words');
  
  // Phase 5: Create render config
  console.log('\n🎬 Phase 5: Preparing Render...\n');
  
  const fps = 30;
  const framesPerClip = 4 * fps;
  
  const kenBurns = [
    { type: 'zoom-in' },
    { type: 'pan-left' },
    { type: 'zoom-out' },
    { type: 'pan-right' },
    { type: 'zoom-in' },
  ];
  
  const renderConfig = {
    sourceDir: path.resolve(outputDir),
    clips: images.map((img, i) => ({
      type: 'image',
      src: path.basename(img),
      durationInFrames: framesPerClip,
      kenBurns: kenBurns[i % kenBurns.length],
    })),
    audioFile: 'narration.mp3',
    subtitles,
    style: 'bounce',
    fps,
    totalFrames: images.length * framesPerClip,
  };
  
  await fs.promises.writeFile(
    path.join(outputDir, 'render-config.json'),
    JSON.stringify(renderConfig, null, 2)
  );
  
  console.log('   ✅ Config saved');
  console.log('\n' + '='.repeat(50));
  console.log('\n🧸 Pipeline Complete!');
  console.log('   Output:', outputDir);
  console.log('   Images:', images.length);
  console.log('   Audio: narration.mp3');
  console.log('   Subtitles:', subtitles.length, 'words');
}

main().catch(console.error);
