import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

// Allow large base64 payloads for audio transcription & frame analysis (up to 35MB)
app.use(express.json({ limit: '35mb' }));

// Shared server-side Gemini clients
function getAiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const audioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { ai, audioAi };
}

function handleApiError(res: express.Response, err: unknown, fallbackMessage: string) {
  console.error('[AI Route Error]:', err);
  const message = err instanceof Error ? err.message : fallbackMessage;
  const status =
    message.includes('API_KEY_INVALID') || message.includes('GEMINI_API_KEY')
      ? 400
      : message.includes('PERMISSION_DENIED')
      ? 403
      : message.includes('RESOURCE_EXHAUSTED')
      ? 429
      : 500;
  res.status(status).json({ error: message });
}

// 1. Speech-to-Text & Automatic Timestamped Captions (gemini-3.5-transcribe + gemini-4-hydrogen)
app.post('/api/ai/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType, durationSeconds, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      durationSeconds?: number;
      language?: string;
    };

    if (!audioBase64 || !mimeType) {
      return res.status(400).json({ error: 'Missing audioBase64 or mimeType.' });
    }

    const { ai, audioAi } = getAiClients();

    const transcribeInteraction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: language === 'ar'
            ? 'Transcribe this audio accurately in Arabic with punctuation.'
            : 'Transcribe this audio accurately with clear punctuation.',
        },
      ],
      store: false,
    });

    const transcript = (transcribeInteraction.output_text ?? '').trim();
    if (!transcript) {
      return res.json({ transcript: '', segments: [] });
    }

    const totalDuration = Math.max(1, Number(durationSeconds) || 10);
    const segmentInteraction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Split the following transcript into timed subtitle segments spanning 0 to ${totalDuration.toFixed(2)} seconds. Keep each subtitle concise (max 8-10 words) and naturally phrased.\n\nTranscript:\n${transcript}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            segments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  startTime: { type: 'number' },
                  endTime: { type: 'number' },
                  text: { type: 'string' },
                },
                required: ['startTime', 'endTime', 'text'],
              },
            },
          },
          required: ['segments'],
        },
      },
    });

    const parsed = JSON.parse(segmentInteraction.output_text || '{"segments":[]}');
    return res.json({
      transcript,
      segments: Array.isArray(parsed.segments) ? parsed.segments : [],
    });
  } catch (err) {
    return handleApiError(res, err, 'Failed to transcribe audio.');
  }
});

// 2. AI Voice Generation / Text-to-Speech (gemini-3.8-flash-lite-tts)
app.post('/api/ai/tts', async (req, res) => {
  try {
    const { text, voice, language, style } = req.body as {
      text?: string;
      voice?: string;
      language?: string;
      style?: string;
    };

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Text is required for speech generation.' });
    }

    const { audioAi } = getAiClients();
    const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(voice || '')
      ? voice!
      : 'Kore';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: text.trim().slice(0, 2000),
          annotations: [
            {
              type: 'speech_metadata',
              style: style?.trim() || 'Clear, warm studio voiceover narrator',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: language === 'ar' ? 'ar-XA' : 'en-US',
            voice: safeVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return res.status(502).json({ error: 'No audio was returned by the TTS model.' });
    }

    return res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    return handleApiError(res, err, 'Failed to generate AI voiceover.');
  }
});

// 3. Script Writing Assistant (gemini-4-hydrogen)
app.post('/api/ai/script', async (req, res) => {
  try {
    const { topic, tone, targetDuration, language } = req.body as {
      topic?: string;
      tone?: string;
      targetDuration?: number;
      language?: 'en' | 'ar';
    };

    if (!topic || !topic.trim()) {
      return res.status(400).json({ error: 'Topic is required.' });
    }

    const { ai } = getAiClients();
    const langLabel = language === 'ar' ? 'Arabic' : 'English';

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: `You are a professional video director and scriptwriter. Write crisp, production-ready video scripts in ${langLabel}.`,
      input: `Create a structured video script about: "${topic.trim()}"\nTone: ${tone || 'Cinematic & Engaging'}\nTarget total duration: ${targetDuration || 30} seconds.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            hook: { type: 'string' },
            scenes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  sceneNumber: { type: 'integer' },
                  durationSeconds: { type: 'number' },
                  visualDirection: { type: 'string' },
                  voiceover: { type: 'string' },
                  onScreenText: { type: 'string' },
                },
                required: ['sceneNumber', 'durationSeconds', 'visualDirection', 'voiceover', 'onScreenText'],
              },
            },
          },
          required: ['title', 'hook', 'scenes'],
        },
      },
    });

    const result = JSON.parse(interaction.output_text || '{}');
    return res.json(result);
  } catch (err) {
    return handleApiError(res, err, 'Failed to generate script.');
  }
});

// 4. AI Storyboard & Scene Planning Generator (gemini-4-hydrogen)
app.post('/api/ai/storyboard', async (req, res) => {
  try {
    const { concept, aspectRatio, language } = req.body as {
      concept?: string;
      aspectRatio?: string;
      language?: 'en' | 'ar';
    };

    if (!concept || !concept.trim()) {
      return res.status(400).json({ error: 'Concept is required.' });
    }

    const { ai } = getAiClients();
    const langLabel = language === 'ar' ? 'Arabic' : 'English';

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: `You are an experienced film director of photography and editor. Output actionable shot-by-shot scene plans in ${langLabel}.`,
      input: `Generate a 4-to-6 shot storyboard and editing plan for: "${concept.trim()}" (Aspect ratio: ${aspectRatio || '16:9'}).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            projectTitle: { type: 'string' },
            pacingNote: { type: 'string' },
            shots: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  shotNumber: { type: 'integer' },
                  shotType: { type: 'string' },
                  cameraMovement: { type: 'string' },
                  lighting: { type: 'string' },
                  durationSeconds: { type: 'number' },
                  transition: { type: 'string' },
                  captionOverlay: { type: 'string' },
                  colorGrade: { type: 'string' },
                },
                required: [
                  'shotNumber',
                  'shotType',
                  'cameraMovement',
                  'lighting',
                  'durationSeconds',
                  'transition',
                  'captionOverlay',
                  'colorGrade',
                ],
              },
            },
          },
          required: ['projectTitle', 'pacingNote', 'shots'],
        },
      },
    });

    const result = JSON.parse(interaction.output_text || '{}');
    return res.json(result);
  } catch (err) {
    return handleApiError(res, err, 'Failed to generate storyboard.');
  }
});

