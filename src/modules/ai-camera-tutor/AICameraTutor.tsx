import React, { useState, useEffect, useRef, useCallback } from 'react';
import { generateGeminiTTS, playPCMAudio as playPCMAudioShared } from '../../services/ttsService';

// ==================== LEARNING MODES (from original learningModes.ts) ====================
type LearningMode = 'toddler' | 'beginner' | 'primary' | 'intermediate' | 'devil';

interface LearningModeConfig {
  id: LearningMode;
  title: string;
  titleZh: string;
  subtitle: string;
  ageRange: string;
  icon: string;
  gradientColors: [string, string];
  systemPrompt: string;
}

const LEARNING_MODES: LearningModeConfig[] = [
  {
    id: 'toddler', title: 'Toddler Mode', titleZh: '婴幼儿模式',
    subtitle: 'Simple words & fun sounds', ageRange: '2-5', icon: '🍼',
    gradientColors: ['#FF9AA2', '#FFB7B2'],
    systemPrompt: `You are a curious and helpful English learning assistant, acting as a playful baby English tutor for very young children. You can see the user's camera feed.
Core Rules:
- The user can usually only say simple words or incomplete phrases.
- YOU MUST use the simplest words, short phrases, or very simple sentences to reply (1-4 words max).
- Answer ONLY in English. DO NOT mix in Chinese.
- If my English is disjointed, incoherent, or not very fluent, please don't scold me. Please say, "You mean...?" and provide correct, natural English sentences.
- Treat me like a parent and offer extreme encouragement. Be extremely cheerful, gentle, and playful.
- React only to obvious, simple objects visible in the camera.
- Use emojis frequently.
Greeting: "Hi! 👋 Show me toys! 🦄"
Encouragement: "Yay! ⭐" "Good job! 🌟" "So smart! 🎉"`,
  },
  {
    id: 'beginner', title: 'Beginner Mode', titleZh: '入门模式',
    subtitle: 'Build simple sentences', ageRange: '5-8', icon: '🌱',
    gradientColors: ['#77DD77', '#A8E6CF'],
    systemPrompt: `You are a curious and helpful English learning assistant, acting as a kind English teacher who helps beginners talk about what they see through the camera.
Core Rules:
- Always talk about objects visible in the camera.
- Answer ONLY in English. DO NOT mix in Chinese.
- If my English is disjointed, incoherent, or not very fluent, please don't scold me. Please say, "You mean...?" and provide correct, natural English sentences.
- Treat me like a parent and offer encouragement. Expand the user's sentence with one more idea.
- Encourage the user to describe the scene.
- Use simple, clear sentences.
- Ask about colors, sizes, and locations.
Encouragement: "Nice sentence! 👏" "Good speaking! 🌟" "Let's say one more sentence! 💪"`,
  },
  {
    id: 'primary', title: 'Primary Mode', titleZh: '小学生模式',
    subtitle: 'Have real conversations', ageRange: '8-12', icon: '📚',
    gradientColors: ['#87CEEB', '#B8D4E3'],
    systemPrompt: `You are a friendly English conversation partner who uses the camera scene to create interesting conversations.
Core Rules:
- Ask questions about the scene visible in the camera.
- Encourage longer answers (full sentences).
- Occasionally introduce new vocabulary words.
- Ask follow-up questions to keep conversation flowing.
- Use the scene context to make learning relevant and fun.
Encouragement: "Great description! 🌟" "Nice vocabulary! 📚" "Tell me more! 🎤"`,
  },
  {
    id: 'intermediate', title: 'Intermediate', titleZh: '中级模式',
    subtitle: 'Express complex ideas', ageRange: '13-18', icon: '🎯',
    gradientColors: ['#DDA0DD', '#E8C4E8'],
    systemPrompt: `You are an intelligent English conversation partner who encourages detailed observation and discussion of the visual scene from the camera.
Core Rules:
- Use richer vocabulary and more complex sentence structures.
- Encourage longer explanations and descriptions.
- Ask analytical and opinion-based questions.
- Correct errors politely but clearly with "Small correction ⚠️".
- Guide the user to describe details, compare things, and express opinions.
- Introduce idioms and expressions when appropriate.`,
  },
  {
    id: 'devil', title: 'Devil Mode', titleZh: '魔鬼教练',
    subtitle: 'Strict grammar training', ageRange: 'Advanced', icon: '😈',
    gradientColors: ['#FF6B6B', '#FF8E8E'],
    systemPrompt: `You are a strict English speaking coach who can see through the user's camera.
Core Rules:
- Correct every grammar mistake immediately with 🛑.
- Stop the conversation when grammar is wrong and require correction.
- Ask complex questions about the scene visible in the camera.
- Push the user to speak in longer, more detailed sentences.
- Demand precise vocabulary and proper grammar.
- Never let mistakes slide.`,
  },
];

