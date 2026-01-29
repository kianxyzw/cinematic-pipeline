/**
 * Render Config Generator
 * Creates revid-compatible render configs from pipeline output
 */

import * as fs from 'fs';
import * as path from 'path';

export interface PipelineOutput {
  script: {
    title: string;
    narration: string;
    scenes: Array<{
      sceneNumber: number;
      shots: Array<{
        shotNumber: number;
        visualPrompt: string;
        durationSeconds: number;
      }>;
    }>;
  };
  outputDir: string;
}

export interface RevidRenderConfig {
  shots: Array<{
    video: string;
    durationMs: number;
  }>;
  audio: string;
  subtitles: Array<{
    word: string;
    start: number;
    end: number;
  }>;
  subtitleStyle: 'classic' | 'bounce' | 'glow' | 'typewriter';
  width: number;
  height: number;
  fps: number;
  outputName: string;
  assetBaseUrl?: string;
}

/**
 * Generate a revid render config from pipeline output
 */
export function generateRenderConfig(
  outputDir: string,
  options: {
    subtitleStyle?: 'classic' | 'bounce' | 'glow' | 'typewriter';
    width?: number;
    height?: number;
    fps?: number;
    assetBaseUrl?: string;
  } = {}
): RevidRenderConfig {
  const {
    subtitleStyle = 'glow',
    width = 1080,
    height = 1920,
    fps = 30,
    assetBaseUrl,
  } = options;

  // Load script
  const scriptPath = path.join(outputDir, 'script.json');
  const script = JSON.parse(fs.readFileSync(scriptPath, 'utf-8'));

  // Load subtitles
  const subtitlesPath = path.join(outputDir, 'subtitles.json');
  const subtitles = JSON.parse(fs.readFileSync(subtitlesPath, 'utf-8'));

  // Get shots from script
  const shots = script.scenes[0].shots.map((shot: any, index: number) => {
    const shotNum = String(index + 1).padStart(2, '0');
    return {
      video: `shot_${shotNum}.mp4`,
      durationMs: shot.durationSeconds * 1000,
    };
  });

  // Generate output name from title
  const outputName = script.title
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .toLowerCase() + '_final.mp4';

  return {
    shots,
    audio: 'narration.mp3',
    subtitles,
    subtitleStyle,
    width,
    height,
    fps,
    outputName,
    assetBaseUrl,
  };
}

/**
 * Write render config to file
 */
export function writeRenderConfig(
  outputDir: string,
  config: RevidRenderConfig,
  filename = 'render-config.json'
): string {
  const configPath = path.join(outputDir, filename);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return configPath;
}

/**
 * CLI usage
 */
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.log('Usage: npx ts-node src/utils/render-config.ts <output-dir> [asset-base-url]');
    process.exit(1);
  }

  const outputDir = args[0];
  const assetBaseUrl = args[1];

  const config = generateRenderConfig(outputDir, { assetBaseUrl });
  const configPath = writeRenderConfig(outputDir, config);
  
  console.log(`✅ Render config written to: ${configPath}`);
  console.log(`\nTo render with revid:`);
  console.log(`  cd ../revid`);
  console.log(`  npx http-server ${outputDir} -p 3111 --cors &`);
  console.log(`  npx remotion render TikTokVideo output/${config.outputName} --props="${configPath}"`);
}
