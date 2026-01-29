/**
 * Render with Remotion
 * Uses revid's Remotion setup to create final video with subtitles
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';

// Import from revid
const REVID_PATH = 'C:/Users/K/clawd/revid';

async function main() {
  // Find the most recent render folder
  const outputDir = './output';
  const folders = await fs.promises.readdir(outputDir);
  const renderFolders = folders.filter(f => f.startsWith('render_')).sort().reverse();
  
  if (renderFolders.length === 0) {
    console.error('No render folders found. Run full-render.ts first.');
    process.exit(1);
  }
  
  const latestRender = path.join(outputDir, renderFolders[0]);
  console.log('🎬 Rendering with Remotion');
  console.log('   Source:', latestRender);
  
  // Load the remotion input
  const inputPath = path.join(latestRender, 'remotion-input.json');
  const input = JSON.parse(await fs.promises.readFile(inputPath, 'utf-8'));
  
  console.log('   Clips:', input.clips.length);
  console.log('   Subtitles:', input.subtitles.length, 'words');
  
  // Copy files to revid output folder for Remotion access
  const revidOutput = path.join(REVID_PATH, 'output', 'cinematic');
  await fs.promises.mkdir(revidOutput, { recursive: true });
  
  // Copy videos
  for (let i = 0; i < input.clips.length; i++) {
    const src = input.clips[i].src;
    const dest = path.join(revidOutput, `shot_${i + 1}.mp4`);
    await fs.promises.copyFile(src, dest);
    input.clips[i].src = `file://${dest.replace(/\\/g, '/')}`;
  }
  
  // Copy audio
  const audioSrc = input.audioSrc;
  const audioDest = path.join(revidOutput, 'voiceover.wav');
  await fs.promises.copyFile(audioSrc, audioDest);
  input.audioSrc = `file://${audioDest.replace(/\\/g, '/')}`;
  
  // Save updated input for Remotion
  const remotionInputPath = path.join(revidOutput, 'input.json');
  await fs.promises.writeFile(remotionInputPath, JSON.stringify(input, null, 2));
  
  console.log('\n   ✅ Assets copied to revid/output/cinematic');
  console.log('\n   To render with Remotion, run:');
  console.log(`   cd ${REVID_PATH}`);
  console.log('   npx remotion render src/remotion/index.tsx TikTokVideo --props="output/cinematic/input.json" --output=output/cinematic/final.mp4');
  
  // Also provide simple FFmpeg command
  const videos = input.clips.map((c: {src: string}) => c.src.replace('file://', ''));
  console.log('\n   Or with FFmpeg:');
  console.log(`   ffmpeg -i "${videos[0]}" -i "${videos[1]}" -i "${videos[2]}" -i "${audioDest}" -filter_complex "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]" -map "[v]" -map 3:a -c:v libx264 -c:a aac -shortest "${path.join(revidOutput, 'final.mp4')}"`);
}

main().catch(console.error);
