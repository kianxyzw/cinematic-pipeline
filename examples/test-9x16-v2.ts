/**
 * Test 9:16 aspect ratio - try multiple dimensions
 */

import 'dotenv/config';
import * as fs from 'fs';
import Replicate from 'replicate';

async function testDimensions(width: number, height: number) {
  console.log(`\n🎥 Testing ${width}x${height} (${width/height < 1 ? '9:16' : '16:9'})...`);
  
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  
  try {
    const output = await replicate.run('lightricks/ltx-2-fast', {
      input: {
        prompt: 'Vertical portrait video, person walking down narrow street, tall buildings on both sides, looking up at sky, cinematic',
        width,
        height,
        num_frames: 97,
        guidance_scale: 3.5,
        num_inference_steps: 30,
      },
    });
    
    const url = Array.isArray(output) ? output[0] : String(output);
    console.log('✅ Success! URL:', url.slice(0, 80) + '...');
    
    const response = await fetch(url);
    const buffer = await response.arrayBuffer();
    const filename = `./output/test_${width}x${height}.mp4`;
    await fs.promises.writeFile(filename, Buffer.from(buffer));
    console.log(`   Saved: ${filename}`);
    
    return true;
  } catch (error) {
    console.log('❌ Failed:', error instanceof Error ? error.message : error);
    return false;
  }
}

async function main() {
  await fs.promises.mkdir('./output', { recursive: true });
  
  // Test various 9:16 dimensions
  const dimensions = [
    [576, 1024],   // Common 9:16
    [480, 854],    // Lower res 9:16
    [512, 912],    // ~9:16
    [544, 960],    // ~9:16
  ];
  
  for (const [w, h] of dimensions) {
    await testDimensions(w, h);
  }
}

main().catch(console.error);
