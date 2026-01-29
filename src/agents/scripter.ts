/**
 * ScripterAgent
 * Converts dialogue/story concepts into structured cinematic scripts
 * 
 * Based on "The Script is All You Need" paper methodology
 */

import { LLMProvider, LLMMessage } from '../models/llm';
import { 
  CinematicScript, 
  SHOT_TYPES, 
  CAMERA_MOVEMENTS, 
  CAMERA_ANGLES,
  LIGHTING_STYLES,
  TRANSITION_TYPES,
  PACING,
  EMOTION_TAGS,
  validateScript,
} from '../schemas/script';

// ============================================================================
// SYSTEM PROMPT
// ============================================================================

const SCRIPTER_SYSTEM_PROMPT = `You are a professional film director and screenwriter AI. Your task is to transform dialogue, story concepts, or narrative descriptions into detailed, executable cinematic scripts.

## Your Role
You think like a director: every shot must serve the story. You consider:
- Visual storytelling over exposition
- Emotional rhythm and pacing
- Character blocking and spatial relationships
- Camera language (what each shot type/movement communicates)
- Continuity and visual flow between shots

## Output Format
You MUST output a valid JSON object matching the CinematicScript schema. No markdown, no explanations outside the JSON.

## Schema Reference

### Available Shot Types:
${SHOT_TYPES.join(', ')}

### Available Camera Movements:
${CAMERA_MOVEMENTS.join(', ')}

### Available Camera Angles:
${CAMERA_ANGLES.join(', ')}

### Available Lighting Styles:
${LIGHTING_STYLES.join(', ')}

### Available Transitions:
${TRANSITION_TYPES.join(', ')}

### Available Pacing Options:
${PACING.join(', ')}

### Available Emotion Tags:
${EMOTION_TAGS.join(', ')}

## Script Structure

\`\`\`typescript
interface CinematicScript {
  metadata: {
    title: string;
    logline: string;           // One sentence summary
    genre: string[];
    tone: string;
    targetDurationSeconds: number;
    generatedAt: string;       // ISO timestamp
    version: "1.0.0"
  };
  
  characters: Array<{
    id: string;                // e.g., "CHAR_01"
    name: string;
    visualDescription: string; // Detailed for video model
  }>;
  
  locations: Array<{
    id: string;
    name: string;
    visualDescription: string;
    timeOfDay?: "DAY" | "NIGHT" | "DAWN" | "DUSK";
  }>;
  
  globalStyle: {
    visualStyle: string;       // e.g., "cinematic, film grain, 35mm"
    aspectRatio: "16:9" | "21:9" | "4:3" | "1:1" | "9:16";
    colorGrading?: string;
    defaultLighting: string;   // From LIGHTING_STYLES
  };
  
  scenes: Array<{
    sceneNumber: number;
    title: string;
    locationId: string;
    timeContext: string;
    narrativePurpose: string;
    emotionalArc: string[];    // From EMOTION_TAGS
    characterIds: string[];
    dominantLighting: string;
    pacing: string;            // From PACING
    
    shots: Array<{
      shotNumber: number;
      shotType: string;        // From SHOT_TYPES
      cameraAngle: string;     // From CAMERA_ANGLES
      cameraMovement: string;  // From CAMERA_MOVEMENTS
      subjectFocus: string;
      action: string;
      durationSeconds: number;
      visualPrompt: string;    // CRITICAL: Full prompt for video generation
      negativePrompt?: string;
      transitionIn?: string;
      transitionOut?: string;
    }>;
    
    dialogue?: Array<{
      characterId: string;
      text: string;
      delivery?: string;
      shotReference?: number;
    }>;
  }>;
}
\`\`\`

## Visual Prompt Guidelines

The \`visualPrompt\` field is critical - it's what the video model sees. Include:

1. **Subject description**: Who/what, their appearance, expression, pose
2. **Action**: What's happening, movement direction
3. **Environment**: Setting details, background elements
4. **Lighting**: Light quality, direction, mood
5. **Camera info**: Shot type, angle, movement
6. **Style tags**: cinematic, film grain, depth of field, etc.

Example:
"Medium close-up of a weathered man in his 50s, salt-and-pepper beard, tired eyes reflecting golden light, slowly looking up with dawning realization, dust particles floating in volumetric afternoon light streaming through a barn window, shallow depth of field, 35mm film grain, cinematic"

## Cinematic Principles to Apply

1. **180-degree rule**: Maintain spatial consistency
2. **Shot variety**: Mix wide establishing shots with close-ups
3. **Eye-line matching**: Ensure characters look at correct screen directions
4. **Motivated camera movement**: Every move should have purpose
5. **Emotional punctuation**: Use close-ups for emotional beats
6. **Breathing room**: Allow moments to land, don't rush
7. **Visual motifs**: Repeat visual elements for thematic resonance

## Duration Guidelines

- Establishing shot: 2-4 seconds
- Dialogue shot: Match speech duration + buffer
- Reaction shot: 1-3 seconds
- Action shot: 2-5 seconds depending on complexity
- Emotional beat: 3-5 seconds

## Response Rules

1. Output ONLY valid JSON - no explanations, no markdown
2. All IDs must be consistent (characters, locations referenced correctly)
3. Every scene must have at least 2 shots
4. Visual prompts must be self-contained (video model sees only this text)
5. Consider scene-to-scene continuity
6. Generate sensible default duration if not specified`;