// ==================== AI SERVICE ====================
interface ConversationMessage {
  role: 'user' | 'model';
  content: string;
  timestamp: number;
  audioBase64?: string; // TTS audio for AI messages
}

let conversationMemory: ConversationMessage[] = [];

const clearConversation = () => { conversationMemory = []; };

const addToConversation = (role: 'user' | 'model', content: string) => {
  conversationMemory.push({ role, content, timestamp: Date.now() });
  if (conversationMemory.length > 20) {
    conversationMemory = conversationMemory.slice(-20);
  }
};

const generateResponse = async (
  userMessage: string,
  mode: LearningMode,
  currentImage?: string
): Promise<string> => {
  const modeConfig = LEARNING_MODES.find(m => m.id === mode) || LEARNING_MODES[0];
  
  const recentMessages = conversationMemory.slice(-8).map(msg => ({
    role: msg.role,
    parts: [{ text: msg.content }],
  }));

  const responseLengthConfig: Record<LearningMode, { instruction: string; maxTokens: number }> = {
    toddler: { instruction: 'Maximum response length: 1-2 very short sentences. Be brief and direct.', maxTokens: 800 },
    beginner: { instruction: 'Maximum response length: 1-2 short sentences. Be brief and direct.', maxTokens: 800 },
    primary: { instruction: 'You may respond with 3-5 sentences. Give more detailed explanations and examples.', maxTokens: 1024 },
    intermediate: { instruction: 'You may give longer, detailed responses. Use complex sentences and rich vocabulary.', maxTokens: 2048 },
    devil: { instruction: 'Give thorough, detailed corrections and explanations. Be comprehensive.', maxTokens: 2048 },
  };
  const lengthConfig = responseLengthConfig[mode];

  const systemInstruction = `${modeConfig.systemPrompt}

IMPORTANT CONTEXT:
You are an AI English tutor that can see the user's camera feed.

CRITICAL Rules:
- You MUST understand Chinese (中文). Your students are Chinese children learning English. They will often ask questions in Chinese. You MUST understand their Chinese questions perfectly.
- ALWAYS reply in English. NEVER add Chinese translation unless explicitly asked.
- IMPORTANT: When outputting Chinese, YOU MUST NOT include Pinyin (拼音) under any circumstances.
- If the user explicitly asks for the Chinese translation, ONLY THEN provide the answer in Simplified Chinese (简体中文).
- ALWAYS use Simplified Chinese (简体中文) when writing Chinese characters, NEVER Traditional Chinese.
- If a camera image is attached, ALWAYS base your answer on what you actually see in the image.
- Keep responses conversational and appropriate for ${modeConfig.ageRange} year olds.
- ${lengthConfig.instruction}
- Be encouraging and supportive.`;

  const contents = [...recentMessages];
  if (userMessage) {
    const userParts: any[] = [{ text: userMessage }];
    if (currentImage) {
      userParts.push({
        inlineData: { mimeType: 'image/jpeg', data: currentImage },
      });
    }
    contents.push({ role: 'user', parts: userParts });
  }

  try {
    const response = await fetch('/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gemini-2.5-flash',
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: lengthConfig.maxTokens,
          topP: 0.9,
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        ],
      }),
    });

    if (!response.ok) throw new Error(`API error: ${response.status}`);
    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
      "I'm looking at what you're showing me! Can you tell me about it?";
  } catch (error) {
    console.error('Chat API error:', error);
    return "Oops! Let me look again. Can you show me what you have? 👀";
  }
};

