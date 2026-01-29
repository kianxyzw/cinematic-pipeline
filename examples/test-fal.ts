/**
 * Test fal.ai infrastructure
 * - LTX-2 19B for video (9:16)
 * - MiniMax Speech-02 HD for TTS
 */

import 'dotenv/config';
import { fal } from '@fal-ai/client';
import * as fs from 'fs';

// Configure fal with API key
fal.config({
  credentials: process.env.FAL_KEY,
});

async function testVideo() {
  console.log('🎥 Testing fal.ai LTX-2 19B (9:16)...\n');
  
  const result = await fal.subscribe('fal-ai/ltx-2-19b/distilled/text-to-video', {
    input: {
      prompt: 'Titanic ship at night, bow rising from dark ocean, stars reflected on water, dramatic cinematic lighting, vertical composition',
      video_size: 'portrait_16_9',  // 9:16 aspect ratio
      num_frames: 121,
      generate_audio: false,
      fps: 25,
      camera_lora: 'dolly_in',
    },
    logs: true,
    onQueueUpdate: (update) => {
      if (update.status === 'IN_PROGRESS' && update.logs) {
        update.logs.map((log) => log.message).forEach(console.log);
      }
    },
  });
  
  console.log('\n✅ Video generated!');
  console.log('   Result:', JSON.stringify(result.data, null, 2).slice(0, 500));
  
  // Download video
  const videoUrl = (result.data as any).video?.url;
  if (videoUrl) {
    const response = await fetch(videoUrl);
    await fs.promises.mkdir('./output', { recursive: true });
    await fs.promises.writeFile('./output/fal_test_9x16.mp4', Buffer.from(await response.arrayBuffer()));
    console.log('   Saved: ./output/fal_test_9x16.mp4');
  }
  
  return result;
}

async function testTTS() {
  console.log('\n🎤 Testing fal.ai MiniMax Speech-02 HD...\n');
  
  const result = await fal.subscribe('fal-ai/minimax/speech-02-hd', {
    input: {
      text: 'Some goodbyes last forever. In the cold Atlantic night, love became legend.',
      voice_setting: {
        speed: 0.9,
        voice_id: 'Wise_Woman',
      },
      output_format: 'url',
    },
    logs: true,
    onQueueUpdate: (update) => {
      if (update.status === 'IN_PROGRESS' && update.logs) {
        update.logs.map((log) => log.message).forEach(console.log);
      }
    },
  });
  
  console.log('\n✅ TTS generated!');
  console.log('   Duration:', (result.data as any).duration_ms, 'ms');
  
  // Download audio
  const audioUrl = (result.data as any).audio?.url;
  if (audioUrl) {
    const response = await fetch(audioUrl);
    await fs.promises.writeFile('./output/fal_test_tts.mp3', Buffer.from(await response.arrayBuffer()));
    console.log('   Saved: ./output/fal_test_tts.mp3');
  }
  
  return result;
}

async function main() {
  console.log('='.repeat(50));
  console.log('FAL.AI Infrastructure Test');
  console.log('='.repeat(50));
  
  await testVideo();
  await testTTS();
  
  console.log('\n' + '='.repeat(50));
  console.log('✅ All tests complete!');
}

main().catch(err => {
  console.error('Error:', err);
  console.error('Stack:', err.stack);
  process.exit(1);
});
