import 'dotenv/config';
import * as fs from 'fs';
import Replicate from 'replicate';

async function main() {
  console.log('Testing portrait 576x1024...');
  const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
  
  const output = await replicate.run('lightricks/ltx-2-fast', {
    input: {
      prompt: 'Vertical video, tall skyscraper shot from street level looking up, dramatic clouds moving, cinematic',
      width: 576,
      height: 1024,
      num_frames: 97,
      guidance_scale: 3.5,
    },
  });
  
  const url = Array.isArray(output) ? output[0] : String(output);
  console.log('URL:', url);
  
  const response = await fetch(url);
  await fs.promises.mkdir('./output', { recursive: true });
  await fs.promises.writeFile('./output/test_portrait.mp4', Buffer.from(await response.arrayBuffer()));
  console.log('Saved to output/test_portrait.mp4');
}

main().catch(console.error);