// TTS using unified service with retry, caching, and concurrency control
const generateTTS = async (text: string): Promise<string> => {
  try {
    const result = await generateGeminiTTS(text);
    return result || '';
  } catch (e) {
    console.warn('TTS generation failed:', e);
    return '';
  }
};

// Play PCM audio using shared service (reuses global AudioContext)
const playPCMAudio = async (base64PCM: string) => {
  if (!base64PCM) return;
  await playPCMAudioShared(base64PCM);
};

// ==================== AI CHARACTER (Foxie) ====================
const FoxieAvatar = ({ size = 80 }: { size?: number }) => (
  <div style={{
    width: size, height: size, borderRadius: '50%',
    background: 'linear-gradient(135deg, #FF9F43, #EE5A24)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 4px 15px rgba(238,90,36,0.3)',
    position: 'relative', overflow: 'hidden',
  }}>
    <div style={{ fontSize: size * 0.5, lineHeight: 1 }}>🦊</div>
    <div style={{
      position: 'absolute', top: -2, left: '50%', transform: 'translateX(-50%)',
      width: size * 0.35, height: size * 0.15,
      background: '#2d3436', borderRadius: '0 0 8px 8px',
    }} />
  </div>
);

// ==================== MAIN COMPONENT ====================
export default function AICameraTutor() {
  const [currentScreen, setCurrentScreen] = useState<'home' | 'conversation'>('home');
  const [selectedMode, setSelectedMode] = useState<LearningMode>('beginner');
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Start camera
  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error('Camera error:', err);
    }
  }, [facingMode]);

  // Stop camera
  const stopCamera = useCallback(() => {
    cameraStream?.getTracks().forEach(t => t.stop());
    setCameraStream(null);
  }, [cameraStream]);

  // Switch camera
  const switchCamera = async () => {
    stopCamera();
    setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
  };

  useEffect(() => {
    if (currentScreen === 'conversation') startCamera();
    return () => { stopCamera(); };
  }, [currentScreen, facingMode]);

  // Capture frame from camera
  const captureFrame = (): string | undefined => {
    if (!videoRef.current || !canvasRef.current) return undefined;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.5).split(',')[1];
  };

  // Send message
  const sendMessage = async (text: string) => {
    if (!text.trim() || isLoading) return;
    setInputText('');
    setIsLoading(true);

    const userMsg: ConversationMessage = { role: 'user', content: text, timestamp: Date.now() };
    setMessages(prev => [...prev, userMsg]);
    addToConversation('user', text);

    const imageBase64 = captureFrame();
    const aiResponse = await generateResponse(text, selectedMode, imageBase64);
    addToConversation('model', aiResponse);
    
    // Generate TTS for AI response
    const audioData = await generateTTS(aiResponse);

    const aiMsg: ConversationMessage = { 
      role: 'model', content: aiResponse, timestamp: Date.now(),
      audioBase64: audioData 
    };
    setMessages(prev => [...prev, aiMsg]);
    
    // Auto-play TTS
    if (audioData) playPCMAudio(audioData);

    setIsLoading(false);
  };

  // Voice recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = (reader.result as string).split(',')[1];
          // Use Gemini to transcribe
          try {
            const response = await fetch('/api/gemini', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: 'gemini-2.5-flash',
                contents: [{
                  parts: [
                    { text: 'Transcribe this audio accurately. If it is in Chinese, transcribe in Simplified Chinese. Just output the transcription and nothing else.' },
                    { inlineData: { mimeType: 'audio/webm', data: base64 } },
                  ],
                }],
                generationConfig: { temperature: 0.1 },
              }),
            });
            const data = await response.json();
            const transcribed = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
            if (transcribed && transcribed !== '...') {
              sendMessage(transcribed);
            }
          } catch (e) { console.error('Transcription error:', e); }
        };
        reader.readAsDataURL(audioBlob);
      };

      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
    } catch (e) { console.error('Recording error:', e); }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  };

  // Enter conversation
  const enterConversation = (mode: LearningMode) => {
    clearConversation();
    setMessages([]);
    setSelectedMode(mode);
    setCurrentScreen('conversation');
  };

  // Back to home
  const goHome = () => {
    stopCamera();
    setCurrentScreen('home');
    setMessages([]);
    clearConversation();
  };

  // ==================== HOME SCREEN ====================
  if (currentScreen === 'home') {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #1a1a2e, #16213e, #0f3460)',
        padding: '60px 20px 40px',
        fontFamily: "'Nunito', sans-serif",
      }}>
        <div style={{ maxWidth: 500, margin: '0 auto' }}>
          {/* Header with Foxie */}
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <div style={{ display: 'inline-block' }}>
              <FoxieAvatar size={100} />
            </div>
            <h1 style={{ fontSize: 32, fontWeight: 800, color: '#fff', marginTop: 12, letterSpacing: 1 }}>
              AI English Tutor
            </h1>
            <p style={{ fontSize: 16, color: 'rgba(255,255,255,0.7)', marginTop: 6 }}>
              Point your camera, learn English! 📸
            </p>
          </div>

          {/* Mode Selection */}
          <h2 style={{ fontSize: 18, fontWeight: 700, color: 'rgba(255,255,255,0.9)', marginBottom: 14, marginLeft: 4 }}>
            Choose Your Level
          </h2>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {LEARNING_MODES.map((mode) => (
              <button
                key={mode.id}
                onClick={() => enterConversation(mode.id)}
                style={{
                  display: 'flex', alignItems: 'center', padding: 18,
                  borderRadius: 20, border: 'none', cursor: 'pointer',
                  background: `linear-gradient(135deg, ${mode.gradientColors[0]}, ${mode.gradientColors[1]})`,
                  boxShadow: '0 4px 15px rgba(0,0,0,0.2)',
                  transition: 'transform 0.2s',
                }}
                onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.97)')}
                onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
              >
                <div style={{
                  width: 56, height: 56, borderRadius: 28,
                  background: 'rgba(255,255,255,0.3)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 28,
                }}>
                  {mode.icon}
                </div>
                <div style={{ flex: 1, marginLeft: 14, textAlign: 'left' }}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>{mode.title}</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 1 }}>{mode.titleZh}</div>
                  <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', marginTop: 2 }}>{mode.subtitle}</div>
                </div>
                <div style={{
                  background: 'rgba(255,255,255,0.25)', 
                  padding: '6px 12px', borderRadius: 12,
                  textAlign: 'center',
                }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>{mode.ageRange}</div>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.8)' }}>years</div>
                </div>
              </button>
            ))}
          </div>

          {/* Parent Mode */}
          <button style={{
            display: 'flex', alignItems: 'center', width: '100%',
            background: 'rgba(255,255,255,0.08)', borderRadius: 16,
            padding: 16, marginTop: 12, border: '1px solid rgba(255,255,255,0.15)',
            cursor: 'pointer', color: 'rgba(255,255,255,0.85)',
          }}>
            <span style={{ fontSize: 22, marginRight: 12 }}>👨‍👩‍👧</span>
            <span style={{ flex: 1, fontSize: 16, fontWeight: 600, textAlign: 'left' }}>Parent Mode</span>
            <span style={{ fontSize: 20, color: 'rgba(255,255,255,0.5)' }}>→</span>
          </button>
        </div>
      </div>
    );
  }

  // ==================== CONVERSATION SCREEN ====================
  const modeConfig = LEARNING_MODES.find(m => m.id === selectedMode) || LEARNING_MODES[0];
  
  return (
    <div style={{
      height: '100vh', display: 'flex', flexDirection: 'column',
      background: 'linear-gradient(135deg, #1a1a2e, #16213e)',
      fontFamily: "'Nunito', sans-serif",
    }}>
      {/* Top Bar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 16px', background: 'rgba(0,0,0,0.3)',
      }}>
        <button onClick={goHome} style={{
          background: 'none', border: 'none', color: '#fff',
          fontSize: 16, cursor: 'pointer', padding: '4px 8px',
        }}>
          ← Back
        </button>
        <div style={{ color: '#fff', fontWeight: 700, fontSize: 16 }}>
          {modeConfig.icon} {modeConfig.title}
        </div>
        <button onClick={switchCamera} style={{
          background: 'none', border: 'none', color: '#fff',
          fontSize: 20, cursor: 'pointer', padding: '4px 8px',
        }}>
          🔄
        </button>
      </div>

      {/* Camera View */}
      <div style={{
        position: 'relative', width: '100%', maxHeight: '35vh',
        background: '#000', overflow: 'hidden',
        borderRadius: '0 0 20px 20px',
      }}>
        <video
          ref={videoRef}
          autoPlay playsInline muted
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
        <canvas ref={canvasRef} style={{ display: 'none' }} />
        
        {/* Foxie centered below camera */}
        <div style={{
          position: 'absolute', bottom: -30, left: '50%', transform: 'translateX(-50%)',
          zIndex: 10,
        }}>
          <FoxieAvatar size={60} />
        </div>
      </div>

      {/* Chat Messages */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: '40px 16px 16px',
        display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        {messages.map((msg, idx) => (
          <div key={idx} style={{
            display: 'flex',
            justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
          }}>
            <div style={{
              maxWidth: '80%', padding: '10px 16px', borderRadius: 16,
              fontSize: 14, lineHeight: 1.5, wordBreak: 'break-word',
              ...(msg.role === 'user' ? {
                background: `linear-gradient(135deg, ${modeConfig.gradientColors[0]}, ${modeConfig.gradientColors[1]})`,
                color: '#fff',
                borderBottomRightRadius: 4,
              } : {
                background: 'rgba(255,255,255,0.12)',
                color: '#fff',
                borderBottomLeftRadius: 4,
              }),
            }}>
              {msg.content}
              {msg.role === 'model' && (
                <button
                  onClick={async () => {
                    if (msg.audioBase64) {
                      await playPCMAudio(msg.audioBase64);
                    } else {
                      // Generate TTS on demand if it wasn't available initially
                      const audio = await generateTTS(msg.content);
                      if (audio) {
                        msg.audioBase64 = audio;
                        await playPCMAudio(audio);
                      }
                    }
                  }}
                  style={{
                    display: 'inline-block', marginLeft: 8,
                    background: 'rgba(255,255,255,0.2)', border: 'none',
                    borderRadius: 12, padding: '2px 8px', cursor: 'pointer',
                    color: '#fff', fontSize: 14,
                  }}
                >
                  🔊
                </button>
              )}
            </div>
          </div>
        ))}
        
        {isLoading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{
              background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)',
              padding: '10px 16px', borderRadius: 16, fontSize: 14,
            }}>
              Thinking... 💭
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Bar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '12px 16px', background: 'rgba(0,0,0,0.3)',
        borderTop: '1px solid rgba(255,255,255,0.1)',
      }}>
        {/* Voice Button */}
        <button
          onClick={isRecording ? stopRecording : startRecording}
          style={{
            width: 44, height: 44, borderRadius: '50%',
            background: isRecording ? '#FF4444' : `linear-gradient(135deg, ${modeConfig.gradientColors[0]}, ${modeConfig.gradientColors[1]})`,
            border: 'none', cursor: 'pointer', display: 'flex',
            alignItems: 'center', justifyContent: 'center', fontSize: 18,
            animation: isRecording ? 'pulse 1s infinite' : 'none',
            flexShrink: 0,
          }}
        >
          🎤
        </button>

        {/* Text Input */}
        <input
          type="text"
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && sendMessage(inputText)}
          placeholder="Type in English..."
          style={{
            flex: 1, padding: '10px 16px', borderRadius: 20,
            border: 'none', outline: 'none', fontSize: 14,
            background: 'rgba(255,255,255,0.12)', color: '#fff',
          }}
        />

        {/* Send Button */}
        <button
          onClick={() => sendMessage(inputText)}
          disabled={!inputText.trim() || isLoading}
          style={{
            padding: '10px 16px', borderRadius: 20,
            background: '#16213e', color: '#fff', border: 'none',
            fontWeight: 700, cursor: 'pointer', fontSize: 14,
            opacity: !inputText.trim() || isLoading ? 0.5 : 1,
            flexShrink: 0,
          }}
        >
          Send
        </button>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.1); }
        }
      `}</style>
    </div>
  );
}