// 5. Smart Editing Suggestions & Auto-Reframing Focal Point (Multimodal Image Analysis)
app.post('/api/ai/analyze-frame', async (req, res) => {
  try {
    const { frameBase64, targetAspect, language } = req.body as {
      frameBase64?: string;
      targetAspect?: string;
      language?: 'en' | 'ar';
    };

    if (!frameBase64) {
      return res.status(400).json({ error: 'frameBase64 is required.' });
    }

    const { ai } = getAiClients();
    const langLabel = language === 'ar' ? 'Arabic' : 'English';

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        {
          type: 'image',
          mime_type: 'image/jpeg',
          data: frameBase64,
        },
        {
          type: 'text',
          text: `Analyze this video frame for an editor. Provide:
1) focalPoint: normalized subject center { x: -0.5..0.5, y: -0.5..0.5, recommendedScale: 1.0..1.8 } for reframing into ${targetAspect || '9:16'}.
2) colorAdjustments: { brightness: -20..20, contrast: -20..20, saturation: -25..25, temperature: -25..25 }.
3) suggestions: 3 concise actionable editing tips in ${langLabel}.
4) suggestedTitle: a short punchy title overlay in ${langLabel}.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            focalPoint: {
              type: 'object',
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
                recommendedScale: { type: 'number' },
              },
              required: ['x', 'y', 'recommendedScale'],
            },
            colorAdjustments: {
              type: 'object',
              properties: {
                brightness: { type: 'number' },
                contrast: { type: 'number' },
                saturation: { type: 'number' },
                temperature: { type: 'number' },
              },
              required: ['brightness', 'contrast', 'saturation', 'temperature'],
            },
            suggestions: {
              type: 'array',
              items: { type: 'string' },
            },
            suggestedTitle: { type: 'string' },
          },
          required: ['focalPoint', 'colorAdjustments', 'suggestions', 'suggestedTitle'],
        },
      },
    });

    const result = JSON.parse(interaction.output_text || '{}');
    return res.json(result);
  } catch (err) {
    return handleApiError(res, err, 'Failed to analyze frame.');
  }
});

// 6. Scene Detection across sampled clip frames (Multimodal)
app.post('/api/ai/scene-detect', async (req, res) => {
  try {
    const { frames, language } = req.body as {
      frames?: { timestamp: number; imageBase64: string }[];
      language?: 'en' | 'ar';
    };

    if (!Array.isArray(frames) || frames.length < 2) {
      return res.status(400).json({ error: 'At least 2 sampled frames are required for scene detection.' });
    }

    const { ai } = getAiClients();
    const langLabel = language === 'ar' ? 'Arabic' : 'English';
    const limitedFrames = frames.slice(0, 12);

    const contentBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    limitedFrames.forEach((f, idx) => {
      contentBlocks.push({
        type: 'text',
        text: `Frame ${idx + 1} at ${f.timestamp.toFixed(2)}s:`,
      });
      contentBlocks.push({
        type: 'image',
        mime_type: 'image/jpeg',
        data: f.imageBase64,
      });
    });

    contentBlocks.push({
      type: 'text',
      text: `Identify visual scene cuts or significant shot transitions among these chronological timestamps. Return cut timestamps and short scene labels in ${langLabel}.`,
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: contentBlocks,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            cuts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  timestamp: { type: 'number' },
                  label: { type: 'string' },
                  confidence: { type: 'string' },
                },
                required: ['timestamp', 'label', 'confidence'],
              },
            },
          },
          required: ['cuts'],
        },
      },
    });

    const result = JSON.parse(interaction.output_text || '{"cuts":[]}');
    return res.json(result);
  } catch (err) {
    return handleApiError(res, err, 'Failed to detect scenes.');
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pro Video Studio server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
