import { useState, useRef, useEffect, useCallback } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { apiRequest } from "@/lib/queryClient";
import localforage from "localforage";
import {
  Send,
  Mic,
  MicOff,
  Copy,
  Check,
  User,
  Bot,
  Code,
  RotateCcw,
  WandSparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  codeBlocks?: { language: string; code: string }[];
  timestamp: string;
  editorChanges?: EditorChange[];
  appliedToEditor?: boolean;
}

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
  }) => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export type EditorChange = {
  path: string;
  language: string;
  content: string;
  action: "create" | "update";
};

const initialMessages: ChatMessage[] = [
  {
    id: "1",
    role: "assistant",
    content: "Welcome to Synapse AI! I'm your coding assistant. I can help you build components, debug code, explain concepts, and more. What would you like to build today?",
    timestamp: "1:40 PM",
  },
  {
    id: "2",
    role: "user",
    content: "Create a hero section with a gradient heading and animated badge",
    timestamp: "1:41 PM",
  },
  {
    id: "3",
    role: "assistant",
    content: "I've generated a stunning hero section with a gradient heading and an animated badge. Here's the component:",
    codeBlocks: [
      {
        language: "tsx",
        code: `<section className="py-32 relative">
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    className="text-center"
  >
    <Badge animated>Now in Beta</Badge>
    <h1 className="text-7xl font-bold">
      Build Faster.
      <GradientText>Ship Smarter.</GradientText>
    </h1>
  </motion.div>
</section>`,
      },
    ],
    timestamp: "1:41 PM",
  },
  {
    id: "4",
    role: "user",
    content: "Can you add a CTA button with a hover animation?",
    timestamp: "1:42 PM",
  },
  {
    id: "5",
    role: "assistant",
    content: "Done! I've added a CTA button with a glowing hover effect and a smooth scale transition. The button uses the primary color and includes an arrow icon that moves on hover.",
    codeBlocks: [
      {
        language: "tsx",
        code: `<button className="group px-8 py-4 bg-primary 
  rounded-xl font-semibold shadow-lg 
  hover:shadow-primary/25 transition-all
  hover:scale-105 active:scale-95"
>
  Get Started
  <ArrowRight className="inline ml-2 
    group-hover:translate-x-1 transition" 
  />
</button>`,
      },
    ],
    timestamp: "1:42 PM",
  },
];

const CHAT_MESSAGES_KEY = "synapse.chat.messages";
const CHAT_MODEL_KEY = "synapse.chat.model";
const CHAT_VOICE_LANGUAGE_KEY = "synapse.chat.voice.language";
const CHAT_VOICE_AUTO_SEND_KEY = "synapse.chat.voice.autoSend";
const CHAT_VOICE_OUTPUT_KEY = "synapse.chat.voice.output";

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-2 rounded-lg overflow-hidden border border-[hsl(240,5%,14%)]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[hsl(240,10%,8%)] border-b border-[hsl(240,5%,14%)]">
        <div className="flex items-center gap-1.5">
          <Code className="w-3 h-3 text-muted-foreground" />
          <span className="text-[10px] font-mono text-muted-foreground uppercase">{language}</span>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-3 bg-[hsl(240,10%,5%)] overflow-x-auto">
        <code className="text-[11px] font-mono text-foreground/90 leading-relaxed">{code}</code>
      </pre>
    </div>
  );
}