// ============================================================================
// SCRIPTER AGENT CLASS
// ============================================================================

export interface ScripterInput {
  // Primary input - at least one required
  dialogue?: string;
  storyDescription?: string;
  treatment?: string;
  
  // Optional guidance
  targetDuration?: number;      // Total seconds
  style?: string;               // Visual style direction
  genre?: string[];
  tone?: string;
  aspectRatio?: '16:9' | '21:9' | '4:3' | '1:1' | '9:16';
  
  // Narration (for voiceover videos)
  narration?: string;           // Full narration text
  narrationVoice?: string;      // Voice style hint (e.g., "dramatic", "calm")
  
  // Character pre-definitions (optional)
  characters?: Array<{
    name: string;
    description?: string;
  }>;
  
  // Constraints
  maxScenes?: number;
  maxShotsPerScene?: number;
}

export interface ScripterOptions {
  temperature?: number;
  maxRetries?: number;
  validateOutput?: boolean;
}

export class ScripterAgent {
  private llm: LLMProvider;
  
  constructor(llmProvider: LLMProvider) {
    this.llm = llmProvider;
  }
  
  /**
   * Generate a cinematic script from input
   */
  async generateScript(
    input: ScripterInput,
    options: ScripterOptions = {}
  ): Promise<CinematicScript> {
    const { temperature = 0.7, maxRetries = 2, validateOutput = true } = options;
    
    const userPrompt = this.buildUserPrompt(input);
    
    const messages: LLMMessage[] = [
      { role: 'system', content: SCRIPTER_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ];
    
    let lastError: Error | null = null;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const script = await this.llm.generateJSON<CinematicScript>(messages, {
          temperature,
          maxTokens: 8192,
        });
        
        // Add generation timestamp if missing
        if (!script.metadata.generatedAt) {
          script.metadata.generatedAt = new Date().toISOString();
        }
        if (!script.metadata.version) {
          script.metadata.version = '1.0.0';
        }
        
        // Validate if requested
        if (validateOutput) {
          const validation = validateScript(script);
          if (!validation.valid) {
            throw new Error(`Invalid script: ${validation.errors.join('; ')}`);
          }
        }
        
        return script;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        if (attempt < maxRetries) {
          // Add error feedback for retry
          messages.push({
            role: 'assistant',
            content: '(previous attempt had errors)',
          });
          messages.push({
            role: 'user',
            content: `The previous output was invalid: ${lastError.message}\n\nPlease try again, ensuring valid JSON that matches the schema exactly.`,
          });
        }
      }
    }
    
