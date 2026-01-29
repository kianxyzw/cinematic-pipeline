/**
 * Image Editing Provider
 * Uses Qwen Image Edit 2511 for shot-to-shot consistency
 * Reference shot 1 and edit to create subsequent shots
 */

import { fal } from '@fal-ai/client';

// ============================================================================
// TYPES
// ============================================================================

export type ImageSize = 
  | 'square_hd'
  | 'square'
  | 'portrait_4_3'
  | 'portrait_16_9'
  | 'landscape_4_3'
  | 'landscape_16_9'
  | { width: number; height: number };

export interface ImageEditRequest {
  /** The source image URL to edit */
  sourceImageUrl: string;
  
  /** Edit prompt describing the desired transformation */
  prompt: string;
  
  /** Negative prompt */
  negativePrompt?: string;
  
  /** Output image size (defaults to source dimensions) */
  imageSize?: ImageSize;
  
  /** Inference steps (default: 28) */
  numInferenceSteps?: number;
  
  /** Guidance scale (default: 4.5) */
  guidanceScale?: number;
  
  /** Seed for reproducibility */
  seed?: number;
  
  /** Metadata */
  sceneNumber?: number;
  shotNumber?: number;
}

export interface ImageEditResult {
  success: boolean;
  imageUrl?: string;
  width?: number;
  height?: number;
  seed?: number;
  error?: string;
}

export interface QwenEditConfig {
  acceleration?: 'none' | 'regular' | 'high';
  outputFormat?: 'jpeg' | 'png' | 'webp';
  enableSafetyChecker?: boolean;
}

// ============================================================================
// IMAGE EDIT PROVIDER
// ============================================================================

export class QwenImageEditProvider {
  private config: QwenEditConfig;
  
  constructor(config: QwenEditConfig = {}) {
    this.config = {
      acceleration: config.acceleration ?? 'regular',
      outputFormat: config.outputFormat ?? 'png',
      enableSafetyChecker: config.enableSafetyChecker ?? false,
    };
    
    if (process.env.FAL_KEY) {
      fal.config({ credentials: process.env.FAL_KEY });
    }
  }
  
  /**
   * Edit an image based on a prompt
   * Use this to transform a reference shot into a new shot while maintaining consistency
   */
  async edit(request: ImageEditRequest): Promise<ImageEditResult> {
    try {
      console.log(`🎨 Editing image: "${request.prompt.substring(0, 50)}..."`);
      
      const result = await fal.subscribe('fal-ai/qwen-image-edit-2511/lora', {
        input: {
          prompt: request.prompt,
          negative_prompt: request.negativePrompt || 'blurry, low quality, distorted, watermark, text',
          image_urls: [request.sourceImageUrl],
          image_size: request.imageSize, // undefined = use source dimensions
          guidance_scale: request.guidanceScale ?? 4.5,
          num_inference_steps: request.numInferenceSteps ?? 28,
          seed: request.seed,
          num_images: 1,
          acceleration: this.config.acceleration,
          output_format: this.config.outputFormat,
          enable_safety_checker: this.config.enableSafetyChecker,
        },
      });
      
      const data = result.data as {
        images: Array<{ url: string; width: number; height: number }>;
        seed: number;
      };
      
      if (data.images && data.images.length > 0) {
        console.log(`✅ Edit complete: ${data.images[0].url}`);
        return {
          success: true,
          imageUrl: data.images[0].url,
          width: data.images[0].width,
          height: data.images[0].height,
          seed: data.seed,
        };
      }
      
      return { success: false, error: 'No images returned' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`❌ Edit failed: ${message}`);
      return { success: false, error: message };
    }
  }
  
  /**
   * Generate shots with consistency
   * Shot 1 is generated fresh, shots 2+ are edited from shot 1
   */
  async generateConsistentShots(
    shots: Array<{
      sceneNumber: number;
      shotNumber: number;
      visualPrompt: string;
      negativePrompt?: string;
    }>,
    referenceImageUrl: string,
    options: {
      imageSize?: ImageSize;
      globalStyle?: string;
      onProgress?: (completed: number, total: number, currentShot: string) => void;
    } = {}
  ): Promise<ImageEditResult[]> {
    const results: ImageEditResult[] = [];
    const { globalStyle, onProgress } = options;
    
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i];
      
      if (onProgress) {
        onProgress(i, shots.length, `Scene ${shot.sceneNumber} Shot ${shot.shotNumber}`);
      }
      
      // Build edit prompt - describe the transformation from reference to target
      let editPrompt = shot.visualPrompt;
      if (globalStyle && !editPrompt.includes(globalStyle)) {
        editPrompt = `${editPrompt}, ${globalStyle}`;
      }
      
      const result = await this.edit({
        sourceImageUrl: referenceImageUrl,
        prompt: editPrompt,
        negativePrompt: shot.negativePrompt,
        imageSize: options.imageSize,
        sceneNumber: shot.sceneNumber,
        shotNumber: shot.shotNumber,
      });
      
      results.push(result);
    }
    
    if (onProgress) {
      onProgress(shots.length, shots.length, 'Complete');
    }
    
    return results;
  }
}

// ============================================================================
// HELPER: Build edit prompts for shot transitions
// ============================================================================

/**
 * Create an edit prompt that transforms a reference image into a new shot
 * Focus on what CHANGES between shots
 */
export function buildEditPrompt(
  referenceDescription: string,
  targetDescription: string,
  globalStyle?: string
): string {
  // Extract the key differences
  // For now, just use the target description with style
  let prompt = targetDescription;
  
  if (globalStyle) {
    prompt = `${prompt}, ${globalStyle}`;
  }
  
  return prompt;
}

/**
 * Create prompts for a sequence where shot 1 is reference
 */
export function buildSequenceEditPrompts(
  shots: Array<{
    sceneNumber: number;
    shotNumber: number;
    visualPrompt: string;
    negativePrompt?: string;
  }>,
  globalStyle?: string
): Array<{
  sceneNumber: number;
  shotNumber: number;
  editPrompt: string;
  negativePrompt?: string;
  isReference: boolean;
}> {
  if (shots.length === 0) return [];
  
  // First shot is the reference (generated normally)
  const result = [{
    sceneNumber: shots[0].sceneNumber,
    shotNumber: shots[0].shotNumber,
    editPrompt: globalStyle 
      ? `${shots[0].visualPrompt}, ${globalStyle}`
      : shots[0].visualPrompt,
    negativePrompt: shots[0].negativePrompt,
    isReference: true,
  }];
  
  // Subsequent shots are edited from reference
  for (let i = 1; i < shots.length; i++) {
    const shot = shots[i];
    result.push({
      sceneNumber: shot.sceneNumber,
      shotNumber: shot.shotNumber,
      editPrompt: globalStyle
        ? `${shot.visualPrompt}, ${globalStyle}`
        : shot.visualPrompt,
      negativePrompt: shot.negativePrompt,
      isReference: false,
    });
  }
  
  return result;
}
