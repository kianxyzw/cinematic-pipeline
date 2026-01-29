/**
 * Basic Pipeline Example
 * Full dialogue → script → video generation
 */

import { createDevPipeline } from '../src/index';

async function main() {
  console.log('🎬 Cinematic Pipeline - Basic Example\n');
  
  // Create pipeline with dev settings (Haiku + LTX)
  const pipeline = createDevPipeline({
    outputDir: './output',
  });
  
  // Run full pipeline
  const { script, result, finalVideoPath } = await pipeline.run({
    storyDescription: `
      A street musician plays violin alone at dusk in an empty subway station.
      A young girl stops to listen, mesmerized.
      They share a moment of connection before her mother pulls her away.
      The musician smiles and continues playing, now with renewed purpose.
    `,
    targetDuration: 20,
    genre: ['drama', 'slice-of-life'],
    tone: 'bittersweet and hopeful',
    style: 'cinematic, warm tungsten lighting, film grain, shallow depth of field',
    aspectRatio: '21:9',
  }, {
    onProgress: (p) => {
      const bar = '█'.repeat(Math.floor(p.percent / 5)) + '░'.repeat(20 - Math.floor(p.percent / 5));
      console.log(`[${bar}] ${p.percent}% | ${p.phase}: ${p.detail}`);
    },
    onScriptGenerated: (script) => {
      console.log('\n📜 Script Preview:');
      console.log(`   Title: ${script.metadata.title}`);
      console.log(`   Scenes: ${script.scenes.length}`);
      console.log(`   Shots: ${script.scenes.reduce((sum, s) => sum + s.shots.length, 0)}`);
      console.log();
    },
  });
  
  // Report results
  console.log('\n' + '='.repeat(50));
  console.log('📊 Results\n');
  
  if (result.success) {
    console.log('✅ Generation successful!');
    console.log(`   Shots generated: ${result.shots.length}`);
    console.log(`   Total duration: ${result.totalDurationSeconds}s`);
    console.log(`   Output directory: ${result.outputDir}`);
    
    if (finalVideoPath) {
      console.log(`   Final video: ${finalVideoPath}`);
    }
  } else {
    console.log('❌ Generation failed');
  }
  
  if (result.errors.length > 0) {
    console.log('\n⚠️ Errors:');
    for (const err of result.errors) {
      console.log(`   - ${err}`);
    }
  }
}

main().catch(console.error);
