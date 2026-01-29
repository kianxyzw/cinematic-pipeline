/**
 * Naruto Action Scene 2 - Sage Mode Awakening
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
Naruto enters Sage Mode for the first time against Pain.
Orange pigmentation appears around his eyes as nature energy flows through him.
He opens his eyes revealing the toad sage pupils.
In one explosive movement, he shatters Pain's attack with a single Rasengan.
The village watches in awe as their hero stands tall against the destroyer.
`;

const STYLE = 'anime style, Naruto Shippuden, dramatic lighting, orange and black color scheme, energy auras, epic composition, high detail, dynamic poses';

async function downloadFile(url: string, outputPath: string): Promise<void> {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile(outputPath, Buffer.from(buffer));
}

async function main() {
  console.log('🐸 Naruto Sage Mode Pipeline\n');
  console.log('='.repeat(50));
  
  const timestamp = Date.now();
  const outputDir = `./output/naruto_sage_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  // Phase 1: Script
  console.log('\n📝 Phase 1: Generating Script...\n');
  
  const llm = createLLMProvider(LLM_PRESETS['claude-haiku']);
  const scripter = new ScripterAgent(llm);
  
  const script = await scripter.generateScript({
    storyDescription: STORY,
    targetDuration: 20,
    genre: ['action', 'anime', 'supernatural'],
    tone: 'epic and triumphant',
    style: STYLE,
    aspectRatio: '9:16',
    maxScenes: 1,
    maxShotsPerScene: 5,
    characters: [
      { name: 'Naruto', description: 'Blonde spiky hair, orange and black sage cloak, toad-like orange eye pigmentation, yellow toad sage eyes, powerful stance' },
      { name: 'Pain', description: 'Orange spiky hair, Rinnegan purple ripple eyes, black Akatsuki cloak with red clouds, multiple piercings, intimidating presence' },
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
      negativePrompt: 'blurry, low quality, 3D render, realistic, photograph, western style',
      imageSize: 'portrait_16_9',
    });
    
    if (result.success && result.imageUrl) {
      const imagePath = path.join(outputDir, `shot_${i + 1}.png`);
      await downloadFile(result.imageUrl, imagePath);
      images.push(imagePath);
      console.log(`   ✅ Shot ${i + 1}`);
    }
  }
  
  console.log('\n✅ Pipeline Phase 1-2 Complete!');
  console.log('   Output:', outputDir);
  console.log('   Images:', images.length);
  console.log('\n   Run TTS and render separately.');
}

main().catch(console.error);