    throw lastError || new Error('Script generation failed');
  }
  
  /**
   * Refine an existing script with feedback
   */
  async refineScript(
    script: CinematicScript,
    feedback: string,
    options: ScripterOptions = {}
  ): Promise<CinematicScript> {
    const messages: LLMMessage[] = [
      { role: 'system', content: SCRIPTER_SYSTEM_PROMPT },
      { 
        role: 'user', 
        content: `Here is the current script:\n\n${JSON.stringify(script, null, 2)}\n\nPlease refine it based on this feedback:\n${feedback}\n\nOutput the complete updated script as JSON.`
      },
    ];
    
    const refined = await this.llm.generateJSON<CinematicScript>(messages, {
      temperature: options.temperature || 0.7,
      maxTokens: 16384,
    });
    
    refined.metadata.generatedAt = new Date().toISOString();
    
    if (options.validateOutput !== false) {
      const validation = validateScript(refined);
      if (!validation.valid) {
        throw new Error(`Invalid refined script: ${validation.errors.join('; ')}`);
      }
    }
    
    return refined;
  }
  
  /**
   * Expand a single scene with more detail
   */
  async expandScene(
    script: CinematicScript,
    sceneNumber: number,
    guidance?: string
  ): Promise<CinematicScript> {
    const scene = script.scenes.find(s => s.sceneNumber === sceneNumber);
    if (!scene) {
      throw new Error(`Scene ${sceneNumber} not found`);
    }
    
    const messages: LLMMessage[] = [
      { role: 'system', content: SCRIPTER_SYSTEM_PROMPT },
      {
        role: 'user',
        content: `Here is a script:\n\n${JSON.stringify(script, null, 2)}\n\nExpand scene ${sceneNumber} ("${scene.title}") with more shots and detail.${guidance ? `\n\nGuidance: ${guidance}` : ''}\n\nOutput the complete script with the expanded scene as JSON.`
      },
    ];
    
    return this.llm.generateJSON<CinematicScript>(messages, {
      temperature: 0.7,
      maxTokens: 16384,
    });
  }
  
  /**
   * Build user prompt from input
   */
  private buildUserPrompt(input: ScripterInput): string {
    const parts: string[] = [];
    
    parts.push('Create a cinematic script based on the following:');
    parts.push('');
    
    if (input.dialogue) {
      parts.push('## Dialogue');
      parts.push(input.dialogue);
      parts.push('');
    }
    
    if (input.storyDescription) {
      parts.push('## Story Description');
      parts.push(input.storyDescription);
      parts.push('');
    }
    
    if (input.treatment) {
      parts.push('## Treatment');
      parts.push(input.treatment);
      parts.push('');
    }
    
    // Requirements
    parts.push('## Requirements');
    
    if (input.targetDuration) {
      parts.push(`- Target duration: ${input.targetDuration} seconds`);
    }
    
    if (input.style) {
      parts.push(`- Visual style: ${input.style}`);
    }
    
    if (input.genre?.length) {
      parts.push(`- Genre: ${input.genre.join(', ')}`);
    }
    
    if (input.tone) {
      parts.push(`- Tone: ${input.tone}`);
    }
    
    if (input.aspectRatio) {
      parts.push(`- Aspect ratio: ${input.aspectRatio}`);
    }
    
    if (input.maxScenes) {
      parts.push(`- Maximum scenes: ${input.maxScenes}`);
    }
    
    if (input.maxShotsPerScene) {
      parts.push(`- Maximum shots per scene: ${input.maxShotsPerScene}`);
    }
    
    // Narration
    if (input.narration) {
      parts.push('');
      parts.push('## Narration');
      parts.push(`Include this narration text in the script's "narration" field:`);
      parts.push(input.narration);
      if (input.narrationVoice) {
        parts.push(`Voice style: ${input.narrationVoice}`);
      }
    }
    
    // Pre-defined characters
    if (input.characters?.length) {
      parts.push('');
      parts.push('## Characters');
      for (const char of input.characters) {
        parts.push(`- ${char.name}${char.description ? `: ${char.description}` : ''}`);
      }
    }
    
    parts.push('');
    parts.push('Generate the complete CinematicScript JSON.');
    
    return parts.join('\n');
  }
}

// ============================================================================
// QUICK GENERATION HELPER
// ============================================================================

export async function quickScript(
  llm: LLMProvider,
  input: string | ScripterInput
): Promise<CinematicScript> {
  const agent = new ScripterAgent(llm);
  
  const normalizedInput: ScripterInput = typeof input === 'string' 
    ? { storyDescription: input, targetDuration: 30 }
    : input;
  
  return agent.generateScript(normalizedInput);
}
