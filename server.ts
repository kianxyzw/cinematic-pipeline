/**
 * Cinematic Pipeline Server
 * Local HTTP server for the web UI
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createFullPipeline, PipelineResult } from './src';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// In-memory job storage (use Redis in production)
const jobs = new Map<string, {
  status: 'queued' | 'generating' | 'complete' | 'error';
  progress?: number;
  message?: string;
  result?: PipelineResult;
  error?: string;
  videoUrl?: string;
}>();

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start generation
app.post('/generate', async (req, res) => {
  const { script, aspectRatio, mediaType, preset, voice } = req.body;
  
  if (!script) {
    return res.status(400).json({ success: false, error: 'Script is required' });
  }

  const jobId = `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  // Initialize job
  jobs.set(jobId, {
    status: 'queued',
    message: 'Job queued, starting soon...',
  });

  // Start async generation
  generateVideo(jobId, { script, aspectRatio, mediaType, preset, voice });

  res.json({
    success: true,
    jobId,
    status: 'queued',
    message: 'Video generation started',
  });
});

// Check job status
app.get('/status/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = jobs.get(jobId);

  if (!job) {
    return res.status(404).json({ status: 'error', error: 'Job not found' });
  }

  res.json({
    status: job.status,
    progress: job.progress,
    message: job.message,
    videoUrl: job.videoUrl,
    error: job.error,
  });
});

// Get video (if stored locally)
app.get('/video/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = jobs.get(jobId);

  if (!job || job.status !== 'complete' || !job.result) {
    return res.status(404).json({ error: 'Video not found' });
  }

  // For now, return the path - in production, serve the file or redirect to S3
  res.json({
    videoUrl: job.videoUrl,
    outputDir: job.result.directorResult.outputDir,
  });
});

// Serve static files from output directories
app.use('/output', express.static('output'));

// Async video generation
async function generateVideo(jobId: string, options: {
  script: string;
  aspectRatio: string;
  mediaType: string;
  preset: string;
  voice: string;
}) {
  try {
    jobs.set(jobId, {
      status: 'generating',
      progress: 5,
      message: 'Initializing pipeline...',
    });

    // Map voice preset
    const voiceMap: Record<string, 'narrator-male' | 'narrator-female' | 'dramatic' | 'calm' | 'energetic'> = {
      'Narrator (Male)': 'narrator-male',
      'Narrator (Female)': 'narrator-female',
      'Dramatic': 'dramatic',
      'Calm': 'calm',
      'Energetic': 'energetic',
    };

    // Map aspect ratio
    const aspectMap: Record<string, '9:16' | '16:9' | '1:1'> = {
      '9:16': '9:16',
      '16:9': '16:9',
      '1:1': '1:1',
    };

    // Create pipeline
    const pipeline = createFullPipeline({
      audio: {
        enabled: true,
        voicePreset: voiceMap[options.voice] || 'narrator-female',
      },
      export: {
        fps: 30,
        width: aspectMap[options.aspectRatio] === '9:16' ? 1080 : 1920,
        height: aspectMap[options.aspectRatio] === '9:16' ? 1920 : 1080,
        subtitleStyle: 'bounce',
      },
    });

    // Run pipeline
    const result = await pipeline.run({
      storyDescription: options.script,
      narration: options.script,
      targetDuration: Math.ceil(options.script.split(/\s+/).length / 2.5),
      style: getStyleFromPreset(options.preset),
      aspectRatio: aspectMap[options.aspectRatio] || '9:16',
    }, {
      onProgress: (p) => {
        jobs.set(jobId, {
          status: 'generating',
          progress: Math.round(p.percent),
          message: `[${p.phase}] ${p.detail}`,
        });
      },
    });

    // Success!
    const videoUrl = result.exportedFiles.propsPath 
      ? `/output/${result.directorResult.outputDir.split(/[/\\]/).pop()}`
      : undefined;

    jobs.set(jobId, {
      status: 'complete',
      progress: 100,
      message: 'Video generation complete!',
      result,
      videoUrl,
    });

  } catch (error) {
    console.error('Generation error:', error);
    jobs.set(jobId, {
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

function getStyleFromPreset(preset: string): string {
  const styles: Record<string, string> = {
    'Default': 'cinematic, high quality, professional',
    'Ghibli Studio': 'Studio Ghibli style, anime, soft colors, whimsical',
    'Cinematic': 'cinematic, film grain, dramatic lighting, movie quality',
    'Anime': 'anime style, vibrant colors, dynamic poses, Japanese animation',
    'Pixar': 'Pixar style, 3D animated, colorful, family friendly',
    'Documentary': 'documentary style, realistic, professional narration',
  };
  return styles[preset] || styles['Default'];
}

app.listen(PORT, () => {
  console.log(`🎬 Cinematic Pipeline Server running on http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/health`);
  console.log(`   Generate: POST http://localhost:${PORT}/generate`);
  console.log(`   Status: GET http://localhost:${PORT}/status/:jobId`);
});
