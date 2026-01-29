/**
 * Naruto Battle Pipeline
 * Epic ninja action using Z-Image → Qwen Edit → LTX-2 19B
 */

import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import { fal } from '@fal-ai/client';
import * as fs from 'fs';
import * as path from 'path';
import https from 'https';
import http from 'http';

// Configure clients
const anthropic = new Anthropic();
fal.config({ credentials: process.env.FAL_KEY });

const VISUAL_STYLE = `anime style, Naruto Shippuden aesthetic, dynamic action poses, dramatic lighting, vibrant colors, detailed character designs, ninja combat, chakra effects, Japanese animation quality, cinematic composition, 9:16 vertical portrait format`;

const STORY_PROMPT = `You are a cinematic director creating a SHORT 30-second Naruto battle sequence.

Create a script with EXACTLY 5 shots showing an epic ninja battle. Focus on:
- Naruto using Rasengan or Shadow Clone Jutsu
- Dynamic ninja combat with an enemy (could be Sasuke, Pain, or Madara)
- Chakra effects and jutsu visuals
- Emotional intensity

Return ONLY valid JSON (no markdown):
{
  "title": "Episode title",
  "narration": "Epic narrator voiceover for the whole sequence (4-5 sentences, dramatic tone)",
  "scenes": [{
    "sceneNumber": 1,
    "shots": [
      {
        "shotNumber": 1,
        "visualPrompt": "Detailed visual description for image generation, ${VISUAL_STYLE}",
        "durationSeconds": 5,
        "cameraMove": "camera movement description"
      }
    ]
  }]
}

Keep it to 1 scene with 5 shots. Each visual prompt must be detailed and specific.`;

async function downloadFile(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const protocol = url.startsWith('https') ? https : http;
    protocol.get(url, (response) => {
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
}

async function generateScript(): Promise<any> {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 2000,
    messages: [{ role: 'user', content: STORY_PROMPT }],
  });
  
  let text = response.content[0].type === 'text' ? response.content[0].text : '';
  // Strip markdown code blocks if present
  text = text.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(text);
}

async function generateReferenceImage(prompt: string): Promise<string> {
  const result = await fal.subscribe('fal-ai/z-image/turbo', {
    input: {
      prompt,
      image_size: 'portrait_16_9',
      num_inference_steps: 8,
      num_images: 1,
    },
  });
  
  const data = result.data as { images: Array<{ url: string }> };
  return data.images[0].url;
}

async function editImage(sourceUrl: string, prompt: string): Promise<string> {
  const result = await fal.subscribe('fal-ai/qwen-image-edit-2511/lora', {
    input: {
      prompt,
      negative_prompt: 'blurry, low quality, distorted, watermark, text',
      image_urls: [sourceUrl],
      guidance_scale: 4.5,
      num_inference_steps: 28,
      num_images: 1,
    },
  });
  
  const data = result.data as { images: Array<{ url: string }> };
  return data.images[0].url;
}

async function generateVideo(imageUrl: string, prompt: string): Promise<string> {
  const result = await fal.subscribe('fal-ai/ltx-2-19b/distilled/image-to-video', {
    input: {
      image_url: imageUrl,
      prompt,
      num_frames: 121,
      fps: 25,
      video_size: 'portrait_16_9',
      generate_audio: false,
      use_multiscale: true,
      acceleration: 'regular',
      video_quality: 'high',
      enable_safety_checker: false,
    },
    logs: true,
    onQueueUpdate: (update) => {
      if (update.status === 'IN_PROGRESS' && update.logs) {
        const lastLog = update.logs[update.logs.length - 1];
        if (lastLog) console.log(`   ${lastLog.message}`);
      }
    },
  });
  
  const data = result.data as { video?: { url: string } };
  return data.video?.url || '';
}

async function generateTTS(text: string): Promise<{ url: string; duration: number }> {
  const result = await fal.subscribe('fal-ai/minimax/speech-2.6-turbo', {
    input: {
      prompt: text,
      voice_setting: {
        voice_id: 'Wise_Woman',
        speed: 0.9,
        vol: 1,
        pitch: -2,
      },
      output_format: 'url',
    },
  });
  
  const data = result.data as any;
  return { url: data.audio.url, duration: data.duration_ms / 1000 };
}

