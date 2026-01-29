/**
 * Test true 9:16 aspect ratio (720x1280)
 */

import 'dotenv/config';
import * as fs from 'fs';
import Replicate from 'replicate';

async function test() {
  console.log('🎥 Testing true 9:16 (720x1280)...\n');
  
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  
  console.log('Generating video...');
  const output = await replicate.run('lightricks/ltx-2-fast', {
    input: {
      prompt: 'Titanic ship at night, bow rising from dark ocean, stars above, dramatic cinematic lighting, vertical composition',
      negative_prompt: 'blurry, low quality, horizontal',
      width: 720,
      height: 1280,
      num_frames: 97,
      guidance_scale: 3.5,
      num_inference_steps: 30,
    },
  });
  
  const url = Array.isArray(output) ? output[0] : String(output);
  console.log('✅ Generated!');
  console.log('   URL:', url);
  
  await fs.promises.mkdir('./output', { recursive: true });
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile('./output/test_9x16.mp4', Buffer.from(buffer));
  
  const sizeMB = (buffer.byteLength / 1024 / 1024).toFixed(2);
  console.log(`   Saved: ./output/test_9x16.mp4 (${sizeMB} MB)`);
}

test().catch(console.error);
