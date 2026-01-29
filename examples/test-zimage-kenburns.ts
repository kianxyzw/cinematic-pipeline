/**
 * Test Pipeline: Z-Image + Ken Burns
 * 
 * Generates scene images with z-image, then applies Ken Burns
 * (pan/zoom) effects via Remotion for a slideshow-style video.
 * 
 * This tests image generation quality before full video pipeline.
 */

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { ZImageProvider, ImageGenerationRequest } from '../src/models/image';

// ============================================================================
// TEST STORY
// ============================================================================

const TEST_SHOTS: ImageGenerationRequest[] = [
  {
    prompt: 'Dramatic lighthouse on rocky cliff at night, violent storm, massive waves crashing against rocks, rain and lightning, beacon light cutting through darkness, cinematic 4K, moody atmosphere',
    sceneNumber: 1,
    shotNumber: 1,
    imageSize: 'portrait_16_9', // 9:16 for TikTok
  },
  {
    prompt: 'Interior of lighthouse, old keeper climbing spiral stairs, warm candlelight, weathered wooden walls, rain streaking windows, atmospheric cinematography',
    sceneNumber: 1,
    shotNumber: 2,
    imageSize: 'portrait_16_9',
  },
  {
    prompt: 'Close-up of old keeper face illuminated by lighthouse beam, weathered skin, determined eyes, rain on window reflection, emotional portrait, cinematic lighting',
    sceneNumber: 1,
    shotNumber: 3,
    imageSize: 'portrait_16_9',
  },
  {
    prompt: 'Wide shot of lighthouse beam cutting through storm, ships on distant horizon, dramatic clouds, god rays through rain, epic cinematic composition',
    sceneNumber: 1,
    shotNumber: 4,
    imageSize: 'portrait_16_9',
  },
];

// ============================================================================
// KEN BURNS CONFIG
// ============================================================================

interface KenBurnsEffect {
  type: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'pan-up' | 'pan-down';
  startScale?: number;
  endScale?: number;
  startX?: number;
  endX?: number;
  startY?: number;
  endY?: number;
}

const SHOT_EFFECTS: KenBurnsEffect[] = [
  { type: 'zoom-in', startScale: 1.0, endScale: 1.2 },     // Establishing shot: slow zoom
  { type: 'pan-up', startY: 0.2, endY: -0.1 },             // Interior: tilt up stairs
  { type: 'zoom-in', startScale: 1.0, endScale: 1.3 },     // Close-up: push in
  { type: 'zoom-out', startScale: 1.2, endScale: 1.0 },    // Wide: pull out reveal
];

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  console.log('🎨 Z-Image + Ken Burns Test Pipeline\n');
  console.log('='.repeat(50));
  
  // Setup
  const timestamp = Date.now();
  const outputDir = `./output/zimage_test_${timestamp}`;
  await fs.promises.mkdir(outputDir, { recursive: true });
  
  const provider = new ZImageProvider({
    acceleration: 'regular',
    outputFormat: 'png',
  });
  
  // Generate images
  console.log('\n📸 Phase 1: Generating Images with Z-Image...\n');
  
  const generatedImages: Array<{
    path: string;
    effect: KenBurnsEffect;
    sceneNumber: number;
    shotNumber: number;
    prompt: string;
  }> = [];
  
  for (let i = 0; i < TEST_SHOTS.length; i++) {
    const shot = TEST_SHOTS[i];
    console.log(`   [${i + 1}/${TEST_SHOTS.length}] Scene ${shot.sceneNumber} Shot ${shot.shotNumber}...`);
    
    const result = await provider.generate(shot);
    
    if (result.success && result.imageUrl) {
      // Download image
      const filename = `scene${shot.sceneNumber}_shot${shot.shotNumber}.png`;
      const imagePath = path.join(outputDir, filename);
      
      const response = await fetch(result.imageUrl);
      const buffer = await response.arrayBuffer();
      await fs.promises.writeFile(imagePath, Buffer.from(buffer));
      
      console.log(`   ✅ Saved: ${filename} (${result.width}x${result.height})`);
      
      generatedImages.push({
        path: imagePath,
        effect: SHOT_EFFECTS[i] || { type: 'zoom-in', startScale: 1.0, endScale: 1.1 },
        sceneNumber: shot.sceneNumber!,
        shotNumber: shot.shotNumber!,
        prompt: shot.prompt,
      });
    } else {
      console.log(`   ❌ Failed: ${result.error}`);
    }
  }
  
  // Create Remotion input for Ken Burns
  console.log('\n🎬 Phase 2: Preparing Remotion Ken Burns Input...\n');
  
  const fps = 30;
  const shotDuration = 4; // seconds per shot
  const framesPerShot = shotDuration * fps;
  
  const remotionInput = {
    fps,
    durationInFrames: generatedImages.length * framesPerShot,
    clips: generatedImages.map((img, index) => ({
      type: 'image' as const,
      src: `file:///${img.path.replace(/\\/g, '/')}`,
      startFrame: index * framesPerShot,
      durationInFrames: framesPerShot,
      kenBurns: img.effect,
      scene: img.sceneNumber,
      shot: img.shotNumber,
    })),
    // No audio for this test
    subtitles: [],
  };
  
  const inputPath = path.join(outputDir, 'remotion-input.json');
  await fs.promises.writeFile(inputPath, JSON.stringify(remotionInput, null, 2));
  console.log(`   ✅ Remotion input saved: ${inputPath}`);
  
  // Summary
  console.log('\n' + '='.repeat(50));
  console.log('\n✅ Test Pipeline Complete!\n');
  console.log(`   Images generated: ${generatedImages.length}`);
  console.log(`   Output directory: ${outputDir}`);
  console.log(`   Total duration: ${generatedImages.length * shotDuration}s`);
  console.log('\n   To render with Ken Burns, add KenBurns component to Remotion');
  console.log('   and run: npx remotion render ...');
  
  // Also save a manifest for reference
  const manifest = {
    createdAt: new Date().toISOString(),
    shots: generatedImages.map(img => ({
      ...img,
      path: path.basename(img.path),
    })),
    remotionInput: 'remotion-input.json',
  };
  
  await fs.promises.writeFile(
    path.join(outputDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  );
}

main().catch(console.error);