async function transcribe(audioUrl: string): Promise<Array<{ word: string; start: number; end: number }>> {
  const result = await fal.subscribe('fal-ai/whisper', {
    input: {
      audio_url: audioUrl,
      task: 'transcribe',
      language: 'en',
      chunk_level: 'word',
    },
  });
  
  const data = result.data as any;
  return (data.chunks || []).map((c: any) => ({
    word: (c.text || '').trim(),
    start: c.timestamp?.[0] || 0,
    end: c.timestamp?.[1] || 0,
  }));
}

async function main() {
  console.log('🍥 Naruto Battle Pipeline\n');
  console.log('==================================================');
  console.log('Using: Z-Image → Qwen Edit → LTX-2 19B (no audio)');
  console.log('==================================================\n');

  // Create output directory
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output', `Naruto_${timestamp}`);
  fs.mkdirSync(path.join(outputDir, 'images'), { recursive: true });
  fs.mkdirSync(path.join(outputDir, 'shots'), { recursive: true });

  // Phase 1: Generate Script
  console.log('📝 PHASE 1: Generating Script\n');
  const script = await generateScript();
  console.log(`✅ Script generated!`);
  console.log(`   Title: ${script.title}`);
  console.log(`   Shots: ${script.scenes[0].shots.length}\n`);
  
  fs.writeFileSync(path.join(outputDir, 'script.json'), JSON.stringify(script, null, 2));

  // Phase 2: Generate Images
  console.log('🎬 PHASE 2: Generating Images\n');
  const shots = script.scenes[0].shots;
  let referenceUrl = '';
  const imageUrls: string[] = [];

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    console.log(`🎨 [${i + 1}/${shots.length}] Shot ${shot.shotNumber}`);
    
    let imageUrl: string;
    if (i === 0) {
      console.log('   📸 Generating reference image...');
      imageUrl = await generateReferenceImage(shot.visualPrompt);
      referenceUrl = imageUrl;
    } else {
      console.log('   🎨 Editing from reference...');
      imageUrl = await editImage(referenceUrl, shot.visualPrompt);
    }
    
    imageUrls.push(imageUrl);
    
    // Download image
    const imagePath = path.join(outputDir, 'images', `shot_${String(i + 1).padStart(2, '0')}.png`);
    await downloadFile(imageUrl, imagePath);
    console.log(`   ✅ Saved: ${path.basename(imagePath)}\n`);
  }

  // Phase 3: Generate Videos
  console.log('🎥 PHASE 3: Generating Videos\n');
  
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    console.log(`🎥 [${i + 1}/${shots.length}] Shot ${shot.shotNumber}`);
    console.log(`   Prompt: ${shot.visualPrompt.substring(0, 50)}...`);
    
    const videoUrl = await generateVideo(imageUrls[i], shot.visualPrompt);
    
    // Download video
    const videoPath = path.join(outputDir, 'shots', `shot_${String(i + 1).padStart(2, '0')}.mp4`);
    await downloadFile(videoUrl, videoPath);
    console.log(`   ✅ Saved: ${path.basename(videoPath)}\n`);
  }

  // Phase 4: Generate Narration
  console.log('🎤 PHASE 4: Generating Narration\n');
  const tts = await generateTTS(script.narration);
  console.log(`   Duration: ${tts.duration.toFixed(1)}s`);
  
  const narrationPath = path.join(outputDir, 'narration.mp3');
  await downloadFile(tts.url, narrationPath);
  console.log(`✅ Audio saved: narration.mp3\n`);

  // Phase 5: Transcribe
  console.log('📝 PHASE 5: Transcription\n');
  const subtitles = await transcribe(tts.url);
  console.log(`✅ Subtitles: ${subtitles.length} words\n`);
  
  fs.writeFileSync(path.join(outputDir, 'subtitles.json'), JSON.stringify(subtitles, null, 2));

  // Done!
  console.log('==================================================\n');
  console.log('🍥 Pipeline Complete!');
  console.log(`   Output: ${outputDir}`);
  console.log('   Next: Render with revid\n');
}

main().catch(console.error);
