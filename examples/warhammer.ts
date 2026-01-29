/**
 * Warhammer 40K Battle Scene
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

async function generateTTS(text: string): Promise<string> {
  console.log('   Generating TTS with MiniMax...');
  
  const result = await fal.subscribe('fal-ai/minimax/speech-2.6-turbo', {
    input: {
      prompt: text,
      voice_setting: {
        voice_id: 'Wise_Man',
        speed: 0.9,
        vol: 1,
        pitch: -2,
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
    input: { audio_url: audioUrl, task: 'transcribe', language: 'en', chunk_level: 'word' },
  });
  
  const data = result.data as { chunks: Array<{ text: string; timestamp: [number, number] }> };
  return data.chunks.map(chunk => ({
    word: chunk.text.trim(),
    start: chunk.timestamp[0],
    end: chunk.timestamp[1],
  }));
}

async function main() {
  console.log('⚔️ Warhammer 40K Battle Pipeline\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/warhammer_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // Phase 1: Script
  console.log('\n📝 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: STORY,
    targetDuration: 25,
    genre: ['action', 'sci-fi', 'dark fantasy'],
    tone: 'epic grimdark and brutal',
    style: STYLE,
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 5,
    characters: [
      { name: 'Space Marine', description: 'Ultramarine Space Marine in blue power armor with gold trim, skull emblems, red eye lenses on helmet, massive bolter rifle and chainsword, battle-worn and scarred armor' },
      { name: 'Bloodthirster', description: 'Massive Khorne demon with red skin, giant brass armor, huge black wings, wielding a massive hellforged axe, flaming eyes, horned head, terrifying presence' },
    ],
  });
  
  console.log('   ✅ Script generated!');
  console.log('   Title:', script.metadata.title);
  
  await fs.promises.writeFile(path.join(outputDir, 'script.json'), JSON.stringify(script, null, 2));
  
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
      negativePrompt: 'cartoon, anime, bright colors, cheerful, low quality, blurry',
      imageSize: 'portrait_16_9',
      guidanceScale: 5,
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
  
  const narrationText = "In the grim darkness of the far future, there is only war. Brother Titus of the Ultramarines stands alone against the tide of Chaos. His bolter roars, each shot a prayer to the Emperor. But from the warp-torn sky descends a Bloodthirster, daemon prince of Khorne. With chainsword screaming, the Marine charges into legend. For the Emperor. For mankind. FOR ULTRAMAR!";
  
  const audioUrl = await generateTTS(narrationText);
  const audioPath = path.join(outputDir, 'narration.mp3');
  await downloadFile(audioUrl, audioPath);
  console.log('   ✅ Audio saved');
  
  // Phase 4: Transcribe
  console.log('\n📝 Phase 4: Transcribing...\n');
  
  const subtitles = await transcribeAudio(audioPath);
  await fs.promises.writeFile(path.join(outputDir, 'subtitles.json'), JSON.stringify(subtitles, null, 2));
  console.log('   ✅ Subtitles:', subtitles.length, 'words');
  
  // Phase 5: Render config
  const fps = 30;
  const kenBurns = [
    { type: 'zoom-in' },
    { type: 'pan-right' },
    { type: 'zoom-out' },
    { type: 'pan-left' },
    { type: 'zoom-in' },
  ];
  
  const renderConfig = {
    sourceDir: path.resolve(outputDir),
    clips: images.map((img, i) => ({
      type: 'image',
      src: path.basename(img),
      durationInFrames: 5 * fps,
      kenBurns: kenBurns[i % kenBurns.length],
    })),
    audioFile: 'narration.mp3',
    subtitles,
    style: 'glow',
    fps,
  };
  
  await fs.promises.writeFile(path.join(outputDir, 'render-config.json'), JSON.stringify(renderConfig, null, 2));
  
  console.log('\n' + '='.repeat(50));
  console.log('\n⚔️ Pipeline Complete!');
  console.log('   Output:', outputDir);
}

main().catch(console.error);