function MarkdownMessage({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => <h1 className="text-base font-semibold mt-2 mb-1">{children}</h1>,
        h2: ({ children }) => <h2 className="text-[15px] font-semibold mt-2 mb-1">{children}</h2>,
        h3: ({ children }) => <h3 className="text-sm font-semibold mt-2 mb-1">{children}</h3>,
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
        ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
        strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        code: ({ children }) => (
          <code className="rounded bg-[hsl(240,10%,10%)] px-1 py-0.5 text-[12px] font-mono text-foreground/95">
            {children}
          </code>
        ),
        hr: () => <hr className="my-3 border-[hsl(240,5%,16%)]" />,
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

interface AIChatPanelProps {
  onApplyToEditor: (changes: EditorChange[]) => void;
  autoStartVoice?: boolean;
}

export default function AIChatPanel({ onApplyToEditor, autoStartVoice = false }: AIChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const [selectedModel, setSelectedModel] = useState("claude-3.5-sonnet");
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState("en-US");
  const [voiceAutoSend, setVoiceAutoSend] = useState(true);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const autoVoiceStartedRef = useRef(false);
  const shouldKeepListeningRef = useRef(false);
  const sendMessageRef = useRef<(forcedContent?: string) => Promise<void>>(async () => {
    // Populated by effect below.
  });

  const speakAssistantReply = (text: string) => {
    if (typeof window === "undefined" || !voiceOutputEnabled || !("speechSynthesis" in window)) {
      return;
    }

    const clean = text.trim();
    if (!clean) {
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = voiceLanguage;
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  };

  const safeStartRecognition = async () => {
    if (!recognitionRef.current) {
      setErrorMessage("Voice recognition is unavailable right now.");
      return;
    }

    recognitionRef.current.lang = voiceLanguage;

    try {
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      }
      recognitionRef.current.start();
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      if (message.includes("notallowed") || message.includes("permission") || message.includes("denied")) {
        setErrorMessage("Microphone permission was denied.");
      } else if (message.includes("already started")) {
        // Ignore duplicate starts.
      } else {
        setErrorMessage("Unable to start voice input. Please try again.");
      }
    }
  };

  const safeStopRecognition = () => {
    shouldKeepListeningRef.current = false;
    setInterimTranscript("");
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors.
    }
  };

  useEffect(() => {
    let mounted = true;

    async function hydrateChatState() {
      try {
        const [storedMessages, storedModel] = await Promise.all([
          localforage.getItem<ChatMessage[]>(CHAT_MESSAGES_KEY),
          localforage.getItem<string>(CHAT_MODEL_KEY),
        ]);
        const [storedVoiceLanguage, storedVoiceAutoSend, storedVoiceOutput] = await Promise.all([
          localforage.getItem<string>(CHAT_VOICE_LANGUAGE_KEY),
          localforage.getItem<boolean>(CHAT_VOICE_AUTO_SEND_KEY),
          localforage.getItem<boolean>(CHAT_VOICE_OUTPUT_KEY),
        ]);

        if (!mounted) {
          return;
        }

        if (storedMessages && storedMessages.length > 0) {
          setMessages(storedMessages);
        }

        if (storedModel) {
          setSelectedModel(storedModel);
        }

        if (storedVoiceLanguage) {
          setVoiceLanguage(storedVoiceLanguage);
        }

        if (typeof storedVoiceAutoSend === "boolean") {
          setVoiceAutoSend(storedVoiceAutoSend);
        }

        if (typeof storedVoiceOutput === "boolean") {
          setVoiceOutputEnabled(storedVoiceOutput);
        }
      } catch {
        // If local persistence fails, continue with in-memory defaults.
      } finally {
        if (mounted) {
          setIsHydrated(true);
        }
      }
    }

    void hydrateChatState();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void localforage.setItem(CHAT_MESSAGES_KEY, messages);
  }, [messages, isHydrated]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void localforage.setItem(CHAT_MODEL_KEY, selectedModel);
  }, [selectedModel, isHydrated]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void localforage.setItem(CHAT_VOICE_LANGUAGE_KEY, voiceLanguage);
  }, [voiceLanguage, isHydrated]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void localforage.setItem(CHAT_VOICE_AUTO_SEND_KEY, voiceAutoSend);
  }, [voiceAutoSend, isHydrated]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void localforage.setItem(CHAT_VOICE_OUTPUT_KEY, voiceOutputEnabled);
  }, [voiceOutputEnabled, isHydrated]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const sendMessage = useCallback(async (forcedContent?: string) => {
    const content = (forcedContent ?? inputValue).trim();
    if (!content || isSending) {
      return;
    }

    const userMessage: ChatMessage = {
      id: `${Date.now()}-user`,
      role: "user",
      content,
      timestamp: new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    setIsSending(true);
    setErrorMessage(null);

    try {
      const response = await apiRequest("POST", "/api/chat", {
        message: content,
        model: selectedModel,
      });

      const payload = (await response.json()) as {
        message: {
          id: string;
          role: "assistant";
          content: string;
          timestamp: string;
        };
        editorChanges?: EditorChange[];
      };

      setMessages((prev) => [
        ...prev,
        {
          ...payload.message,
          editorChanges: payload.editorChanges,
          appliedToEditor: false,
        },
      ]);

      speakAssistantReply(payload.message.content);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to send message";
      setErrorMessage(message.startsWith("401:") ? "Please sign in to use AI chat." : message);
    } finally {
      setIsSending(false);
    }
  }, [inputValue, isSending, selectedModel]);

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const speechWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };

    const RecognitionCtor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setSpeechSupported(false);
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = voiceLanguage;
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onstart = () => {
      setIsListening(true);
      setErrorMessage(null);
      setInterimTranscript("");
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript("");

      if (shouldKeepListeningRef.current) {
        setTimeout(() => {
          void safeStartRecognition();
        }, 220);
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      setInterimTranscript("");

      if (event.error === "not-allowed") {
        shouldKeepListeningRef.current = false;
        setErrorMessage("Microphone permission was denied.");
      } else if (event.error === "no-speech") {
        if (shouldKeepListeningRef.current) {
          setErrorMessage("Listening... I didn't catch anything.");
        }
      } else if (event.error === "aborted") {
        // User-initiated stop.
      } else {
        setErrorMessage("Voice capture failed. Please try again.");
      }
    };

    recognition.onresult = (event) => {
      let finalTranscript = "";
      let interim = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const chunk = result[0]?.transcript || "";
        const isFinalChunk = typeof result.isFinal === "boolean"
          ? result.isFinal
          : i === event.results.length - 1;

        if (isFinalChunk) {
          finalTranscript += chunk;
        } else {
          interim += chunk;
        }
      }

      setInterimTranscript(interim.trim());

      const finalText = finalTranscript.trim();
      if (!finalText) {
        return;
      }

      setInterimTranscript("");
      setInputValue(finalText);

      if (voiceAutoSend) {
        void sendMessageRef.current(finalText);
      } else {
        setInputValue((prev) => `${prev} ${finalText}`.trim());
      }
    };

    recognitionRef.current = recognition;
    setSpeechSupported(true);

    return () => {
      shouldKeepListeningRef.current = false;
      recognition.stop();
      recognitionRef.current = null;
    };
  }, [voiceAutoSend, voiceLanguage]);

  useEffect(() => {
    if (!autoStartVoice || !speechSupported || isSending || autoVoiceStartedRef.current) {
      return;
    }

    setVoiceAutoSend(true);
    autoVoiceStartedRef.current = true;
    shouldKeepListeningRef.current = true;
    void safeStartRecognition();
  }, [autoStartVoice, speechSupported, isSending, voiceLanguage]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    return () => {
      window.speechSynthesis.cancel();
    };
  }, []);

  const handleMicClick = () => {
    if (!speechSupported) {
      setErrorMessage("Voice input is not supported in this browser.");
      return;
    }

    if (!recognitionRef.current) {
      setErrorMessage("Voice recognition is unavailable right now.");
      return;
    }

    if (isListening) {
      safeStopRecognition();
      return;
    }

    stopSpeaking();
    shouldKeepListeningRef.current = true;
    void safeStartRecognition();
  };

  return (
    <div className="h-full flex flex-col bg-[hsl(240,10%,4%)]">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[hsl(240,5%,12%)] bg-[hsl(240,10%,5%)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sm">Synapse AI</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[10px] text-muted-foreground font-medium">Active</span>
          <button
            onClick={() => {
              setMessages(initialMessages);
              setErrorMessage(null);
              void localforage.removeItem(CHAT_MESSAGES_KEY);
            }}
            className="p-1 rounded hover:bg-[hsl(240,5%,12%)] text-muted-foreground hover:text-foreground transition-colors ml-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <ScrollArea className="flex-1">
        <div ref={scrollRef} className="p-4 space-y-4">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : ""}`}>
              {msg.role === "assistant" && (
                <div className="w-6 h-6 rounded-full bg-linear-to-br from-primary/30 to-amber-500/30 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-3.5 h-3.5 text-primary" />
                </div>
              )}
              <div className={`max-w-[85%] ${msg.role === "user" ? "order-first" : ""}`}>
                <div
                  className={`p-3 rounded-xl text-[13px] leading-relaxed ${msg.role === "user"
                    ? "bg-primary/20 border border-primary/30 text-foreground rounded-tr-sm"
                    : "bg-[hsl(240,10%,7%)] border border-[hsl(240,5%,14%)] text-foreground/90 rounded-tl-sm"
                    }`}
                >
                  {msg.role === "assistant" ? (
                    <MarkdownMessage content={msg.content} />
                  ) : (
                    msg.content
                  )}
                  {msg.codeBlocks?.map((block, i) => (
                    <CodeBlock key={i} language={block.language} code={block.code} />
                  ))}

                  {msg.role === "assistant" && msg.editorChanges && msg.editorChanges.length > 0 && (
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        onClick={() => {
                          if (!msg.editorChanges || msg.editorChanges.length === 0) {
                            return;
                          }

                          onApplyToEditor(msg.editorChanges);
                          setMessages((prev) =>
                            prev.map((entry) =>
                              entry.id === msg.id
                                ? { ...entry, appliedToEditor: true }
                                : entry
                            )
                          );
                        }}
                        disabled={msg.appliedToEditor}
                        className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/15 px-2 py-1 text-[11px] text-primary hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <WandSparkles className="h-3 w-3" />
                        {msg.appliedToEditor ? "Applied to Editor" : "Apply to Editor"}
                      </button>
                      <span className="text-[10px] text-muted-foreground/70">
                        {msg.editorChanges.length} file change{msg.editorChanges.length > 1 ? "s" : ""}
                      </span>
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground/50 mt-1 px-1 block">
                  {msg.timestamp}
                </span>
              </div>
              {msg.role === "user" && (
                <div className="w-6 h-6 rounded-full bg-[hsl(240,10%,12%)] flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                </div>
              )}
            </div>
          ))}
        </div>
      </ScrollArea>

      {/* Input */}
      <div className="p-3 border-t border-[hsl(240,5%,12%)] bg-[hsl(240,10%,5%)] shrink-0">
        <div className="relative">
          <textarea
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Ask Synapse AI anything..."
            rows={2}
            className="w-full bg-[hsl(240,10%,6%)] border border-[hsl(240,5%,14%)] rounded-xl pl-10 pr-12 py-3 text-[13px] text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-primary/50 resize-none transition-colors"
          />
          <button
            onClick={handleMicClick}
            className={`absolute left-3 top-3.5 transition-colors ${isListening ? "text-primary" : "text-muted-foreground/50 hover:text-primary"}`}
            title={isListening ? "Stop voice capture" : "Start voice capture"}
            type="button"
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            onClick={() => {
              void sendMessage();
            }}
            disabled={isSending}
            className="absolute right-3 bottom-3 p-1.5 bg-primary/20 hover:bg-primary/40 disabled:opacity-50 text-primary rounded-lg transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        {errorMessage && <div className="mt-2 text-[10px] text-red-400">{errorMessage}</div>}
        {interimTranscript && (
          <div className="mt-1 text-[10px] text-primary/90">Hearing: {interimTranscript}</div>
        )}
        <div className="mt-2 px-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={selectedModel} onValueChange={setSelectedModel}>
              <SelectTrigger className="h-6 w-35 max-w-full text-[10px] bg-[hsl(240,10%,8%)] border-[hsl(240,5%,16%)] text-muted-foreground focus:ring-0 focus:ring-offset-0">
                <SelectValue placeholder="Select Model" />
              </SelectTrigger>
              <SelectContent className="bg-[hsl(240,10%,8%)] border-[hsl(240,5%,16%)]">
                <SelectItem value="claude-3.5-sonnet" className="text-[10px]">Claude 3.5 Sonnet</SelectItem>
                <SelectItem value="gpt-4o" className="text-[10px]">GPT-4o</SelectItem>
                <SelectItem value="gemini-1.5-pro" className="text-[10px]">Gemini 1.5 Pro</SelectItem>
                <SelectItem value="llama-3-70b" className="text-[10px]">Llama 3 (70B)</SelectItem>
              </SelectContent>
            </Select>
            <Select value={voiceLanguage} onValueChange={setVoiceLanguage}>
              <SelectTrigger className="h-6 w-28 max-w-full text-[10px] bg-[hsl(240,10%,8%)] border-[hsl(240,5%,16%)] text-muted-foreground focus:ring-0 focus:ring-offset-0">
                <SelectValue placeholder="Voice lang" />
              </SelectTrigger>
              <SelectContent className="bg-[hsl(240,10%,8%)] border-[hsl(240,5%,16%)]">
                <SelectItem value="en-US" className="text-[10px]">EN (US)</SelectItem>
                <SelectItem value="en-GB" className="text-[10px]">EN (UK)</SelectItem>
                <SelectItem value="hi-IN" className="text-[10px]">Hindi</SelectItem>
                <SelectItem value="bn-BD" className="text-[10px]">Bangla</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={() => setVoiceAutoSend((prev) => !prev)}
              className={`h-6 px-2 rounded border text-[10px] transition-colors ${voiceAutoSend
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-[hsl(240,5%,16%)] text-muted-foreground hover:text-foreground"
                }`}
              title="Auto-send recognized speech"
            >
              Auto-send
            </button>
            <button
              type="button"
              onClick={() => {
                if (isSpeaking) {
                  stopSpeaking();
                  return;
                }
                setVoiceOutputEnabled((prev) => !prev);
              }}
              className={`h-6 px-2 rounded border text-[10px] transition-colors ${voiceOutputEnabled
                ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                : "border-[hsl(240,5%,16%)] text-muted-foreground hover:text-foreground"
                }`}
              title={isSpeaking ? "Stop speaking" : "Toggle voice output"}
            >
              {isSpeaking ? (
                <span className="inline-flex items-center gap-1"><VolumeX className="h-3 w-3" /> Stop Voice</span>
              ) : (
                <span className="inline-flex items-center gap-1"><Volume2 className="h-3 w-3" /> Voice Out</span>
              )}
            </button>
          </div>
          <div className="text-[10px] text-muted-foreground/40">
            {isListening ? "Listening... speak now" : voiceAutoSend ? "Ctrl/Cmd + Enter to send" : "Voice collects text. Send manually."}
          </div>
        </div>
      </div>
    </div>
  );
}
