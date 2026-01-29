/**
 * Test Video Generation
 * Quick test using LTX-2-Fast via Replicate (same as revid)
 */

import 'dotenv/config';
import * as fs from 'fs';
import Replicate from 'replicate';

async function main() {
  console.log('🎬 Testing Video Generation (LTX-2-Fast)...\n');
  
  const apiKey = process.env.REPLICATE_API_TOKEN;
  if (!apiKey) {
    console.error('❌ Missing REPLICATE_API_TOKEN in .env');
    process.exit(1);
  }
  
  const replicate = new Replicate({ auth: apiKey });
  
  // Test prompt from our generated script
  const testPrompt = `Medium close-up of a woman in her 30s with dark hair, wearing a beige sweater, holding an old sepia photograph, soft natural light filtering through window, shallow depth of field, tears welling in her eyes, film grain, muted colors, cinematic motion, smooth camera movement, high quality`;
  
  console.log('Prompt:', testPrompt.slice(0, 80) + '...\n');
  console.log('Generating video (~60-90s)...\n');
  
  const startTime = Date.now();
  
  try {
    const output = await replicate.run(
      'lightricks/ltx-2-fast',  // Same model as revid
      {
        input: {
          prompt: testPrompt,
          negative_prompt: 'low quality, worst quality, deformed, distorted, blurry, bad anatomy',
          width: 768,
          height: 512,
          num_frames: 97,
          guidance_scale: 3.5,
          num_inference_steps: 30,
        },
      }
    );
    
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n✅ Generated in ${elapsed}s!`);
    
    const videoUrl = Array.isArray(output) ? output[0] : String(output);
    console.log('URL:', videoUrl);
    
    if (videoUrl) {
      await fs.promises.mkdir('./output', { recursive: true });
      const outputPath = `./output/test_video_${Date.now()}.mp4`;
      
      console.log(`\nDownloading to: ${outputPath}`);
      const response = await fetch(videoUrl);
      const buffer = await response.arrayBuffer();
      await fs.promises.writeFile(outputPath, Buffer.from(buffer));
      console.log(`✅ Saved! (${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB)`);
    }
    
  } catch (error) {
    console.error('\n❌ Error:', error);
    process.exit(1);
  }
}

main();
